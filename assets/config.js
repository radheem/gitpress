/*
 * config.js — runtime endpoints for the site.
 *
 * SCRIPT_URL  : the Apps Script web-app /exec URL (forms post here; admin reads here).
 * READ_TOKEN  : gate for the admin dashboard's doGet reads.
 *
 * ⚠️  READ_TOKEN IS NOT A SECRET. It ships to every browser that loads the admin
 * dashboard and is trivially extractable via View Source / DevTools. It only:
 *   • keeps the underlying Google Sheet from being world-readable (we never
 *     publish the sheet to the web), and
 *   • blocks drive-by access to /exec by anyone who doesn't know the token.
 * It does NOT protect lead PII from anyone who opens the admin page. Treat the
 * collected leads/feedback as semi-public under this architecture. For real
 * protection, put the admin behind Cloudflare Access or move to a real backend.
 */
window.CONFIG = {
  // Paste your deployed Apps Script web-app URL here (ends in /exec).
  SCRIPT_URL: 'https://script.google.com/macros/s/REPLACE_WITH_YOUR_DEPLOYMENT_ID/exec',

  // Must match READ_TOKEN in apps-script/Code.gs. Used only by the admin dashboard.
  READ_TOKEN: 'REPLACE_WITH_A_LONG_RANDOM_STRING',
};
