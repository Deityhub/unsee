// Unsee content script: applies saved hides on load and runs the element picker.

const host = location.hostname;

// Same keys as shared.js (content scripts can't import modules).
const ENABLED_KEY = 'unsee:enabled';
const COLOR_KEY = 'unsee:color';
const DEFAULT_COLOR = '#dc2626';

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
  selectors = r[host] || [];
  enabled = r[ENABLED_KEY] !== false;
  apply();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(host in changes || ENABLED_KEY in changes)) return;
  if (host in changes) selectors = changes[host].newValue || [];
  if (ENABLED_KEY in changes) enabled = changes[ENABLED_KEY].newValue !== false;
  apply();
});

// ---- Selector generation --------------------------------------------------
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

// ---- Saving ---------------------------------------------------------------
let saving = Promise.resolve(); // serialise writes so quick clicks don't overwrite each other

function save(selector) {
  saving = saving.then(async () => {
    const list = (await chrome.storage.local.get(host))[host] || [];
    if (!list.includes(selector)) await chrome.storage.local.set({ [host]: [...list, selector] });
  });
}

// ---- Picker ---------------------------------------------------------------
const BLOCKED = ['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'];
let ui, box, label, target, trail = [];

// Black label text on light colors, white on dark ones (input is #rrggbb from <input type=color>).
function textColorFor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#000' : '#fff';
}

function start() {
  if (ui) return;
  ui = document.createElement('unsee-picker');
  // Closed shadow root: page CSS can't restyle the overlay, page JS can't reach in.
  const root = ui.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; --c: ${DEFAULT_COLOR}; --t: #fff; }
      div { position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box;
            font: 12px/1.5 system-ui, -apple-system, sans-serif; }
      .box { display: none; background: color-mix(in srgb, var(--c) 20%, transparent); outline: 2px solid var(--c); }
      .label { display: none; background: var(--c); color: var(--t); padding: 1px 6px; border-radius: 3px;
               max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .hint { top: 12px; right: 12px; display: flex; align-items: center; gap: 10px; pointer-events: auto;
              background: #111; color: #fff; padding: 6px 6px 6px 12px; border-radius: 8px;
              box-shadow: 0 2px 8px rgba(0,0,0,.3); }
      button { font: inherit; font-weight: 600; cursor: pointer; border: 0; border-radius: 5px;
               padding: 4px 10px; background: #fff; color: #111; }
      button:hover { background: #e5e5e5; }
      button:focus-visible { outline: 2px solid var(--c); outline-offset: 2px; }
    </style>
    <div class="box"></div><div class="label"></div>
    <div class="hint">Unsee: click to hide &middot; &uarr;/&darr; parent/child
      <button type="button">Cancel (Esc)</button></div>`;
  box = root.querySelector('.box');
  label = root.querySelector('.label');
  root.querySelector('button').onclick = stop;
  document.documentElement.appendChild(ui);
  const host_ = ui; // keep a reference: `ui` may be cleared by Esc before the color loads
  chrome.storage.local.get(COLOR_KEY).then(r => {
    const color = r[COLOR_KEY] || DEFAULT_COLOR;
    host_.style.setProperty('--c', color);
    host_.style.setProperty('--t', textColorFor(color));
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
  ui = target = null;
  trail = [];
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
  if (e.key === 'Escape') stop();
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
  if (e.target === ui) return; // let clicks reach our own Cancel button
  if (!e.isTrusted) return; // a page script's fake click can't hide anything
  // Stop the page's links/buttons from reacting while picking.
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === 'click' && e.button === 0 && target) {
    save(selectorFor(target)); // storage.onChanged re-applies the <style>, which hides it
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

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg === 'pick') start();
  else if (msg === 'cancel' && ui) stop();
  else if (msg !== 'status') return;
  respond(Boolean(ui)); // true while the picker is open
});
