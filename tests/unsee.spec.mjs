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
  // A fresh browser profile with Unsee installed, for every test.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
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
