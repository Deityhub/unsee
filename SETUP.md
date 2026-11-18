# One-time setup outside the code

Everything here happens in a browser or store dashboard; nothing in the repo does it for you.
Work through it in order. Steps marked **(once)** never need repeating.

---

## 1. Decide two things before the first store submission

- [x] **Firefox add-on ID.** It's `unsee@deityhub` in `scripts/package.sh`. It can't be changed after the
      first Firefox submission. Change it now if you'd prefer something else.
- [x] **Contact email for the privacy policy.** Done: `contact@deityhub.com`.

## 2. GitHub repository settings (once)

In **github.com/Deityhub/unsee → Settings**:

- [x] **Branch ruleset for `main` and `dev`**, defined in [`.github/ruleset.json`](.github/ruleset.json):
  - changes only through a pull request (no approvals required, so you can merge your own PRs)
  - the CI `build` check must pass before merging
  - the branches can't be deleted or force-pushed

  **Blocked for now:** GitHub only enforces rulesets on a private repository with GitHub Pro (or Team).
  On the Free plan the API answers "Upgrade to GitHub Pro or make this repository public". Once you
  upgrade, or make the repository public, apply it with:
  ```bash
  gh api -X POST repos/Deityhub/unsee/rulesets --input .github/ruleset.json
  ```
  Until then, nothing stops a direct push to `main`, and a push to `main` triggers a release. Only change
  `main` through the `dev` → `main` PR.
- [x] **General → Pull Requests:** **Allow merge commits** is on (checked 18 November 2026). When merging `dev` into `main`, use
      **Create a merge commit** so every feature's commit message counts toward the version bump.
      If you squash instead, make the squash title a Conventional Commit (`feat: ...`).
- [x] Optional: **General → Default branch → `dev`**, so new PRs target `dev` automatically.
      Releases still run only from `main`.

Nothing to change under Actions permissions: the release workflow asks for the access it needs.

## 3. Public privacy policy and support link

The privacy policy is published as a public gist, because stores need a public URL and this repo is private:
**https://gist.github.com/Deityhub/72c1e7396f795ba8f37ff7525866ec74**

- [x] Gist created from `PRIVACY.md`.
- [x] **Automatic updates (once).** The `Privacy policy gist` workflow copies `PRIVACY.md` to the gist
      whenever it changes on `main`. GitHub's built-in token can't edit gists, so it needs its own:
  1. Create a **classic** token with only the `gist` scope (fine-grained tokens can't edit gists):
     https://github.com/settings/tokens/new?scopes=gist&description=Unsee%20privacy%20gist
     Leave every other box unticked. Pick an expiry and set a calendar reminder to renew it.
  2. Save it as the `GIST_TOKEN` repository secret (`gh secret set GIST_TOKEN`).
  3. Optional: run the workflow once from **Actions → Privacy policy gist → Run workflow** to check it works.

For the **support URL** or email that stores ask for, use `contact@deityhub.com`, or
`https://www.buymeacoffee.com/deityhub` as the support site.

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
