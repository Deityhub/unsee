# Store submission checklist

Tick each box (`- [x]`) as you go. Text to paste is in [`LISTING.md`](LISTING.md); images are in
[`images/`](images/) and [`../icons/`](../icons/).

## 0. Before you start

- [ ] Download `unsee-chrome.zip` and `unsee-firefox.zip` from the
      [v1.0.1 release](https://github.com/Deityhub/unsee/releases/tag/v1.0.1)
      (submit these exact files, so every store starts on 1.0.1)
- [ ] Keep the privacy policy URL handy: https://gist.github.com/Deityhub/72c1e7396f795ba8f37ff7525866ec74
- [ ] Support contact: `contact@deityhub.com`

---

## 1. Firefox Add-ons (free)

### Account
- [ ] Sign in at https://addons.mozilla.org/developers/ with a Mozilla account
- [ ] Accept the developer agreement

### Submit 1.0.1
- [ ] **Submit a New Add-on** → **On this site**
- [ ] Upload **`unsee-firefox.zip`** (v1.0.1) and wait for validation: expect 0 errors, 0 warnings
- [ ] "Did you use a build tool or minify code?" → **No**
- [ ] Name: **Unsee**
- [ ] URL slug: **`unsee`**
- [ ] Summary: from LISTING.md → *Firefox Add-ons (AMO) → Summary*
- [ ] Description: LISTING.md → *Full description*
- [ ] Category: **Appearance**
- [ ] Support email: `contact@deityhub.com`
- [ ] License: your choice (e.g. *All Rights Reserved*)
- [ ] Privacy policy: the gist URL
- [ ] Notes to reviewer: LISTING.md → *Notes to reviewer*
- [ ] Submit

### Listing images (Edit Product Page → Images → Edit)
- [ ] Add-on icon: **`icons/icon-128.png`** (replaces the green puzzle piece)
- [ ] Screenshots: `store/images/screenshot-1.png`, `screenshot-2.png`, `screenshot-3.png`
- [ ] Save

### Connect the release pipeline
- [ ] https://addons.mozilla.org/developers/addon/api/key/ → **Generate new credentials**
- [ ] `gh secret set AMO_API_KEY --repo Deityhub/unsee` → paste the **JWT issuer**
- [ ] `gh secret set AMO_API_SECRET --repo Deityhub/unsee` → paste the **JWT secret**

> The add-on ID `unsee@deityhub` is fixed from this first upload on.

---

## 2. Chrome Web Store (US$5 one-time)

### Account
- [ ] Turn on 2-step verification for your Google account
- [ ] Register at https://chrome.google.com/webstore/devconsole and pay the US$5 fee
- [ ] Set and verify your publisher name and contact email

### Submit 1.0.1
- [ ] **New item** → upload **`unsee-chrome.zip`** (v1.0.1)

**Store listing tab**
- [ ] Description: LISTING.md → *Full description*
- [ ] Category: **Functionality & UI**
- [ ] Language: **English**
- [ ] Store icon: **`icons/icon-128.png`**
- [ ] Screenshots: `store/images/screenshot-1.png`, `screenshot-2.png`, `screenshot-3.png`
- [ ] Small promo tile: `store/images/promo-small-440x280.png`
- [ ] Support URL: the gist URL (or `contact@deityhub.com`)

**Privacy tab** (all from LISTING.md → *Chrome Web Store: Privacy practices tab*)
- [ ] Single purpose description
- [ ] Justification: `storage`
- [ ] Justification: `scripting`
- [ ] Justification: `contextMenus`
- [ ] Justification: host permission `<all_urls>`
- [ ] Remote code: **No**
- [ ] Data usage: tick **no** data types
- [ ] Certify all three data-use statements
- [ ] Privacy policy URL: the gist URL

**Distribution tab**
- [ ] Visibility: **Public**, all regions
- [ ] **Submit for review** (expect a few days or more, because of the "all websites" permission)

### Connect the release pipeline
- [ ] Copy the 32-letter **extension ID** from the item page
- [ ] Copy the **publisher ID** from the dashboard → **Account**
- [ ] Create OAuth credentials and a refresh token: https://github.com/fregante/chrome-webstore-upload-keys
- [ ] On the OAuth consent screen, set publishing status to **In production** (a token for an app in *Testing* expires after 7 days)
- [ ] `gh secret set CHROME_EXTENSION_ID --repo Deityhub/unsee`
- [ ] `gh secret set CHROME_PUBLISHER_ID --repo Deityhub/unsee`
- [ ] `gh secret set CHROME_CLIENT_ID --repo Deityhub/unsee`
- [ ] `gh secret set CHROME_CLIENT_SECRET --repo Deityhub/unsee`
- [ ] `gh secret set CHROME_REFRESH_TOKEN --repo Deityhub/unsee`

---

## 3. Microsoft Edge Add-ons (free)

### Account
- [ ] Register for the Microsoft Edge program at https://partner.microsoft.com/dashboard/microsoftedge/ (as an individual)

### Submit 1.0.1
- [ ] **Create new extension** → upload **`unsee-chrome.zip`** (v1.0.1; Edge uses the Chrome zip)

**Availability**
- [ ] Visibility: **Public**, all markets

**Properties**
- [ ] Category: **Productivity**
- [ ] Privacy policy URL: the gist URL (required because of the all-websites permission)
- [ ] Website / support contact: the gist URL or `contact@deityhub.com`

**Store listing (English)**
- [ ] Description: LISTING.md → *Full description*
- [ ] Search terms (up to 7): LISTING.md → *Search terms*
- [ ] Extension logo: `store/images/logo-300.png`
- [ ] Small promotional tile: `store/images/promo-small-440x280.png`
- [ ] Screenshots: `store/images/screenshot-1.png`, `screenshot-2.png`, `screenshot-3.png`

**Submit**
- [ ] Notes for certification: LISTING.md → *Notes to reviewer*
- [ ] **Publish** (review takes up to 7 business days)

### Connect the release pipeline
- [ ] Copy the **Product ID** from the extension's overview page
- [ ] Partner Center → Microsoft Edge → **Publish API** → enable the new experience → **Create API credentials**
- [ ] `gh secret set EDGE_PRODUCT_ID --repo Deityhub/unsee`
- [ ] `gh secret set EDGE_CLIENT_ID --repo Deityhub/unsee`
- [ ] `gh secret set EDGE_API_KEY --repo Deityhub/unsee`
- [ ] Calendar reminder: **renew the Edge API key every 72 days** and update `EDGE_API_KEY`

---

## 4. When all three are done

- [ ] All three stores have **approved 1.0.1** (don't merge the next `dev` → `main` before this: stores usually
      reject an automated upload while the previous version is still in review)
- [ ] All 10 store secrets are set: `gh secret list --repo Deityhub/unsee`
- [ ] From now on, merging `dev` → `main` publishes the next version to all three stores automatically.
      If one store's job fails, fix it and use **Re-run failed jobs** on that workflow run.

## Later (optional)

- [ ] Safari: Apple Developer Program, Xcode converter, App Store Connect (SETUP.md section 8)
- [ ] Test on real devices: Safari on iPhone/iPad, Firefox on Android
- [ ] Branch protection for `main` and `dev` (needs GitHub Pro or a public repo; SETUP.md section 2)
