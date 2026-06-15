# Apps Script forms backend

`Code.gs` is the single web app that receives form submissions and serves the admin reads.

## Deploy

1. Create (or open) the **forms spreadsheet** with three tabs and header rows:
   | Tab | Header row |
   |---|---|
   | `Leads` | `timestamp \| name \| email \| company \| message \| source \| userAgent \| pageUrl` |
   | `Feedback` | `timestamp \| rating \| category \| comments \| email \| userAgent \| pageUrl` |
   | `Posts` | `slug \| title \| publishedDate \| status \| docUrl \| postUrl` |
2. **Extensions → Apps Script**. Paste the contents of `Code.gs`.
3. Set the three constants at the top:
   - `SHEET_ID` — the forms spreadsheet ID.
   - `OWNER_EMAIL` — where new-lead notifications go.
   - `READ_TOKEN` — a long random string. **Put the same value** in `assets/config.js`.
4. **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Copy the **`/exec` URL** into `assets/config.js` → `SCRIPT_URL`.
6. First deploy triggers an authorization prompt (for SpreadsheetApp + MailApp) — approve it.

> Re-deploy after edits: **Deploy → Manage deployments → edit (pencil) → Version: New version**.
> The `/exec` URL stays the same across new versions of the *same* deployment.

## Test from the terminal

```bash
EXEC="https://script.google.com/macros/s/XXXX/exec"
TOKEN="your-read-token"

# Lead (should append a row + email the owner)
curl -L -X POST "$EXEC" -H "Content-Type: text/plain" \
  -d '{"formType":"lead","name":"Test","email":"t@example.com","company":"Acme","message":"hi"}'

# Feedback
curl -L -X POST "$EXEC" -H "Content-Type: text/plain" \
  -d '{"formType":"feedback","rating":5,"category":"Content quality","comments":"great"}'

# Honeypot — should return {"ok":true} but write nothing
curl -L -X POST "$EXEC" -H "Content-Type: text/plain" \
  -d '{"formType":"lead","name":"Bot","email":"b@x.com","message":"spam","website":"http://spam"}'

# Admin read (needs the token)
curl -L "$EXEC?type=lead&token=$TOKEN"
curl -L "$EXEC?type=lead"     # → {"ok":false,"error":"unauthorized"}
```

## Optional: auto-rebuild the site when a post is published

Add a trigger so flipping `status` to `published` in the **Blog Index** Sheet rebuilds the site
within ~a minute (instead of waiting for the daily cron):

```js
// In an Apps Script bound to the BLOG INDEX sheet (not this one):
function notifyGitHub() {
  var pat = PropertiesService.getScriptProperties().getProperty('GH_PAT'); // fine-grained PAT
  UrlFetchApp.fetch('https://api.github.com/repos/<owner>/<repo>/dispatches', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + pat, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ event_type: 'publish' }),
    contentType: 'application/json',
  });
}
// Add an installable "On edit" trigger that calls notifyGitHub().
```
