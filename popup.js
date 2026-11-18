import { bindSettings, hiddenRows, pausedHosts, pickerShortcut, saveHidden, setPaused } from './shared.js';

const $ = s => document.querySelector(s);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const host = tab?.url ? new URL(tab.url).hostname : '';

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

$('#clear').onclick = () => saveHidden(host, []);
$('#settings').onclick = () => chrome.runtime.openOptionsPage();

async function render() {
  const list = (await chrome.storage.local.get(host))[host] || [];
  $('#list').replaceChildren(...hiddenRows(host, list));
  $('#empty').hidden = list.length > 0;
  $('#clear').hidden = list.length === 0;
}

chrome.storage.onChanged.addListener(render);
render();
