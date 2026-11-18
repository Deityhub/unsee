# One-time setup outside the code

Everything here happens in a browser or store dashboard; nothing in the repo does it for you.
Work through it in order. Steps marked **(once)** never need repeating.

---

## 1. Decide two things before the first store submission

- [ ] **Firefox add-on ID.** It's `unsee@deityhub` in `scripts/package.sh`. It can't be changed after the
      first Firefox submission. Change it now if you'd prefer something else.
- [ ] **Contact email for the privacy policy.** Replace `TODO_CONTACT_EMAIL` in `PRIVACY.md`.

## 2. GitHub repository settings (once)

In **github.com/Deityhub/unsee → Settings**:

- [ ] **Rulesets / Branches:** protect `main` and `dev`. Require a pull request before merging, and
      require the `build` status check (from CI) to pass.
- [ ] **General → Pull Requests:** keep **Allow merge commits** on. When merging `dev` into `main`, use
      **Create a merge commit** so every feature's commit message counts toward the version bump.
      If you squash instead, make the squash title a Conventional Commit (`feat: ...`).
- [ ] Optional: **General → Default branch → `dev`**, so new PRs target `dev` automatically.
      Releases still run only from `main`.

Nothing to change under Actions permissions: the release workflow asks for the access it needs.

## 3. Public pages for the privacy policy and support link (once)

Every store requires a **public** privacy policy URL, and this repository is private. Pick one:

- **Public gist (simplest).** After filling in the contact email:
  ```bash
  gh gist create PRIVACY.md --public --desc "Unsee privacy policy"
  ```
  Use the printed URL as the privacy policy URL. Update it with `gh gist edit <id> PRIVACY.md` when the policy changes.
- **Make the repository public.** Then link straight to `PRIVACY.md` on GitHub.

For the **support URL** that stores ask for, use the gist URL, `https://www.buymeacoffee.com/deityhub`,
or a support email address.

## 4. First release from the pipeline

The store APIs can only update listings that already exist, so the first version goes in by hand:

- [ ] Merge `dev` into `main` **before adding any store secrets**. The pipeline creates release
      **v0.1.0** with `unsee-chrome.zip` and `unsee-firefox.zip` attached, and skips every store.
- [ ] Download both zips from the release page (`github.com/Deityhub/unsee/releases`) and use them
      for the first submissions in steps 5–7.
- [ ] Add the secrets from steps 5–7 only after each store's first submission. From then on every merge to
      `main` publishes automatically.

Add a secret by running this in the repo folder (it prompts for the value, so it never lands in your shell history):
```bash
gh secret set SECRET_NAME
```
or use **Settings → Secrets and variables → Actions → New repository secret**.

To set them all at once: copy `.env.example` to `.env` (git-ignored), fill in the values, then run
`gh secret set -f .env`. Leave a store's lines empty until its first submission is done.

---

## 5. Chrome Web Store

**Account (once)**
- [ ] Register at https://chrome.google.com/webstore/devconsole (US$5 one-time; 2-step verification on your Google account is required).

**First submission**
- [ ] **New item** → upload `unsee-chrome.zip`.
- [ ] **Store listing:** text from `store/LISTING.md`, screenshots `store/images/screenshot-1..3.png`,
      small promo tile `store/images/promo-small-440x280.png`. The store icon comes from the package.
- [ ] **Privacy:** fill the single purpose, permission justifications, "no remote code", data usage and
      privacy policy URL from `store/LISTING.md`.
- [ ] Submit for review. Because of the "all websites" permission, expect a few days, sometimes longer.

**API access for the pipeline**
- [ ] `CHROME_EXTENSION_ID`: the 32-letter ID shown on the item in the dashboard.
- [ ] `CHROME_PUBLISHER_ID`: dashboard → **Account** → Publisher ID.
- [ ] `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`: follow
      https://github.com/fregante/chrome-webstore-upload-keys (Google Cloud project → enable the
      Chrome Web Store API → OAuth consent screen → OAuth client → refresh token).
      On the consent screen, set the publishing status to **In production**. A refresh token for an app
      left in **Testing** expires after 7 days and the Chrome job will start failing.

## 6. Firefox Add-ons (addons.mozilla.org)

**Account (once)**
- [ ] Sign in at https://addons.mozilla.org/developers/ with a Mozilla account and accept the developer agreement. Free.

**First submission**
- [ ] **Submit a New Add-on** → **On this site** → upload `unsee-firefox.zip`.
- [ ] When asked about source code: **No**. The package has no minified or generated code.
- [ ] Listing: summary, description, category, license and reviewer notes from `store/LISTING.md`;
      screenshots from `store/images/`; privacy policy URL.

**API access for the pipeline**
- [ ] https://addons.mozilla.org/developers/addon/api/key/ → **Generate new credentials**.
  - [ ] `AMO_API_KEY`: the **JWT issuer**
  - [ ] `AMO_API_SECRET`: the **JWT secret**

## 7. Microsoft Edge Add-ons

**Account (once)**
- [ ] Register for the Microsoft Edge program in Partner Center:
      https://partner.microsoft.com/dashboard/microsoftedge/ (free).

**First submission**
- [ ] **Create new extension** → upload `unsee-chrome.zip` (the same zip as Chrome).
- [ ] Listing: text from `store/LISTING.md`, logo `store/images/logo-300.png`, small promo tile,
      screenshots, privacy policy URL, certification notes.

**API access for the pipeline**
- [ ] `EDGE_PRODUCT_ID`: the extension's **Product ID** on its overview page in Partner Center.
- [ ] Partner Center → Microsoft Edge → **Publish API** → enable the new API experience → **Create API credentials**:
  - [ ] `EDGE_CLIENT_ID`: Client ID
  - [ ] `EDGE_API_KEY`: API key
- [ ] Put a reminder in your calendar: **Edge API keys expire after 72 days.** Create a new one and
      update `EDGE_API_KEY` before then, or the Edge job will fail.

## 8. Safari / Mac App Store (by hand for now)

- [ ] Join the Apple Developer Program: https://developer.apple.com/programs/ (US$99/year).
- [ ] Generate the Xcode project (run from the repo folder):
  ```bash
  xcrun safari-web-extension-converter . --app-name Unsee --bundle-identifier com.deityhub.unsee
  ```
- [ ] In Xcode, set your Team on both targets, then **Product → Archive → Distribute App → App Store Connect**.
- [ ] In App Store Connect, create the app record and fill it in from the Mac App Store section of
      `store/LISTING.md`. Use `store/images/screenshot-*.png` for screenshots.

Automating Safari needs a macOS runner, signing certificates and an App Store Connect API key in
GitHub secrets. It can be added to the pipeline later.

---

## When something fails in the release workflow

- **A store job failed** (for example, the previous version is still in review): fix the cause, then use
  **Re-run failed jobs** on the workflow run. The tag, GitHub release and other stores are not repeated.
- **Credentials expired** (Chrome refresh token, Edge API key): update the secret and re-run the failed job.
- **Nothing released:** the commit on `main` already had a tag. Merge new changes to release again.
