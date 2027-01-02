// SoldMargin Greeting Cards: records paid one-time orders and refunds from Paddle.
// Deploy with JWT verification OFF (Paddle cannot send a Supabase JWT).
// Secrets: PADDLE_WEBHOOK_SECRET (this destination's pdl_ntfset_ secret), SAVVYCART_PRODUCTS.
import { verifyPaddleSignature } from "../_shared/paddle-webhook-signature.js";
import { PRICE_RE, TXN_RE, paddleApiBase, parseCatalog } from "../_shared/savvycart.js";

const reply = (text: string, status = 200) => new Response(text, { status });

async function rest(url: string, key: string, path: string, init: RequestInit = {}) {
  return await fetch(url + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: key,
      authorization: "Bearer " + key,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply("POST required", 405);
  const secret = Deno.env.get("SAVVYCART_PADDLE_WEBHOOK_SECRET") ?? Deno.env.get("PADDLE_WEBHOOK_SECRET");
  const catalog = parseCatalog(Deno.env.get("SAVVYCART_PRODUCTS"));
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || catalog.size === 0 || !supabaseUrl || !serviceKey) return reply("Webhook not configured", 503);

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > 1_048_576) return reply("Request too large", 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > 1_048_576) return reply("Request too large", 413);
  if (!await verifyPaddleSignature(raw, req.headers.get("Paddle-Signature") ?? "", secret)) return reply("Invalid Paddle signature", 400);

  let event: any;
  try { event = JSON.parse(raw); } catch { return reply("Invalid event JSON", 400); }
  if (!event?.event_id || !event?.event_type || !event?.data) return reply("Malformed Paddle event", 400);

  if (event.event_type === "transaction.completed") {
    const txn = event.data;
    const txnId = String(txn.id ?? "");
    if (!TXN_RE.test(txnId)) return reply("Ignored", 200);
    const items = Array.isArray(txn.items) ? txn.items : [];
    const ours = items.filter((i: any) => catalog.has(String(i?.price?.id ?? i?.price_id ?? "").toLowerCase()));
    if (ours.length === 0) return reply("Ignored: not a SoldMargin Greeting Cards order", 200);
    if (items.length !== 1 || ours.length !== 1) return reply("Ignored: unsupported item composition", 200);
    const priceId = String(ours[0]?.price?.id ?? ours[0]?.price_id).toLowerCase();
    if (!PRICE_RE.test(priceId)) return reply("Ignored", 200);
    const row = {
      transaction_id: txnId,
      price_id: priceId,
      product_path: catalog.get(priceId)!.path,
      quantity: Number(ours[0]?.quantity ?? 1),
      amount_total: txn.details?.totals?.grand_total ?? null,
      currency: txn.currency_code ?? null,
      customer_id: txn.customer_id ?? null,
      status: "completed",
      completed_at: txn.billed_at ?? event.occurred_at ?? new Date().toISOString(),
      last_event_id: event.event_id,
    };
    // Insert once; a replayed event must not undo a later refund.
    const res = await rest(supabaseUrl, serviceKey, "savvycart_orders?on_conflict=transaction_id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(row),
    });
    if (!res.ok) return reply("Could not record order", 500);
    return reply("Recorded", 200);
  }

  if (event.event_type === "adjustment.created" || event.event_type === "adjustment.updated") {
    const adj = event.data;
    const txnId = String(adj.transaction_id ?? "");
    const action = String(adj.action ?? "");
    const status = String(adj.status ?? "");
    if (!TXN_RE.test(txnId)) return reply("Ignored", 200);
    const fullRefund = action === "refund" && (adj.type ?? "full") === "full";
    const chargeback = action === "chargeback";
    if (!(fullRefund || chargeback) || status !== "approved") return reply("Ignored: adjustment not an approved full refund", 200);
    const res = await rest(supabaseUrl, serviceKey, "savvycart_orders?transaction_id=eq." + encodeURIComponent(txnId) + "&select=transaction_id", {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "refunded", refunded_at: new Date().toISOString(), last_event_id: event.event_id }),
    });
    if (!res.ok) return reply("Could not record refund", 500);
    const updated = await res.json().catch(() => []);
    // No recorded order yet. Either the refund is for another product (SoldMargin,
    // template shop), which must not create a row here, or it arrived before the
    // SoldMargin Greeting Cards transaction.completed event. Ask Paddle which product it was.
    if (!Array.isArray(updated) || updated.length === 0) {
      const scope = await refundScope(txnId, catalog);
      if (scope === "unknown") return reply("Could not verify the refunded transaction", 500);
      if (scope !== "savvycart") return reply("Ignored: not a SoldMargin Greeting Cards order", 200);
      const priceId = [...catalog.keys()][0];
      const ins = await rest(supabaseUrl, serviceKey, "savvycart_orders?on_conflict=transaction_id", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({
          transaction_id: txnId,
          price_id: priceId,
          product_path: catalog.get(priceId)!.path,
          status: "refunded",
          refunded_at: new Date().toISOString(),
          last_event_id: event.event_id,
        }),
      });
      if (!ins.ok) return reply("Could not record refund", 500);
      // If the completed event raced in first, make sure the row ends refunded.
      const again = await rest(supabaseUrl, serviceKey, "savvycart_orders?transaction_id=eq." + encodeURIComponent(txnId), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "refunded", refunded_at: new Date().toISOString(), last_event_id: event.event_id }),
      });
      if (!again.ok) return reply("Could not record refund", 500);
    }
    return reply("Refund recorded", 200);
  }

  return reply("Ignored", 200);
});

// "savvycart" if the refunded transaction contains a SoldMargin Greeting Cards price,
// "other" if it does not (or Paddle does not know it), "unknown" if Paddle
// could not be asked, so the event is retried rather than lost.
async function refundScope(txnId: string, catalog: Map<string, unknown>): Promise<"savvycart" | "other" | "unknown"> {
  const apiKey = Deno.env.get("PADDLE_API_KEY") ?? "";
  if (!apiKey) return "unknown";
  try {
    const res = await fetch(paddleApiBase(apiKey) + "/transactions/" + encodeURIComponent(txnId), {
      headers: { authorization: "Bearer " + apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return "other";
    if (!res.ok) return "unknown";
    const txn = (await res.json().catch(() => null))?.data;
    const items = Array.isArray(txn?.items) ? txn.items : null;
    if (!items) return "unknown";
    return items.some((i: any) => catalog.has(String(i?.price?.id ?? i?.price_id ?? "").toLowerCase())) ? "savvycart" : "other";
  } catch {
    return "unknown";
  }
}
