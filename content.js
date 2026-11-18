// Unsee content script: applies saved hides on load, runs the element picker,
// and handles the keyboard shortcut and the right-click "Hide this element" menu.

const host = location.hostname;

// Same keys as shared.js (content scripts can't import modules).
const ENABLED_KEY = 'unsee:enabled';
const COLOR_KEY = 'unsee:color';
const DEFAULT_COLOR = '#dc2626';

// A site's list holds { selector, label } entries. Older versions stored bare selector strings.
const selectorOf = entry => entry.selector ?? entry;

// ---- Applying hides -------------------------------------------------------
// One <style> tag; CSS also catches elements added later (infinite scroll, SPAs).
const style = document.createElement('style');
let selectors = [];
let enabled = true;

function apply() {
  // One rule per selector, so a single bad selector can't break the rest.
  // When Unsee is switched off the rules are dropped, so everything shows again.
  style.textContent = enabled ? selectors.map(s => `${s} { display: none !important; }`).join('\n') : '';
  if (!style.isConnected) document.documentElement.appendChild(style);
}

chrome.storage.local.get([host, ENABLED_KEY]).then(r => {
  selectors = (r[host] || []).map(selectorOf);
  enabled = r[ENABLED_KEY] !== false;
  apply();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(host in changes || ENABLED_KEY in changes)) return;
  if (host in changes) selectors = (changes[host].newValue || []).map(selectorOf);
  if (ENABLED_KEY in changes) enabled = changes[ENABLED_KEY].newValue !== false;
  apply();
});

// ---- Describing an element ------------------------------------------------
// ponytail: id / class / nth-of-type path; breaks if the site restructures its DOM.
// Upgrade path: prefer data-* / aria-* attributes when sites with hashed classes misbehave.
function selectorFor(el) {
  const path = [];
  for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
    let part;
    if (node.id && !/\d{3,}/.test(node.id)) {
      part = '#' + CSS.escape(node.id);
    } else {
      // Skip classes with digits: usually generated (css-1x2y3z) and change per build.
      const classes = [...node.classList].filter(c => !/\d/.test(c)).map(c => '.' + CSS.escape(c));
      part = node.localName + classes.join('');
      const parent = node.parentElement;
      if (parent && parent.querySelectorAll(`:scope > ${part}`).length > 1) {
        const index = [...parent.children].filter(c => c.localName === node.localName).indexOf(node) + 1;
        part += `:nth-of-type(${index})`;
      }
    }
    path.unshift(part);
    const selector = path.join(' > ');
    if (document.querySelectorAll(selector).length === 1) return selector;
  }
  return path.join(' > ');
}

// Readable name for the popup list: the element's first words (or its tag) and its size,
// e.g. “Sneaker mega sale: 70% off today only!” · 300×199
function labelFor(el) {
  const r = el.getBoundingClientRect();
  const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || el.title || '')
    .replace(/\s+/g, ' ').trim();
  const name = text ? `“${text.length > 40 ? text.slice(0, 40).trimEnd() + '…' : text}”` : `<${el.localName}>`;
  return `${name} · ${Math.round(r.width)}×${Math.round(r.height)}`;
}

// ---- Saving ---------------------------------------------------------------
let saving = Promise.resolve(); // serialise read-modify-writes so quick clicks don't overwrite each other

function update(change) {
  saving = saving.then(async () => {
    const list = change((await chrome.storage.local.get(host))[host] || []);
    await (list.length ? chrome.storage.local.set({ [host]: list }) : chrome.storage.local.remove(host));
  });
}

// Hides an element (storage.onChanged re-applies the <style>) and returns its selector for undo.
function hide(el) {
  const selector = selectorFor(el);
  const label = labelFor(el); // before it's hidden, while it still has a size
  update(list => (list.some(e => selectorOf(e) === selector) ? list : [...list, { selector, label }]));
  return selector;
}

const unhide = selector => update(list => list.filter(e => selectorOf(e) !== selector));

// ---- Shared UI bits -------------------------------------------------------
// Our UI lives in closed shadow roots: page CSS can't restyle it, page JS can't reach in.
const UI_CSS = `
  :host { all: initial; }
  div { position: fixed; z-index: 2147483647; box-sizing: border-box; font: 12px/1.5 system-ui, -apple-system, sans-serif; }
  .bar { display: flex; align-items: center; gap: 8px; background: #111; color: #fff; cursor: default;
         padding: 6px 6px 6px 12px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
  button { font: inherit; font-weight: 600; cursor: pointer; border: 0; border-radius: 5px;
           padding: 4px 10px; background: #fff; color: #111; }
  button:hover { background: #e5e5e5; }
  button:focus-visible { outline: 2px solid var(--c, ${DEFAULT_COLOR}); outline-offset: 2px; }
  button.secondary { background: transparent; color: #fff; box-shadow: inset 0 0 0 1px #555; }
  button.secondary:hover { background: #333; }
  button:disabled { opacity: .4; cursor: default; }
`;
const UNDO_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z';

// Short message at the bottom of the page, with an optional Undo button. Replaces any previous one.
let toastEl;
function toast(text, onUndo) {
  toastEl?.remove();
  const el = (toastEl = document.createElement('unsee-toast'));
  const root = el.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>${UI_CSS} .bar { bottom: 20px; left: 50%; transform: translateX(-50%); font-size: 13px; }</style>
    <div class="bar" role="status"><span></span><button type="button">Undo</button></div>`;
  root.querySelector('span').textContent = text;
  const undo = root.querySelector('button');
  if (onUndo) undo.onclick = () => { onUndo(); el.remove(); };
  else undo.remove();
  document.documentElement.appendChild(el);
  setTimeout(() => el.remove(), 6000);
}

const OFF_MESSAGE = 'Unsee is off. Turn it on from the toolbar icon first.';

// ---- Picker ---------------------------------------------------------------
const BLOCKED = ['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'];
let ui, box, label, undoButton, target, trail = [], undoStack = [];

// While picking, everything that can be hidden shows a pointer cursor (empty space outside <body> doesn't).
const pointerCursor = document.createElement('style');
pointerCursor.textContent = 'body, body * { cursor: pointer !important; }';

// Black label text on light colors, white on dark ones (input is #rrggbb from <input type=color>).
function textColorFor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#000' : '#fff';
}

function start() {
  if (ui) return;
  if (!enabled) return toast(OFF_MESSAGE);
  ui = document.createElement('unsee-picker');
  const root = ui.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      ${UI_CSS}
      :host { --c: ${DEFAULT_COLOR}; --t: #fff; }
      div { pointer-events: none; }
      .box { display: none; background: color-mix(in srgb, var(--c) 20%, transparent); outline: 2px solid var(--c); }
      .label { display: none; background: var(--c); color: var(--t); padding: 1px 6px; border-radius: 3px;
               max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar { top: 12px; right: 12px; pointer-events: auto; }
    </style>
    <div class="box"></div><div class="label"></div>
    <div class="bar">Unsee: click to hide &middot; &uarr;/&darr; parent/child
      <button type="button" class="secondary" disabled>Undo (${UNDO_KEY})</button>
      <button type="button">Cancel (Esc)</button></div>`;
  box = root.querySelector('.box');
  label = root.querySelector('.label');
  [undoButton] = root.querySelectorAll('button');
  undoButton.onclick = undo;
  root.querySelectorAll('button')[1].onclick = stop;
  document.documentElement.append(pointerCursor, ui);
  const picker = ui; // keep a reference: `ui` may be cleared by Esc before the color loads
  chrome.storage.local.get(COLOR_KEY).then(r => {
    const color = r[COLOR_KEY] || DEFAULT_COLOR;
    picker.style.setProperty('--c', color);
    picker.style.setProperty('--t', textColorFor(color));
  });

  for (const type of BLOCKED) addEventListener(type, block, true);
  addEventListener('mousemove', onMove, true);
  addEventListener('keydown', onKey, true);
  addEventListener('scroll', draw, true);
}

function stop() {
  for (const type of BLOCKED) removeEventListener(type, block, true);
  removeEventListener('mousemove', onMove, true);
  removeEventListener('keydown', onKey, true);
  removeEventListener('scroll', draw, true);
  ui.remove();
  pointerCursor.remove();
  ui = target = null;
  trail = [];
  undoStack = [];
}

// Brings back the last element hidden in this picking session.
function undo() {
  const selector = undoStack.pop();
  if (selector) unhide(selector);
  undoButton.disabled = undoStack.length === 0;
}

function onMove(e) {
  if (!e.isTrusted) return; // ignore events faked by page scripts; only the real mouse picks
  const el = e.target;
  if (el === ui) { // over our own bar: nothing to highlight
    target = null;
    return draw();
  }
  if (el === target || el === document.documentElement) return;
  target = el;
  trail = [];
  draw();
}

function onKey(e) {
  if (!e.isTrusted) return;
  if (e.key === 'Escape') stop();
  else if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) undo();
  else if (e.key === 'ArrowUp' && target?.parentElement && target.parentElement !== document.documentElement) {
    trail.push(target);
    target = target.parentElement;
    draw();
  } else if (e.key === 'ArrowDown' && trail.length) {
    target = trail.pop();
    draw();
  } else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

function block(e) {
  if (e.target === ui) return; // let clicks reach our own buttons
  if (!e.isTrusted) return; // a page script's fake click can't hide anything
  // Stop the page's links/buttons from reacting while picking.
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === 'click' && e.button === 0 && target) {
    undoStack.push(hide(target));
    undoButton.disabled = false;
    target = null;
    trail = [];
    draw();
  }
}

function draw() {
  if (!ui) return;
  if (!target || !target.isConnected) {
    box.style.display = label.style.display = 'none';
    return;
  }
  const r = target.getBoundingClientRect();
  Object.assign(box.style, {
    display: 'block', top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px',
  });
  const classes = [...target.classList].slice(0, 2).map(c => '.' + c).join('');
  label.textContent = `${target.localName}${target.id ? '#' + target.id : ''}${classes}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  Object.assign(label.style, {
    display: 'block', top: Math.max(0, r.top - 22) + 'px', left: Math.max(0, r.left) + 'px',
  });
}

// ---- Right-click "Hide this element" ---------------------------------------
// The menu click arrives in background.js without the element, so remember what was right-clicked.
let rightClicked = null;
addEventListener('contextmenu', e => { if (e.isTrusted) rightClicked = e.target; }, true);

function hideRightClicked() {
  if (!enabled) return toast(OFF_MESSAGE);
  const el = rightClicked;
  if (!el?.isConnected || el === document.documentElement || el === document.body) {
    return toast('Right-click directly on the thing you want to hide.');
  }
  const selector = hide(el);
  toast('Hidden.', () => unhide(selector));
}

// ---- Messages from the popup and background --------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg === 'pick') start();
  else if (msg === 'cancel' && ui) stop();
  else if (msg === 'toggle-pick') ui ? stop() : start(); // keyboard shortcut
  else if (msg === 'hide-clicked') hideRightClicked();
  else if (msg !== 'status') return;
  respond(Boolean(ui)); // true while the picker is open
});
