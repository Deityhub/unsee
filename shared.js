// Shared by popup.js and options.js. content.js and background.js keep their own copy of the keys.
// Storage layout: one key per hostname -> [{ selector, label }], plus "unsee:*" settings
// (the "unsee:" prefix can't clash with a hostname, hostnames never contain ':').
// Older versions stored bare selector strings; entryOf() reads both.

export const ENABLED_KEY = 'unsee:enabled';
export const PAUSED_KEY = 'unsee:paused'; // hostnames where Unsee is paused
export const COLOR_KEY = 'unsee:color';
export const DEFAULT_COLOR = '#dc2626';

const store = chrome.storage.local;

const entryOf = e => (typeof e === 'string' ? { selector: e, label: e } : e);

export const isSiteKey = key => !key.startsWith('unsee:');

export const saveHidden = (host, list) => (list.length ? store.set({ [host]: list }) : store.remove(host));

// Wire an on/off switch and a color input to storage. onToggle(enabled) runs on load and on change.
export async function bindSettings(enabledInput, colorInput, onToggle = () => {}) {
  const r = await store.get([ENABLED_KEY, COLOR_KEY]);
  enabledInput.checked = r[ENABLED_KEY] !== false;
  colorInput.value = r[COLOR_KEY] || DEFAULT_COLOR;
  onToggle(enabledInput.checked);
  enabledInput.onchange = () => {
    store.set({ [ENABLED_KEY]: enabledInput.checked });
    onToggle(enabledInput.checked);
  };
  colorInput.oninput = () => store.set({ [COLOR_KEY]: colorInput.value });
}

// <li> rows for one site's hidden elements: readable label (selector on hover) and a Show button.
export function hiddenRows(host, list) {
  const entries = list.map(entryOf);
  return entries.map(({ selector, label }) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = label;
    name.title = selector;
    const btn = document.createElement('button');
    btn.className = 'ghost';
    btn.textContent = 'Show';
    btn.setAttribute('aria-label', `Show ${label} again`);
    btn.onclick = () => saveHidden(host, entries.filter(e => e.selector !== selector));
    li.append(name, btn);
    return li;
  });
}

export const pausedHosts = async () => (await store.get(PAUSED_KEY))[PAUSED_KEY] || [];

export async function setPaused(host, paused) {
  const others = (await pausedHosts()).filter(h => h !== host);
  await store.set({ [PAUSED_KEY]: paused ? [...others, host] : others });
}

// The keyboard shortcut the user has set for the picker ('' if none), e.g. "Alt+Shift+U" or "⌥⇧U".
export async function pickerShortcut() {
  const commands = await chrome.commands.getAll();
  return commands.find(c => c.name === 'toggle-picker')?.shortcut || '';
}
