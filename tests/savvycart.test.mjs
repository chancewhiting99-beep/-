// Unit tests for SoldMargin Greeting Cards's shared delivery logic and Paddle signature check.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parseCatalog, checkPaidTransaction, allowedOrigins, corsHeaders, paddleApiBase } from "../supabase/functions/_shared/savvycart.js";
import { verifyPaddleSignature } from "../supabase/functions/_shared/paddle-webhook-signature.js";

const PRICE = "pri_01hxxxxxxxxxxxxxxxxxxxxxxx".replace(/x/g, "a");
const OTHER = "pri_01hyyyyyyyyyyyyyyyyyyyyyyy".replace(/y/g, "b");
const catalogJson = JSON.stringify({
  [PRICE]: { path: "love-looks-beautiful.pdf", fileName: "Love-Looks-Beautiful.pdf", name: "Love Looks Beautiful" },
});

test("parseCatalog keeps valid entries and drops junk", () => {
  const c = parseCatalog(catalogJson);
  assert.equal(c.size, 1);
  assert.equal(c.get(PRICE).bucket, "savvycart-products");
  assert.equal(parseCatalog("not json").size, 0);
  assert.equal(parseCatalog(JSON.stringify({ nope: { path: "a.pdf" } })).size, 0);
  assert.equal(parseCatalog(JSON.stringify({ [PRICE]: { path: "../secret.pdf" } })).size, 0);
});

test("completed SoldMargin Greeting Cards transaction unlocks the file", () => {
  const c = parseCatalog(catalogJson);
  const r = checkPaidTransaction({ status: "completed", items: [{ price: { id: PRICE }, quantity: 1 }], currency_code: "USD" }, c);
  assert.equal(r.ok, true);
  assert.equal(r.entry.fileName, "Love-Looks-Beautiful.pdf");
});

test("unpaid, foreign and mixed transactions do not unlock", () => {
  const c = parseCatalog(catalogJson);
  assert.equal(checkPaidTransaction({ status: "ready", items: [{ price: { id: PRICE } }] }, c).ok, false);
  assert.equal(checkPaidTransaction({ status: "completed", items: [{ price: { id: OTHER } }] }, c).reason, "not_savvycart");
  assert.equal(checkPaidTransaction({ status: "completed", items: [{ price: { id: PRICE } }, { price: { id: OTHER } }] }, c).reason, "unsupported_items");
  assert.equal(checkPaidTransaction(null, c).ok, false);
});

test("CORS only allows configured storefront origins", () => {
  const allowed = allowedOrigins("https://savvycart.onrender.com/, https://example.test");
  assert.deepEqual(allowed, ["https://savvycart.onrender.com", "https://example.test"]);
  assert.equal(corsHeaders("https://evil.test", allowed)["Access-Control-Allow-Origin"], undefined);
  assert.equal(corsHeaders("https://savvycart.onrender.com", allowed)["Access-Control-Allow-Origin"], "https://savvycart.onrender.com");
});

test("sandbox keys use the sandbox API", () => {
  assert.equal(paddleApiBase("pdl_sdbx_apikey_x"), "https://sandbox-api.paddle.com");
  assert.equal(paddleApiBase("pdl_live_apikey_x"), "https://api.paddle.com");
});

test("Paddle signature verification accepts a valid signature and rejects tampering", async () => {
  const secret = "pdl_ntfset_test_secret";
  const body = JSON.stringify({ event_type: "transaction.completed" });
  const ts = Math.floor(Date.now() / 1000);
  const h1 = createHmac("sha256", secret).update(ts + ":" + body).digest("hex");
  assert.equal(await verifyPaddleSignature(body, "ts=" + ts + ";h1=" + h1, secret), true);
  assert.equal(await verifyPaddleSignature(body + " ", "ts=" + ts + ";h1=" + h1, secret), false);
  assert.equal(await verifyPaddleSignature(body, "ts=" + (ts - 60) + ";h1=" + h1, secret), false);
  assert.equal(await verifyPaddleSignature(body, "", secret), false);
});
