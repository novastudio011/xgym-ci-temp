// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// X GYM storage layer (SQLite). No Electron here, so it can be tested with plain Node.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const XC = require('./app/core.js');

const MAX_STATE_BYTES = 200 * 1024 * 1024;
const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, '-');
const rand = (n) => crypto.randomBytes(n);
// SQLite SQLITE_FULL ("database or disk is full"): the disk holding the data ran out of room
const isFullErr = (e) => /database or disk is full/i.test(String((e && e.message) || e));
// historical attendance rows that an older build allowed (manual entry on an expired member) are warnings, not corruption
const isSoft = (e) => e.startsWith('حضور مسموح بدون');

class Store {
  constructor(opts) {
    this.dataDir = opts.dataDir; this.dbFile = path.join(opts.dataDir, 'xgym.db');
    this.backupDir = opts.backupDir; // function returning the folder
    this.log = opts.log || (() => {});
    this.baseline = new Set(); this.openNotes = []; this.damaged = false;
    this.lastBackupAt = null; this.lastBackupErr = '';
    this.keepDaily = opts.keepDaily || 90;
    this.backupDir2 = opts.backupDir2 || (() => ''); // optional second folder (another drive); written after the first backup
    this.lastBackup2At = null; this.lastBackup2Err = '';
  }
  now() { return new Date(); }
  _w(sql, ...args) { return this.db.prepare(sql).run(...args); }
  _tx(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch {} throw e; } }
  _putState(json, dayKey) {
    this._w("INSERT INTO kv(k,v,at) VALUES('state',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at", json, this.now().toISOString());
    this._w('INSERT INTO daily(day,v) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET v=excluded.v', dayKey, json);
    this._w('DELETE FROM daily WHERE day < ?', XC.addDays(dayKey, -this.keepDaily));
  }

  // Opens the database, repairs from a daily snapshot if needed, migrates old data, returns the state JSON (or null for a new install).
  open() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(this.dbFile);
    this.db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
    const ic = this.db.prepare('PRAGMA integrity_check').get();
    const icv = ic && Object.values(ic)[0];
    if (icv !== 'ok') {
      this.damaged = true; this.log('integrity_check FAILED: ' + icv);
      try { fs.copyFileSync(this.dbFile, this.dbFile + '.damaged-' + stamp()); } catch {}
    }
    this.db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, at TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, v TEXT NOT NULL)');
    let r = this.db.prepare("SELECT v FROM kv WHERE k='state'").get();
    let bad = false;
    if (r) { try { JSON.parse(r.v); } catch { bad = true; } }
    if (bad || (!r && this.db.prepare('SELECT count(*) c FROM daily').get().c > 0)) {
      const d = this.db.prepare('SELECT day, v FROM daily ORDER BY day DESC').all().find((x) => { try { JSON.parse(x.v); return true; } catch { return false; } });
      if (d) { this.log('state missing/corrupt, restored from daily snapshot ' + d.day); this.openNotes.push('restored from daily snapshot ' + d.day); r = { v: d.v }; this._tx(() => this._putState(d.v, XC.today(this.now()))); }
      else if (bad) throw new Error('state is corrupt and no snapshot is readable');
    }
    if (!r) return null;
    let S = JSON.parse(r.v);
    if (S && typeof S === 'object' && !Array.isArray(S) && S.v !== XC.SCHEMA) {
      // old data: keep an untouched copy first, then migrate (migration is safe to run again)
      this.preMigrationFile = this._writeSideCopy('xgym-pre-migration-v' + (S.v || 1) + '-', r.v);
      const m = XC.migrate(S, rand); S = m.S; this.openNotes.push(...m.notes);
      const errs = XC.validate(S); this.baseline = new Set(errs);
      if (errs.length) this.log('after migration ' + errs.length + ' validation issue(s) kept as baseline: ' + errs.slice(0, 5).join(' | '));
      const json = JSON.stringify(S); this._tx(() => this._putState(json, XC.today(this.now())));
      this.log('migrated to schema ' + XC.SCHEMA + ' notes=' + m.notes.length);
      return json;
    }
    const m = XC.migrate(S, rand); // idempotent: only fills gaps
    S = m.S; const errs = XC.validate(S); this.baseline = new Set(errs);
    if (errs.length) this.log('open: ' + errs.length + ' validation issue(s) in stored data (kept as baseline): ' + errs.slice(0, 5).join(' | '));
    if (m.changed) { const json = JSON.stringify(S); this._tx(() => this._putState(json, XC.today(this.now()))); return json; }
    return r.v;
  }

  // Every save is checked here. A save that introduces any NEW problem is refused and nothing is written.
  save(json) {
    if (typeof json !== 'string' || json.length > MAX_STATE_BYTES) return { ok: false, error: 'حجم البيانات غير صحيح' };
    let S; try { S = JSON.parse(json); } catch { return { ok: false, error: 'البيانات ليست JSON صحيح' }; }
    const errs = XC.validate(S).filter((e) => !this.baseline.has(e));
    if (errs.length) { this.log('save REFUSED: ' + errs.slice(0, 5).join(' | ')); return { ok: false, error: 'تم رفض الحفظ لأن البيانات غير متسقة: ' + errs[0], errors: errs }; }
    const put = () => {
      if (process.env.XGYM_TEST_FULL_ONCE || process.env.XGYM_TEST_FULL_ALWAYS) { if (process.env.XGYM_TEST_FULL_ONCE) delete process.env.XGYM_TEST_FULL_ONCE; throw new Error('database or disk is full'); } // test hook, inert in production
      this._tx(() => this._putState(json, XC.today(this.now())));
    };
    try { put(); } catch (e) {
      if (!isFullErr(e)) return { ok: false, error: String(e.message || e) };
      // disk full: reclaim space from the OLDEST auxiliary backups only (never the data, never the newest copies), then try once more
      const freed = this._pruneAux(true);
      this.log('save hit SQLITE_FULL; pruned old auxiliary backups (' + freed + ' bytes), retrying');
      try { put(); } catch (e2) {
        if (!isFullErr(e2)) return { ok: false, error: String(e2.message || e2) };
        return { ok: false, full: true, error: this._fullMsg() };
      }
      this.openNotes.push('امتلأت مساحة القرص فاتمسحت أقدم النسخ الاحتياطية الإضافية تلقائيًا (النسخ الحديثة وكل البيانات سليمة)');
    }
    return { ok: true };
  }
  // free bytes on the drive holding a folder (null when the system will not say)
  _freeBytes(dir) {
    if (process.env.XGYM_TEST_FAKE_FREE_BYTES) return Number(process.env.XGYM_TEST_FAKE_FREE_BYTES); // test hook, inert in production
    try { const s = fs.statfsSync(dir || this.dataDir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
  }
  _fullMsg() {
    const free = this._freeBytes(this.dataDir);
    const mb = free == null ? '' : ' المساحة الفاضية الآن: ' + Math.round(free / 1048576) + ' ميجا.';
    let bk = ''; try { bk = this.backupDir(); } catch {}
    return 'مساحة القرص على الجهاز ممتلئة، فالحفظ اتوقف حمايةً للبيانات (مفيش أي بيانات ضاعت). فضّي مساحة على القرص — امسح ملفات قديمة من الجهاز، أو انقل فولدر النسخ الاحتياطي لقرص تاني من تبويب الأمان — وبعدين حاول تاني.' + mb + (bk ? ' فولدر النسخ الاحتياطي: ' + bk : '');
  }
  // deletes the OLDEST auxiliary backup files to reclaim space; never touches xgym.db, xgym-latest.json, or the newest copies
  _pruneAux(emergency) {
    let freed = 0;
    const dirs = []; try { dirs.push(this.backupDir()); } catch {} try { const d2 = this.backupDir2 && this.backupDir2(); if (d2) dirs.push(d2); } catch {}
    for (const dir of dirs) {
      let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
      const groups = [
        [/^xgym-month-\d{4}-\d{2}\.db$/, emergency ? 6 : 24],
        [/^(?:xgym-pre-restore-|xgym-pre-migration)[^]*\.(?:json|db)$/, emergency ? 5 : 10],
      ];
      if (emergency) groups.push([/^xgym-shift-[^]*\.db$/, 10], [/^xgym-\d{4}-\d{2}-\d{2}\.db$/, 30]);
      for (const [re, keep] of groups) {
        const m = names.filter((n) => re.test(n)).sort(); // ISO stamps: oldest first
        for (const n of m.slice(0, Math.max(0, m.length - keep))) {
          try { const f = path.join(dir, n); freed += fs.statSync(f).size; fs.rmSync(f, { force: true }); } catch {}
        }
      }
    }
    return freed;
  }
  readState() { const r = this.db.prepare("SELECT v FROM kv WHERE k='state'").get(); return r ? r.v : null; }

  _writeSideCopy(prefix, text) {
    try { const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, prefix + stamp() + '.json'); fs.writeFileSync(f, text); return f; } catch (e) { this.log('side copy failed ' + e.message); return null; }
  }
  _vacuumTo(file) {
    const tmp = file + '.tmp'; try { fs.rmSync(tmp, { force: true }); } catch {}
    this.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    // verify the copy really opens and holds the same state before it replaces anything
    const c = new DatabaseSync(tmp);
    try {
      const ok = Object.values(c.prepare('PRAGMA integrity_check').get())[0] === 'ok';
      const a = c.prepare("SELECT v FROM kv WHERE k='state'").get(), b = this.db.prepare("SELECT v FROM kv WHERE k='state'").get();
      if (!ok || (a ? a.v : null) !== (b ? b.v : null)) throw new Error('backup copy failed verification');
    } finally { c.close(); }
    fs.renameSync(tmp, file);
  }
  doBackup() {
    try {
      const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true });
      this._pruneAux(false); // keep auxiliary copies bounded: 24 monthlies, 10 side copies
      let dbSize = 0; try { dbSize = fs.statSync(this.dbFile).size; } catch {}
      const free = this._freeBytes(dir);
      if (free != null && free < dbSize * 2 + 100 * 1024 * 1024) {
        // not enough room for a safe full backup: still refresh the small JSON copy, then say it plainly instead of failing half-way
        const row0 = this.db.prepare("SELECT v FROM kv WHERE k='state'").get();
        if (row0) { try { const f0 = path.join(dir, 'xgym-latest.json'); fs.writeFileSync(f0 + '.tmp', row0.v); fs.renameSync(f0 + '.tmp', f0); } catch {} }
        this.lastBackupErr = 'مساحة القرص قليلة (' + Math.round(free / 1048576) + ' ميجا فاضلة)، فاتخطّيت النسخة الكاملة حمايةً للبيانات. فضّي مساحة أو غيّر فولدر النسخ من تبويب الأمان.';
        this.log('backup skipped: low disk space, free=' + free + ' dbSize=' + dbSize);
        return { ok: false, error: this.lastBackupErr };
      }
      const day = XC.today(this.now()), month = day.slice(0, 7);
      for (const name of [`xgym-${day}.db`, `xgym-month-${month}.db`]) this._vacuumTo(path.join(dir, name));
      const row = this.db.prepare("SELECT v FROM kv WHERE k='state'").get();
      if (row) { const f = path.join(dir, 'xgym-latest.json'); fs.writeFileSync(f + '.tmp', row.v); fs.renameSync(f + '.tmp', f); }
      this._backup2(day, row);
      const old = fs.readdirSync(dir).filter((n) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().slice(0, -90);
      old.forEach((n) => fs.rmSync(path.join(dir, n), { force: true }));
      this.lastBackupAt = this.now().toISOString(); this.lastBackupErr = '';
      return { ok: true };
    } catch (e) { this.lastBackupErr = String(e.message || e); return { ok: false, error: this.lastBackupErr }; }
  }

  // optional second copy in another folder (for example a flash drive): never blocks or fails the first backup
  _backup2(day, row) {
    let d2 = ''; try { d2 = this.backupDir2() || ''; } catch {}
    if (!d2) { this.lastBackup2Err = ''; return; }
    try {
      fs.mkdirSync(d2, { recursive: true });
      this._vacuumTo(path.join(d2, `xgym-${day}.db`));
      if (row) { const j = path.join(d2, 'xgym-latest.json'); fs.writeFileSync(j + '.tmp', row.v); fs.renameSync(j + '.tmp', j); }
      fs.readdirSync(d2).filter((n) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().slice(0, -30).forEach((n) => fs.rmSync(path.join(d2, n), { force: true }));
      this.lastBackup2At = this.now().toISOString(); this.lastBackup2Err = '';
    } catch (e) { this.lastBackup2Err = String(e.message || e); this.log('second backup failed: ' + this.lastBackup2Err); }
  }
  // snapshot taken every time a shift is closed; the newest 30 are kept
  shiftBackup() {
    try {
      const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true });
      this._vacuumTo(path.join(dir, `xgym-shift-${stamp(this.now())}.db`));
      fs.readdirSync(dir).filter((n) => /^xgym-shift-.*\.db$/.test(n)).sort().slice(0, -30).forEach((n) => fs.rmSync(path.join(dir, n), { force: true }));
      return { ok: true };
    } catch (e) { this.lastBackupErr = String(e.message || e); return { ok: false, error: this.lastBackupErr }; }
  }
  // reads the saved state out of one of our .db backup files (read only) so it can go through the normal restore checks
  stateFromDbFile(file) {
    const db = new DatabaseSync(file, { readOnly: true });
    try { const r = db.prepare("SELECT v FROM kv WHERE k='state'").get(); if (!r) throw new Error('الملف لا يحتوي بيانات X GYM'); return r.v; } finally { db.close(); }
  }
  // Restore, step 1: read, migrate and fully validate the file. Nothing is changed.
  restorePrepare(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['الملف فارغ'] };
    if (text.length > MAX_STATE_BYTES) return { ok: false, errors: ['الملف كبير جدًا'] };
    let S; try { S = JSON.parse(text); } catch { return { ok: false, errors: ['الملف ليس JSON صحيح'] }; }
    if (!S || typeof S !== 'object' || Array.isArray(S)) return { ok: false, errors: ['الملف ليس نسخة احتياطية من X GYM'] };
    for (const k of ['mem', 'plans', 'subs', 'pays']) if (!Array.isArray(S[k])) return { ok: false, errors: ['الملف ليس نسخة احتياطية من X GYM (ينقصه ' + k + ')'] };
    if (S.v !== undefined && (!Number.isInteger(S.v) || S.v > XC.SCHEMA)) return { ok: false, errors: ['النسخة من إصدار أحدث من البرنامج'] };
    const m = XC.migrate(S, rand); S = m.S;
    const all = XC.validate(S), errors = all.filter((e) => !isSoft(e)), warnings = all.filter(isSoft);
    if (errors.length) return { ok: false, errors };
    return { ok: true, state: JSON.stringify(S), warnings: warnings.length, summary: { members: S.mem.length, subs: S.subs.length, pays: S.pays.length, exp: S.exp.length, shifts: S.shifts.length, att: S.att.length } };
  }
  // Restore, step 2: independent safety copy first, then an all-or-nothing swap, then verification.
  restoreApply(json) {
    const before = this.readState();
    const safeDb = path.join(this.backupDir(), 'xgym-pre-restore-' + stamp() + '.db');
    try { fs.mkdirSync(this.backupDir(), { recursive: true }); this._vacuumTo(safeDb); } catch (e) { return { ok: false, error: 'تعذر أخذ نسخة أمان قبل الاسترجاع: ' + e.message }; }
    if (before) this._writeSideCopy('xgym-pre-restore-', before);
    try {
      this._tx(() => this._putState(json, XC.today(this.now())));
      const back = this.readState();
      if (back !== json) throw new Error('verification after restore failed');
      if (XC.validate(JSON.parse(back)).filter((e) => !isSoft(e)).length) throw new Error('restored data failed validation');
    } catch (e) {
      try { if (before) this._tx(() => this._putState(before, XC.today(this.now()))); } catch {}
      return { ok: false, error: 'فشل الاسترجاع والبيانات القديمة كما هي: ' + e.message };
    }
    this.baseline = new Set(XC.validate(JSON.parse(json))); this.log('restore applied; safety copy ' + safeDb);
    return { ok: true, safetyCopy: safeDb, state: json };
  }
  close() { try { this.db.close(); } catch {} }
}
module.exports = { Store };

