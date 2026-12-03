// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// Login with three fixed accounts chosen from a selector: Admin (manager), S3 (cashier) and F1 (fridge cashier). Each is checked with its own password.
// Passwords are never stored, only scrypt hashes with a random salt. Everything here runs in the main process.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const KEYLEN = 64;
const MSG_BAD = 'كلمة المرور غير صحيحة.';
const DELAYS = [0, 0, 0, 5000, 30000, 300000]; // after 3 wrong tries: 5 s, 30 s, 5 min
const ACCOUNTS = { admin: { role: 'manager', initial: '9630' }, S3: { role: 'cashier', initial: '2580' }, F1: { role: 'fridge', initial: '3690' } };

function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, KEYLEN, SCRYPT); }
function makeRecord(pw) {
  const salt = crypto.randomBytes(16);
  return { algo: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: salt.toString('base64'), hash: hashPw(pw, salt).toString('base64'), changedAt: null, mustChange: true };
}
function matches(rec, pw) { return crypto.timingSafeEqual(hashPw(pw, Buffer.from(rec.salt, 'base64')), Buffer.from(rec.hash, 'base64')); }

class Auth {
  constructor({ file, log, now }) { this.file = file; this.log = log || (() => {}); this.now = now || Date.now; this.user = null; this.fails = 0; this.lockUntil = 0; this.users = null; }
  get authed() { return !!this.user; }
  get role() { return this.user ? ACCOUNTS[this.user].role : null; }
  load() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') this.log('auth file unreadable'); }
    this._loadLock();
    const ok = d && d.users && Object.keys(ACCOUNTS).every((u) => d.users[u] && d.users[u].hash && d.users[u].salt);
    if (ok) { this.users = d.users; return; }
    this.users = {};
    // accounts already in the file keep their exact records: a two-account file from the previous build keeps BOTH passwords; only missing accounts are created
    const keep = (u) => (d && d.users && d.users[u] && d.users[u].hash && d.users[u].salt) ? d.users[u] : null;
    // a one-account file from the previous build keeps its password for admin
    const old = d && d.hash && d.salt ? d : null;
    for (const u of Object.keys(ACCOUNTS)) this.users[u] = keep(u) || (u === 'admin' && old ? { algo: 'scrypt', N: old.N, r: old.r, p: old.p, salt: old.salt, hash: old.hash, changedAt: old.changedAt || null, mustChange: !!old.mustAdvise } : makeRecord(ACCOUNTS[u].initial));
    this._write(this.users);
  }
  _write(users) { // temp file + fsync + atomic rename: the file is either the old or the new version, never half-written
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp', fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, JSON.stringify({ v: 2, users })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.file);
  }
  mustChange() { return !!(this.user && !this.switched && this.users[this.user].mustChange); }
  // manager hands the screen to the cashier without a restart; coming back needs the admin password (login)
  switchToCashier() { if (this.role !== 'manager') return { ok: false, error: 'غير مصرح.' }; this.user = 'S3'; this.switched = true; this.log('switch manager -> cashier'); return { ok: true, role: 'cashier', user: 'S3' }; }
  state() { return { authed: this.authed, role: this.role, user: this.user, mustChange: this.mustChange() }; }
  // the failed-attempt counter survives closing and reopening the app (a restart no longer resets the delay)
  _loadLock() {
    try { const l = JSON.parse(fs.readFileSync(this.file + '.lock', 'utf8')); const f = Number(l.fails), u = Number(l.lockUntil);
      if (Number.isInteger(f) && f >= 0 && f < 1e6) this.fails = f;
      const max = this.now() + DELAYS[DELAYS.length - 1]; if (Number.isFinite(u)) this.lockUntil = Math.min(u, max); } catch (e) { if (e.code !== 'ENOENT') this.log('lock file unreadable'); }
  }
  _saveLock() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = this.file + '.lock.tmp'; fs.writeFileSync(tmp, JSON.stringify({ fails: this.fails, lockUntil: this.lockUntil })); fs.renameSync(tmp, this.file + '.lock'); } catch (e) { this.log('lock file write failed'); } }
  _fail() { this.fails++; const d = DELAYS[Math.min(this.fails, DELAYS.length - 1)]; if (d) this.lockUntil = this.now() + d; this._saveLock(); }
  login(user, pw) {
    if (typeof user !== 'string' || !Object.prototype.hasOwnProperty.call(ACCOUNTS, user)) return { ok: false, error: MSG_BAD };
    if (typeof pw !== 'string' || !pw) return { ok: false, error: 'أدخل كلمة المرور.' };
    if (pw.length > 128) return { ok: false, error: MSG_BAD };
    const t = this.now();
    if (t < this.lockUntil) { const w = Math.ceil((this.lockUntil - t) / 1000); return { ok: false, locked: true, wait: w, error: 'محاولات كثيرة. انتظر ' + w + ' ثانية ثم حاول مرة أخرى.' }; }
    const hit = matches(this.users[user], pw) ? user : null; // the chosen account is checked with its own password only
    if (!hit) { this._fail(); this.log('login failed (' + this.fails + ')'); return { ok: false, error: MSG_BAD }; }
    this.fails = 0; this.lockUntil = 0; this._saveLock(); this.user = hit; this.switched = false; this.log('login ok role=' + this.role);
    return { ok: true, role: this.role, user: hit, mustChange: this.mustChange() };
  }
  logout() { this.user = null; this.switched = false; this.log('logout'); return { ok: true }; }
  _checkNew(nw, conf, otherPw) {
    if (nw.length < 8) return 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.';
    if (nw.length > 128) return 'كلمة المرور الجديدة طويلة جدًا.';
    if (nw !== conf) return 'تأكيد كلمة المرور غير مطابق.';
    return null;
  }
  // a user changes their own password
  changePassword(cur, nw, conf) {
    if (!this.authed) return { ok: false, error: 'يجب تسجيل الدخول أولًا.' };
    if ([cur, nw, conf].some((x) => typeof x !== 'string')) return { ok: false, error: 'بيانات غير صالحة.' };
    if (!cur) return { ok: false, error: 'أدخل كلمة المرور الحالية.' };
    if (this.now() < this.lockUntil) return { ok: false, error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.' };
    const me = this.users[this.user];
    if (!matches(me, cur)) { this._fail(); this.log('change password: wrong current'); return { ok: false, error: 'كلمة المرور الحالية غير صحيحة.' }; }
    this.fails = 0; this._saveLock();
    const e = this._checkNew(nw, conf); if (e) return { ok: false, error: e };
    if (nw === cur) return { ok: false, error: 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.' };
    for (const u of Object.keys(ACCOUNTS)) { if (u !== this.user && matches(this.users[u], nw)) return { ok: false, error: 'اختر كلمة مرور مختلفة.' }; }
    return this._store(this.user, nw);
  }
  // the manager sets the cashier password (needs the manager's own current password too)
  resetCashier(cur, nw, conf) {
    if (this.role !== 'manager') return { ok: false, error: 'غير مصرح.' };
    if ([cur, nw, conf].some((x) => typeof x !== 'string') || !cur) return { ok: false, error: 'أدخل كلمة مرور المدير الحالية.' };
    if (this.now() < this.lockUntil) return { ok: false, error: 'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.' };
    if (!matches(this.users[this.user], cur)) { this._fail(); return { ok: false, error: 'كلمة مرور المدير غير صحيحة.' }; }
    this.fails = 0; this._saveLock();
    const e = this._checkNew(nw, conf); if (e) return { ok: false, error: e };
    if (matches(this.users[this.user], nw)) return { ok: false, error: 'اختر كلمة مرور مختلفة عن كلمة مرور المدير.' };
    const r = this._store('S3', nw, true); if (r.ok) this.log('cashier password reset by manager'); return r;
  }
  _store(user, nw, force) {
    const rec = makeRecord(nw); rec.changedAt = new Date(this.now()).toISOString(); rec.mustChange = !!force; // a reset by the manager must be changed by the cashier at next login
    const next = { ...this.users, [user]: rec };
    try { this._write(next); } catch (e) { this.log('password write failed: ' + e.code); return { ok: false, error: 'تعذر حفظ كلمة المرور الجديدة. لم يتغير شيء.' }; }
    this.users = next; this.log('password changed for ' + user);
    return { ok: true };
  }
}
module.exports = { Auth, MSG_BAD, ACCOUNTS };

