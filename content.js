// Unsee content script: applies saved hides on load, runs the element picker,
// and handles the keyboard shortcut and the right-click "Hide this element" menu.
// Runs in every frame (manifest all_frames), so things inside iframes can be picked too.
// Each frame uses its own address: a hide inside an embedded video is saved under the video site.

const host = location.hostname;
const isTop = window === window.top;

// Same keys as shared.js and background.js (content scripts can't import modules).
const ENABLED_KEY = 'unsee:enabled';
const PAUSED_KEY = 'unsee:paused'; // hostnames where the user paused Unsee
const COLOR_KEY = 'unsee:color';
const DEFAULT_COLOR = '#dc2626';

// Where hides are stored. Each key holds a list of { selector, label, path? } entries:
//   "news.example.com"  this site          (+ path: only on that exact page)
//   "*.example.com"     the whole domain: example.com and every subdomain
// Older versions stored bare selector strings.
// The "*." keys that cover a host: www.news.example.com -> *.www.news.example.com, *.news.example.com, *.example.com
const keysFor = h => [h, ...h.split('.').map((_, i, parts) => '*.' + parts.slice(i).join('.')).filter((k, i) => i === 0 || k.split('.').length > 2)];
const selectorOf = entry => entry.selector ?? entry;
const appliesHere = entry => !entry.path || entry.path === location.pathname;
const KEYS = keysFor(host);
// A stored selector must stay one selector: no unescaped { } ; @ that would start extra CSS rules.
// (Selectors made here are escaped; this also catches anything crafted or stored by an older version.)
const isSafeSelector = s => typeof s === 'string' && !/[{};@]/.test(s.replace(/\\[\s\S]/g, ''));

// ---- Hiding saved elements -------------------------------------------------
// The hide itself is one CSS rule per selector, `display: none !important`, applied two ways:
//   1. A USER-origin stylesheet injected by background.js (chrome.scripting.insertCSS). User-origin
//      !important beats author-origin !important at any specificity, so pages can't override us.
//   2. An inline `display: none !important` on every matched element. Inline beats any selector
//      in the author origin (pages can't win this one without inline !important of their own), and
//      it keeps working if the USER-origin injection fails here. Previous inline values are kept
//      so unhiding restores exactly what the page had.
// A <style> tag is kept only as a fallback when USER-origin injection reports it can't work here.
const style = document.createElement('style');
const lists = {}; // storage key -> entries, for the keys in KEYS
let enabled = true; // the global on/off switch
let paused = false; // paused on this site only
const active = () => enabled && !paused;
let engine = 'user'; // 'user' = USER-origin sheet via background.js; 'style' = plain <style> fallback
let lastSentCss = null; // last CSS string handed to the engine (avoids re-sends that don't change anything)
let cssChain = Promise.resolve(); // serialise engine updates so toggles can't interleave

const cssFor = selectors => selectors.map(s => `${s} { display: none !important; }`).join('\n');

async function apply() {
  const selectors = Object.values(lists).flat().filter(appliesHere).map(selectorOf).filter(isSafeSelector);
  const css = active() && selectors.length ? cssFor(selectors) : '';
  if (engine === 'user') {
    if (css !== lastSentCss || !active()) {
      lastSentCss = css;
      const send = () => chrome.runtime.sendMessage({ type: 'unsee:css', css: active() ? css : '' }).catch(() => ({ ok: false }));
      const run = cssChain.then(send);
      cssChain = run.then(resp => {
        if (resp?.ok === false) {
          engine = 'style';
          lastSentCss = null;
          chrome.runtime.sendMessage({ type: 'unsee:css', css: '' }).catch(() => {}); // drop any USER sheet we did get in
          apply();
        }
      }).catch(() => {});
      await run;
      if (engine !== 'user') return; // fallback path already re-applied
    }
  } else {
    style.textContent = css;
    if (!style.isConnected) document.documentElement.appendChild(style);
  }
  applyInline(active() ? selectors : []);
  watchPath();
  // Our rules are in place: background.js can show the pause badge on this tab.
  if (isTop) chrome.runtime.sendMessage({ type: 'applied', paused: enabled && paused }).catch(() => {});
}

// ---- Inline guard -----------------------------------------------------------
// Inline `display: none !important` beats any author-origin selector, so elements stay hidden even
// if a page sets `display` with !important at higher specificity than anything we inject. Elements
// that were hidden inline by the page itself keep their value: what we record is restored on unhide.
const touched = new Map(); // element -> { value, priority } | null (null = no inline display before hiding)

const matchesAny = (el, selectors) => {
  for (const s of selectors) {
    try {
      if (el.matches(s)) return true;
    } catch {
      // An invalid stored selector throws: skip it, like a broken rule in the stylesheet.
    }
  }
  return false;
};

const queryAll = selectors => {
  const found = new Set();
  for (const s of selectors) {
    let nodes;
    try {
      nodes = document.querySelectorAll(s);
    } catch {
      continue;
    }
    for (const el of nodes) found.add(el);
  }
  return found;
};

function hideInline(el) {
  if (touched.has(el)) {
    // Re-assert in case the page's JS wiped our inline display.
    if (el.style.getPropertyValue('display') !== 'none' || el.style.getPropertyPriority('display') !== 'important') {
      el.style.setProperty('display', 'none', 'important');
    }
    return;
  }
  const value = el.style.getPropertyValue('display');
  touched.set(el, value ? { value, priority: el.style.getPropertyPriority('display') } : null);
  el.style.setProperty('display', 'none', 'important');
}

function releaseInline(el) {
  const prev = touched.get(el);
  touched.delete(el);
  if (prev === null) el.style.removeProperty('display'); // page had no inline display: back to nothing
  else if (prev) el.style.setProperty('display', prev.value, prev.priority); // restore exactly what the page had
}

let inlineObserver = null;
let observedSelectors = [];

function connectInlineObserver(selectors) {
  observedSelectors = selectors;
  if (inlineObserver) return;
  inlineObserver = new MutationObserver(records => {
    const added = [];
    for (const rec of records) {
      for (const node of rec.addedNodes || []) if (node.nodeType === 1) added.push(node);
    }
    if (added.length) {
      for (const el of added) {
        if (matchesAny(el, observedSelectors)) {
          hideInline(el);
          continue;
        }
        for (const sel of observedSelectors) {
          let sub;
          try {
            sub = el.querySelectorAll(sel);
          } catch {
            continue;
          }
          for (const m of sub) hideInline(m);
        }
      }
    }
    // The page changed the style attribute of an element we hid: put our display back.
    for (const rec of records) {
      if (rec.type === 'attributes' && rec.attributeName === 'style' && touched.has(rec.target)) hideInline(rec.target);
    }
  });
  inlineObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
}

function disconnectInlineObserver() {
  inlineObserver?.disconnect();
  inlineObserver = null;
  observedSelectors = [];
}

function applyInline(selectors) {
  // Let go of elements that no longer match (or everything, when we're off or paused here).
  for (const el of [...touched.keys()]) {
    if (selectors.length && el.isConnected && matchesAny(el, selectors)) continue;
    releaseInline(el);
  }
  if (!selectors.length) {
    disconnectInlineObserver();
    return;
  }
  for (const el of queryAll(selectors)) hideInline(el);
  connectInlineObserver(selectors);
}

chrome.storage.local.get([...KEYS, ENABLED_KEY, PAUSED_KEY]).then(r => {
  for (const key of KEYS) lists[key] = r[key] || [];
  enabled = r[ENABLED_KEY] !== false;
  paused = (r[PAUSED_KEY] || []).includes(host);
  apply();
});

// "This page" hides depend on the address, and single-page apps change it without reloading.
// So while this site has such a hide, check the address once a second; otherwise no timer runs.
// ponytail: polling; the Navigation API would avoid it once Firefox supports it.
let pathTimer = 0;
function watchPath() {
  const needed = Object.values(lists).flat().some(e => e.path);
  if (needed && !pathTimer) {
    let path = location.pathname;
    pathTimer = setInterval(() => {
      if (path === location.pathname) return;
      path = location.pathname;
      apply();
    }, 1000);
  } else if (!needed && pathTimer) {
    clearInterval(pathTimer);
    pathTimer = 0;
  }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const keys = KEYS.filter(k => k in changes);
  if (!keys.length && !(ENABLED_KEY in changes) && !(PAUSED_KEY in changes)) return;
  for (const key of keys) lists[key] = changes[key].newValue || [];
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
  // The tag is escaped too: HTML allows tags like <x{}y>, which would otherwise smuggle CSS rules in.
  const tag = CSS.escape(node.localName);
  if (attr) return `${tag}[${attr}="${CSS.escape(node.getAttribute(attr))}"]`;
  return tag + [...node.classList].filter(c => !GENERATED.test(c)).map(c => '.' + CSS.escape(c)).join('');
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
  if (part !== CSS.escape(el.localName) && document.querySelectorAll(part).length > 1) return part;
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

function update(key, change) {
  saving = saving
    .then(async () => {
      const list = change((await chrome.storage.local.get(key))[key] || []);
      await (list.length ? chrome.storage.local.set({ [key]: list }) : chrome.storage.local.remove(key));
    })
    .catch(console.error); // one failed write mustn't block the ones after it
}

// Saves a hide for this site (storage.onChanged re-applies the <style>) and returns what undo needs.
function save(selector, label) {
  update(host, list => (list.some(e => selectorOf(e) === selector && !e.path) ? list : [...list, { selector, label }]));
  return { key: host, selector };
}

const hide = el => save(selectorFor(el), labelFor(el)); // label first-thing, while it still has a size
const unhide = ({ key, selector }) => update(key, list => list.filter(e => selectorOf(e) !== selector || e.path));

// Tell other frames of this tab (through background.js): a picker message to all, or something for the top frame.
const toAllFrames = msg => chrome.runtime.sendMessage({ type: 'all-frames', msg }).catch(() => {});
const toTopFrame = msg => chrome.runtime.sendMessage({ type: 'top-frame', msg }).catch(() => {});

// Builds an element: h('button', { type: 'button', disabled: true }, 'Undo', otherNode, ...).
// Our UI is built from nodes, never innerHTML: strings always go in as text (and Mozilla's add-on linter
// flags innerHTML).
function h(tag, attributes = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) el.setAttribute(name, '');
    else if (value !== false && value != null) el.setAttribute(name, value);
  }
  el.append(...children);
  return el;
}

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

// Short message at the bottom of the frame, with an optional Undo button. Replaces any previous one.
let toastEl;
function toast(text, onUndo, ms = 6000) {
  toastEl?.remove();
  const el = (toastEl = document.createElement('unsee-toast'));
  const root = el.attachShadow({ mode: 'closed' });
  const bar = h('div', { class: 'bar', role: 'status' }, h('span', {}, text));
  if (onUndo) {
    const undo = h('button', { type: 'button' }, 'Undo');
    undo.onclick = () => { onUndo(); el.remove(); };
    bar.append(undo);
  }
  root.append(h('style', {}, `${UI_CSS} .bar { bottom: 20px; left: 50%; transform: translateX(-50%); font-size: 13px; }`), bar);
  document.documentElement.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// Why Unsee won't hide anything right now, or '' if it will.
const inactiveReason = () =>
  !enabled ? 'Unsee is off. Turn it on from the toolbar icon first.'
  : paused ? 'Unsee is paused on this site. Resume it from the toolbar icon first.'
  : '';

// ---- Picker ---------------------------------------------------------------
// The picker opens in every frame at once; only the top frame shows the bar. Undo and Esc work from any
// frame: iframes report what they hid to the top frame, which keeps the one undo list for the whole tab.
// Three ways to pick:
//   mouse     hovering highlights, click hides (Shift+click: everything similar)
//   keyboard  arrow keys move the highlight, Enter hides (Shift+Enter: everything similar)
//   touch     a tap selects, tapping the same thing again hides it. On screens without hover the bar
//             is a small draggable pill (Undo, Cancel) until something is selected, then shows buttons
//             for what the keys do (Bigger, Smaller, All like this, Hide) at the screen edge away from it.
const BLOCKED = ['click', 'dblclick', 'auxclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'];
const MAX_BOXES = 200; // "hide similar" preview draws one box per match, up to this many
let ui, pickerRoot, label, live, undoButton, bar, target, trail = [];
let selectionButtons = []; // touch bar buttons that need something selected
let undoStack = []; // top frame only: { key, selector } of each hide in this picking session, in any frame
let boxes = []; // highlight boxes: one normally, one per match while Shift is held
let shift = false; // Shift held: pick every element like the one under the cursor
let similar = null; // selector for those elements, while Shift is held over something that has them
let lastPointer = 'mouse'; // 'mouse', 'touch' or 'pen': what the last press was made with
let tapAgain = false; // touch: this tap landed on the element that was already selected

// While picking, everything that can be hidden shows a pointer cursor (empty space outside <body> doesn't),
// and mobile browsers' tap flash is turned off (it would light up the whole page on every tap).
const pointerCursor = document.createElement('style');
pointerCursor.textContent =
  'body, body * { cursor: pointer !important; -webkit-tap-highlight-color: transparent !important; }';

// Black label text on light colors, white on dark ones (input is #rrggbb from <input type=color>).
function textColorFor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#000' : '#fff';
}

// fromOtherFrame: started because another frame's picker opened, so don't announce it again.
function start(fromOtherFrame = false) {
  if (ui) return;
  if (inactiveReason()) return isTop && toast(inactiveReason());
  ui = document.createElement('unsee-picker');
  const root = (pickerRoot = ui.attachShadow({ mode: 'closed' }));
  root.append(h('style', {}, `
      ${UI_CSS}
      :host { --c: ${DEFAULT_COLOR}; --t: #fff; }
      div { pointer-events: none; }
      .box { display: none; background: color-mix(in srgb, var(--c) 20%, transparent); outline: 2px solid var(--c); }
      .label { display: none; background: var(--c); color: var(--t); padding: 1px 6px; border-radius: 3px;
               max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* Only the bar's buttons (and touch grip) catch clicks and taps; its text, padding and gaps let them
         through, so the bar never stops you picking whatever is underneath it. */
      .bar { top: 12px; right: 12px; max-width: calc(100vw - 24px); flex-wrap: wrap; pointer-events: none; }
      button, .grip { pointer-events: auto; }
      .touch, .grip { display: none; }
      .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      /* Touch screens (no hover). Nothing selected: a small pill (Undo, Cancel). Something selected: all the
         buttons. Both can be dragged by the grip; placeBar() positions them. */
      @media (hover: none) {
        .keys, .label { display: none !important; }
        .bar { font-size: 13px; padding: 4px; gap: 4px; justify-content: center; }
        button { padding: 7px 10px; }
        .grip { display: inline-block; padding: 6px 4px; color: #9ca3af; font-size: 16px; touch-action: none; }
        .bar.selected .touch { display: inline-block; }
        [data-act="undo"]:disabled { display: none; }
      }
    `), h('div', { class: 'label' }));
  if (isTop) {
    const keys = text => h('span', { class: 'keys' }, text); // keyboard hints, hidden on touch screens
    const button = (act, text, className, disabled = true) =>
      h('button', { type: 'button', class: className, 'data-act': act, disabled }, ...[].concat(text));
    root.append(h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Unsee picker' },
      h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to move' }, '⠿'),
      keys('Unsee: click or Enter to hide · Shift: all similar · arrow keys: move'),
      button('parent', 'Bigger', 'secondary touch'),
      button('child', 'Smaller', 'secondary touch'),
      button('similar', 'All like this', 'secondary touch'),
      button('hide', 'Hide', 'touch'),
      button('undo', ['Undo', keys(` (${UNDO_KEY})`)], 'secondary'),
      button('stop', ['Cancel', keys(' (Esc)')], null, false),
      h('span', { class: 'sr', 'aria-live': 'polite' })));
  }
  label = root.querySelector('.label');
  if (isTop) {
    const actions = {
      parent: () => move('parent'), child: () => move('child'),
      similar: () => hideTarget(true), hide: () => hideTarget(false), undo, stop: () => stop(),
    };
    for (const button of root.querySelectorAll('button')) button.onclick = actions[button.dataset.act];
    undoButton = root.querySelector('[data-act="undo"]');
    selectionButtons = [...root.querySelectorAll('[data-act="parent"], [data-act="child"], [data-act="similar"], [data-act="hide"]')];
    live = root.querySelector('[aria-live]');
    bar = root.querySelector('.bar');
    bar.addEventListener('pointerdown', dragBar);
    visualViewport?.addEventListener('resize', placeBar);
    visualViewport?.addEventListener('scroll', placeBar);
  }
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
  placeBar();
  if (isTop && isTouchScreen()) toast('Tap something to select it', null, 3000);
  if (!fromOtherFrame) toAllFrames({ type: 'pick-all' });
}

const isTouchScreen = () => matchMedia('(hover: none)').matches;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
// Touch: where the user dragged the bar to ({ left, top }). The small pill keeps its spot; the full bar's
// spot lasts until something else is selected, then it goes back to sitting by the selection.
let pillSpot = null;
let barSpot = null;

// Touch screens: place the bar inside what's actually visible. On phones the page's layout can be bigger
// than the screen (wide pages, pinch-zoom), so positions come from the visual viewport.
//   nothing selected: the small pill (Undo, Cancel) in the bottom-right corner
//   something selected: all the buttons, centred just above the selection; below it if there's no room
//   above; inside its top edge if it's taller than the screen
// Either can be dragged by its grip if it's on top of something you want to tap.
// ponytail: position only; when pinch-zoomed in, the bar is drawn zoomed too.
function placeBar() {
  if (!bar || !isTouchScreen() || !window.visualViewport) return;
  const vv = visualViewport;
  const edge = 8;
  // Measure it at the left edge first: an auto-width fixed box shrinks to the room left of where it
  // currently sits, so measuring it in place (e.g. at the right edge) would wrap it and get its size wrong.
  Object.assign(bar.style, {
    width: 'auto', maxWidth: `${vv.width - 2 * edge}px`, left: `${vv.offsetLeft}px`, top: `${vv.offsetTop}px`, right: 'auto', bottom: 'auto',
  });
  const minLeft = vv.offsetLeft + edge;
  const maxLeft = Math.max(minLeft, vv.offsetLeft + vv.width - bar.offsetWidth - edge);
  const minTop = vv.offsetTop + edge;
  const maxTop = Math.max(minTop, vv.offsetTop + vv.height - bar.offsetHeight - edge);
  let left = maxLeft;
  let top = maxTop;
  const spot = target ? barSpot : pillSpot;
  if (spot) {
    ({ left, top } = spot);
  } else if (target?.isConnected) {
    const r = target.getBoundingClientRect();
    left = r.left + r.width / 2 - bar.offsetWidth / 2;
    top = r.top - bar.offsetHeight - edge; // above it
    if (top < minTop) top = r.bottom + edge; // no room above: below it
    if (top > maxTop) top = r.top + edge; // taller than the screen: just inside its top edge
  }
  bar.style.left = `${clamp(left, minLeft, maxLeft)}px`;
  bar.style.top = `${clamp(top, minTop, maxTop)}px`;
}

// Touch: the bar can be dragged anywhere by its grip, so it never has to cover what you want to tap.
function dragBar(e) {
  if (!isTouchScreen() || !e.target.closest('.grip')) return;
  const from = { x: e.clientX, y: e.clientY, left: bar.offsetLeft, top: bar.offsetTop };
  bar.setPointerCapture(e.pointerId);
  const move = m => {
    const spot = { left: from.left + m.clientX - from.x, top: from.top + m.clientY - from.y };
    if (target) barSpot = spot;
    else pillSpot = spot;
    placeBar();
  };
  bar.addEventListener('pointermove', move);
  const end = () => bar?.removeEventListener('pointermove', move);
  bar.addEventListener('pointerup', end, { once: true });
  bar.addEventListener('pointercancel', end, { once: true });
}

// fromOtherFrame: stopped because another frame's picker closed, so don't announce it again.
function stop(fromOtherFrame = false) {
  if (!ui) return;
  for (const type of BLOCKED) removeEventListener(type, block, true);
  removeEventListener('mousemove', onMove, true);
  removeEventListener('keydown', onKey, true);
  removeEventListener('keyup', onKeyUp, true);
  removeEventListener('scroll', draw, true);
  visualViewport?.removeEventListener('resize', placeBar);
  visualViewport?.removeEventListener('scroll', placeBar);
  ui.remove();
  pointerCursor.remove();
  ui = pickerRoot = label = live = undoButton = bar = target = similar = null;
  selectionButtons = [];
  boxes = [];
  trail = [];
  undoStack = [];
  shift = tapAgain = false;
  if (!fromOtherFrame) toAllFrames({ type: 'stop-all' });
}

// Records a hide for Undo: kept in the top frame, whichever frame the hide happened in.
function remember(hidden) {
  if (!isTop) return toTopFrame({ type: 'hidden', ...hidden });
  undoStack.push(hidden);
  if (undoButton) undoButton.disabled = false;
}

// Brings back the last thing hidden in this picking session (top frame; iframes ask it to).
function undo() {
  if (!isTop) return toTopFrame({ type: 'undo' });
  const last = undoStack.pop();
  if (last) {
    unhide(last);
    announce('Brought back the last hidden item');
  }
  if (undoButton) undoButton.disabled = undoStack.length === 0;
}

// Tells screen readers what happened (the bar's live region; top frame only).
function announce(text) {
  if (live) live.textContent = text;
}

// Hides the selected element, or everything like it. Used by click, tap, Enter and the touch buttons.
function hideTarget(all) {
  if (!target) return;
  const allSelector = all && similarSelectorFor(target);
  if (allSelector) {
    const count = document.querySelectorAll(allSelector).length;
    remember(save(allSelector, `All ${count} like ${labelFor(target)}`));
    announce(`Hid ${count} similar items`);
  } else {
    remember(hide(target));
    announce(`Hid ${labelFor(target)}`);
  }
  target = similar = null;
  trail = [];
  draw();
}

const isPickable = el =>
  el && el !== ui && el !== document.documentElement && el.localName !== 'iframe' && el.localName !== 'unsee-toast';
const isVisible = el => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

function select(el) {
  toastEl?.remove(); // the "Tap something to select it" hint has done its job
  barSpot = null; // the full bar goes back next to the new selection
  target = isPickable(el) ? el : null;
  trail = [];
  draw();
}

// Where keyboard picking starts: the focused element if there is one, else whatever is mid-screen.
function startingElement() {
  const focused = document.activeElement;
  if (focused && focused !== document.body && isPickable(focused) && isVisible(focused)) return focused;
  return document.elementFromPoint(innerWidth / 2, innerHeight / 3) || document.body;
}

// Arrow keys and the Bigger/Smaller buttons: move the selection around the page's structure.
//   parent: the box around it      child: back down the way we came, else its first visible child
//   prev/next: the previous/next visible element beside it
function move(direction) {
  let next = null;
  if (!target) {
    next = startingElement();
  } else if (direction === 'parent') {
    if (target.parentElement && target.parentElement !== document.documentElement) {
      trail.push(target);
      next = target.parentElement;
    }
  } else if (direction === 'child') {
    next = trail.pop() || [...target.children].find(c => isPickable(c) && isVisible(c));
  } else {
    let sibling = target;
    do sibling = direction === 'next' ? sibling.nextElementSibling : sibling.previousElementSibling;
    while (sibling && !(isPickable(sibling) && isVisible(sibling)));
    if (sibling) trail = [];
    next = sibling;
  }
  if (!isPickable(next)) return;
  target = next;
  barSpot = null; // touch: the bar follows the new selection
  draw();
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  announce(labelFor(target));
}

function onMove(e) {
  if (!e.isTrusted) return; // ignore events faked by page scripts; only the real mouse picks
  const el = e.target;
  // Over our own bar: keep the selection. The bar's buttons act on it, and on touch screens tapping a
  // button also sends a mousemove here, which would otherwise clear the selection mid-tap and collapse
  // the bar under the finger, so the tap never reached the button.
  if (el === ui) return;
  // Over an iframe: its content is picked by that frame's own picker.
  if (el.localName === 'iframe') {
    target = null;
    return draw();
  }
  if (el === document.documentElement || (el === target && e.shiftKey === shift)) return;
  if (el !== target) trail = [];
  target = el;
  shift = e.shiftKey;
  draw();
}

const ARROWS = { ArrowUp: 'parent', ArrowDown: 'child', ArrowLeft: 'prev', ArrowRight: 'next' };

function onKey(e) {
  if (!e.isTrusted) return;
  if (e.key === 'Shift') {
    shift = true;
    return draw();
  }
  // Keys pressed on our own bar's buttons (reached with Tab) work as normal.
  if (e.target === ui && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab')) return;
  if (e.key === 'Escape') stop();
  else if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey) undo();
  else if (e.key === 'Enter' && target) hideTarget(e.shiftKey);
  else if (ARROWS[e.key]) move(ARROWS[e.key]);
  else return;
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
  if (e.type === 'pointerdown') {
    lastPointer = e.pointerType;
    // Touch and pen have no hover, so a tap selects; tapping the selected element again hides it.
    if (lastPointer !== 'mouse') {
      tapAgain = e.target === target;
      if (!tapAgain) select(e.target);
    }
  } else if (e.type === 'click' && e.button === 0 && target) {
    if (lastPointer !== 'mouse' && !tapAgain) return; // that tap only selected it
    hideTarget(e.shiftKey); // Shift: worked out now, in case Shift went down without a mousemove
  }
}

function draw() {
  if (!ui) return;
  for (const button of selectionButtons) button.disabled = !target;
  bar?.classList.toggle('selected', Boolean(target));
  placeBar();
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
    ? `Hide all ${matches.length} like this`
    : shift
      ? 'Nothing similar here. Hides just this one'
      : `${target.localName}${target.id ? '#' + target.id : ''}${classes}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  Object.assign(label.style, {
    display: 'block', top: Math.max(0, r.top - 22) + 'px', left: Math.max(0, r.left) + 'px',
  });
}

// ---- Right-click "Hide this element" ---------------------------------------
// The menu click arrives in background.js without the element, so remember what was right-clicked.
// background.js sends 'hide-clicked' to the frame the right-click happened in.
let rightClicked = null;
addEventListener('contextmenu', e => { if (e.isTrusted) rightClicked = e.target; }, true);

function hideRightClicked() {
  if (inactiveReason()) return toast(inactiveReason());
  const el = rightClicked;
  if (!el?.isConnected || el === document.documentElement || el === document.body) {
    return toast('Right-click directly on the thing you want to hide.');
  }
  const hidden = hide(el);
  toast('Hidden.', () => unhide(hidden));
}

// ---- The site's real domain, for "Whole domain" hides -----------------------
// "example.com" for news.example.com, but "bbc.co.uk" for www.bbc.co.uk and "you.github.io" for
// blog.you.github.io: subdomains of co.uk or github.io belong to different owners.
// The browser already knows this from its built-in Public Suffix List: it refuses cookies set on a
// public suffix. So try a test cookie on each parent domain, shortest first; the first one the browser
// accepts is the site's domain. The cookie is removed straight away.
// If cookies are blocked here, nothing is accepted and the answer is the host itself (safe: this site only).
const PROBE = 'unsee_domain_probe';

function registrableDomain() {
  const parts = host.split('.');
  try {
    for (let i = parts.length - 2; i >= 0; i--) {
      const domain = parts.slice(i).join('.');
      document.cookie = `${PROBE}=1; domain=${domain}; path=/; max-age=60; SameSite=Lax`;
      if (document.cookie.split('; ').includes(`${PROBE}=1`)) {
        document.cookie = `${PROBE}=; domain=${domain}; path=/; max-age=0; SameSite=Lax`;
        return domain;
      }
    }
  } catch {} // sandboxed documents can't use cookies at all
  return host;
}

function matchesSomething(selector) {
  try {
    return isSafeSelector(selector) && document.querySelector(selector) !== null;
  } catch {
    return false; // not a valid selector (e.g. saved by a browser with different CSS support)
  }
}

// ---- Messages from the popup, background and other frames -----------------
chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg === 'registrable-domain') return isTop && respond(registrableDomain());
  // Popup: which of these selectors match nothing on this page right now (hidden elements still count).
  if (msg?.type === 'missing') return isTop && respond(msg.selectors.filter(s => !matchesSomething(s)));
  if (msg === 'pick') start();
  else if (msg === 'cancel') stop();
  else if (msg === 'toggle-pick') ui ? stop() : start(); // keyboard shortcut
  else if (msg === 'hide-clicked') hideRightClicked();
  else if (msg?.type === 'pick-all') start(true);
  else if (msg?.type === 'stop-all') stop(true);
  else if (msg?.type === 'hidden' && isTop) remember({ key: msg.key, selector: msg.selector });
  else if (msg?.type === 'undo' && isTop) undo();
  else if (msg !== 'status' || !isTop) return;
  respond(Boolean(ui)); // true while the picker is open
});
