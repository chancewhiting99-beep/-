#!/usr/bin/env bash
# Builds the public SoldMargin Greeting Cards site into dist/.
# Only the files listed here are published, so backend source (supabase/) and
# docs are never served by the static site.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist
mkdir -p dist/assets
cp index.html success.html terms.html privacy.html refunds.html contact.html favicon.svg styles.css dist/
cp assets/checkout-config.js assets/checkout.js dist/assets/
echo "Built dist:"
find dist -type f | sort
