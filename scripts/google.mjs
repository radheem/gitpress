// google.mjs — service-account auth + Drive/Docs/Sheets clients + helpers.
import { google } from 'googleapis';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
];

export function makeClients() {
  const raw = process.env.GOOGLE_SA_KEY;
  if (!raw) throw new Error('GOOGLE_SA_KEY env var is missing (the service-account JSON).');
  let credentials;
  try {
    credentials = JSON.parse(raw);
  } catch {
    throw new Error('GOOGLE_SA_KEY is not valid JSON.');
  }
  const auth = new google.auth.GoogleAuth({ credentials, scopes: SCOPES });
  return {
    auth,
    drive: google.drive({ version: 'v3', auth }),
    docs: google.docs({ version: 'v1', auth }),
    sheets: google.sheets({ version: 'v4', auth }),
  };
}

export async function getAccessToken(auth) {
  const client = await auth.getClient();
  const t = await client.getAccessToken();
  return typeof t === 'string' ? t : t && t.token;
}

// Download a Drive file's bytes (for cover images / [[media]] files).
export async function getFileBytes(drive, fileId) {
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' });
  return {
    buf: Buffer.from(res.data),
    contentType: (res.headers && res.headers['content-type']) || 'application/octet-stream',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Retry on transient Google API errors (429 / 5xx) with exponential backoff.
export async function withRetry(fn, { tries = 3, base = 600 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const code = Number(err && (err.code || (err.response && err.response.status)));
      if (![429, 500, 502, 503, 504].includes(code)) throw err;
      await sleep(base * Math.pow(2, i));
    }
  }
  throw lastErr;
}

// Drive file IDs are 25+ chars of [-\w]; accept a raw ID or any URL containing one.
export function extractId(s) {
  const m = String(s || '').match(/[-\w]{25,}/);
  return m ? m[0] : String(s || '').trim();
}
