// build.mjs — orchestrator: Google Docs (+ index Sheet) → static site in dist/.
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import sanitizeHtml from 'sanitize-html';

import { makeClients, getAccessToken, getFileBytes, withRetry, extractId } from './google.mjs';
import { resolveSlugs } from './slug.mjs';
import { readManifest, writeManifest } from './cache.mjs';
import { fetchImage, saveImageBuffer, imagesPresent } from './images.mjs';
import { resolveMedia } from './media.mjs';
import { docToHtml } from './docToHtml.mjs';
import { loadTemplate, fill, renderCard, escHtml, escAttr } from './render.mjs';

const DIST = 'dist';
const REQUIRED_COLS = ['doc_id', 'title', 'status', 'publish_date'];

const SANITIZE = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'a', 'strong', 'em', 'u', 'code', 'pre',
    'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'hr', 'br', 'div', 'iframe', 'span'],
  allowedAttributes: {
    a: ['href', 'rel', 'target'],
    img: ['src', 'alt', 'loading'],
    iframe: ['src', 'allow', 'allowfullscreen', 'title'],
    div: ['class'],
    p: ['class'],
  },
  allowedIframeHostnames: ['drive.google.com'],
  // {{base}} sentinel + content-addressed paths + drive iframes must survive.
  allowedSchemesByTag: { img: ['http', 'https', 'data'], a: ['http', 'https', 'mailto'] },
  allowProtocolRelative: false,
};

function log(...a) { console.log(...a); }

function todayUTC() {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function parseDateMs(s) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function prettyDate(s) {
  const ms = parseDateMs(s);
  if (Number.isNaN(ms)) return String(s || '');
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(ms);
}

function excerptFrom(articleHtml, max = 160) {
  const firstP = articleHtml.match(/<p>([\s\S]*?)<\/p>/);
  const text = (firstP ? firstP[1] : articleHtml).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

// Read the Blog Index sheet (first tab) → array of {doc_id,title,...} keyed by header.
async function readIndex(sheets, spreadsheetId) {
  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: 'A1:Z10000' })
  );
  const rows = res.data.values || [];
  if (!rows.length) throw new Error('Blog Index sheet is empty (need a header row).');
  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());
  for (const col of REQUIRED_COLS) {
    if (!headers.includes(col)) throw new Error(`Blog Index sheet is missing required column "${col}".`);
  }
  return rows.slice(1)
    .filter((r) => r.some((c) => String(c || '').trim() !== ''))
    .map((r) => {
      const o = {};
      headers.forEach((h, i) => { o[h] = (r[i] == null ? '' : String(r[i]).trim()); });
      return o;
    });
}

async function listFolder(drive, folderId) {
  const map = new Map();
  let pageToken;
  do {
    const res = await withRetry(() =>
      drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType)',
        pageSize: 1000,
        pageToken,
      })
    );
    for (const f of res.data.files || []) map.set(String(f.name).toLowerCase(), { id: f.id, mimeType: f.mimeType });
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return map;
}

// Fetch + render a single Doc to sanitized article HTML (with images + media resolved).
async function buildArticle(post, ctx) {
  const doc = await withRetry(() => ctx.docs.documents.get({ documentId: post.docId }));
  const { html, images, media } = docToHtml(doc.data);

  let body = html;
  const usedImages = [];

  for (const img of images) {
    try {
      const { src, file } = await fetchImage(img.contentUri, ctx.token);
      usedImages.push(file);
      body = body.split(img.placeholder).join(`<img src="${src}" alt="" loading="lazy" />`);
    } catch {
      body = body.split(img.placeholder).join('');
    }
  }
  for (const md of media) {
    const r = await resolveMedia(md.name, ctx.folderMap, ctx.drive);
    if (r.image && r.html) { const f = r.html.match(/assets\/img\/([\w.]+)/); if (f) usedImages.push(f[1]); }
    body = body.split(md.placeholder).join(r.html);
    if (r.video) ctx.counts.videos += 1;
    if (!r.ok) ctx.counts.unresolved += 1;
  }

  const clean = sanitizeHtml(body, SANITIZE);
  return { html: clean, images: usedImages };
}

async function main() {
  const { auth, drive, docs, sheets } = makeClients();
  const token = await getAccessToken(auth);
  const folderId = process.env.DRIVE_FOLDER_ID;
  const sheetId = process.env.SHEET_ID;
  if (!folderId) throw new Error('DRIVE_FOLDER_ID env var is missing.');
  if (!sheetId) throw new Error('SHEET_ID env var is missing.');

  const site = JSON.parse(await readFile('site.json', 'utf8'));
  const manifest = await readManifest();
  const counts = { published: 0, drafts: 0, future: 0, failed: 0, cached: 0, videos: 0, unresolved: 0 };

  // 1. Read + filter posts.
  const raw = await readIndex(sheets, sheetId);
  const today = todayUTC();
  const posts = [];
  for (const row of raw) {
    if (String(row.status).toLowerCase() !== 'published') { counts.drafts += 1; continue; }
    const dateMs = parseDateMs(row.publish_date);
    if (!Number.isNaN(dateMs) && dateMs > today) { counts.future += 1; continue; }
    posts.push({
      docId: extractId(row.doc_id),
      title: row.title || '(untitled)',
      slug: row.slug || '',
      publish_date: row.publish_date || '',
      dateMs: Number.isNaN(dateMs) ? 0 : dateMs,
      tags: (row.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
      excerptCol: row.excerpt || '',
      cover_image: row.cover_image || '',
      author: row.author || '',
    });
  }

  // 2. Stable order for slug assignment, then resolve slugs.
  posts.sort((a, b) => a.dateMs - b.dateMs || a.docId.localeCompare(b.docId));
  resolveSlugs(posts);

  // 3. Folder listing for [[media]] resolution.
  const folderMap = await listFolder(drive, folderId);
  const ctx = { docs, drive, token, folderMap, counts };

  // 4. Build each post (resilient: one bad Doc is skipped, not fatal).
  const built = [];
  for (const post of posts) {
    try {
      const meta = await withRetry(() => drive.files.get({ fileId: post.docId, fields: 'modifiedTime' }));
      const modifiedTime = meta.data.modifiedTime;
      const cachedEntry = manifest.docs[post.docId];

      let articleHtml;
      if (cachedEntry && cachedEntry.modifiedTime === modifiedTime && (await imagesPresent(cachedEntry.images))) {
        articleHtml = cachedEntry.html;
        counts.cached += 1;
      } else {
        const r = await buildArticle(post, ctx);
        articleHtml = r.html;
        manifest.docs[post.docId] = { modifiedTime, html: articleHtml, images: r.images };
      }

      // Cover image.
      let coverPath = '';
      if (post.cover_image) {
        try {
          const { buf, contentType } = await getFileBytes(drive, extractId(post.cover_image));
          coverPath = (await saveImageBuffer(buf, contentType)).src;
        } catch { coverPath = ''; }
      }

      post.articleHtml = articleHtml;
      post.coverPath = coverPath;
      post.prettyDate = prettyDate(post.publish_date);
      post.excerpt = post.excerptCol || excerptFrom(articleHtml);
      built.push(post);
      counts.published += 1;
    } catch (err) {
      counts.failed += 1;
      log(`  ✗ post "${post.title}" (${post.docId}) failed: ${err.message}`);
    }
  }

  if (posts.length && !built.length) {
    throw new Error('All posts failed to build — refusing to deploy an empty site.');
  }

  // 5. Render pages. Newest first for display.
  const display = [...built].sort((a, b) => b.dateMs - a.dateMs);
  const base = { home: '', blog: '../', post: '../../' };

  const cardsAll = display.map(renderCard).join('\n');
  const cardsHome = display.slice(0, site.homeRecentCount || 6).map(renderCard).join('\n') ||
    `<p class="text-slate-500 dark:text-slate-400">No posts yet — check back soon.</p>`;

  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  const homeTpl = await loadTemplate('home.html');
  await writeFile(path.join(DIST, 'index.html'), fill(homeTpl, {
    title: escAttr(site.siteName), description: escAttr(site.description), ogType: 'website', ogImage: escAttr(site.ogImage),
    siteName: escHtml(site.siteName), tagline: escHtml(site.tagline), intro: escHtml(site.intro), posts: cardsHome,
  }, base.home));

  await mkdir(path.join(DIST, 'blog'), { recursive: true });
  const blogTpl = await loadTemplate('blog-index.html');
  await writeFile(path.join(DIST, 'blog', 'index.html'), fill(blogTpl, {
    title: escAttr(`Blog — ${site.siteName}`), description: escAttr(site.blogIntro), ogType: 'website', ogImage: escAttr(site.ogImage),
    siteName: escHtml(site.siteName), intro: escHtml(site.blogIntro),
    posts: cardsAll || `<p class="text-slate-500 dark:text-slate-400">No posts yet.</p>`,
  }, base.blog));

  const postTpl = await loadTemplate('post.html');
  for (const post of display) {
    const dir = path.join(DIST, 'blog', post.finalSlug);
    await mkdir(dir, { recursive: true });
    const tagsHtml = post.tags.map((t) =>
      `<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">${escHtml(t)}</span>`).join(' ');
    const coverHtml = post.coverPath
      ? `<img src="${post.coverPath}" alt="" class="mt-8 aspect-[16/9] w-full rounded-2xl object-cover" />` : '';
    await writeFile(path.join(dir, 'index.html'), fill(postTpl, {
      title: escAttr(`${post.title} — ${site.siteName}`), description: escAttr(post.excerpt), ogType: 'article', ogImage: escAttr(post.coverPath || site.ogImage),
      siteName: escHtml(site.siteName), postTitle: escHtml(post.title), content: post.articleHtml,
      isoDate: escAttr(post.publish_date), prettyDate: escHtml(post.prettyDate), tagsHtml,
      authorHtml: post.author ? `By ${escHtml(post.author)}` : '', coverHtml,
    }, base.post));
  }

  // 6. Copy shared assets + admin (+ optional snapshot data); write .nojekyll.
  await cp('assets', path.join(DIST, 'assets'), { recursive: true });
  await cp('admin', path.join(DIST, 'admin'), { recursive: true });
  try { await cp('data', path.join(DIST, 'data'), { recursive: true }); } catch { /* optional */ }
  await writeFile(path.join(DIST, '.nojekyll'), '');

  // 6b. Posts overview for the admin dashboard (all rows incl. drafts → static JSON,
  //     so the admin needs no Sheet-write and no token to list posts).
  const slugByDoc = new Map(built.map((p) => [p.docId, p.finalSlug]));
  const overview = raw.map((r) => {
    const docId = extractId(r.doc_id);
    const slug = slugByDoc.get(docId) || '';
    return {
      title: r.title || '(untitled)',
      status: String(r.status || '').toLowerCase(),
      publishedDate: r.publish_date || '',
      docUrl: `https://docs.google.com/document/d/${docId}/edit`,
      postUrl: slug ? `../blog/${slug}/index.html` : '',
    };
  });
  await writeFile(path.join(DIST, 'admin', 'posts.json'), JSON.stringify(overview, null, 2));

  await writeManifest(manifest);

  log(`\nBuild complete → ${DIST}/`);
  log(`  published: ${counts.published} (cached ${counts.cached}) · drafts: ${counts.drafts} · scheduled/future: ${counts.future} · failed: ${counts.failed}`);
  log(`  videos embedded: ${counts.videos} · unresolved media: ${counts.unresolved}`);
}

main().catch((err) => {
  console.error('\nBuild failed:', err && err.message ? err.message : err);
  process.exit(1);
});
