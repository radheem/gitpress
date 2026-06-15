// media.mjs — resolve [[media: filename]] references against the Drive folder.
//   image → downloaded & self-hosted <img>
//   video → Google Drive preview <iframe> (streams from Drive; not downloaded)
//   missing/unshared/other → inline notice (build never fails on this)
import { getFileBytes } from './google.mjs';
import { saveImageBuffer } from './images.mjs';

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function notice(name) {
  return `<p class="my-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">⚠ Media “${esc(name)}” not found in the Drive folder (check the filename and sharing).</p>`;
}

// folderMap: Map<lowercased filename, { id, mimeType }>
export async function resolveMedia(name, folderMap, drive) {
  const f = folderMap.get(String(name).toLowerCase());
  if (!f) return { html: notice(name), ok: false };

  const mt = f.mimeType || '';
  if (mt.startsWith('image/')) {
    try {
      const { buf, contentType } = await getFileBytes(drive, f.id);
      const { src } = await saveImageBuffer(buf, contentType);
      return { html: `<img src="${src}" alt="${esc(name)}" loading="lazy" />`, ok: true, image: true };
    } catch {
      return { html: notice(name), ok: false };
    }
  }
  if (mt.startsWith('video/')) {
    return {
      html: `<div class="video-embed my-6"><iframe src="https://drive.google.com/file/d/${f.id}/preview" allow="autoplay; fullscreen" allowfullscreen title="${esc(name)}"></iframe></div>`,
      ok: true,
      video: true,
    };
  }
  return { html: notice(name), ok: false };
}
