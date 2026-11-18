#!/bin/sh
# Regenerates the store images in store/images/ from store/screenshots/*.html.
# The screenshots load the real extension pages (with a fake chrome.* API), so re-run this
# after UI changes. Needs Google Chrome and python3. Run from anywhere: store/render.sh
set -e
STORE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$STORE")"
OUT="$STORE/images"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PORT=8799

SITE=$(mktemp -d)
trap 'kill "$SERVER" 2>/dev/null; rm -rf "$SITE"' EXIT

# Extension files + screenshot sources, with the fake API injected into the real pages.
cd "$ROOT"
cp -R content.js popup.html popup.js options.html options.js shared.js ui.css icons "$SITE/"
cp "$STORE"/screenshots/* "$SITE/"
for page in popup.html options.html; do
  sed -i.bak 's#<meta charset="utf-8">#<meta charset="utf-8"><script src="stub.js"></script>#' "$SITE/$page"
done
# The demo site is shown inside the mock browser window's frame; treat it as the top page so the picker bar shows.
sed -i.bak 's#^const isTop = window === window.top;#const isTop = true;#' "$SITE/content.js"
grep -q '^const isTop = true;' "$SITE/content.js" || { echo "render.sh: couldn't patch isTop in content.js" >&2; exit 1; }

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$SITE" >/dev/null 2>&1 &
SERVER=$!
sleep 1

# shot <page> <width,height> <output file> [transparent]
shot() {
  bg=""
  [ "${4:-}" = transparent ] && bg="--default-background-color=00000000"
  # preferredColorScheme=1 forces light mode, whatever the Mac's appearance setting is
  "$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 $bg \
    --blink-settings=preferredColorScheme=1 \
    --virtual-time-budget=3000 --window-size="$2" --screenshot="$OUT/$3" \
    "http://127.0.0.1:$PORT/$1" >/dev/null 2>&1
  echo "store/images/$3"
}

mkdir -p "$OUT"
shot "shot.html?n=1" 1280,800 screenshot-1.png
shot "shot.html?n=2" 1280,800 screenshot-2.png
shot "shot.html?n=3" 1280,800 screenshot-3.png
shot promo.html 440,280 promo-small-440x280.png
printf '<body style="margin:0"><img src="icons/icon.svg" width="300" height="300">' > "$SITE/logo.html"
cp "$ROOT/icons/icon.svg" "$SITE/icons/"
shot logo.html 300,300 logo-300.png transparent
