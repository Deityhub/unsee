// Unsee content script: applies saved hides on load, runs the element picker,
// and handles the keyboard shortcut and the right-click "Hide this element" menu.

const host = location.hostname;

// Same keys as shared.js and background.js (content scripts can't import modules).
const ENABLED_KEY = 'unsee:enabled';
const PAUSED_KEY = 'unsee:paused'; // hostnames where the user paused Unsee
const COLOR_KEY = 'unsee:color';
const DEFAULT_COLOR = '#dc2626';

// A site's list holds { selector, label } entries. Older versions stored bare selector strings.
const selectorOf = entry => entry.selector ?? entry;

// ---- Applying hides -------------------------------------------------------
// One <style> tag; CSS also catches elements added later (infinite scroll, SPAs).
const style = document.createElement('style');
let selectors = [];
let enabled = true; // the global on/off switch
let paused = false; // paused on this site only
const active = () => enabled && !paused;

function apply() {
  // One rule per selector, so a single bad selector can't break the rest.
  // When Unsee is off or paused here, the rules are dropped and everything shows again.
  style.textContent = active() ? selectors.map(s => `${s} { display: none !important; }`).join('\n') : '';
  if (!style.isConnected) document.documentElement.appendChild(style);
  // Our <style> is in place: background.js can remove the copy it injected before the page drew,
  // and show the pause badge on this tab.
  chrome.runtime.sendMessage({ type: 'applied', paused: enabled && paused }).catch(() => {});
}

chrome.storage.local.get([host, ENABLED_KEY, PAUSED_KEY]).then(r => {
  selectors = (r[host] || []).map(selectorOf);
  enabled = r[ENABLED_KEY] !== false;
  paused = (r[PAUSED_KEY] || []).includes(host);
  apply();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(host in changes || ENABLED_KEY in changes || PAUSED_KEY in changes)) return;
  if (host in changes) selectors = (changes[host].newValue || []).map(selectorOf);
  if (ENABLED_KEY in changes) enabled = changes[ENABLED_KEY].newValue !== false;
  if (PAUSED_KEY in changes) paused = (changes[PAUSED_KEY].newValue || []).includes(host);
  apply();
});

// ---- Describing an element ------------------------------------------------
// Attributes sites set on purpose (for tests and accessibility) survive redesigns better than classes.
const STABLE_ATTRS = ['data-testid', 'data-test', 'data-qa', 'data-cy', 'aria-label', 'name'];
// Generated names change on every deploy: anything with digits, or CSS-in-JS prefixes like sc-bdVaJa.
const GENERATED = /\d|^(sc|css|jsx|emotion|svelte)-/;

// The tag plus what identifies it best: a stable attribute, else its hand-written classes.
function partFor(node) {
  const attr = STABLE_ATTRS.find(a => {
    const value = node.getAttribute(a);
    return value && value.length <= 80 && !/\d{3,}/.test(value);
  });
  if (attr) return `${node.localName}[${attr}="${CSS.escape(node.getAttribute(attr))}"]`;
  return node.localName + [...node.classList].filter(c => !GENERATED.test(c)).map(c => '.' + CSS.escape(c)).join('');
}

// Shortest selector, walking up from the element, that matches only this element.
// ponytail: falls back to :nth-of-type when nothing stable is left; breaks if the site reorders siblings.
function selectorFor(el) {
  const path = [];
  for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
    let part;
    if (node.id && !/\d{3,}/.test(node.id) && !GENERATED.test(node.id.replace(/\d/g, ''))) {
      part = '#' + CSS.escape(node.id);
    } else {
      part = partFor(node);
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

// Selector for elements like this one: same tag and attributes/classes under the same parent,
// or anywhere on the page if it has an attribute or class to go on. null if it's one of a kind.
function similarSelectorFor(el) {
  const part = partFor(el);
  const parent = el.parentElement;
  if (parent && parent !== document.documentElement) {
    const selector = `${selectorFor(parent)} > ${part}`;
    if (document.querySelectorAll(selector).length > 1) return selector;
  }
  if (part !== el.localName && document.querySelectorAll(part).length > 1) return part;
  return null;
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
  saving = saving
    .then(async () => {
      const list = change((await chrome.storage.local.get(host))[host] || []);
      await (list.length ? chrome.storage.local.set({ [host]: list }) : chrome.storage.local.remove(host));
    })
    .catch(console.error); // one failed write mustn't block the ones after it
}

// Saves a hide (storage.onChanged re-applies the <style>) and returns the selector, for undo.
function save(selector, label) {
  update(list => (list.some(e => selectorOf(e) === selector) ? list : [...list, { selector, label }]));
  return selector;
}

const hide = el => save(selectorFor(el), labelFor(el)); // label first-thing, while it still has a size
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

// Why Unsee won't hide anything right now, or '' if it will.
const inactiveReason = () =>
  !enabled ? 'Unsee is off. Turn it on from the toolbar icon first.'
  : paused ? 'Unsee is paused on this site. Resume it from the toolbar icon first.'
  : '';

// ---- Picker ---------------------------------------------------------------
const BLOCKED = ['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'];
const MAX_BOXES = 200; // "hide similar" preview draws one box per match, up to this many
let ui, pickerRoot, label, undoButton, target, trail = [], undoStack = [];
let boxes = []; // highlight boxes: one normally, one per match while Shift is held
let shift = false; // Shift held: pick every element like the one under the cursor
let similar = null; // selector for those elements, while Shift is held over something that has them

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
  if (inactiveReason()) return toast(inactiveReason());
  ui = document.createElement('unsee-picker');
  const root = (pickerRoot = ui.attachShadow({ mode: 'closed' }));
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
    <div class="label"></div>
    <div class="bar">Unsee: click to hide &middot; Shift+click: all similar &middot; &uarr;/&darr; parent/child
      <button type="button" class="secondary" disabled>Undo (${UNDO_KEY})</button>
      <button type="button">Cancel (Esc)</button></div>`;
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
  addEventListener('keyup', onKeyUp, true);
  addEventListener('scroll', draw, true);
}

function stop() {
  for (const type of BLOCKED) removeEventListener(type, block, true);
  removeEventListener('mousemove', onMove, true);
  removeEventListener('keydown', onKey, true);
  removeEventListener('keyup', onKeyUp, true);
  removeEventListener('scroll', draw, true);
  ui.remove();
  pointerCursor.remove();
  ui = pickerRoot = target = similar = null;
  boxes = [];
  trail = [];
  undoStack = [];
  shift = false;
}

// Brings back the last thing hidden in this picking session.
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
  if (el === document.documentElement || (el === target && e.shiftKey === shift)) return;
  if (el !== target) trail = [];
  target = el;
  shift = e.shiftKey;
  draw();
}

function onKey(e) {
  if (!e.isTrusted) return;
  if (e.key === 'Shift') {
    shift = true;
    return draw();
  }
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

function onKeyUp(e) {
  if (e.isTrusted && e.key === 'Shift') {
    shift = false;
    draw();
  }
}

function block(e) {
  if (e.target === ui) return; // let clicks reach our own buttons
  if (!e.isTrusted) return; // a page script's fake click can't hide anything
  // Stop the page's links/buttons from reacting while picking.
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === 'click' && e.button === 0 && target) {
    const all = e.shiftKey && similarSelectorFor(target); // worked out now, in case Shift went down without a mousemove
    if (all) {
      const count = document.querySelectorAll(all).length;
      undoStack.push(save(all, `All ${count} like ${labelFor(target)}`));
    } else {
      undoStack.push(hide(target));
    }
    undoButton.disabled = false;
    target = similar = null;
    trail = [];
    draw();
  }
}

function draw() {
  if (!ui) return;
  let matches = [];
  if (target?.isConnected) {
    similar = shift ? similarSelectorFor(target) : null;
    matches = similar ? [...document.querySelectorAll(similar)] : [target];
  } else {
    similar = null;
  }

  // One highlight box per element (reused between draws).
  const shown = matches.slice(0, MAX_BOXES);
  while (boxes.length < shown.length) {
    const box = document.createElement('div');
    box.className = 'box';
    boxes.push(pickerRoot.insertBefore(box, label));
  }
  boxes.forEach((box, i) => {
    if (!shown[i]) return (box.style.display = 'none');
    const r = shown[i].getBoundingClientRect();
    Object.assign(box.style, {
      display: 'block', top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px',
    });
  });

  if (!matches.length) return (label.style.display = 'none');
  const r = target.getBoundingClientRect();
  const classes = [...target.classList].slice(0, 2).map(c => '.' + c).join('');
  label.textContent = similar
    ? `Click to hide all ${matches.length} like this`
    : shift
      ? 'Nothing similar here. Click hides just this one'
      : `${target.localName}${target.id ? '#' + target.id : ''}${classes}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  Object.assign(label.style, {
    display: 'block', top: Math.max(0, r.top - 22) + 'px', left: Math.max(0, r.left) + 'px',
  });
}

// ---- Right-click "Hide this element" ---------------------------------------
// The menu click arrives in background.js without the element, so remember what was right-clicked.
let rightClicked = null;
addEventListener('contextmenu', e => { if (e.isTrusted) rightClicked = e.target; }, true);

function hideRightClicked() {
  if (inactiveReason()) return toast(inactiveReason());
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
