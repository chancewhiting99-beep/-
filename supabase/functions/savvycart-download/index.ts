// SoldMargin Greeting Cards: returns a short-lived signed download URL for a paid order.
// The browser sends only the Paddle transaction ID. This function asks Paddle
// directly whether that transaction is completed and for a SoldMargin Greeting Cards price,
// so a visitor cannot unlock a file by editing the page.
// Secrets: PADDLE_API_KEY (server only), SAVVYCART_PRODUCTS, SAVVYCART_ALLOWED_ORIGINS (optional).
import { TXN_RE, allowedOrigins, checkPaidTransaction, corsHeaders, paddleApiBase, parseCatalog } from "../_shared/savvycart.js";

const SIGNED_URL_SECONDS = 15 * 60;

Deno.serve(async (req: Request) => {
  const allowed = allowedOrigins(Deno.env.get("SAVVYCART_ALLOWED_ORIGINS"));
  const cors = corsHeaders(req.headers.get("origin"), allowed);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const txnId = new URL(req.url).searchParams.get("txn") ?? "";
  if (!TXN_RE.test(txnId)) return json({ error: "invalid_transaction", message: "That order reference is not valid." }, 400);

  const apiKey = Deno.env.get("PADDLE_API_KEY") ?? "";
  const catalog = parseCatalog(Deno.env.get("SAVVYCART_PRODUCTS"));
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!apiKey || catalog.size === 0 || !supabaseUrl || !serviceKey) {
    return json({ error: "not_configured", message: "Downloads are not switched on yet. Email support with your order reference." }, 503);
  }

  const svc = { apikey: serviceKey, authorization: "Bearer " + serviceKey };

  // Refunded or charged-back orders lose access.
  const orderRes = await fetch(
    supabaseUrl + "/rest/v1/savvycart_orders?transaction_id=eq." + encodeURIComponent(txnId) + "&select=status",
    { headers: svc },
  );
  if (orderRes.ok) {
    const rows = await orderRes.json().catch(() => []);
    if (Array.isArray(rows) && rows[0]?.status === "refunded") {
      return json({ error: "refunded", message: "This order was refunded." }, 410);
    }
  }

  const paddleRes = await fetch(paddleApiBase(apiKey) + "/transactions/" + encodeURIComponent(txnId), {
    headers: { authorization: "Bearer " + apiKey },
  });
  if (paddleRes.status === 404) return json({ error: "pending", message: "Payment not confirmed yet." }, 202);
  if (!paddleRes.ok) return json({ error: "paddle_unavailable", message: "Could not confirm payment yet." }, 502);
  const txn = (await paddleRes.json().catch(() => ({})))?.data;
  const check = checkPaidTransaction(txn, catalog);
  if (!check.ok) {
    if (check.reason === "not_completed") return json({ error: "pending", message: "Payment not confirmed yet." }, 202);
    return json({ error: "not_savvycart", message: "This order is not for a SoldMargin Greeting Cards product." }, 403);
  }

  const signRes = await fetch(
    supabaseUrl + "/storage/v1/object/sign/" + encodeURIComponent(check.entry.bucket) + "/" + check.entry.path.split("/").map(encodeURIComponent).join("/"),
    {
      method: "POST",
      headers: { ...svc, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS, download: check.entry.fileName }),
    },
  );
  const signed = await signRes.json().catch(() => ({}));
  if (!signRes.ok || typeof signed?.signedURL !== "string") {
    return json({ error: "file_unavailable", message: "Your payment is confirmed, but the file could not be prepared. Email support with your order reference." }, 502);
  }

  // Best-effort order record in case the webhook has not arrived yet.
  await fetch(supabaseUrl + "/rest/v1/savvycart_orders?on_conflict=transaction_id", {
    method: "POST",
    headers: { ...svc, "content-type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({
      transaction_id: txnId,
      price_id: check.priceId,
      product_path: check.entry.path,
      quantity: check.quantity,
      amount_total: check.total,
      currency: check.currency,
      customer_id: check.customerId,
      status: "completed",
      completed_at: new Date().toISOString(),
    }),
  }).catch(() => null);

  return json({
    download_url: supabaseUrl + "/storage/v1" + signed.signedURL,
    file_name: check.entry.fileName,
    product: check.entry.name,
    expires_in: SIGNED_URL_SECONDS,
  });
});
