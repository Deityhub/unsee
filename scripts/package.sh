#!/bin/sh
# Builds store-ready packages into dist/:
#   dist/unsee-chrome.zip   Chrome Web Store and Microsoft Edge Add-ons
#   dist/unsee-firefox.zip  Firefox Add-ons (addons.mozilla.org)
# plus the unpacked folders dist/chrome and dist/firefox for local testing.
#
# VERSION=1.2.3 scripts/package.sh  overrides the manifest version (the release pipeline does this).
#
# manifest.json is the Chrome / Edge / Safari version. Firefox needs three changes:
#   - no background service workers, so background.scripts instead
#   - an add-on id (browser_specific_settings), which Chrome rejects
#   - a data collection declaration, required for new add-ons on addons.mozilla.org
set -e
cd "$(dirname "$0")/.."

FILES="manifest.json background.js content.js popup.html popup.js options.html options.js welcome.html welcome.js shared.js ui.css icons"
export FIREFOX_ID="unsee@deityhub" # permanent once published on addons.mozilla.org
export VERSION

rm -rf dist
mkdir -p dist/chrome dist/firefox
cp -R $FILES dist/chrome/
cp -R $FILES dist/firefox/
rm -f dist/*/icons/icon.svg # source artwork, not needed in the package

node <<'EOF'
const fs = require('fs');
for (const browser of ['chrome', 'firefox']) {
  const path = `dist/${browser}/manifest.json`;
  const m = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (process.env.VERSION) m.version = process.env.VERSION;
  if (browser === 'firefox') {
    m.background = { scripts: ['background.js'] };
    m.browser_specific_settings = {
      gecko: {
        id: process.env.FIREFOX_ID,
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      // Firefox for Android only understands data_collection_permissions from version 142.
      gecko_android: { strict_min_version: '142.0' },
    };
  }
  fs.writeFileSync(path, JSON.stringify(m, null, 2) + '\n');
}
EOF

(cd dist/chrome && zip -qrX ../unsee-chrome.zip . -x '.*')
(cd dist/firefox && zip -qrX ../unsee-firefox.zip . -x '.*')

echo "Built Unsee $(node -p "require('./dist/chrome/manifest.json').version"):"
ls -1 dist/*.zip
