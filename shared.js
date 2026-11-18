// Shared by popup.js and options.js. content.js and background.js keep their own copy of the keys.
// Storage layout (same as content.js):
//   "news.example.com" -> [{ selector, label, path? }]   hides for that site (path: only on that page)
//   "*.example.com"    -> [{ selector, label }]          hides for example.com and all its subdomains
//   "unsee:*"          -> settings (this prefix can't clash with a hostname, hostnames never contain ':')
// Older versions stored bare selector strings; entryOf() reads both.

export const ENABLED_KEY = 'unsee:enabled';
export const PAUSED_KEY = 'unsee:paused'; // hostnames where Unsee is paused
export const COLOR_KEY = 'unsee:color';
export const DEFAULT_COLOR = '#dc2626';

const store = chrome.storage.local;

export const entryOf = e => (typeof e === 'string' ? { selector: e, label: e } : e);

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

// The keys that cover a host: its own, plus "*.domain" keys for it and each parent domain (same as content.js).
const keysFor = h => [h, ...h.split('.').map((_, i, parts) => '*.' + parts.slice(i).join('.')).filter((k, i) => i === 0 || k.split('.').length > 2)];

const sameEntry = (a, b) => a.selector === b.selector && (a.path || '') === (b.path || '');
const listAt = async key => ((await store.get(key))[key] || []).map(entryOf);

// Where a stored hide applies: 'site', 'domain' or 'page'.
export const scopeOf = ({ key, entry }) => (key.startsWith('*.') ? 'domain' : entry.path ? 'page' : 'site');

// Readable name for a storage key: "news.example.com", or "example.com and subdomains".
export const keyName = key => (key.startsWith('*.') ? `${key.slice(2)} and subdomains` : key || 'Local files');

// Every hide that applies on this page, as { key, entry } items.
export async function itemsFor(host, path) {
  const keys = keysFor(host);
  const r = await store.get(keys);
  return keys.flatMap(key =>
    (r[key] || []).map(entryOf).filter(e => !e.path || e.path === path).map(entry => ({ key, entry })));
}

export async function removeItem({ key, entry }) {
  await saveHidden(key, (await listAt(key)).filter(e => !sameEntry(e, entry)));
}

// Moves a hide to another scope: this site, the whole domain, or only this page.
// `here` is the current tab: { host, path, domain } (domain from the content script's cookie check).
export async function moveItem(item, scope, { host, path, domain }) {
  await removeItem(item);
  const key = scope === 'domain' ? `*.${domain}` : host;
  const { path: _old, ...rest } = item.entry;
  const entry = scope === 'page' ? { ...rest, path } : rest;
  const list = await listAt(key);
  if (!list.some(e => sameEntry(e, entry))) await saveHidden(key, [...list, entry]);
}

// <li> rows for hidden items: readable label (selector on hover) and a Show button.
// With `here` ({ host, path, domain } of the current tab) each row also gets a scope menu; without it,
// page-only hides are tagged with their path.
export function hiddenRows(items, here) {
  return items.map(item => {
    const { selector, label, path } = item.entry;
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = label;
    name.title = selector;
    li.append(name);

    if (here) {
      const scope = document.createElement('select');
      scope.className = 'scope';
      scope.setAttribute('aria-label', `Where to hide ${label}`);
      for (const [value, text] of [['site', 'This site'], ['domain', 'Whole domain'], ['page', 'This page']]) {
        scope.add(new Option(text, value));
      }
      scope.value = scopeOf(item);
      scope.title = `This site: ${here.host}\nWhole domain: ${keyName(`*.${here.domain}`)}\nThis page: ${here.path}`;
      scope.onchange = () => moveItem(item, scope.value, here);
      li.append(scope);
    } else if (path) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = `only ${path}`;
      tag.title = `Only hidden on ${path}`;
      li.append(tag);
    }

    const btn = document.createElement('button');
    btn.className = 'ghost';
    btn.textContent = 'Show';
    btn.setAttribute('aria-label', `Show ${label} again`);
    btn.onclick = () => removeItem(item);
    li.append(btn);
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
