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
// With `here` ({ host, path, domain, missing } of the current tab) each row also gets a scope menu, and
// items in `missing` (a Set of selectors) are tagged "Not on this page"; without it, page-only hides are
// tagged with their path.
export function hiddenRows(items, here) {
  return items.map(item => {
    const { selector, label, path } = item.entry;
    const li = document.createElement('li');
    const info = document.createElement('div'); // the name, with any tag on a line below it
    info.className = 'info';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = label;
    name.title = selector;
    info.append(name);
    li.append(info);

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
    }
    if (here?.missing?.has(selector)) {
      const tag = document.createElement('span');
      tag.className = 'tag missing';
      tag.textContent = 'Not on this page';
      tag.title = "Nothing on this page matches it right now. It may appear later (for example after scrolling), "
        + "or the site may have changed. If it's no longer needed, click Show to remove it.";
      info.append(tag);
    } else if (!here && path) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = `only ${path}`;
      tag.title = `Only hidden on ${path}`;
      info.append(tag);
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

// ---- Backups (settings page) ----------------------------------------------
// A backup file is { app: "unsee", format: 1, exportedAt, data: { <storage key>: value } }.
// Importing is a trust boundary (the file can come from anywhere), so every value is checked and
// anything unexpected is skipped, never stored.
const BACKUP_FORMAT = 1;
// Same check as content.js: a stored selector must stay one selector (no unescaped { } ; @).
const isSafeSelector = s => typeof s === 'string' && !/[{};@]/.test(s.replace(/\\[\s\S]/g, ''));
const HOST = /^[a-z0-9.-]{1,253}$/i;
const SITE_KEY = /^(\*\.)?[a-z0-9.-]{0,253}$/i; // "news.example.com", "*.example.com", or "" (local files)
const MAX_ENTRIES = 5000; // per site

export async function exportBackup() {
  const { [ENABLED_KEY]: _onOff, ...data } = await store.get(null); // the on/off switch isn't backed up
  return JSON.stringify({ app: 'unsee', format: BACKUP_FORMAT, exportedAt: new Date().toISOString(), data }, null, 2);
}

// Returns { sites: { key: entries }, paused: [hosts], color?, skipped } or throws an Error with a readable message.
export function parseBackup(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("That file isn't an Unsee backup (it isn't valid JSON).");
  }
  if (file?.app !== 'unsee' || typeof file.data !== 'object' || file.data === null || Array.isArray(file.data)) {
    throw new Error("That file isn't an Unsee backup.");
  }
  if (file.format !== BACKUP_FORMAT) throw new Error('This backup was made by a newer version of Unsee. Update Unsee and try again.');

  const result = { sites: {}, paused: [], skipped: 0 };
  for (const [key, value] of Object.entries(file.data)) {
    if (key === PAUSED_KEY) {
      if (Array.isArray(value)) result.paused = value.filter(h => typeof h === 'string' && HOST.test(h));
    } else if (key === COLOR_KEY) {
      if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) result.color = value;
    } else if (!key.startsWith('unsee:') && SITE_KEY.test(key) && Array.isArray(value)) {
      const entries = [];
      for (const raw of value.slice(0, MAX_ENTRIES)) {
        const e = entryOf(raw);
        const ok = typeof e?.selector === 'string' && e.selector.length <= 2000 && isSafeSelector(e.selector)
          && (e.path === undefined || (typeof e.path === 'string' && e.path.startsWith('/') && e.path.length <= 2000));
        if (!ok) { result.skipped++; continue; }
        const label = typeof e.label === 'string' && e.label.length <= 200 ? e.label : e.selector.slice(0, 200);
        entries.push(e.path ? { selector: e.selector, label, path: e.path } : { selector: e.selector, label });
      }
      result.skipped += Math.max(0, value.length - MAX_ENTRIES);
      if (entries.length) result.sites[key] = entries;
    } else if (!key.startsWith('unsee:')) {
      result.skipped++; // other "unsee:" settings (like the on/off switch) are left as they are, silently
    }
  }
  return result;
}

// Adds a parsed backup to what's already stored. Nothing is removed; duplicates are skipped.
// Returns how many hides were added.
export async function importBackup({ sites, paused, color }) {
  const current = await store.get([...Object.keys(sites), PAUSED_KEY]);
  const changes = {};
  let added = 0;
  for (const [key, entries] of Object.entries(sites)) {
    const list = (current[key] || []).map(entryOf);
    for (const e of entries) {
      if (!list.some(x => sameEntry(x, e))) {
        list.push(e);
        added++;
      }
    }
    changes[key] = list;
  }
  changes[PAUSED_KEY] = [...new Set([...(current[PAUSED_KEY] || []), ...paused])];
  if (color) changes[COLOR_KEY] = color;
  await store.set(changes);
  return added;
}
