#!/usr/bin/env bash
# Fails if a server secret appears in the public site, if the dead savvycart.co
# domain is referenced, or if a product PDF would be published.
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/build-static.sh >/dev/null
fail=0
if grep -rEn "pdl_(live|sdbx)_apikey_[A-Za-z0-9_]{10,}|pdl_ntfset_[A-Za-z0-9_]{10,}|service_role_key\s*[:=]" dist assets *.html; then echo "Secret-looking value in public files"; fail=1; fi
if grep -rni "savvycart\.co\b" dist; then echo "Dead domain savvycart.co referenced"; fail=1; fi
if find dist -name "*.pdf" | grep -q .; then echo "A PDF would be published"; fail=1; fi
for f in index.html success.html terms.html privacy.html refunds.html contact.html; do
  for l in terms.html privacy.html refunds.html contact.html; do grep -q "href=\"$l\"" "$f" || { echo "$f does not link $l"; fail=1; }; done
done
node --check assets/checkout.js
node --check assets/checkout-config.js
node tests/savvycart.test.mjs
exit $fail
