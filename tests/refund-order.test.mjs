// Local simulation of savvycart-webhook refund handling with a TEST secret.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as shared from "../supabase/functions/_shared/savvycart.js";
import { verifyPaddleSignature } from "../supabase/functions/_shared/paddle-webhook-signature.js";

const SECRET = "test_savvycart_secret";
const CARD = "pri_01haaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "pri_01hbbbbbbbbbbbbbbbbbbbbbbb";
const TXN = "txn_01hzzzzzzzzzzzzzzzzzzzzzzz";

function setup(paddleStatus = 200) {
  const orders = new Map();
  const paddle = new Map();
  let handler;
  const env = {
    SAVVYCART_PADDLE_WEBHOOK_SECRET: SECRET,
    SAVVYCART_PRODUCTS: JSON.stringify({ [CARD]: { path: "love-looks-beautiful.pdf" } }),
    PADDLE_API_KEY: "test-key",
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: "svc",
  };
  const source = readFileSync(new URL("../supabase/functions/savvycart-webhook/index.ts", import.meta.url), "utf8")
    .replace(/^import [\s\S]*?from "[^"]+";\n/gm, "")
    .replace(/(\w)\??: (Request|Response|RequestInit|unknown|any|string|Map<string, unknown>)(?![\w])/g, "$1")
    .replace(/\)!(?=\.)/g, ")")
    .replace(/: Promise<[^>]+>/g, "")
    .replace(/ as \w+/g, "");
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname.endsWith("paddle.com")) {
      if (paddleStatus !== 200) return new Response("{}", { status: paddleStatus });
      const id = u.pathname.split("/").pop();
      return paddle.has(id) ? Response.json({ data: paddle.get(id) }) : new Response("{}", { status: 404 });
    }
    const id = (u.searchParams.get("transaction_id") ?? "").replace(/^eq\./, "");
    const body = init.body ? JSON.parse(init.body) : null;
    if (init.method === "PATCH") {
      const row = orders.get(id);
      if (!row) return Response.json([]);
      Object.assign(row, body);
      return Response.json([{ transaction_id: id }]);
    }
    if (!orders.has(body.transaction_id)) orders.set(body.transaction_id, { status: "completed", ...body });
    return new Response(null, { status: 201 });
  };
  vm.runInNewContext(source, {
    ...shared, verifyPaddleSignature,
    Deno: { serve: fn => { handler = fn; }, env: { get: n => env[n] } },
    Response, Request, URL, TextEncoder, AbortSignal, console, fetch: fetchImpl,
  });
  const send = (event) => {
    const raw = JSON.stringify(event);
    const ts = String(Math.floor(Date.now() / 1000));
    const h1 = createHmac("sha256", SECRET).update(ts + ":" + raw).digest("hex");
    return handler(new Request("https://fn.test", { method: "POST", headers: { "Paddle-Signature": `ts=${ts};h1=${h1}` }, body: raw }));
  };
  return { orders, paddle, send };
}

const completed = (price = CARD) => ({ event_id: "evt_c", event_type: "transaction.completed", data: { id: TXN, status: "completed", items: [{ price: { id: price }, quantity: 1 }] } });
const refund = { event_id: "evt_r", event_type: "adjustment.created", data: { transaction_id: TXN, action: "refund", type: "full", status: "approved" } };

test("refund before the SoldMargin Greeting Cards completed event is remembered and blocks later completion", async () => {
  const h = setup();
  h.paddle.set(TXN, { id: TXN, items: [{ price: { id: CARD } }] });
  assert.equal((await h.send(refund)).status, 200);
  assert.equal(h.orders.get(TXN)?.status, "refunded");
  await h.send(completed());
  assert.equal(h.orders.get(TXN).status, "refunded");
});

test("refund of another product with no SoldMargin Greeting Cards order creates no row", async () => {
  const h = setup();
  h.paddle.set(TXN, { id: TXN, items: [{ price: { id: OTHER } }] });
  const res = await h.send(refund);
  assert.match(await res.text(), /not a SoldMargin Greeting Cards order/);
  assert.equal(h.orders.size, 0);
});

test("refund of a recorded SoldMargin Greeting Cards order marks it refunded", async () => {
  const h = setup();
  await h.send(completed());
  await h.send(refund);
  assert.equal(h.orders.get(TXN).status, "refunded");
});

test("unverifiable refund returns 500 so Paddle retries", async () => {
  const h = setup(503);
  assert.equal((await h.send(refund)).status, 500);
  assert.equal(h.orders.size, 0);
});
