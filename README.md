# Blog CMS — GitHub Pages + Google backend

A lightweight CMS that hosts a **static blog** + **lead/feedback forms** on GitHub Pages,
using Google as the only backend:

- **Author posts as Google Docs** in a Drive folder. A GitHub Action pulls them and
  generates static HTML on each build.
- **Lead & feedback forms** post to a **Google Apps Script** web app → a Google Sheet.
- **Password-gated admin dashboard** reads submissions back and shows a posts overview.

```
Google Drive folder ─┐
  ├─ "Blog Index" Sheet (post metadata = source of truth)
  └─ N Google Docs (post bodies)  ──[GitHub Action: Node build]──►  GitHub Pages
                                                                       ▲
   Visitor forms ──POST──►  Apps Script web app ──►  Google Sheet ─────┘ (admin reads via token)
```

---

## 1. Google Cloud + Drive setup (one-time)

### a. Service account (for the build)
1. In the [Google Cloud Console](https://console.cloud.google.com/), create/pick a project.
2. **APIs & Services → Library** → enable: **Google Drive API**, **Google Docs API**, **Google Sheets API**.
3. **IAM & Admin → Service Accounts → Create** (e.g. `blog-builder`). No project roles needed.
4. On the service account → **Keys → Add key → JSON**. Download it — this is the only secret.
5. Note the service-account email, e.g. `blog-builder@PROJECT.iam.gserviceaccount.com`.

### b. Drive content
6. Create a Drive folder **`Blog Posts`**. Note its **folder ID** (`…/folders/<ID>`).
7. Create a Google Sheet **`Blog Index`**. Note its **spreadsheet ID** (`…/d/<ID>/edit`).
   Add a header row with exactly these columns (see [§4](#4-authoring-posts)):
   `doc_id | title | slug | status | publish_date | tags | excerpt | cover_image | author`
8. **Share the folder AND the Index Sheet** with the service-account email as **Viewer**.
   (Docs you drop in the folder inherit the share.)

### c. Forms backend (Apps Script)
9. Create a second Google Sheet (or reuse one) with three tabs: **Leads**, **Feedback**, **Posts**.
   Headers:
   - `Leads`:    `timestamp | name | email | company | message | source | userAgent | pageUrl`
   - `Feedback`: `timestamp | rating | category | comments | email | userAgent | pageUrl`
   - `Posts`:    `slug | title | publishedDate | status | docUrl | postUrl`
10. Follow [`apps-script/README.md`](apps-script/README.md) to paste `Code.gs`, set the config
    constants, and deploy as a web app. Copy the `/exec` URL.

---

## 2. GitHub configuration

In the repo: **Settings → Secrets and variables → Actions**, add:

| Secret | Value |
|---|---|
| `GOOGLE_SA_KEY` | the full contents of the service-account JSON key |
| `DRIVE_FOLDER_ID` | the `Blog Posts` folder ID |
| `SHEET_ID` | the `Blog Index` spreadsheet ID |

Then **Settings → Pages → Source = GitHub Actions**.

Finally, edit [`assets/config.js`](assets/config.js): set `SCRIPT_URL` to the `/exec` URL and
`READ_TOKEN` to the same long random string you put in `Code.gs`.

---

## 3. Build & deploy

- **Automatic:** every push to `main`, plus a **daily cron** (publishes newly-flipped or
  scheduled posts without a push), plus a manual **Run workflow** button (`workflow_dispatch`).
- **Local test:**
  ```bash
  npm install
  GOOGLE_SA_KEY="$(cat sa-key.json)" DRIVE_FOLDER_ID=... SHEET_ID=... npm run build
  npx serve dist   # or: python3 -m http.server -d dist 8000
  ```

Output lands in `dist/` (`index.html`, `blog/index.html`, `blog/<slug>/index.html`, `assets/`, `admin/`).

---

## 4. Authoring posts

1. Write the post as a **Google Doc inside the `Blog Posts` folder**.
2. Add a row to the **`Blog Index` Sheet**:

| column | required | meaning |
|---|---|---|
| `doc_id` | ✅ | the Doc's file ID or full URL |
| `title` | ✅ | post title |
| `slug` | | URL slug; auto-generated from title if blank |
| `status` | ✅ | `published` to publish; anything else = draft (hidden) |
| `publish_date` | ✅ | `YYYY-MM-DD`; a future date stays hidden until then (scheduling) |
| `tags` | | comma-separated |
| `excerpt` | | short summary; first paragraph used if blank |
| `cover_image` | | Drive file ID of a cover image |
| `author` | | display name |

Flip `status` to `published` (and wait for the next push / daily build, or hit **Run workflow**).

### Pictures & video
- **Pictures:** just insert them into the Doc — the build downloads and self-hosts them.
- **Standalone media in the folder:** put `[[media: filename.ext]]` on its own line in the Doc.
  - An **image** file is downloaded and self-hosted.
  - A **video** file is embedded as a Google Drive player (the file streams from Drive — not
    downloaded — so big videos are fine).
- **⚠️ Videos must be shared "Anyone with the link – Viewer"** (or set the whole folder to
  anyone-with-link). The build only needs Viewer access to find the file; the embedded player
  loads in the *visitor's* browser, which needs public link access. Unshared/missing references
  render a small inline notice instead of breaking the build.

---

## 5. Admin dashboard

`/admin/login.html` → sign in → `/admin/dashboard.html`.

- Default login: **admin / changeme123** — change it (see below).
- Shows lead/feedback KPIs + charts + tables, and a posts overview linking back to the Docs.

**Change the admin password:**
```bash
printf '%s' 'admin:YOUR_NEW_PASSWORD' | sha256sum
```
Paste the hash into [`admin/users.json`](admin/users.json).

---

## 6. Security — read this

This is a **soft gate, not real authentication**, by design:
- `admin/users.json` and its hashes are publicly downloadable; `auth.js` runs in the browser and
  can be bypassed via DevTools; `dashboard.html` is a plain fetchable file.
- The `READ_TOKEN` in `config.js` is **not secret** — it ships to every browser. It keeps the
  Sheet from being world-readable and blocks drive-by `/exec` access, but does **not** hide lead
  PII from anyone who view-sources the admin page. **Treat collected leads as semi-public.**
- For real protection: put `/admin` behind **Cloudflare Access**, or move the backend to a real
  service (Supabase / Firebase / a small server) with sessions and the data never exposed to the client.

---

## 7. Secret rotation

To rotate `GOOGLE_SA_KEY` with zero downtime: create a **second** JSON key in Cloud Console →
update the GitHub Secret → run a build to confirm → delete the old key.
# github-blogs
