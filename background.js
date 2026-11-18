// Background script:
//   - shows an "OFF" badge on the toolbar icon while Unsee is switched off
//   - keyboard shortcut (manifest "commands") to start/stop the picker
//   - right-click menu item "Hide this element"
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

// Content script only runs in the top frame, and not at all on browser pages (chrome://, the stores),
// where sending fails; there is nothing to do there, so the error is ignored.
const send = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {});

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-picker') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) send(tab.id, 'toggle-pick');
});

// Menu items survive restarts, so they're created once per install/update.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'hide', title: 'Hide this element', contexts: ['all'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // Right-clicks inside iframes aren't supported yet (the content script isn't in them).
  if (info.menuItemId === 'hide' && tab && !info.frameId) send(tab.id, 'hide-clicked');
});
