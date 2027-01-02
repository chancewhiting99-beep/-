// SoldMargin Greeting Cards public checkout configuration.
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
  clientToken: "live_abcf5a734419ddd54d9dc65809c",

  // Base URL of the Supabase project that hosts the SoldMargin Greeting Cards functions.
  functionsBaseUrl: "https://tunexspwrroyssgdwaqs.supabase.co/functions/v1",

  products: {
    "love-looks-beautiful": {
      name: "Love Looks Beautiful",
      priceId: "pri_01mba9brp1hf6bqrywwycbzpte"
    }
  }
};
