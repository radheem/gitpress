// render.mjs — template assembly (includes + placeholders) and post-card markup.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SRC = 'src';
// NOTE: build a fresh regex per call — expandIncludes recurses, and a shared
// stateful /g regex would have its lastIndex clobbered by the inner call.
const includeRe = () => /<!--\s*include:\s*([\w./-]+)\s*-->/g;

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}
function escAttr(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Load a template and recursively expand `<!-- include: partials/x.html -->`.
export async function loadTemplate(name, seen = new Set()) {
  const file = path.join(SRC, 'templates', name);
  return expandIncludes(await readFile(file, 'utf8'), seen);
}

async function expandIncludes(html, seen) {
  const parts = [];
  let last = 0;
  let m;
  const re = includeRe();
  while ((m = re.exec(html))) {
    parts.push(html.slice(last, m.index));
    const inc = m[1];
    if (seen.has(inc)) {
      parts.push(`<!-- skipped recursive include: ${inc} -->`);
    } else {
      seen.add(inc);
      const sub = await readFile(path.join(SRC, inc), 'utf8');
      parts.push(await expandIncludes(sub, seen));
      seen.delete(inc);
    }
    last = m.index + m[0].length;
  }
  parts.push(html.slice(last));
  return parts.join('');
}

// Replace {{key}} from ctx (unknown → ''), then resolve every {{base}} (incl. those
// inside injected content/cards) to the page's relative root prefix.
export function fill(html, ctx, base) {
  const out = html.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (k === 'base') return m; // handled in the dedicated pass below
    return k in ctx ? String(ctx[k] == null ? '' : ctx[k]) : '';
  });
  return out.split('{{base}}').join(base);
}

// A single blog post card (used on the home page and the blog index).
export function renderCard(post) {
  const cover = post.coverPath
    ? `<img src="${post.coverPath}" alt="" class="aspect-[16/9] w-full object-cover" loading="lazy" />`
    : `<div class="brand-gradient aspect-[16/9] w-full opacity-90"></div>`;
  const tags = (post.tags || [])
    .slice(0, 3)
    .map((t) => `<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">${escHtml(t)}</span>`)
    .join('');
  return `<a href="{{base}}blog/${post.finalSlug}/index.html" class="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900">
  <div class="overflow-hidden">${cover}</div>
  <div class="flex flex-1 flex-col p-5">
    <p class="text-xs font-medium text-slate-400 dark:text-slate-500">${escHtml(post.prettyDate)}</p>
    <h3 class="mt-1.5 font-display text-lg font-bold leading-snug tracking-tight transition group-hover:text-brand-gold dark:text-white">${escHtml(post.title)}</h3>
    <p class="mt-2 flex-1 text-sm text-slate-600 dark:text-slate-400">${escHtml(post.excerpt)}</p>
    <div class="mt-4 flex flex-wrap gap-1.5">${tags}</div>
  </div>
</a>`;
}

export { escHtml, escAttr };
