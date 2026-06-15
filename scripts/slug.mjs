// slug.mjs — deterministic slug generation + collision resolution.
import slugify from 'slugify';

export function makeSlug(s) {
  return slugify(String(s || ''), { lower: true, strict: true });
}

// Assign `finalSlug` to each post. Call with posts pre-sorted by a STABLE key
// (publish_date asc, doc_id) so collision suffixes (-2, -3) stay stable across builds.
export function resolveSlugs(posts) {
  const seen = new Set();
  for (const p of posts) {
    let base = p.slug ? makeSlug(p.slug) : makeSlug(p.title);
    if (!base) base = 'post-' + String(p.docId).slice(0, 8).toLowerCase();
    let slug = base;
    let n = 1;
    while (seen.has(slug)) {
      n += 1;
      slug = base + '-' + n;
    }
    seen.add(slug);
    p.finalSlug = slug;
  }
  return posts;
}
