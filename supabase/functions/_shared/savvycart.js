// Shared helpers for SoldMargin Greeting Cards delivery. Plain JavaScript so Node can unit-test it.
export const TXN_RE = /^txn_[a-z0-9]{26}$/i;
export const PRICE_RE = /^pri_[a-z0-9]{26}$/i;


// Maps a Paddle price ID (from the SAVVYCART_PRODUCTS secret) to the private file to deliver.
export function parseCatalog(raw) {
  const out = new Map();
  if (!raw) return out;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
  for (const [priceId, entry] of Object.entries(parsed)) {
    if (!PRICE_RE.test(priceId) || !entry || typeof entry !== "object") continue;
    const bucket = typeof entry.bucket === "string" ? entry.bucket : "savvycart-products";
    const path = typeof entry.path === "string" ? entry.path : "";
    if (!path || path.includes("..") || path.startsWith("/")) continue;
    out.set(priceId.toLowerCase(), {
      bucket,
      path,
      fileName: typeof entry.fileName === "string" && entry.fileName ? entry.fileName : path.split("/").pop(),
      name: typeof entry.name === "string" ? entry.name : "",
    });
  }
  return out;
}

export function paddleApiBase(apiKey) {
  return apiKey.startsWith("pdl_sdbx_") ? "https://sandbox-api.paddle.com" : "https://api.paddle.com";
}

// A transaction unlocks a download only if Paddle says it is completed/paid and it
// contains exactly one SoldMargin Greeting Cards catalog price.
export function checkPaidTransaction(txn, catalog) {
  if (!txn || typeof txn !== "object") return { ok: false, reason: "not_completed" };
  if (!["completed", "paid"].includes(txn.status)) return { ok: false, reason: "not_completed" };
  const items = Array.isArray(txn.items) ? txn.items : [];
  const matches = items.filter((item) => catalog.has(String(item?.price?.id ?? item?.price_id ?? "").toLowerCase()));
  if (matches.length === 0) return { ok: false, reason: "not_savvycart" };
  if (items.length !== 1 || matches.length !== 1) return { ok: false, reason: "unsupported_items" };
  const priceId = String(matches[0]?.price?.id ?? matches[0]?.price_id).toLowerCase();
  return {
    ok: true,
    priceId,
    entry: catalog.get(priceId),
    quantity: Number(matches[0]?.quantity ?? 1),
    total: txn.details?.totals?.grand_total ?? txn.details?.totals?.total ?? null,
    currency: txn.currency_code ?? null,
    customerId: typeof txn.customer_id === "string" ? txn.customer_id : null,
  };
}

export function allowedOrigins(raw) {
  return (raw ?? "https://savvycart.onrender.com").split(",").map(s => s.trim().replace(/\/$/, "")).filter(Boolean);
}

export function corsHeaders(origin, allowed) {
  const h = {
    "Vary": "Origin",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
  };
  if (origin && allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
