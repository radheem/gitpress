// docToHtml.mjs — render a Google Docs `documents.get` structured JSON to clean HTML.
//
// Emits only a small, known-safe tag set. Inline images and [[media: …]] tokens are
// left as placeholders (%%IMG{n}%% / %%MEDIA{n}%%) and resolved by the caller (async),
// so this walker stays synchronous. Returns { html, images, media }.

function escHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}
function escAttr(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const HEADING_TAG = {
  HEADING_1: 'h2', HEADING_2: 'h3', HEADING_3: 'h4',
  HEADING_4: 'h4', HEADING_5: 'h4', HEADING_6: 'h4',
  TITLE: 'h2', SUBTITLE: 'p',
};

const MEDIA_RE = /^\[\[\s*media\s*:\s*(.+?)\]\]$/i;

export function docToHtml(doc) {
  const ctx = {
    images: [],
    media: [],
    inlineObjects: doc.inlineObjects || {},
    lists: doc.lists || {},
  };
  const html = renderContent((doc.body && doc.body.content) || [], ctx);
  return { html, images: ctx.images, media: ctx.media };
}

function renderContent(content, ctx) {
  const out = [];
  let list = null; // { ordered, items: [] }
  const flush = () => {
    if (list) {
      const tag = list.ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${tag}>`);
      list = null;
    }
  };

  for (const el of content) {
    if (el.paragraph) {
      const p = el.paragraph;
      if (p.bullet) {
        const ordered = isOrdered(ctx.lists, p.bullet);
        const inner = renderInline(p.elements, ctx).trim();
        if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] }; }
        if (inner) list.items.push(inner);
        continue;
      }
      flush();
      out.push(renderParagraph(p, ctx));
    } else if (el.table) {
      flush();
      out.push(renderTable(el.table, ctx));
    }
    // sectionBreak / tableOfContents / other → ignored
  }
  flush();
  return out.filter(Boolean).join('\n');
}

function paragraphText(p) {
  return (p.elements || []).map((e) => (e.textRun ? e.textRun.content : '')).join('');
}

function renderParagraph(p, ctx) {
  const text = paragraphText(p).trim();

  const m = text.match(MEDIA_RE);
  if (m) {
    const ph = `%%MEDIA${ctx.media.length}%%`;
    ctx.media.push({ placeholder: ph, name: m[1].trim() });
    return ph;
  }
  if ((p.elements || []).some((e) => e.horizontalRule)) return '<hr />';

  const inner = renderInline(p.elements, ctx).trim();
  if (!inner) return '';
  const named = (p.paragraphStyle && p.paragraphStyle.namedStyleType) || 'NORMAL_TEXT';
  const tag = HEADING_TAG[named] || 'p';
  return `<${tag}>${inner}</${tag}>`;
}

function renderInline(elements, ctx) {
  let s = '';
  for (const e of elements || []) {
    if (e.textRun) s += styleRun(e.textRun);
    else if (e.inlineObjectElement) s += inlineImage(e.inlineObjectElement.inlineObjectId, ctx);
  }
  return s;
}

function styleRun(tr) {
  let t = escHtml(tr.content || '').replace(/\n/g, '');
  if (!t.trim() && t.length) {
    // whitespace-only run: keep a single space so words don't glue together
    return ' ';
  }
  if (!t) return '';
  const st = tr.textStyle || {};
  const fam = st.weightedFontFamily && st.weightedFontFamily.fontFamily;
  if (fam && /mono|consolas|courier/i.test(fam)) t = `<code>${t}</code>`;
  if (st.link && st.link.url) t = `<a href="${escAttr(st.link.url)}" rel="noopener">${t}</a>`;
  if (st.bold) t = `<strong>${t}</strong>`;
  if (st.italic) t = `<em>${t}</em>`;
  if (st.underline && !(st.link && st.link.url)) t = `<u>${t}</u>`;
  return t;
}

function inlineImage(objId, ctx) {
  const io = ctx.inlineObjects[objId];
  const uri =
    io &&
    io.inlineObjectProperties &&
    io.inlineObjectProperties.embeddedObject &&
    io.inlineObjectProperties.embeddedObject.imageProperties &&
    io.inlineObjectProperties.embeddedObject.imageProperties.contentUri;
  if (!uri) return '';
  const ph = `%%IMG${ctx.images.length}%%`;
  ctx.images.push({ placeholder: ph, contentUri: uri });
  return ph;
}

function renderTable(table, ctx) {
  const rows = (table.tableRows || []).map((row) => {
    const cells = (row.tableCells || []).map((cell) => {
      const inner = renderContent(cell.content || [], ctx);
      // strip a single wrapping <p> for tidy cells
      const tidy = inner.replace(/^<p>([\s\S]*)<\/p>$/, '$1');
      return `<td>${tidy}</td>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<table><tbody>${rows.join('')}</tbody></table>`;
}

function isOrdered(lists, bullet) {
  const list = lists[bullet.listId];
  const lvl = bullet.nestingLevel || 0;
  const nl =
    list && list.listProperties && list.listProperties.nestingLevels && list.listProperties.nestingLevels[lvl];
  if (!nl) return false;
  return !!(nl.glyphType && /DECIMAL|ALPHA|ROMAN/i.test(nl.glyphType));
}
