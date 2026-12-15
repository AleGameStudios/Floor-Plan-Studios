// Profiles: optional Google sign-in through Firebase, and each signed-in account's designs in Firestore.
// Main process only: the page never sees a token. Signed out, the app is the Guest profile and keeps using the
// local designs folder in main.js. Setup steps: docs/PROFILES.md.
//
// Sign-in follows Google's OAuth 2.0 flow for installed apps: the system browser opens Google's account page,
// which redirects back to a one-off server on 127.0.0.1 (PKCE and a state check guard the exchange). Google's ID
// token is traded for a Firebase session through the Identity Toolkit REST API. Only the Firebase refresh token
// is kept, encrypted with the operating system's keychain (Electron safeStorage); if that is unavailable the
// session lasts until the app quits.
//
// Designs live at users/{uid}/designs/{id} as { meta (what the home list shows), updatedAt, data (the design as
// JSON, without its thumbnail, which is kept once in meta) }. Every save lands in a per-account copy on this
// computer first (accounts/{uid}/ in the app's data folder) and uploads in the background; while offline the
// saves queue up and go out on the next save, list or sign-in. When two copies differ, the newer one wins.
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_DOC = 1000000; // Firestore keeps documents up to 1 MiB
const RETRY_MS = 30000;

// The first config file found that has the required fields, or null (sign-in is then not offered).
function readConfig(files) {
  for (const f of files) {
    if (!f) continue;
    try {
      const c = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (c && c.apiKey && c.projectId && c.googleClientId) return { apiKey: String(c.apiKey), projectId: String(c.projectId), googleClientId: String(c.googleClientId), googleClientSecret: String(c.googleClientSecret || '') };
    } catch (e) { /* missing or unreadable: try the next one */ }
  }
  return null;
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (msg) => '<!doctype html><meta charset="utf-8"><title>Floorplan Studio</title>' +
  '<body style="font:16px -apple-system,Segoe UI,sans-serif;display:grid;place-items:center;height:90vh;margin:0;color:#222">' +
  '<p style="max-width:28em;text-align:center;line-height:1.5">' + msg + '</p></body>';
const HTML = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

// Firestore's typed values, both ways.
function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return !isFinite(v) ? { nullValue: null } : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  const fields = {};
  for (const [k, x] of Object.entries(v)) if (x !== undefined) fields[k] = toValue(x);
  return { mapValue: { fields } };
}
function fromValue(v) {
  if (!v || 'nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) { const o = {}; for (const [k, x] of Object.entries(v.mapValue.fields || {})) o[k] = fromValue(x); return o; }
  return null;
}

// An error with the HTTP status and the service's own message ("TOKEN_EXPIRED", "PERMISSION_DENIED", …).
function apiError(status, j) {
  const e = j && j.error;
  const msg = typeof e === 'string' ? (j.error_description || e) : (e && (e.message || e.status)) || 'HTTP ' + status;
  const err = new Error(String(msg));
  err.status = status;
  return err;
}

// o: { config, dir, fetch, openExternal, safeStorage, trash(file), focus(), onUser(user), onSync(state), endpoints? }
function createCloud(o) {
  const cfg = o.config;
  const ep = Object.assign({
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    idp: 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp',
    refresh: 'https://securetoken.googleapis.com/v1/token',
    firestore: 'https://firestore.googleapis.com/v1'
  }, o.endpoints || {});
  const sessionFile = path.join(o.dir, 'account.bin');
  let session = null, signing = null, lastError = null, retry = 0, flushing = null, again = false;
  const tooBig = new Map(); // design id -> message, for designs too large to upload (they stay on this computer)

  const configured = () => !!cfg;
  const user = () => (session ? { uid: session.uid, email: session.email, name: session.name } : null);

  /* ---------- session ---------- */
  // On Linux without a keyring (GNOME Keyring, KWallet), Electron falls back to 'basic_text', which encrypts
  // with a fixed, public key: no protection at all, so treat it as no encryption and keep the session in memory.
  const weakLinuxStore = () => {
    if (process.platform !== 'linux') return false;
    try { const b = o.safeStorage.getSelectedStorageBackend && o.safeStorage.getSelectedStorageBackend(); return b === 'basic_text' || b === 'unknown'; } catch (e) { return false; }
  };
  const canEncrypt = () => { try { return !!(o.safeStorage && o.safeStorage.isEncryptionAvailable()) && !weakLinuxStore(); } catch (e) { return false; } };
  function saveSession() {
    try {
      if (!session) { fs.rmSync(sessionFile, { force: true }); return; }
      if (!canEncrypt()) return;
      fs.mkdirSync(o.dir, { recursive: true });
      const keep = { uid: session.uid, email: session.email, name: session.name, refreshToken: session.refreshToken };
      fs.writeFileSync(sessionFile, o.safeStorage.encryptString(JSON.stringify(keep)));
    } catch (e) { /* stays signed in for this run */ }
  }
  function loadSession() {
    if (!cfg || !canEncrypt()) return;
    try {
      const s = JSON.parse(o.safeStorage.decryptString(fs.readFileSync(sessionFile)));
      if (s && UID.test(s.uid) && s.refreshToken) session = { uid: s.uid, email: s.email || '', name: s.name || '', refreshToken: s.refreshToken, idToken: null, expiresAt: 0 };
    } catch (e) { session = null; }
  }
  function setSession(s, why) {
    session = s;
    tooBig.clear();
    lastError = why || null;
    saveSession();
    o.onUser(user(), why || null);
    status();
    if (s) flushSoon(0);
  }

  async function post(url, body, form) {
    const r = await o.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? new URLSearchParams(body).toString() : JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw apiError(r.status, j);
    return j;
  }

  // A Firebase ID token for the signed-in account, refreshed shortly before its hour runs out. A refresh token
  // Firebase no longer accepts (account deleted or disabled, password reset) signs the account out.
  async function idToken(s) {
    if (!s || s !== session) throw Object.assign(new Error('Signed out.'), { signedOut: true });
    if (s.idToken && Date.now() < s.expiresAt - 60000) return s.idToken;
    let j;
    try {
      j = await post(ep.refresh + '?key=' + encodeURIComponent(cfg.apiKey), { grant_type: 'refresh_token', refresh_token: s.refreshToken }, true);
    } catch (e) {
      if (e.status === 400 || e.status === 401 || e.status === 403) {
        if (s === session) setSession(null, 'Your sign-in has expired. Sign in again to see your account\'s designs; changes made since are kept on this computer.');
        throw Object.assign(e, { signedOut: true });
      }
      throw e;
    }
    s.idToken = j.id_token || j.idToken;
    s.refreshToken = j.refresh_token || j.refreshToken || s.refreshToken;
    s.expiresAt = Date.now() + (+(j.expires_in || j.expiresIn) || 3600) * 1000;
    if (s === session) saveSession();
    return s.idToken;
  }

  /* ---------- sign-in ---------- */
  function signIn() {
    if (!cfg) return Promise.reject(new Error('Sign-in is not set up in this copy of Floorplan Studio (see docs/PROFILES.md).'));
    if (signing) return signing.promise;
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(24));
    let server = null, timer = 0, done = false, redirect = '';
    let settle;
    const promise = new Promise((resolve, reject) => {
      settle = (err, val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { server.close(); } catch (e) { /* already closed */ }
        signing = null;
        if (err) reject(err); else resolve(val);
      };
      server = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname !== '/' || done) { res.writeHead(404, HTML); res.end(); return; }
        const q = u.searchParams;
        if (q.get('state') !== state) { res.writeHead(400, HTML); res.end(page('This sign-in link is out of date. Close this tab and sign in again from Floorplan Studio.')); return; }
        if (q.get('error')) {
          const cancelled = q.get('error') === 'access_denied';
          res.writeHead(200, HTML); res.end(page(cancelled ? 'Sign-in was cancelled. You can close this tab.' : 'Google could not sign you in (' + esc(q.get('error')) + '). Close this tab and try again.'));
          settle(new Error(cancelled ? 'Sign-in was cancelled.' : 'Google could not sign you in: ' + q.get('error')));
          return;
        }
        const code = q.get('code');
        if (!code) { res.writeHead(400, HTML); res.end(page('Google sent no sign-in code. Close this tab and try again.')); return; }
        try {
          const tok = await post(ep.token, {
            code, client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, redirect_uri: redirect,
            grant_type: 'authorization_code', code_verifier: verifier
          }, true);
          if (!tok.id_token) throw new Error('Google returned no ID token.');
          const fb = await post(ep.idp + '?key=' + encodeURIComponent(cfg.apiKey), {
            postBody: 'id_token=' + encodeURIComponent(tok.id_token) + '&providerId=google.com',
            requestUri: 'http://localhost', returnIdpCredential: true, returnSecureToken: true
          });
          if (!UID.test(fb.localId || '') || !fb.refreshToken) throw new Error('Firebase returned no account.');
          res.writeHead(200, HTML);
          res.end(page('You are signed in to Floorplan Studio' + (fb.email ? ' as <b>' + esc(fb.email) + '</b>' : '') + '.<br>You can close this tab and go back to the app.'));
          const s = { uid: fb.localId, email: fb.email || '', name: fb.displayName || fb.fullName || '', refreshToken: fb.refreshToken, idToken: fb.idToken, expiresAt: Date.now() + (+fb.expiresIn || 3600) * 1000 };
          settle(null, { uid: s.uid, email: s.email, name: s.name });
          if (o.focus) o.focus();
          setSession(s);
        } catch (e) {
          res.writeHead(200, HTML); res.end(page('Sign-in did not finish: ' + esc(e.message) + '<br>Close this tab and try again from Floorplan Studio.'));
          settle(new Error('Sign-in did not finish: ' + e.message));
        }
      });
      server.on('error', (e) => settle(e));
      server.listen(0, '127.0.0.1', () => {
        redirect = 'http://127.0.0.1:' + server.address().port;
        const url = ep.auth + '?' + new URLSearchParams({
          client_id: cfg.googleClientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
          code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account'
        }).toString();
        Promise.resolve(o.openExternal(url)).catch((e) => settle(e));
      });
      timer = setTimeout(() => settle(new Error('Sign-in timed out. Try again.')), 5 * 60 * 1000);
    });
    signing = { promise, cancel: () => settle(new Error('Sign-in was cancelled.')) };
    return promise;
  }
  function cancelSignIn() { if (signing) signing.cancel(); }
  function signOut() { if (session) setSession(null); }

  /* ---------- this computer's copy of each account ---------- */
  const accDir = (uid) => { if (!UID.test(String(uid))) throw new Error('Invalid account'); return path.join(o.dir, 'accounts', uid); };
  const cacheFile = (uid, id) => { if (!ID.test(String(id))) throw new Error('Invalid design id'); return path.join(accDir(uid), 'designs', id + '.fpdesign'); };
  function writeAtomic(f, text) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', text);
    fs.renameSync(f + '.tmp', f);
  }
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const readCache = (uid, id) => readJson(cacheFile(uid, id));
  function cacheList(uid) {
    let files = [];
    try { files = fs.readdirSync(path.join(accDir(uid), 'designs')).filter((f) => f.endsWith('.fpdesign')); } catch (e) { return []; }
    return files.map((f) => readJson(path.join(accDir(uid), 'designs', f))).filter((d) => d && d.meta && ID.test(d.meta.id)).map((d) => d.meta);
  }
  // Saves and deletions still to send: { save: [id], del: [id] }
  function readPending(uid) {
    const p = readJson(path.join(accDir(uid), 'pending.json')) || {};
    return { save: (p.save || []).filter((x) => ID.test(x)), del: (p.del || []).filter((x) => ID.test(x)) };
  }
  const writePending = (uid, p) => writeAtomic(path.join(accDir(uid), 'pending.json'), JSON.stringify(p));
  function pendingEdit(uid, fn) { const p = readPending(uid); fn(p); writePending(uid, p); }

  /* ---------- Firestore ---------- */
  const docUrl = (uid, id) => ep.firestore + '/projects/' + encodeURIComponent(cfg.projectId) + '/databases/(default)/documents/users/' + uid + '/designs' + (id ? '/' + id : '');
  async function call(s, method, url, body) {
    const t = await idToken(s);
    const r = await o.fetch(url, { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404 && method !== 'PATCH') return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw apiError(r.status, j);
    return j;
  }
  async function upload(s, id, payload) {
    const meta = Object.assign({}, payload.meta || {}, { id });
    const data = JSON.stringify(Object.assign({}, payload, { meta: Object.assign({}, meta, { thumb: undefined }) }));
    if (Buffer.byteLength(data) + Buffer.byteLength(meta.thumb || '') > MAX_DOC) {
      throw Object.assign(new Error('"' + (meta.name || 'A design') + '" is too large to keep in your account (over 1 MB). It stays saved on this computer.'), { tooBig: true });
    }
    await call(s, 'PATCH', docUrl(s.uid, id), { fields: { meta: toValue(meta), updatedAt: toValue(meta.updatedAt || 0), data: { stringValue: data } } });
  }
  async function download(s, id) {
    const d = await call(s, 'GET', docUrl(s.uid, id));
    if (!d || !d.fields || !d.fields.data) return null;
    const payload = JSON.parse(d.fields.data.stringValue || 'null');
    if (!payload) return null;
    payload.meta = Object.assign({}, payload.meta || {}, fromValue(d.fields.meta) || {}, { id });
    return payload;
  }
  async function listRemote(s) {
    const out = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({ pageSize: '300', 'mask.fieldPaths': 'meta' });
      if (pageToken) q.set('pageToken', pageToken);
      const j = await call(s, 'GET', docUrl(s.uid) + '?' + q.toString());
      for (const d of (j && j.documents) || []) {
        const id = String(d.name || '').split('/').pop(), meta = d.fields && fromValue(d.fields.meta);
        if (ID.test(id) && meta) out.push(Object.assign(meta, { id }));
      }
      pageToken = (j && j.nextPageToken) || '';
    } while (pageToken);
    return out;
  }

  /* ---------- sync state ---------- */
  function friendly(e) {
    if (!e) return null;
    if (e.signedOut) return lastError;
    if (e.tooBig) return e.message;
    if (e.status === 403) return 'Your account refused the save. Check the Firestore security rules (docs/PROFILES.md).';
    if (e.status === 404) return 'The Firestore database was not found. Check projectId in firebase.config.json and that Firestore is created.';
    if (!e.status) return 'Offline: changes are saved on this computer and upload when you are back online.';
    return 'Could not reach your account: ' + e.message;
  }
  function status() {
    let pending = 0;
    if (session) { const p = readPending(session.uid); pending = p.save.length + p.del.length; }
    const st = { pending, error: lastError };
    o.onSync(st);
    return st;
  }
  function flushSoon(ms) {
    clearTimeout(retry);
    retry = setTimeout(() => { flush().catch(() => {}); }, ms);
  }
  // Sends queued deletions and saves, one at a time, for the account signed in when it starts.
  function flush() {
    if (!session) return Promise.resolve();
    if (flushing) { again = true; return flushing; }
    const s = session;
    flushing = (async () => {
      do {
        again = false;
        const p = readPending(s.uid);
        for (const id of p.del) {
          if (s !== session) return;
          await call(s, 'DELETE', docUrl(s.uid, id));
          pendingEdit(s.uid, (q) => { q.del = q.del.filter((x) => x !== id); });
        }
        for (const id of p.save) {
          if (s !== session) return;
          const payload = readCache(s.uid, id), at = payload && payload.meta ? payload.meta.updatedAt : null;
          if (payload) {
            try { await upload(s, id, payload); tooBig.delete(id); } catch (e) { if (!e.tooBig) throw e; tooBig.set(id, e.message); }
          }
          // a save made while this one uploaded is newer: leave it queued
          const now = readCache(s.uid, id);
          if (!now || (now.meta && now.meta.updatedAt) === at) pendingEdit(s.uid, (q) => { q.save = q.save.filter((x) => x !== id); });
        }
      } while (again);
      lastError = tooBig.size ? [...tooBig.values()][0] : null;
    })().catch((e) => {
      if (s === session) { lastError = friendly(e); if (!e.signedOut) flushSoon(RETRY_MS); }
    }).finally(() => { flushing = null; status(); });
    return flushing;
  }

  /* ---------- the signed-in account's designs ---------- */
  async function list() {
    const s = session;
    if (!s) return [];
    await flush();
    const local = new Map(cacheList(s.uid).map((m) => [m.id, m]));
    const byDate = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);
    let remote;
    try { remote = await listRemote(s); } catch (e) { if (s === session) { lastError = friendly(e); status(); } return [...local.values()].sort(byDate); }
    const p = readPending(s.uid), out = new Map();
    for (const m of remote) if (!p.del.includes(m.id)) out.set(m.id, m);
    for (const [id, m] of local) {
      if (p.save.includes(id)) { const r = out.get(id); if (!r || (m.updatedAt || 0) >= (r.updatedAt || 0)) out.set(id, m); continue; }
      // deleted from the account on another computer: drop this computer's copy too
      if (!out.has(id)) { try { fs.rmSync(cacheFile(s.uid, id), { force: true }); } catch (e) { /* keep it */ } }
    }
    return [...out.values()].sort(byDate);
  }
  async function load(id) {
    const s = session;
    if (!s) return null;
    const local = readCache(s.uid, id), queued = readPending(s.uid).save.includes(id);
    let remote;
    try { remote = await download(s, id); } catch (e) { if (s === session) { lastError = friendly(e); status(); } return local; }
    if (!remote) return queued ? local : null;
    if (queued && local && ((local.meta && local.meta.updatedAt) || 0) >= (remote.meta.updatedAt || 0)) return local;
    if (queued) pendingEdit(s.uid, (q) => { q.save = q.save.filter((x) => x !== id); }); // the account's copy is newer
    writeAtomic(cacheFile(s.uid, id), JSON.stringify(remote));
    return remote;
  }
  // Saving lands on this computer straight away and uploads in the background. uid may name an account that has
  // just been signed out (a save sent while the profile changed): it waits on this computer for that account.
  function save(uid, id, payload) {
    writeAtomic(cacheFile(uid, id), JSON.stringify(payload));
    pendingEdit(uid, (q) => { if (!q.save.includes(id)) q.save.push(id); q.del = q.del.filter((x) => x !== id); });
    if (session && session.uid === uid) { status(); flushSoon(400); }
    return true;
  }
  async function remove(id) {
    const s = session;
    if (!s) return false;
    const f = cacheFile(s.uid, id);
    if (fs.existsSync(f)) { try { await o.trash(f); } catch (e) { fs.rmSync(f, { force: true }); } }
    pendingEdit(s.uid, (q) => { q.save = q.save.filter((x) => x !== id); if (!q.del.includes(id)) q.del.push(id); });
    tooBig.delete(id);
    status();
    flushSoon(0);
    return true;
  }
  // Copies of Guest designs into the signed-in account, each under a new id. read(id) returns a Guest design.
  function copyIn(ids, read) {
    const s = session;
    if (!s) return 0;
    let n = 0;
    for (const id of ids || []) {
      const d = ID.test(String(id)) && read(id);
      if (!d || !d.project) continue;
      const nid = 'd_' + b64url(crypto.randomBytes(6)).replace(/[^A-Za-z0-9]/g, '').slice(0, 7).toLowerCase();
      if (!ID.test(nid)) continue;
      save(s.uid, nid, Object.assign({}, d, { meta: Object.assign({}, d.meta, { id: nid, updatedAt: Date.now() }) }));
      n++;
    }
    return n;
  }

  loadSession();
  return {
    configured, user, signIn, cancelSignIn, signOut, status, flush, list, load, save, remove, copyIn,
    activeKey: () => (session ? session.uid : 'guest'),
    // an account signed in now, or one that has signed in on this computer before
    knows: (uid) => UID.test(String(uid)) && ((session && session.uid === uid) || fs.existsSync(accDir(uid)))
  };
}

module.exports = { createCloud, readConfig, toValue, fromValue };
