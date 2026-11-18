# Store listing copy

Copy and paste this into each store the first time you submit. Images are in [`images/`](images/)
(regenerate with `store/render.sh`).

**Privacy policy URL (all stores):** https://gist.github.com/Deityhub/72c1e7396f795ba8f37ff7525866ec74
It's a public copy of [`../PRIVACY.md`](../PRIVACY.md), updated automatically when `PRIVACY.md` changes on `main`.

---

## Shared text

**Name:** Unsee

**Short description** (Chrome summary ≤132 chars, also used by Edge):

> Hide any element on any web page with a click. Banners, popups and sidebars stay gone until you bring them back.

**Full description:**

```
Unsee lets you hide the parts of a web page you don't want to see, and keeps them hidden every time you come back.

Cookie banners that never go away, "subscribe" popups, autoplay video boxes, sticky headers, sponsored sidebars, distracting comment sections: point at it, click, and it's gone.

HOW IT WORKS
• Click the Unsee icon and choose "Pick an element to hide".
• Move your mouse over the page. Unsee highlights the element under the cursor and shows its size.
• Use the ↑ and ↓ arrow keys to grow the selection to the surrounding container, or shrink it back.
• Click to hide it. Hide as many things as you like, then press Esc or Cancel.
• No mouse needed: arrow keys move the highlight and Enter hides. Screen readers hear what's selected.
• On phones and tablets: tap to select, tap again to hide, with Bigger / Smaller buttons on screen.
• Faster: press Alt+Shift+U to start picking, or right-click anything and choose "Hide this element".
• Works inside embedded frames too, like video players and comment widgets.
• Hold Shift to hide every element like the one under your cursor at once, like all the "Sponsored" cards in a feed. Unsee shows you each match and how many before you click.

STAYS HIDDEN
Choose where each hide applies: this site, the whole domain (every subdomain, like www. and m.), or just this one page.
Hidden elements are remembered and hidden before the page even appears, including content that loads later as you scroll. Unsee prefers the stable markers sites put on their elements, so hides keep working when a site updates its styling.

EASY TO UNDO
• Hid the wrong thing? Click Undo (or press Ctrl+Z / ⌘Z) straight away.
• The popup lists everything hidden on the current site by name, like “Sneaker mega sale…”. Click "Show" to bring one back. Items that no longer match anything on the page are marked, so you can tidy up after a site redesign.
• Need everything back on one site for a while? Pause Unsee just there. A small "II" badge shows it's paused.
• Switch Unsee off to see every page as it really is. Switch it back on and everything is hidden again. An OFF badge on the icon reminds you it's off.
• The settings page lists every site you've changed, so you can clean up in one place.

PRIVATE BY DESIGN
Unsee has no account, no analytics and no servers. Everything you hide is stored only in your browser and never leaves your device.

MAKE IT YOURS
Choose the highlight color used while picking. Export everything to a backup file and import it in another browser.
```

**Search terms / keywords** (Edge allows up to 7, Safari is a 100-char comma list):

> hide elements, element hider, remove popups, cookie banner, distraction free, declutter, page cleaner

**Category:**

| Store | Category |
|---|---|
| Chrome Web Store | Functionality & UI |
| Edge Add-ons | Productivity |
| Firefox Add-ons | Appearance |
| Mac App Store | Utilities |

**Language:** English

---

## Chrome Web Store: Privacy practices tab

**Single purpose description:**

> Unsee lets the user hide elements they choose on web pages, and keeps those elements hidden on later visits to the same site.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Saves the list of elements the user chose to hide (per website), the on/off setting and the highlight color, so they persist between visits. Stored locally with chrome.storage.local; nothing is synced or sent anywhere. |
| `scripting` | Inserts the user's saved "hide" CSS rules into a tab as soon as it starts loading, so hidden elements don't flash on screen before the content script runs. Only the user's own rules for that site are inserted; no scripts are injected. |
| `contextMenus` | Adds one item, "Hide this element", to the right-click menu, so the user can hide the element they right-clicked without opening the picker. |
| Host permission `<all_urls>` | The user can hide elements on any website they visit, and those elements must be hidden again automatically as soon as the page loads. That requires the content script to run on every page. The script only reads the user's own saved list for the current site and adds a CSS rule to hide those elements; it does not read, collect or transmit page content. |

**Remote code:** No, I am not using remote code. (All JavaScript is included in the package.)

**Data usage:** tick none of the data types. Unsee does not collect or transmit any user data.

Certify all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://gist.github.com/Deityhub/72c1e7396f795ba8f37ff7525866ec74

---

## Firefox Add-ons (AMO)

**Summary** (≤250 chars):

> Hide any element on any web page with a click: cookie banners, popups, sidebars, sticky headers. Unsee remembers what you hid on each site and hides it again every visit. Everything stays in your browser.

**Description:** use the full description above.

**Data collection:** the package already declares "no data collected" (`data_collection_permissions: none`).

**License:** pick one in the form (for example "All Rights Reserved" while the code is private, or MIT if you open-source it).

**Notes to reviewer:**

> No build step and no minified code: the submitted files are the source. To test: open any page, click the Unsee toolbar icon, "Pick an element to hide", hover and click an element. It is hidden and stays hidden after reload. Turn the switch off in the popup to show it again.

**Support site / email:** `contact@deityhub.com` (or https://www.buymeacoffee.com/deityhub as the support site)

---

## Microsoft Edge Add-ons

Same text as Chrome. Extra fields:

- **Store logo (300×300):** `images/logo-300.png`
- **Small promotional tile (440×280):** `images/promo-small-440x280.png`
- **Screenshots (1280×800):** `images/screenshot-*.png`
- **Privacy policy:** required because of the `<all_urls>` permission; use https://gist.github.com/Deityhub/72c1e7396f795ba8f37ff7525866ec74
- **Notes for certification:** same as the Firefox reviewer notes above.

---

## Mac App Store (Safari)

| Field | Text |
|---|---|
| Subtitle (≤30) | Hide anything on any page |
| Promotional text (≤170) | Point, click, gone. Hide cookie banners, popups and sidebars on any site, and Unsee keeps them hidden every time you come back. |
| Keywords (≤100) | hide,element,popup,cookie,banner,declutter,distraction,clean,reader,blocker |
| Description | the full description above, plus a first line: "After installing, turn on Unsee in Safari > Settings > Extensions." |
| App privacy | Data Not Collected |
| Screenshots | `images/screenshot-*.png` (1280×800 is an accepted Mac size) |

---

## Images in this folder

| File | Size | Used by |
|---|---|---|
| `images/screenshot-1.png` | 1280×800 | All stores: picking an element |
| `images/screenshot-2.png` | 1280×800 | All stores: hidden elements and the popup |
| `images/screenshot-3.png` | 1280×800 | All stores: settings page |
| `images/promo-small-440x280.png` | 440×280 | Chrome small promo tile (required), Edge |
| `images/logo-300.png` | 300×300 | Edge store logo |
| `../icons/icon-128.png` | 128×128 | Chrome / Firefox store icon (taken from the package) |
