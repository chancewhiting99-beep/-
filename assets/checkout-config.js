// SavvyCart public checkout configuration.
//
// Everything in this file is visible to visitors, so it must only contain
// PUBLIC values: the Paddle client-side token (starts with "live_") and price
// IDs (start with "pri_"). Never put the Paddle API key (pdl_live_apikey_...)
// or a webhook secret (pdl_ntfset_...) here.
//
// While any value still contains "REPLACE_WITH", the shop stays in
// "Opening soon" mode and no checkout can open.
window.SAVVYCART_CONFIG = {
  // "production" for Paddle Live, "sandbox" only for testing.
  environment: "production",

  // Paddle > Developer tools > Authentication > Client-side tokens.
  clientToken: "live_REPLACE_WITH_PADDLE_CLIENT_TOKEN",

  // Base URL of the Supabase project that hosts the SavvyCart functions.
  functionsBaseUrl: "https://REPLACE_WITH_PROJECT_REF.supabase.co/functions/v1",

  products: {
    "love-looks-beautiful": {
      name: "Love Looks Beautiful",
      priceId: "pri_REPLACE_WITH_SAVVYCART_CARD_PRICE_ID"
    }
  }
};
