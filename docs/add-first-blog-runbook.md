# Runbook — Publishing your first blog post

How to go from a blank page to a live post. Authoring is two things: a **Google Doc**
(the body) and **one row** in the **Blog Index** sheet (the metadata). The build joins them.

> Prereq: the Google setup is done — see [`google-setup-runbook.md`](google-setup-runbook.md).
> The `Blog Posts` folder and `Blog Index` sheet must already be shared with the service account.

---

## How it works (30-second model)

```
Google Doc (body)  +  Blog Index row (metadata)  ──[GitHub Action build]──►  /blog/<slug>/
```

- The **Doc** holds only the article body. **Do not put the title at the top** — the page
  renders the title from the sheet, so a repeated title would show up twice.
- The **sheet row** controls everything else: title, slug, publish date, tags, status.
- A post goes live only when **`status` = `published`** *and* **`publish_date` is today or earlier**.

---

## Steps

### 1. Write the Doc
- [ ] **1.1** Create a Google Doc **inside the `Blog Posts` folder** (so it inherits the share).
- [ ] **1.2** Write the body. Start with a normal paragraph or a section heading — **not** the title.
- [ ] **1.3** Use Google Docs styles; here's what the build keeps:

  | In the Doc | Renders as |
  |---|---|
  | Heading 1 | section heading (`h2`) |
  | Heading 2 / 3 | sub-headings (`h3` / `h4`) |
  | **Bold**, *italic*, underline | same |
  | Link | `<a>` link |
  | Bulleted / numbered list | `<ul>` / `<ol>` |
  | Table | `<table>` |
  | Text in a **monospace font** (Consolas/Courier/Roboto Mono) | inline `code` |
  | Horizontal line (Insert → Horizontal line) | `<hr>` |

  > There's no Markdown — `#`, `**bold**`, and backticks come through as literal characters.
  > Use the Doc's formatting menu instead. For inline code, select the text and set its font to a monospace face.

### 2. Add pictures / video (optional)
- [ ] **2.1** **Inline images:** just paste/insert them into the Doc — the build downloads and self-hosts them.
- [ ] **2.2** **A file already in the `Blog Posts` folder:** put `[[media: filename.ext]]` on its **own line**.
  - An image file → downloaded and self-hosted.
  - A video file → embedded as a Drive player. **The video must be shared "Anyone with the link – Viewer"**, because it streams in the visitor's browser. (The build only needs Viewer access to *find* it.)
  - A missing/unshared/wrong-named file renders a small inline warning — it never breaks the build.

### 3. Add the Blog Index row
- [ ] **3.1** Open the **Blog Index** sheet. Add one row under the header
  `doc_id | title | slug | status | publish_date | tags | excerpt | cover_image | author`:

  | Column | Required | What to put |
  |---|---|---|
  | `doc_id` | ✅ | the Doc's file ID **or** its full URL |
  | `title` | ✅ | the post title (this is what appears as the page heading) |
  | `slug` | | URL slug; **leave blank to auto-generate** from the title |
  | `status` | ✅ | `published` to publish; anything else = draft (hidden) |
  | `publish_date` | ✅ | `YYYY-MM-DD`; a **future** date keeps it hidden until then (scheduling) |
  | `tags` | | comma-separated, e.g. `product, guide` |
  | `excerpt` | | short summary for cards/SEO; if blank, the first ~160 chars of the body are used |
  | `cover_image` | | Drive **file ID** of a cover image (optional) |
  | `author` | | display name, e.g. `Jane Doe` |

- [ ] **3.2** Get the `doc_id`: open the Doc → the URL is `…/document/d/<THIS_IS_THE_ID>/edit`.
  You can paste either the ID or the whole URL — the build extracts it.

### 4. Publish
- [ ] **4.1** Set `status` to `published` and `publish_date` to today (or a past date).
- [ ] **4.2** Trigger a build (any one):
  - push any commit to `main`, **or**
  - GitHub → **Actions → Build & Deploy → Run workflow**, **or**
  - just wait for the **daily 06:00 UTC cron** (it picks up newly-flipped/scheduled posts with no push).
- [ ] **4.3** When the Action finishes (~1–2 min), the post is at `https://<your-pages-domain>/blog/<slug>/`.

---

## Verify locally before publishing (optional)

```bash
GOOGLE_SA_KEY="$(cat /path/to/sa-key.json)" \
DRIVE_FOLDER_ID=<Blog Posts folder ID> \
SHEET_ID=<Blog Index sheet ID> \
npm run build && npx serve dist
```
Open the printed URL → `/blog/` to see the post card, then click through.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Post doesn't appear | `status` isn't exactly `published`, or `publish_date` is in the future, or the row's `doc_id` is wrong. |
| Build fails: "missing required column" | The Blog Index header row must contain `doc_id, title, status, publish_date` (any order, lowercase). |
| Title shows twice | You repeated the title as a heading at the top of the Doc — remove it; the sheet `title` is the heading. |
| Image broken / "Media not found" | The file isn't in the `Blog Posts` folder, the name in `[[media: …]]` doesn't match, or (video) it isn't shared "Anyone with the link". |
| Formatting lost | You typed Markdown. Use the Doc's Heading/Bold/List styles instead. |

---

## Try it now — sample post

A ready-to-use first post is in [`sample-post-app-branding.txt`](sample-post-app-branding.txt).

1. Create a Doc named **"Launch a blog and lead-capture site for $0"** in the `Blog Posts` folder.
2. Paste the body from the `.txt` (everything **below** the `--- DOC BODY ---` line).
3. Apply Heading styles to the lines marked `## ` (Heading 1) — plain paste lands as Normal text.
4. Add the Blog Index row using the **suggested values** listed at the top of the `.txt`.
5. Set `status = published`, `publish_date` = today, and run the build.
