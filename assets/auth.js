/*
 * auth.js — SOFT-GATE authentication for a static (GitHub Pages) site.
 *
 * ⚠️  SECURITY NOTICE — READ THIS ⚠️
 * This is NOT real authentication. A static site has no backend, so:
 *   • users.json (and every password hash in it) is publicly downloadable.
 *   • This code runs entirely in the visitor's browser and can be read,
 *     modified, or skipped by anyone who opens DevTools.
 *   • Any page "protected" here is still deployed as a plain file and can be
 *     fetched directly by URL.
 * It only keeps out casual / non-technical visitors. Do NOT place private,
 * sensitive, or valuable content behind it. For real protection use
 * Cloudflare Access or an auth service (Supabase / Firebase / Auth0).
 *
 * Credential scheme: hash = SHA-256( username + ":" + password ).
 * Session: a flag in sessionStorage (cleared when the tab/browser closes).
 */

const AUTH = (() => {
  const SESSION_KEY = 'blog_auth';
  const USERS_URL = 'users.json'; // relative — works on user & project Pages

  // SHA-256 → lowercase hex.
  // Prefer the browser's Web Crypto API; fall back to a pure-JS implementation
  // when crypto.subtle is unavailable — which is the case in any "non-secure
  // context" (a LAN IP / hostname over plain http, or a file:// page). Both
  // paths hash the UTF-8 bytes of the input, so they produce identical hashes.
  async function sha256(text) {
    if (window.crypto && crypto.subtle) {
      const data = new TextEncoder().encode(text);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // UTF-8 encode to a byte-string, then hash. Matches TextEncoder output.
    return sha256Fallback(unescape(encodeURIComponent(text)));
  }

  // Pure-JS SHA-256 over a byte-string (each char code 0–255). Compact public
  // -domain implementation (geraintluff). Only reached when crypto.subtle is absent.
  function sha256Fallback(ascii) {
    function r(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mp = Math.pow, mw = mp(2, 32), lp = 'length', i, j, result = '';
    var words = [], abl = ascii[lp] * 8;
    var hash = sha256Fallback.h = sha256Fallback.h || [];
    var k = sha256Fallback.k = sha256Fallback.k || [];
    var pc = k[lp], ic = {};
    for (var c = 2; pc < 64; c++) {
      if (!ic[c]) {
        for (i = 0; i < 313; i += c) ic[i] = c;
        hash[pc] = (mp(c, 0.5) * mw) | 0;
        k[pc++] = (mp(c, 1 / 3) * mw) | 0;
      }
    }
    ascii += '\x80';
    while (ascii[lp] % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii[lp]; i++) {
      j = ascii.charCodeAt(i);
      if (j >> 8) return;
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words[lp]] = (abl / mw) | 0;
    words[words[lp]] = abl;
    for (j = 0; j < words[lp];) {
      var w = words.slice(j, j += 16), oh = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var a = hash[0], e = hash[4];
        var t1 = hash[7]
          + (r(e, 6) ^ r(e, 11) ^ r(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
              w[i - 16]
              + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3))
              + w[i - 7]
              + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))
            ) | 0);
        var t2 = (r(a, 2) ^ r(a, 13) ^ r(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oh[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  // Attempt a login. Resolves to the matched user object, or null.
  async function login(username, password) {
    let res;
    try {
      res = await fetch(USERS_URL, { cache: 'no-store' });
    } catch (e) {
      throw new Error(
        'Could not load users.json. If you opened this file directly (file://), ' +
          'serve it over http instead: "python3 -m http.server 8000".'
      );
    }
    if (!res.ok) throw new Error('Could not load user list (HTTP ' + res.status + ').');
    const { users } = await res.json();

    const uname = String(username).trim();
    const hash = await sha256(uname + ':' + password);
    const user = users.find((u) => u.username === uname && u.hash === hash);
    if (!user) return null;

    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ username: user.username, name: user.name || user.username })
    );
    return user;
  }

  // Currently signed-in user, or null.
  function current() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  }

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  // Drop this at the top of any protected page. If not signed in, it
  // redirects to the login page (remembering where to return to).
  function requireAuth(loginPage = 'login.html') {
    if (!current()) {
      const next = encodeURIComponent(
        location.pathname.split('/').pop() + location.search
      );
      location.replace(loginPage + '?next=' + next);
    }
  }

  return { login, logout, current, requireAuth, sha256 };
})();
