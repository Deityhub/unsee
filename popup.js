import { bindSettings, hiddenRows, itemsFor, pausedHosts, pickerShortcut, removeItem, setPaused } from './shared.js';

const $ = s => document.querySelector(s);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const { hostname: host, pathname: path } = tab?.url ? new URL(tab.url) : { hostname: '', pathname: '' };
// The site's real domain for "Whole domain" (see registrableDomain in content.js). If the page can't
// answer, fall back to the host itself, so a domain-wide hide never reaches further than this site.
const domain = (await chrome.tabs.sendMessage(tab.id, 'registrable-domain', { frameId: 0 }).catch(() => null)) || host;

$('#host').textContent = host || 'This page';

// Unsee hides things here only when it's on (global switch) and not paused on this site.
let enabled = true;
let paused = (await pausedHosts()).includes(host);

function refresh() {
  $('#pick').disabled = !enabled || paused;
  $('#site').checked = !paused;
  $('#site').disabled = !enabled;
  $('#off').hidden = enabled && !paused;
  $('#off').textContent = !enabled
    ? 'Unsee is off. Everything you hid is visible again until you switch it back on.'
    : 'Paused on this site. Everything hidden here is visible until you switch it back on.';
}

$('#site-row').hidden = !host; // browser pages (new tab, settings) have no site to pause
$('#site').onchange = () => {
  paused = !$('#site').checked;
  setPaused(host, paused);
  refresh();
};
bindSettings($('#enabled'), $('#color'), on => {
  enabled = on;
  refresh();
});

// If the picker is already open on this tab, the button cancels it instead.
const picking = await chrome.tabs.sendMessage(tab.id, 'status', { frameId: 0 }).catch(() => false);
if (picking) $('#pick').textContent = 'Cancel picking';

$('#pick').onclick = async () => {
  try {
    await chrome.tabs.sendMessage(tab.id, picking ? 'cancel' : 'pick', { frameId: 0 });
    window.close();
  } catch {
    $('#msg').textContent = "Unsee can't run on this page. If you just installed it, reload the page and try again.";
  }
};

const shortcut = await pickerShortcut();
$('#tip').textContent = shortcut
  ? `Shortcut: ${shortcut} · or right-click → Hide this element`
  : 'Tip: right-click anything → Hide this element';

$('#clear').onclick = async () => {
  for (const item of await itemsFor(host, path)) await removeItem(item); // one at a time: items can share a key
};
$('#settings').onclick = () => chrome.runtime.openOptionsPage();

async function render() {
  const items = await itemsFor(host, path); // this site, its whole-domain hides, and this page's
  // Ask the page which ones match nothing right now, to tag them "Not on this page".
  const selectors = items.map(i => i.entry.selector);
  const reply = await chrome.tabs.sendMessage(tab.id, { type: 'missing', selectors }, { frameId: 0 }).catch(() => null);
  const missing = new Set(Array.isArray(reply) ? reply : []); // no answer (e.g. browser pages): tag nothing
  $('#list').replaceChildren(...hiddenRows(items, { host, path, domain, missing }));
  $('#empty').hidden = items.length > 0;
  $('#clear').hidden = items.length === 0;
}

chrome.storage.onChanged.addListener(render);
render();
