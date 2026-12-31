// End-to-end tests: the real extension (dist/chrome, built by scripts/package.sh) in Chromium,
// against local test pages. Run with `npm test` (builds first) or `npx playwright test`.
// Unsee's picker bar and toast live in a closed shadow root (so pages can't touch them), which also
// hides their buttons from Playwright; undo is driven with Ctrl+Z, which runs the same code.
import { test as base, expect, chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION = path.resolve(here, '../dist/chrome');

// Serves tests/fixtures on every interface, so http://localhost:PORT and http://127.0.0.1:PORT are two sites.
let server, port;
base.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const file = path.join(here, 'fixtures', path.basename(new URL(req.url, 'http://x').pathname));
    const body = await readFile(file).catch(() => null); // e.g. favicon.ico: not a fixture
    if (body) res.writeHead(200, { 'content-type': 'text/html' }).end(body);
    else res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, resolve));
  port = server.address().port;
});
base.afterAll(() => server?.close());

const test = base.extend({
  // Extra browser options for a group of tests, e.g. a touch-screen phone.
  browserOptions: [{}, { option: true }],
  // A fresh browser profile with Unsee installed, for every test.
  context: async ({ browserOptions }, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
      ...browserOptions,
    });
    await use(context);
    await context.close();
  },
  // Unsee's background service worker: used to read storage and message tabs like the popup does.
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
  },
  page: async ({ context, worker }, use) => {
    await worker.evaluate(() => chrome.storage.local.clear());
    const page = await context.newPage();
    await page.goto(`http://localhost:${port}/feed.html`);
    await use(page);
  },
});

const storage = worker => worker.evaluate(() => chrome.storage.local.get(null));
const setStorage = (worker, items) => worker.evaluate(i => chrome.storage.local.set(i), items);

// Sends a message to the page's content script, the way the popup and background script do.
const sendToPage = (worker, page, msg) =>
  worker.evaluate(async ({ url, msg }) => {
    const tab = (await chrome.tabs.query({})).find(t => t.url === url);
    return chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 });
  }, { url: page.url(), msg });

const pick = async (worker, page) => {
  await sendToPage(worker, page, 'pick');
  await expect(page.locator('unsee-picker')).toBeAttached();
};

test('opens the welcome page on first install', async ({ context }) => {
  await expect.poll(() => context.pages().some(p => p.url().endsWith('/welcome.html'))).toBe(true);
});

// A page rule with !important at higher specificity than anything a plain selector can produce:
// Unsee must win anyway (USER-origin stylesheet, plus the inline guard).
test('a page !important rule at higher specificity cannot keep an element visible', async ({ worker, page }) => {
  await page.goto(`http://localhost:${port}/override.html`);
  await setStorage(worker, { localhost: [{ selector: '#override-target', label: 'override' }] });
  await expect(page.locator('#override-target')).toBeHidden();

  // Hiding survives reload (the pre-paint path), even though the page rule is still there.
  await page.reload();
  await expect(page.locator('#override-target')).toBeHidden();

  // And the off switch shows it again.
  await setStorage(worker, { 'unsee:enabled': false });
  await expect(page.locator('#override-target')).toBeVisible();
  await setStorage(worker, { 'unsee:enabled': true });
  await expect(page.locator('#override-target')).toBeHidden();
});

test('unhide restores the element\'s own inline display', async ({ worker, page }) => {
  await page.goto(`http://localhost:${port}/override.html`);
  await setStorage(worker, { localhost: [{ selector: '#override-target', label: 'override' }] });
  await expect(page.locator('#override-target')).toBeHidden();

  await setStorage(worker, { localhost: [] });
  await expect(page.locator('#override-target')).toBeVisible();
  // Exactly what the page had inline (same value, no !important). The computed value is
  // "block" because the page's own !important rule beats a plain inline "flex": its call.
  const inline = await page.locator('#override-target').evaluate(el => [el.style.display, el.style.getPropertyPriority('display')]);
  expect(inline).toEqual(['flex', '']);
});

test('unhide keeps an element the page itself hid inline', async ({ worker, page }) => {
  await page.goto(`http://localhost:${port}/override.html`);
  await setStorage(worker, { localhost: [{ selector: '#page-hidden', label: 'page-hidden' }] });
  await expect(page.locator('#page-hidden')).toBeHidden();

  await setStorage(worker, { localhost: [] });
  await expect(page.locator('#page-hidden')).toBeHidden(); // the page's own inline display:none stays
});

test('elements added later by the page are hidden too', async ({ worker, page }) => {
  await page.goto(`http://localhost:${port}/override.html`);
  await setStorage(worker, { localhost: [{ selector: '.authorimportant', label: 'all of them' }] });
  await expect(page.locator('#override-target')).toBeHidden();

  await page.evaluate(() => {
    const el = document.createElement('div');
    el.id = 'injected-later';
    el.className = 'authorimportant';
    document.body.appendChild(el);
  });
  await expect(page.locator('#injected-later')).toBeHidden();
});

test('a page resetting our inline display gets it re-applied', async ({ worker, page }) => {
  await page.goto(`http://localhost:${port}/override.html`);
  await setStorage(worker, { localhost: [{ selector: '#override-target', label: 'override' }] });
  await expect(page.locator('#override-target')).toBeHidden();

  await page.evaluate(() => document.getElementById('override-target').style.setProperty('display', 'block', 'important'));
  await expect(page.locator('#override-target')).toBeHidden();
});

test('picks an element, saves a readable label, and keeps it hidden after reload', async ({ worker, page }) => {
  await pick(worker, page);
  await page.click('#banner');
  await expect(page.locator('#banner')).toBeHidden();

  const saved = (await storage(worker)).localhost;
  expect(saved).toEqual([{ selector: '#banner', label: expect.stringContaining('Subscribe banner') }]);

  await page.reload();
  await expect(page.locator('#banner')).toBeHidden();
});

test('undo brings back hides one at a time, newest first', async ({ worker, page }) => {
  await pick(worker, page);
  await page.click('#banner');
  await page.click('[data-testid="newsletter"]');
  await expect(page.locator('#banner')).toBeHidden();
  await expect(page.locator('[data-testid="newsletter"]')).toBeHidden();

  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-testid="newsletter"]')).toBeVisible();
  await expect(page.locator('#banner')).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#banner')).toBeVisible();
  expect((await storage(worker)).localhost).toBeUndefined();
});

test('Escape closes the picker without hiding anything', async ({ worker, page }) => {
  await pick(worker, page);
  await page.keyboard.press('Escape');
  await expect(page.locator('unsee-picker')).not.toBeAttached();
  expect((await storage(worker)).localhost).toBeUndefined();
});

test('prefers stable attributes and skips generated class names', async ({ worker, page }) => {
  await pick(worker, page);
  await page.click('[data-testid="newsletter"]');
  await page.click('.promoted >> nth=0');
  const selectors = (await storage(worker)).localhost.map(e => e.selector);
  expect(selectors[0]).toBe('div[data-testid="newsletter"]');
  expect(selectors[1]).not.toMatch(/sc-|css-/);
});

test('Shift+click hides every similar element', async ({ worker, page }) => {
  await pick(worker, page);
  await page.click('.promoted >> nth=0', { modifiers: ['Shift'] });
  await expect(page.locator('.promoted')).toHaveCount(2);
  for (const el of await page.locator('.promoted').all()) await expect(el).toBeHidden();
  for (const el of await page.locator('.post:not(.promoted)').all()) await expect(el).toBeVisible();
  expect((await storage(worker)).localhost[0].label).toMatch(/^All 2 like/);
});

test('switching off, or pausing the site, shows everything again', async ({ worker, page }) => {
  await setStorage(worker, { localhost: [{ selector: '#banner', label: 'banner' }] });
  await expect(page.locator('#banner')).toBeHidden();

  await setStorage(worker, { 'unsee:enabled': false });
  await expect(page.locator('#banner')).toBeVisible();
  await setStorage(worker, { 'unsee:enabled': true });
  await expect(page.locator('#banner')).toBeHidden();

  await setStorage(worker, { 'unsee:paused': ['localhost'] });
  await expect(page.locator('#banner')).toBeVisible();
  await sendToPage(worker, page, 'pick');
  await expect(page.locator('unsee-picker')).not.toBeAttached(); // can't pick on a paused site
});

test('whole-domain and this-page hides apply only where they should', async ({ worker, page }) => {
  await setStorage(worker, {
    '*.localhost': [{ selector: '#banner', label: 'domain-wide' }],
    localhost: [
      { selector: '[data-testid="newsletter"]', label: 'this page', path: '/feed.html' },
      { selector: '.feed', label: 'another page', path: '/somewhere-else.html' },
    ],
  });
  await expect(page.locator('#banner')).toBeHidden();
  await expect(page.locator('[data-testid="newsletter"]')).toBeHidden();
  await expect(page.locator('.feed')).toBeVisible();
});

test('picks inside a cross-site iframe, saved under the frame\'s site', async ({ worker, page }) => {
  const frame = page.frameLocator('#embed');
  await expect(frame.locator('.overlay')).toBeVisible();
  await pick(worker, page);
  await expect(frame.locator('unsee-picker')).toBeAttached(); // opened in the iframe too

  await frame.locator('.overlay').click();
  await expect(frame.locator('.overlay')).toBeHidden();
  expect((await storage(worker))['127.0.0.1']).toEqual([
    { selector: 'div.overlay', label: expect.stringContaining('Related videos overlay') },
  ]);

  // The top frame's Undo list covers hides made inside the iframe.
  await page.keyboard.press('Control+z');
  await expect(frame.locator('.overlay')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('unsee-picker')).not.toBeAttached();
  await expect(frame.locator('unsee-picker')).not.toBeAttached();
});

test('right-click "Hide this element" hides it and shows a toast', async ({ worker, page }) => {
  await page.click('#banner', { button: 'right' });
  await page.keyboard.press('Escape'); // close the browser's own menu
  await sendToPage(worker, page, 'hide-clicked'); // what the menu item sends
  await expect(page.locator('#banner')).toBeHidden();
  await expect(page.locator('unsee-toast')).toBeAttached();
  expect((await storage(worker)).localhost).toEqual([{ selector: '#banner', label: expect.stringContaining('Subscribe') }]);
});

test('reports saved items that match nothing on the page', async ({ worker, page }) => {
  const missing = await sendToPage(worker, page, { type: 'missing', selectors: ['#banner', '#gone', 'x{}y'] });
  expect(missing).toEqual(['#gone', 'x{}y']);
});

test('a crafted tag name cannot add CSS rules', async ({ worker, page }) => {
  await page.evaluate(() => {
    // The HTML parser allows tag names like <x{}body{background:red}>.
    document.body.insertAdjacentHTML('beforeend', '<x{}body{background:red}>Crafted</x{}body{background:red}>');
  });
  await pick(worker, page);
  await page.getByText('Crafted').click();
  await expect(page.getByText('Crafted')).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');

  // An unescaped selector saved some other way is refused.
  await setStorage(worker, { localhost: [{ selector: 'x{}body{background:red}', label: 'raw' }] });
  await page.reload();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});

test('backup import merges valid hides and skips unsafe ones', async ({ context, worker }) => {
  await setStorage(worker, { 'news.example.com': [{ selector: '#kept', label: 'already here' }] });
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);

  const backup = {
    app: 'unsee', format: 1, exportedAt: '2026-11-18T00:00:00Z',
    data: {
      'news.example.com': [{ selector: '#kept', label: 'already here' }, { selector: '#new', label: 'new one' }],
      '*.example.com': ['div.legacy-string'],
      'evil.example.com': [{ selector: 'p{} body{background:red}', label: 'unsafe' }],
      'unsee:paused': ['paused.example.com'],
      'unsee:color': '#2563eb',
      'unsee:enabled': false,
    },
  };
  await settings.locator('#import-file').setInputFiles({
    name: 'unsee-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(settings.locator('#backup-msg')).toHaveText('Imported 2 new hidden items. 1 invalid item was skipped.');

  const s = await storage(worker);
  expect(s['news.example.com'].map(e => e.selector)).toEqual(['#kept', '#new']);
  expect(s['*.example.com']).toEqual([{ selector: 'div.legacy-string', label: 'div.legacy-string' }]);
  expect(s['evil.example.com']).toBeUndefined();
  expect(s['unsee:paused']).toEqual(['paused.example.com']);
  expect(s['unsee:color']).toBe('#2563eb');
  expect(s['unsee:enabled']).toBeUndefined(); // the on/off switch is never imported

  await settings.locator('#import-file').setInputFiles({
    name: 'not-a-backup.json', mimeType: 'application/json', buffer: Buffer.from('{"hello": 1}'),
  });
  await expect(settings.locator('#backup-msg')).toHaveText("That file isn't an Unsee backup.");
});

test('backup export round-trips through import', async ({ context, worker }) => {
  await setStorage(worker, { 'a.example.com': [{ selector: '#one', label: 'one', path: '/x' }], 'unsee:paused': ['a.example.com'] });
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  const [download] = await Promise.all([settings.waitForEvent('download'), settings.click('#export')]);
  expect(download.suggestedFilename()).toMatch(/^unsee-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(file).toMatchObject({ app: 'unsee', format: 1, data: { 'a.example.com': [{ selector: '#one', path: '/x' }] } });

  await worker.evaluate(() => chrome.storage.local.clear());
  await settings.locator('#import-file').setInputFiles(await download.path());
  await expect(settings.locator('#backup-msg')).toHaveText('Imported 1 new hidden item.');
  expect((await storage(worker))['a.example.com']).toEqual([{ selector: '#one', label: 'one', path: '/x' }]);
});

test('keyboard only: arrow keys move the highlight, Enter hides', async ({ worker, page }) => {
  await page.focus('#promo-link');
  await pick(worker, page);
  await page.keyboard.press('ArrowDown'); // starts at the focused link
  await page.keyboard.press('ArrowUp'); // the box around it
  await page.keyboard.press('Enter');
  await expect(page.locator('.promo-box').first()).toBeHidden();
  await expect(page.locator('.promo-box').nth(1)).toBeVisible();
  expect((await storage(worker)).localhost).toEqual([
    { selector: expect.stringContaining('promo-box'), label: expect.stringContaining('Promo link one') },
  ]);
  expect(page.url()).not.toContain('#promo'); // Enter didn't follow the link

  await page.keyboard.press('Control+z');
  await expect(page.locator('.promo-box').first()).toBeVisible();
});

test('keyboard only: ← → move between neighbours, Shift+Enter hides all similar', async ({ worker, page }) => {
  await page.focus('#promo-link');
  await pick(worker, page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp'); // first promo box
  await page.keyboard.press('ArrowRight'); // second promo box
  await page.keyboard.press('Enter');
  await expect(page.locator('.promo-box').nth(1)).toBeHidden();
  await expect(page.locator('.promo-box').first()).toBeVisible();

  await page.keyboard.press('Control+z');
  // After a hide nothing is selected, so the next arrow starts again from the focused link.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp'); // first promo box
  await page.keyboard.press('ArrowRight'); // second (visible again after undo)
  await page.keyboard.press('ArrowLeft'); // and back to the first
  await page.keyboard.press('Shift+Enter');
  for (const box of await page.locator('.promo-box').all()) await expect(box).toBeHidden();
  expect((await storage(worker)).localhost[0].label).toMatch(/^All 2 like/);
});

test.describe('in a narrow desktop window', () => {
  // The picker bar spans most of the top here, like it does with wider fonts (e.g. on Linux).
  test.use({ browserOptions: { viewport: { width: 760, height: 600 } } });

  test('the picker bar never blocks clicking what is underneath it', async ({ worker, page }) => {
    await pick(worker, page);
    await page.click('#banner'); // under the bar's text: the click goes through to the page
    await expect(page.locator('#banner')).toBeHidden();
  });
});

test.describe('on a touch screen', () => {
  test.use({ browserOptions: { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } } });

  // Where Unsee's touch bar is on screen: the box around every point that belongs to it. Only its buttons
  // and grip catch touches (the rest lets taps through), so this is the area that can block a tap.
  const barBox = page => page.evaluate(() => {
    let box = null;
    for (let y = 0; y < innerHeight; y += 3) {
      for (let x = 0; x < innerWidth; x += 3) {
        if (document.elementFromPoint(x, y)?.localName !== 'unsee-picker') continue;
        box = box
          ? { left: Math.min(box.left, x), right: Math.max(box.right, x), top: Math.min(box.top, y), bottom: Math.max(box.bottom, y) }
          : { left: x, right: x, top: y, bottom: y };
      }
    }
    return box;
  });
  const rect = (page, selector) => page.locator(selector).evaluate(el => el.getBoundingClientRect().toJSON());

  // The touch bar's grip and buttons in reading order, as tap points: [grip, Bigger, Smaller, All like this,
  // Hide, Cancel] with nothing hidden yet (Undo shows up before Cancel once there's something to undo).
  // On narrow screens the bar wraps onto two rows. Gaps between buttons let taps through to the page, so
  // each button is a separate run of points along its row.
  const barButtons = async page => {
    const box = await barBox(page);
    return page.evaluate(({ top, bottom, left, right }) => {
      const isBar = (x, y) => document.elementFromPoint(x, y)?.localName === 'unsee-picker';
      // The rows: bands of y where some point belongs to the bar.
      const rows = [];
      for (let y = top - 3; y <= bottom + 3; y++) {
        let hit = false;
        for (let x = left; x <= right && !hit; x += 2) hit = isBar(x, y);
        const row = rows.at(-1);
        if (hit && row && row.end === y - 1) row.end = y;
        else if (hit) rows.push({ start: y, end: y });
      }
      const buttons = [];
      for (const { start, end } of rows) {
        const y = (start + end) / 2;
        let from = null;
        for (let x = left - 3; x <= right + 3; x++) {
          if (isBar(x, y) && from === null) from = x;
          if (!isBar(x, y) && from !== null) {
            buttons.push({ x: (from + x - 1) / 2, y });
            from = null;
          }
        }
      }
      return buttons;
    }, box);
  };
  const tapBarButton = async (page, index) => {
    const buttons = await barButtons(page);
    expect(buttons.length).toBeGreaterThan(index);
    await page.touchscreen.tap(buttons[index].x, buttons[index].y);
  };
  const [BIGGER, SMALLER, ALL_LIKE_THIS, HIDE, CANCEL] = [1, 2, 3, 4, 5];

  test('touch bar: Bigger selects the box around it, Hide hides it', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('#promo-link');
    expect(await barButtons(page)).toHaveLength(6); // grip, Bigger, Smaller, All like this, Hide, Cancel
    await tapBarButton(page, BIGGER);
    await tapBarButton(page, HIDE);
    await expect(page.locator('#promo-link')).toBeHidden();
    expect((await storage(worker)).localhost).toEqual([
      { selector: expect.stringContaining('promo-box'), label: expect.stringContaining('Promo link one') },
    ]);
  });

  test('touch bar: Smaller goes back down again', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('#promo-link');
    await tapBarButton(page, BIGGER);
    await tapBarButton(page, SMALLER);
    await tapBarButton(page, HIDE);
    await expect(page.locator('#promo-link')).toBeHidden();
    expect((await storage(worker)).localhost.map(e => e.selector)).toEqual(['#promo-link']);
  });

  test('touch bar: All like this hides every similar element', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('.promoted >> nth=0');
    await tapBarButton(page, ALL_LIKE_THIS);
    for (const el of await page.locator('.promoted').all()) await expect(el).toBeHidden();
    for (const el of await page.locator('.post:not(.promoted)').all()) await expect(el).toBeVisible();
  });

  test('touch bar: Cancel closes the picker without hiding anything', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('#banner');
    await tapBarButton(page, CANCEL);
    await expect(page.locator('unsee-picker')).not.toBeAttached();
    await expect(page.locator('#banner')).toBeVisible();
    expect((await storage(worker)).localhost).toBeUndefined();
  });

  test('a tap selects, tapping the same thing again hides it', async ({ worker, page }) => {
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    await pick(worker, page);

    await page.tap('#banner');
    await expect(page.locator('#banner')).toBeVisible(); // first tap only selects
    await page.tap('#sticky-ad');
    await expect(page.locator('#sticky-ad')).toBeVisible(); // a different element: selects that instead
    await expect(page.locator('#banner')).toBeVisible();

    await page.tap('#sticky-ad'); // same element again: hide
    await expect(page.locator('#sticky-ad')).toBeHidden();
    expect((await storage(worker)).localhost).toEqual([
      { selector: '#sticky-ad', label: expect.stringContaining('Sticky ad') },
    ]);
    await expect(page.locator('#banner')).toBeVisible();
  });

  test('the bar sits just above the selection, never on it', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('#sticky-ad');
    const ad = await rect(page, '#sticky-ad');
    const bar = await barBox(page);
    expect(bar.bottom).toBeLessThan(ad.top); // above it
    expect(ad.top - bar.bottom).toBeLessThan(30); // and right by it, not at the far edge of the screen
    await page.tap('#sticky-ad'); // so it can still be tapped (Playwright won't tap a covered element)
    await expect(page.locator('#sticky-ad')).toBeHidden();

    await page.tap('#banner'); // at the very top: no room above, so the bar goes below it
    const banner = await rect(page, '#banner');
    expect((await barBox(page)).top).toBeGreaterThan(banner.bottom);
    await page.tap('#banner');
    await expect(page.locator('#banner')).toBeHidden();
  });

  test('the bar can be dragged out of the way, and follows the next selection', async ({ worker, page }) => {
    await pick(worker, page);
    await page.tap('[data-testid="newsletter"]');
    const before = await barBox(page);
    const grip = { x: before.left + 6, y: (before.top + before.bottom) / 2 }; // the grip is the bar's left end

    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x, grip.y + 300, { steps: 8 });
    await page.mouse.up();
    expect((await barBox(page)).top).toBeGreaterThan(before.top + 250); // it moved with the drag

    await page.tap('#sticky-ad'); // a new selection: the bar goes back next to it (just above)
    const ad = await rect(page, '#sticky-ad');
    const after = await barBox(page);
    expect(after.bottom).toBeLessThan(ad.top);
    expect(ad.top - after.bottom).toBeLessThan(30);
  });
});
