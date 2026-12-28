#!/bin/bash
# App Store screenshot build. Simulator only; never archive or upload this build.
#   scripts/screenshot-build.sh on [feed:N|seller] -> builds the app with the 8 drawn demo listings and syncs iOS
#   scripts/screenshot-build.sh off  -> rebuilds the normal app (real listings only) and syncs iOS
# ALWAYS run "off" when done, before any Xcode archive.
set -euo pipefail
cd "$(dirname "$0")/.."
DEMO_DIR=apps/web/public/demo
DATA=apps/web/src/config/screenshotDemoData.js
restore_data() { printf '%s\n' "// Empty in every normal build. scripts/screenshot-build.sh swaps in the demo" "// listings for the simulator-only App Store screenshot build. Do not edit." "export const buildDemoItems = () => [];" > "$DATA"; }
case "${1:-}" in
  on)
    mkdir -p "$DEMO_DIR"
    for f in app_store_assets/listings/*.png; do
      [[ "$(basename "$f")" == _* ]] && continue
      sips -Z 800 "$f" --out "$DEMO_DIR/$(basename "$f")" >/dev/null
    done
    cp scripts/screenshot-demo-data.js "$DATA"
    trap restore_data EXIT
    REACT_APP_SCREENSHOT_DEMO=1 REACT_APP_SCREENSHOT_SCREEN="${2:-feed:0}" npm run build:web >/dev/null
    rm -rf "$DEMO_DIR"
    npx cap sync ios >/dev/null
    echo "Screenshot demo build synced to iOS. Run '$0 off' when done." ;;
  off)
    rm -rf "$DEMO_DIR"
    restore_data
    npm run build:web >/dev/null
    npx cap sync ios >/dev/null
    if grep -rqs "demo-seller-" ios/App/App/public/static/js/; then echo "ERROR: demo data still in iOS build"; exit 1; fi
    echo "Normal build synced to iOS (no demo listings)." ;;
  *) echo "usage: $0 on|off"; exit 1 ;;
esac
