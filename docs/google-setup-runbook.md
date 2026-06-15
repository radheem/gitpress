# Runbook — Google account setup for the blog CMS

A step-by-step, do-this-in-order checklist for wiring a fresh Google account to this
project. Everything runs off **one Google account**, but it touches two surfaces:

- **Google Cloud** — a *service account* the GitHub Action uses to **read** your Docs/Sheet at build time.
- **Google Drive + Apps Script** — your Docs folder, the content index Sheet, and a web app that catches form submissions.

> Two different Sheets exist in this project — don't conflate them:
> - **Blog Index** = content source of truth (shared with the service account, read by the build).
> - **Forms Sheet** = lead/feedback storage (owned by Apps Script, runs as *you*, never shared with the service account).

Work top to bottom. Record every ID/secret in [§0 Fill-in sheet](#0-fill-in-sheet) as you go.

---

## 0. Fill-in sheet

Copy this block and fill it in as you complete each step. Treat the SA key JSON and
`READ_TOKEN` as secrets (the README explains why `READ_TOKEN` is only a soft gate).

```
Google account email:        ________________________________
Cloud project ID:            ________________________________
Service account email:       ____________@____________.iam.gserviceaccount.com
SA JSON key file:            saved at ______________ (KEEP PRIVATE)

Blog Posts folder ID:        ________________________________   (Drive folder)
Blog Index sheet ID:         ________________________________   (content metadata)
Forms sheet ID:              ________________________________   (leads/feedback)

Apps Script /exec URL:       https://script.google.com/macros/s/__________/exec
READ_TOKEN:                  ________________________________   (long random string)
```

Generate a `READ_TOKEN` now so you can reuse it consistently:

```bash
openssl rand -hex 32
```

---

## 1. Google Cloud — service account for the build

The build only ever **reads** Drive/Docs/Sheets. The service account is the identity it uses.

- [ ] **1.1** Sign in to the [Google Cloud Console](https://console.cloud.google.com/) with your account.
- [ ] **1.2** Create or pick a project. Record the **project ID** in §0.
- [ ] **1.3** **APIs & Services → Library** → enable all three:
  - **Google Drive API**
  - **Google Docs API**
  - **Google Sheets API**
  - *(Skipping any of these makes the build 403 at read time.)*
- [ ] **1.4** **IAM & Admin → Service Accounts → Create service account** (e.g. `blog-builder`).
  No project roles are needed — leave the roles step blank. Record the **service-account email** in §0.
- [ ] **1.5** Open the service account → **Keys → Add key → Create new key → JSON**. Download it.
  This file is your **only build secret** — store it somewhere private (not in the repo).
  Note its path in §0.

---

## 2. Google Drive — content folder + index Sheet

- [ ] **2.1** Create a Drive folder named **`Blog Posts`**. Open it; the URL is `…/folders/<ID>` — record the **folder ID** in §0.
- [ ] **2.2** Create a Google Sheet named **`Blog Index`**. The URL is `…/d/<ID>/edit` — record the **sheet ID** in §0.
- [ ] **2.3** In `Blog Index`, add a header row with **exactly** these columns:
  ```
  doc_id | title | slug | status | publish_date | tags | excerpt | cover_image | author
  ```
- [ ] **2.4** **Share both** the `Blog Posts` folder **and** the `Blog Index` sheet with the
  **service-account email** (from §1.4) as **Viewer**.
  Docs you later drop into the folder inherit this share.

> The build can only see what's shared with the service account. If a post or image
> doesn't show up, the share is the first thing to check.

---

## 3. Apps Script — forms backend (separate Sheet)

This handles visitor lead/feedback submissions and serves the admin dashboard reads.
It runs **as you**, so this Sheet is **not** shared with the service account.

- [ ] **3.1** Create a **second** Google Sheet (the "forms" Sheet). Record its **ID** in §0.
- [ ] **3.2** Add three tabs with these **exact** names and header rows:

  | Tab | Header row |
  |---|---|
  | `Leads` | `timestamp \| name \| email \| company \| message \| source \| userAgent \| pageUrl` |
  | `Feedback` | `timestamp \| rating \| category \| comments \| email \| userAgent \| pageUrl` |
  | `Posts` | `slug \| title \| publishedDate \| status \| docUrl \| postUrl` |

- [ ] **3.3** In that Sheet: **Extensions → Apps Script**. Paste the full contents of
  [`apps-script/Code.gs`](../apps-script/Code.gs).
- [ ] **3.4** Set the three constants at the top of `Code.gs`:
  - `SHEET_ID` → the **forms** Sheet ID from §3.1 (⚠️ not the Blog Index ID).
  - `OWNER_EMAIL` → where new-lead emails go (your account email).
  - `READ_TOKEN` → the random string from §0.
- [ ] **3.5** **Deploy → New deployment → type: Web app**:
  - Execute as: **Me**
  - Who has access: **Anyone**
- [ ] **3.6** Approve the authorization prompt (it asks for SpreadsheetApp + MailApp access).
- [ ] **3.7** Copy the **`/exec` URL** and record it in §0.

> Re-deploying after edits: **Deploy → Manage deployments → edit (pencil) → Version: New version.**
> The `/exec` URL stays the same across new versions of the same deployment.

---

## 4. Wire it into the repo

- [ ] **4.1** Edit [`assets/config.js`](../assets/config.js):
  - `SCRIPT_URL` → the `/exec` URL from §3.7.
  - `READ_TOKEN` → the **same** string you put in `Code.gs` (§3.4).
- [ ] **4.2** In the GitHub repo → **Settings → Secrets and variables → Actions**, add:

  | Secret | Value |
  |---|---|
  | `GOOGLE_SA_KEY` | the **full contents** of the JSON key file from §1.5 |
  | `DRIVE_FOLDER_ID` | the `Blog Posts` folder ID (§2.1) |
  | `SHEET_ID` | the `Blog Index` sheet ID (§2.2) |

- [ ] **4.3** **Settings → Pages → Source = GitHub Actions.**

---

## 5. Verify

- [ ] **5.1** Build locally to confirm API enablement + sharing are correct **before** pushing:
  ```bash
  npm install
  GOOGLE_SA_KEY="$(cat /path/to/sa-key.json)" \
  DRIVE_FOLDER_ID=<Blog Posts folder ID> \
  SHEET_ID=<Blog Index sheet ID> \
  npm run build
  npx serve dist     # or: python3 -m http.server -d dist 8000
  ```
  Output lands in `dist/`. A missing API or unshared file shows up as a 403 here.

- [ ] **5.2** Test the forms backend end-to-end (replace `EXEC` and `TOKEN`):
  ```bash
  EXEC="https://script.google.com/macros/s/XXXX/exec"
  TOKEN="your-read-token"

  # Lead — should append a row to Leads + email the owner
  curl -L -X POST "$EXEC" -H "Content-Type: text/plain" \
    -d '{"formType":"lead","name":"Test","email":"t@example.com","company":"Acme","message":"hi"}'

  # Admin read — needs the token
  curl -L "$EXEC?type=lead&token=$TOKEN"
  curl -L "$EXEC?type=lead"     # → {"ok":false,"error":"unauthorized"}
  ```

- [ ] **5.3** Push to `main` (or hit **Run workflow**) and confirm the Action deploys to Pages.

---

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Build error: `GOOGLE_SA_KEY env var is missing` | Secret/env var not set (§4.2 / §5.1). |
| Build error: `GOOGLE_SA_KEY is not valid JSON` | Pasted a truncated key — paste the entire JSON file contents. |
| Build 403 reading the Sheet/folder | API not enabled (§1.3) **or** not shared with the service account (§2.4). |
| Posts don't appear | `status` isn't `published`, or `publish_date` is in the future (scheduling), or the Doc isn't in the shared folder. |
| Form `/exec` returns `unauthorized` on read | Missing/incorrect `token` query param; must match `READ_TOKEN`. |
| Admin dashboard shows nothing | `SCRIPT_URL` / `READ_TOKEN` in `assets/config.js` don't match the deployment. |

## Secret rotation (`GOOGLE_SA_KEY`)

Zero-downtime: create a **second** JSON key in Cloud Console → update the GitHub Secret →
run a build to confirm → delete the old key.
