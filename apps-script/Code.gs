/**
 * Code.gs — forms backend for the blog CMS.
 *
 * One web app handles:
 *   • doPost — receives lead / feedback submissions (routed by `formType`) and
 *     appends them to the matching sheet tab; emails the owner on a new lead.
 *   • doGet  — returns submissions as JSON for the admin dashboard, gated by a
 *     shared token (so the underlying sheet never needs to be made public).
 *
 * The browser posts with Content-Type:text/plain to avoid a CORS preflight that
 * Apps Script can't answer; we parse the body as JSON. Apps Script's /exec
 * endpoint already returns Access-Control-Allow-Origin:* for these simple requests.
 *
 * ── SETUP ──────────────────────────────────────────────────────────────────
 * 1. Set the three constants below.
 * 2. Sheet tabs (exact names + header rows):
 *      Leads:    timestamp | name | email | company | message | source | userAgent | pageUrl
 *      Feedback: timestamp | rating | category | comments | email | userAgent | pageUrl
 *      Posts:    slug | title | publishedDate | status | docUrl | postUrl
 * 3. Deploy → New deployment → type "Web app" → Execute as: Me,
 *    Who has access: Anyone. Copy the /exec URL into assets/config.js (SCRIPT_URL).
 */

// ── CONFIG ────────────────────────────────────────────────────────────────
var SHEET_ID = 'REPLACE_WITH_FORMS_SPREADSHEET_ID';
var OWNER_EMAIL = 'REPLACE_WITH_OWNER_EMAIL'; // where new-lead notifications go
var READ_TOKEN = 'REPLACE_WITH_A_LONG_RANDOM_STRING'; // must match config.js READ_TOKEN

var TABS = { lead: 'Leads', feedback: 'Feedback', posts: 'Posts' };

// ── helpers ──────────────────────────────────────────────────────────────
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function isEmail(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s); }
function cap(s, n) { return String(s == null ? '' : s).trim().slice(0, n); }

// ── POST: form submissions ───────────────────────────────────────────────
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); }
  catch (err) { return json({ ok: false, error: 'bad_json' }); }

  // Honeypot: bots fill the hidden `website` field. Pretend success, write nothing.
  if (body.website && String(body.website).trim() !== '') {
    return json({ ok: true });
  }

  var type = String(body.formType || '').toLowerCase();
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var now = new Date();
  var ua = cap(body.userAgent, 300);
  var url = cap(body.pageUrl, 300);

  if (type === 'lead') {
    var name = cap(body.name, 120);
    var email = cap(body.email, 160);
    var company = cap(body.company, 160);
    var message = cap(body.message, 4000);
    var source = cap(body.source, 120);
    if (!name || !isEmail(email)) return json({ ok: false, error: 'validation' });

    ss.getSheetByName(TABS.lead).appendRow([now, name, email, company, message, source, ua, url]);

    try {
      MailApp.sendEmail({
        to: OWNER_EMAIL,
        subject: 'New blog lead: ' + name + (company ? ' @ ' + company : ''),
        body: ['Name: ' + name, 'Email: ' + email, 'Company: ' + company,
               'Source: ' + source, 'Page: ' + url, '', message].join('\n'),
      });
    } catch (mailErr) { /* never fail the write on a mail error */ }

    return json({ ok: true });
  }

  if (type === 'feedback') {
    var rating = Math.max(1, Math.min(5, Math.floor(Number(body.rating)) || 0));
    var category = cap(body.category, 60);
    var comments = cap(body.comments, 4000);
    var fbEmail = cap(body.email, 160); // optional
    if (!rating) return json({ ok: false, error: 'validation' });

    ss.getSheetByName(TABS.feedback).appendRow([now, rating, category, comments, fbEmail, ua, url]);
    return json({ ok: true });
  }

  return json({ ok: false, error: 'unknown_formType' });
}

// ── GET: admin reads (token-gated) ───────────────────────────────────────
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.token !== READ_TOKEN) return json({ ok: false, error: 'unauthorized' });

  var which = String(p.type || 'lead').toLowerCase();
  var tab = TABS[which] || TABS.lead;
  var sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(tab);
  if (!sheet) return json({ ok: false, error: 'no_tab' });

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return json({ ok: true, rows: [] });

  var headers = values[0].map(function (h) { return String(h); });
  var rows = values.slice(1).map(function (r) {
    var o = {};
    headers.forEach(function (h, i) {
      var v = r[i];
      // Serialize Dates to ISO so the client can parse them reliably.
      o[h] = (v instanceof Date) ? v.toISOString() : v;
    });
    return o;
  }).reverse(); // newest first

  return json({ ok: true, rows: rows });
}
