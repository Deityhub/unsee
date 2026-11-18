#!/bin/sh
# Builds the Firefox copy of Unsee into dist/firefox.
#
# manifest.json is the Chrome / Edge / Safari version. Firefox needs two changes:
#   - it has no background service workers, so it uses background.scripts instead
#   - it needs an add-on id (browser_specific_settings), which Chrome rejects
# Chrome and Safari load this folder as-is; only Firefox needs this build.
set -e
cd "$(dirname "$0")"

rm -rf dist/firefox
mkdir -p dist/firefox
cp -R manifest.json background.js content.js popup.html popup.js options.html options.js shared.js ui.css icons dist/firefox/

python3 - <<'EOF'
import json
path = 'dist/firefox/manifest.json'
m = json.load(open(path))
m['background'] = {'scripts': ['background.js']}
m['browser_specific_settings'] = {'gecko': {'id': 'unsee@local', 'strict_min_version': '109.0'}}
json.dump(m, open(path, 'w'), indent=2)
EOF

echo "Built dist/firefox. Load it from about:debugging > This Firefox > Load Temporary Add-on (pick dist/firefox/manifest.json)."
