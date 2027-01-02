# SoldMargin Greeting Cards

A lightweight, responsive storefront for a digital-download business. Plain HTML, CSS and JavaScript; no package installation is required for the site itself.

## Status

The storefront is built for sales but **checkout stays off until it is configured**. While `assets/checkout-config.js` still contains `REPLACE_WITH` placeholders, the product shows "Opening soon" and no checkout can open.

## How selling works

1. The buyer clicks **Buy now**. Paddle.js opens Paddle's overlay checkout using the public client-side token and the product's price ID.
2. After payment, Paddle sends the buyer to `success.html?txn=<transaction id>`.
3. `success.html` asks the Supabase function `savvycart-download` for the file. That function asks Paddle's API whether the transaction is really completed and is for a SoldMargin Greeting Cards price, checks the order was not refunded, and returns a signed download link that expires after 15 minutes.
4. Paddle also sends `transaction.completed` to the Supabase function `savvycart-webhook`, which verifies Paddle's signature and records the order in `savvycart_orders`. Approved full refunds and chargebacks mark the order refunded, and refunded orders can no longer download.

The product PDF lives in a **private** Supabase Storage bucket. It is not in this repository or on the public site.

## Publish

Build command: `bash scripts/build-static.sh`. Publish directory: `dist`.
Only the public pages and `assets/` are copied into `dist`, so `supabase/` is not served.

## Configuration (all Paddle IDs are placeholders in this repository)

Public, in `assets/checkout-config.js`:
- `clientToken`: Paddle client-side token (`live_...`). Public by design.
- `functionsBaseUrl`: `https://<project-ref>.supabase.co/functions/v1`
- `products.<key>.priceId`: Paddle price ID (`pri_...`)

Server-only, as Supabase function secrets (never commit these, never put them in `assets/`):
- `PADDLE_API_KEY`: Paddle API key, used only to read transactions.
- `SAVVYCART_PADDLE_WEBHOOK_SECRET`: the signing secret of the SoldMargin Greeting Cards notification destination.
- `SAVVYCART_PRODUCTS`: JSON map of price ID to file, for example
  `{"pri_...": {"path": "love-looks-beautiful.pdf", "fileName": "Love-Looks-Beautiful.pdf", "name": "Love Looks Beautiful"}}`
- `SAVVYCART_ALLOWED_ORIGINS`: optional, comma-separated. Defaults to `https://savvycart.onrender.com`.

## Checks

`bash scripts/check.sh` builds `dist`, checks that no secret-looking value or dead `savvycart.co` reference is published, checks the policy links, and runs the unit tests.
