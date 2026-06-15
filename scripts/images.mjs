// images.mjs — content-addressed image storage + path rewriting.
// Images are written to assets/img/<sha16>.<ext> (a shared, cacheable dir copied
// into dist/assets/img). The returned src uses the {{base}} sentinel so it resolves
// from any page depth after render's final base-substitution.
import { createHash } from 'node:crypto';
import { writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import mime from 'mime-types';

export const IMG_DIR = 'assets/img';

// Save bytes content-addressed; return the {{base}}-relative src. Tracks which
// files exist so the cache layer can verify a cached post's images are present.
const written = new Set();

export async function saveImageBuffer(buf, contentType) {
  const ext = mime.extension(contentType) || 'png';
  const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const file = `${hash}.${ext}`;
  const dest = path.join(IMG_DIR, file);
  await mkdir(IMG_DIR, { recursive: true });
  let exists = false;
  try { await access(dest); exists = true; } catch { /* missing */ }
  if (!exists) await writeFile(dest, buf);
  written.add(file);
  return { src: `{{base}}${IMG_DIR}/${file}`, file };
}

// Fetch an image by URL with an optional bearer token (Docs inline contentUri).
export async function fetchImage(url, token) {
  const res = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  if (!res.ok) throw new Error('image HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get('content-type') || 'image/png';
  return saveImageBuffer(buf, contentType);
}

// Does every file referenced by a cached post still exist on disk?
export async function imagesPresent(files) {
  for (const f of files || []) {
    try { await access(path.join(IMG_DIR, f)); } catch { return false; }
  }
  return true;
}
