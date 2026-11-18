// Background script:
//   - shows an "OFF" badge while Unsee is switched off, and "II" on tabs of a paused site
//   - hides saved elements before the page draws (no flash of hidden content)
//   - keyboard shortcut (manifest "commands") to start/stop the picker
//   - right-click menu item "Hide this element"
// Same keys as shared.js (this runs as a classic script, so it can't import it).
const ENABLED_KEY = 'unsee:enabled';
const PAUSED_KEY = 'unsee:paused';
const selectorOf = entry => entry.selector ?? entry; // older versions stored bare selector strings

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

// ---- Hide saved elements before the page draws -------------------------------
// content.js reads storage asynchronously at document_start; on some pages the first paint wins that
// race and hidden elements flash. So as soon as a tab starts loading, inject the same CSS from here.
// When content.js reports its own <style> is in place ('applied'), the early copy is removed again,
// so "Show", pause and the on/off switch keep working without a reload.
// Injected CSS is remembered per tab in session storage, which survives this worker being suspended.
const earlyKey = tabId => `early:${tabId}`;

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'loading' || !/^https?:/.test(tab.url || '')) return;
  const host = new URL(tab.url).hostname;
  const r = await chrome.storage.local.get([host, ENABLED_KEY, PAUSED_KEY]);
  if (r[ENABLED_KEY] === false || (r[PAUSED_KEY] || []).includes(host) || !r[host]?.length) return;
  const css = r[host].map(e => `${selectorOf(e)} { display: none !important; }`).join('\n');
  try {
    await chrome.scripting.insertCSS({ target: { tabId, frameIds: [0] }, css });
  } catch {
    return; // tab closed or moved to a page Unsee can't run on
  }
  const { [earlyKey(tabId)]: injected = [] } = await chrome.storage.session.get(earlyKey(tabId));
  await chrome.storage.session.set({ [earlyKey(tabId)]: [...injected, css] });
});

async function removeEarlyCss(tabId) {
  const { [earlyKey(tabId)]: injected = [] } = await chrome.storage.session.get(earlyKey(tabId));
  if (!injected.length) return;
  await chrome.storage.session.remove(earlyKey(tabId));
  for (const css of injected) chrome.scripting.removeCSS({ target: { tabId, frameIds: [0] }, css }).catch(() => {});
}

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(earlyKey(tabId)));

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'applied' || !sender.tab || sender.frameId !== 0) return;
  // "II" on this tab while its site is paused; null falls back to the global badge ("OFF" or nothing).
  chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.paused ? 'II' : null });
  removeEarlyCss(sender.tab.id);
});
