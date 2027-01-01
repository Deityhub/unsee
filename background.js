// Background script:
//   - shows an "OFF" badge while Unsee is switched off, and "II" on tabs of a paused site
//   - hides saved elements before the page draws (no flash of hidden content)
//   - keyboard shortcut (manifest "commands") to start/stop the picker
//   - right-click menu item "Hide this element"
//   - relays picker messages between the frames of a tab (content.js runs in every frame)
// Same keys and helpers as content.js (this runs as a classic script, so it can't import them).
const ENABLED_KEY = 'unsee:enabled';
const PAUSED_KEY = 'unsee:paused';
const selectorOf = entry => entry.selector ?? entry; // older versions stored bare selector strings
// A stored selector must stay one selector: no unescaped { } ; @ that would start extra CSS rules.
const isSafeSelector = s => typeof s === 'string' && !/[{};@]/.test(s.replace(/\\[\s\S]/g, ''));
// Storage keys that cover a host: its own, plus "*.domain" keys for it and each parent domain.
const keysFor = h => [h, ...h.split('.').map((_, i, parts) => '*.' + parts.slice(i).join('.')).filter((k, i) => i === 0 || k.split('.').length > 2)];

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

// First install: open the welcome page that explains how to use Unsee (not on updates).
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});

// Menu items survive restarts, so they're created once per install/update.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'hide', title: 'Hide this element', contexts: ['all'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // Sent to the frame that was right-clicked, which may be an iframe.
  if (info.menuItemId === 'hide' && tab) {
    chrome.tabs.sendMessage(tab.id, 'hide-clicked', { frameId: info.frameId ?? 0 }).catch(() => {});
  }
});

// ---- Hiding saved elements: USER-origin stylesheets --------------------------
// Hidden elements are removed with a stylesheet rule, `display: none !important`. Pages often set
// their own `display` with !important at higher specificity, which always beats an author rule we
// add to the page. So the CSS is injected as a USER-origin stylesheet (chrome.scripting.insertCSS),
// and user !important beats author !important whatever the specificity or order.
// Sheets don't survive navigation. So the record holds every sheet this extension injected into
// the frame: every update removes them, then inserts the new one. The brief gap with no sheet is
// covered by the inline guard in content.js, and the end state is exactly one sheet.
const cssKey = (tabId, frameId) => `unsee:css:${tabId}:${frameId}`;

async function setCss(tabId, frameId, css) {
  const key = cssKey(tabId, frameId);
  const target = { tabId, frameIds: [frameId] };
  const { [key]: old = [] } = await chrome.storage.session.get(key);
  for (const c of old) {
    await chrome.scripting.removeCSS({ target, css: c, origin: 'USER' }).catch(() => {}); // dead sheets from before a navigation: harmless to ask
  }
  if (css) await chrome.scripting.insertCSS({ target, css, origin: 'USER' });
  await chrome.storage.session.set({ [key]: css ? [css] : [] });
  return true;
}

// Serialise CSS updates across frames and tabs, so a rapid toggle can't interleave
// remove/insert pairs and lose track of which sheet is in the page.
let cssChain = Promise.resolve();
const queueCss = (...args) => {
  const run = cssChain.then(() => setCss(...args));
  cssChain = run.catch(() => {});
  return run;
};

// As soon as a tab starts loading, inject the same CSS from here so the first paint doesn't
// flash hidden elements (content.js reads storage asynchronously at document_start). content.js
// then asks for the same CSS itself; it is swapped for an identical copy, so the page never
// sees a frame without the rule.
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== 'loading' || !/^https?:/.test(tab.url || '')) return;
  const { hostname: host, pathname } = new URL(tab.url);
  const keys = keysFor(host);
  const r = await chrome.storage.local.get([...keys, ENABLED_KEY, PAUSED_KEY]);
  const on = r[ENABLED_KEY] !== false && !(r[PAUSED_KEY] || []).includes(host);
  const entries = on ? keys.flatMap(k => r[k] || []).filter(e => !e.path || e.path === pathname) : [];
  const css = entries.map(selectorOf).filter(isSafeSelector).map(s => `${s} { display: none !important; }`).join('\n');
  try {
    await queueCss(tabId, 0, css);
  } catch {
    // tab closed or moved to a page Unsee can't run on
  }
});

chrome.tabs.onRemoved.addListener(async tabId => {
  const all = await chrome.storage.session.get(null).catch(() => ({}));
  const keys = Object.keys(all).filter(k => k.startsWith(`unsee:css:${tabId}:`));
  if (keys.length) await chrome.storage.session.remove(keys).catch(() => {});
});

// Picker messages between frames of one tab: to every frame (open/close the picker everywhere),
// or to the top frame (iframes report hides and undo requests to the picker bar there).
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!sender.tab) return;
  if (msg?.type === 'all-frames') chrome.tabs.sendMessage(sender.tab.id, msg.msg).catch(() => {});
  if (msg?.type === 'top-frame') chrome.tabs.sendMessage(sender.tab.id, msg.msg, { frameId: 0 }).catch(() => {});
});

// content.js asks for the sheet for its frame: the exact CSS string, or '' to have it removed.
// Answers { ok } so it can fall back to a plain <style> tag where USER sheets aren't allowed.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'unsee:css' || !sender.tab) return undefined;
  queueCss(sender.tab.id, sender.frameId ?? 0, typeof msg.css === 'string' ? msg.css : '')
    .then(() => sendResponse({ ok: true }))
    .catch(() => sendResponse({ ok: false }));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'applied' || !sender.tab || sender.frameId !== 0) return;
  // "II" on this tab while its site is paused; null falls back to the global badge ("OFF" or nothing).
  chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.paused ? 'II' : null });
});
