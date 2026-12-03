// X GYM offline activation: verify side (goes in the app). Contains NO private key.
// Token format: XG1-<base64url(payload json)>.<base64url(ed25519 signature)>
'use strict';
const DAY = 86400000;
const crypto = require('crypto');

function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64u(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }

// Device code: sha256 of a stable machine id, shown as XXXX-XXXX-XXXX-XXXX.
function deviceCodeFromId(machineId) {
  const h = crypto.createHash('sha256').update('xgym|' + String(machineId)).digest('hex').toUpperCase();
  return h.slice(0, 16).replace(/(.{4})(?=.)/g, '$1-');
}
function normCode(c) { return String(c || '').toUpperCase().replace(/[^0-9A-F]/g, ''); }

function addMonths(iso, n) {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

// term: {unit:'d'|'w'|'m', n:int}. Limits: 1-3650 days, 1-520 weeks, 1-120 months.
const LIMITS = { d: 3650, w: 520, m: 120 };
function parseTerm(s) {
  const m = /^(\d{1,5})([dwm])$/i.exec(String(s || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 10), unit = m[2].toLowerCase();
  if (n < 1 || n > LIMITS[unit]) return null;
  return { n, unit };
}
function addTerm(iso, term) {
  if (term.unit === 'm') return addMonths(iso, term.n);
  return new Date(new Date(iso).getTime() + term.n * (term.unit === 'w' ? 7 : 1) * DAY).toISOString();
}

function parseToken(token) {
  const m = /^XG1-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(token || '').trim());
  if (!m) return null;
  let payload;
  try { payload = JSON.parse(unb64u(m[1]).toString('utf8')); } catch (e) { return null; }
  return { payloadB64: m[1], sig: unb64u(m[2]), payload };
}
function sigOk(parsed, publicKeyPem) {
  try {
    return crypto.verify(null, Buffer.from(parsed.payloadB64, 'ascii'), crypto.createPublicKey(publicKeyPem), parsed.sig);
  } catch (e) { return false; }
}

// state: {lastSeen: ISO, revoked: [kid,...]} kept by the app. Returns {ok, reason, info, state}
function checkActivation(token, opts) {
  const { publicKeyPem, deviceCode, now = new Date().toISOString(), state = {} } = opts;
  const st = { lastSeen: state.lastSeen || null, revoked: (state.revoked || []).slice() };
  const out = (ok, reason, info) => {
    const t = new Date(now).getTime();
    if (!st.lastSeen || t > new Date(st.lastSeen).getTime()) st.lastSeen = new Date(t).toISOString();
    return { ok, reason, info: info || null, state: st };
  };
  const p = parseToken(token);
  if (!p || p.payload.t !== 'act') return out(false, 'malformed');
  if (!sigOk(p, publicKeyPem)) return out(false, 'bad-signature');
  const a = p.payload;
  if (normCode(a.dev) !== normCode(deviceCode)) return out(false, 'wrong-device', a);
  if (st.revoked.includes(a.kid)) return out(false, 'revoked', a);
  const nowT = new Date(now).getTime();
  // clock rolled back by more than a day behind the last time the app ran
  if (st.lastSeen && nowT < new Date(st.lastSeen).getTime() - DAY) return out(false, 'clock-back', a);
  if (a.exp && nowT > new Date(a.exp).getTime()) return out(false, 'expired', a);
  const info = Object.assign({}, a, { permanent: !a.exp });
  if (a.exp && a.sx === false) { info.exp = null; info.expiryHidden = true; }
  return out(true, 'ok', info);
}

// Signed revocation code. Applies only to the keys it names (by kid). Returns {ok, state, reason}
function applyRevocation(code, opts) {
  const { publicKeyPem, state = {} } = opts;
  const st = { lastSeen: state.lastSeen || null, revoked: (state.revoked || []).slice() };
  const p = parseToken(String(code || '').replace(/^XR1-/, 'XG1-'));
  if (!p || p.payload.t !== 'rev') return { ok: false, reason: 'malformed', state: st };
  if (!sigOk(p, publicKeyPem)) return { ok: false, reason: 'bad-signature', state: st };
  for (const k of p.payload.kids || []) if (!st.revoked.includes(k)) st.revoked.push(k);
  return { ok: true, reason: 'ok', state: st, kids: p.payload.kids || [] };
}

module.exports = { deviceCodeFromId, normCode, addMonths, parseTerm, addTerm, parseToken, checkActivation, applyRevocation, b64u, unb64u };
