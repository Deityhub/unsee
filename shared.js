// Shared by popup.js and options.js. content.js and background.js keep their own copy of the keys.
// Storage layout: one key per hostname -> [selectors], plus "unsee:*" settings
// (the "unsee:" prefix can't clash with a hostname, hostnames never contain ':').

export const ENABLED_KEY = 'unsee:enabled';
export const COLOR_KEY = 'unsee:color';
export const DEFAULT_COLOR = '#dc2626';

const store = chrome.storage.local;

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

// <li> rows for one site's hidden selectors, each with a Show button.
export function hiddenRows(host, selectors) {
  return selectors.map(selector => {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = code.title = selector;
    const btn = document.createElement('button');
    btn.className = 'ghost';
    btn.textContent = 'Show';
    btn.setAttribute('aria-label', `Show ${selector} again`);
    btn.onclick = () => saveHidden(host, selectors.filter(s => s !== selector));
    li.append(code, btn);
    return li;
  });
}
