// Shows an "OFF" badge on the toolbar icon while Unsee is switched off.
// Same key as shared.js (this runs as a classic script, so it can't import it).
const ENABLED_KEY = 'unsee:enabled';

function showBadge(enabled) {
  chrome.action.setBadgeText({ text: enabled ? '' : 'OFF' });
  chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
}

async function sync() {
  const r = await chrome.storage.local.get(ENABLED_KEY);
  showBadge(r[ENABLED_KEY] !== false);
}

// Badges don't survive a browser restart, so set it again on startup and install/update.
chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ENABLED_KEY in changes) showBadge(changes[ENABLED_KEY].newValue !== false);
});
