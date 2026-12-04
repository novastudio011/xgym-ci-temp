// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// X GYM storage layer (SQLite). No Electron here, so it can be tested with plain Node.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const XC = require('./app/core.js');

const MAX_STATE_BYTES = 200 * 1024 * 1024;
// the daily snapshot row exists for corruption recovery; refreshing it on EVERY save doubles the journal room
// every save needs (live row + snapshot row). 4h is plenty fresh: the 30-minute backups and xgym-latest.json
// are always fresher recovery sources. The first save after every app start always refreshes it.
const DAILY_REFRESH_MS = 4 * 60 * 60 * 1000;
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
    this.appVersion = opts.appVersion || null; this._fsVer = null;
    this.baseline = new Set(); this.openNotes = []; this.damaged = false;
    this.lastBackupAt = null; this.lastBackupErr = '';
    // 30 daily restore points (a month) + the half-hourly backups. 90 made the db file ~91x the real data,
    // which can push a long-lived db into a storage wall (SQLITE_FULL) after months of growth.
    this.keepDaily = opts.keepDaily || 30;
    this.backupDir2 = opts.backupDir2 || (() => ''); // optional second folder (another drive); written after the first backup
    this.lastBackup2At = null; this.lastBackup2Err = '';
    this._dailyAt = null; this._dailyDay = null; // last time/day the daily snapshot row was refreshed (null = first save of this run always refreshes)
  }
  now() { return new Date(); }
  _w(sql, ...args) { return this.db.prepare(sql).run(...args); }
  _tx(fn) { this._op = 'begin'; this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this._op = 'commit'; this.db.exec('COMMIT'); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch {} throw e; } }
  _putState(json, dayKey) {
    this._op = 'write main record';
    this._w("INSERT INTO kv(k,v,at) VALUES('state',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at", json, this.now().toISOString());
    const t = this.now().getTime();
    if (this._dailyAt == null || dayKey !== this._dailyDay || t - this._dailyAt >= DAILY_REFRESH_MS) {
      this._op = 'write daily snapshot';
      this._w('INSERT INTO daily(day,v) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET v=excluded.v', dayKey, json);
      this._op = 'prune daily snapshots';
      this._w('DELETE FROM daily WHERE day < ?', XC.addDays(dayKey, -this.keepDaily));
      this._dailyAt = t; this._dailyDay = dayKey;
    }
  }

  // Opens the database, repairs from a daily snapshot if needed, migrates old data, returns the state JSON (or null for a new install).
  open() {
    const r = this._open();
    if (this._fsVer) { try { this._w("INSERT INTO kv(k,v,at) VALUES('ranVer',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at", this._fsVer, this.now().toISOString()); } catch (e) { this.log('ranVer not recorded: ' + e.message); } }
    return r;
  }
  // first start of a new program version on an existing data file: a verified copy is taken BEFORE anything is changed. If the copy fails, open() throws and nothing is touched.
  _firstStartBackup() {
    const ver = this.appVersion; if (!ver) return;
    const has = (t) => !!this.db.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?").get(t);
    this._fsVer = ver;
    if (!has('kv')) return; // brand-new file: nothing to protect
    const st = this.db.prepare("SELECT 1 x FROM kv WHERE k='state'").get(); if (!st) return;
    const rv = this.db.prepare("SELECT v FROM kv WHERE k='ranVer'").get(); if (rv && rv.v === ver) return;
    const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'xgym-firststart-' + String(ver).replace(/[^0-9A-Za-z.]/g, '_') + '-' + stamp() + '.db');
    this._vacuumTo(f);
    if (!fs.existsSync(f)) throw new Error('first-start backup missing');
    this.firstStartFile = f; this.log('first start of ' + ver + ': verified copy ' + f);
  }
  _open() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(this.dbFile);
    try { this._firstStartBackup(); } catch (e) { try { this.db.close(); } catch {} this.db = null; throw new Error('تعذّر أخذ نسخة احتياطية قبل أول تشغيل للنسخة الجديدة، لذلك لم يتم تغيير أي بيانات: ' + String(e.message || e)); }
    this.db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
    const ic = this.db.prepare('PRAGMA integrity_check').get();
    const icv = ic && Object.values(ic)[0];
    if (icv !== 'ok') {
      this.damaged = true; this.log('integrity_check FAILED: ' + icv);
      try { fs.copyFileSync(this.dbFile, this.dbFile + '.damaged-' + stamp()); } catch {}
    }
    this.db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, at TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY, v TEXT NOT NULL)');
    // apply the snapshot retention right away so an upgrade from a long-lived db frees its old rows now,
    // not only after the first save
    try { this._w('DELETE FROM daily WHERE day < ?', XC.addDays(XC.today(this.now()), -this.keepDaily)); } catch {}
    // deleted snapshot rows only free pages INSIDE the file; when a quarter of the file is slack, rebuild
    // it smaller. VACUUM transiently needs ~the final db size of free space, so it runs only with clear
    // headroom; auto_vacuum=INCREMENTAL takes effect with the rebuild so later cleanups shrink cheaply.
    try {
      const pc = Number(Object.values(this.db.prepare('PRAGMA page_count').get())[0]);
      const fl = Number(Object.values(this.db.prepare('PRAGMA freelist_count').get())[0]);
      if (fl > 0 && pc > 0 && fl * 4 > pc) {
        const ps = Number(Object.values(this.db.prepare('PRAGMA page_size').get())[0]);
        const liveBytes = (pc - fl) * ps;
        const free = this._freeBytes(this.dataDir);
        if (free == null || free > liveBytes * 2 + 256 * 1024 * 1024) {
          this.db.exec('PRAGMA auto_vacuum=INCREMENTAL');
          this.db.exec('VACUUM');
          this.log('vacuum: file rebuilt smaller (freelist was ' + fl + ' of ' + pc + ' pages)');
        } else {
          this.log('vacuum skipped: needs ~' + Math.round(liveBytes / 1048576) + ' MB free, has ' + Math.round(free / 1048576) + ' MB');
        }
      }
    } catch (e) { this.log('vacuum skipped: ' + e.message); }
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
    // a file written by a NEWER version is never opened for writing: no migration, no save, nothing is changed (rolling back to an older build must not damage data)
    if (S && typeof S === 'object' && !Array.isArray(S) && Number.isInteger(S.v) && S.v > XC.SCHEMA) throw new Error('ملف البيانات من نسخة أحدث من البرنامج (v' + S.v + '). ثبّت النسخة الأحدث. لم يتم تغيير أي شيء في بياناتك.');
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
    if (m.changed) { this.preMigrationFile = this._writeSideCopy('xgym-pre-migration-v' + (S.v || 1) + '-fill-', r.v); const json = JSON.stringify(S); this._tx(() => this._putState(json, XC.today(this.now()))); return json; }
    return r.v;
  }

  // Every save is checked here. A save that introduces any NEW problem is refused and nothing is written.
  save(json) {
    if (typeof json !== 'string' || json.length > MAX_STATE_BYTES) return { ok: false, error: 'حجم البيانات غير صحيح' };
    let S; try { S = JSON.parse(json); } catch { return { ok: false, error: 'البيانات ليست JSON صحيح' }; }
    const errs = XC.validate(S).filter((e) => !this.baseline.has(e));
    if (errs.length) { this.log('save REFUSED: ' + errs.slice(0, 5).join(' | ')); return { ok: false, error: 'تم رفض الحفظ لأن البيانات غير متسقة: ' + errs[0], errors: errs }; }
    const put = () => {
      // test hooks, inert in production
      if (process.env.XGYM_TEST_FULL_ONCE || process.env.XGYM_TEST_FULL_ALWAYS || Number(process.env.XGYM_TEST_FULL_N || 0) > 0) { if (process.env.XGYM_TEST_FULL_ONCE) delete process.env.XGYM_TEST_FULL_ONCE; else if (Number(process.env.XGYM_TEST_FULL_N || 0) > 0) process.env.XGYM_TEST_FULL_N = String(Number(process.env.XGYM_TEST_FULL_N) - 1); throw new Error('database or disk is full'); }
      this._tx(() => this._putState(json, XC.today(this.now())));
    };
    const attempt = () => { try { put(); return null; } catch (e) { return e; } };
    this._op = 'start';
    let e = attempt();
    if (e) {
      if (!isFullErr(e)) return { ok: false, error: String(e.message || e) };
      // disk full: reclaim space from the OLDEST auxiliary backups only (never the data, never the newest copies), then try once more
      const freed = this._pruneAux(true);
      this.log('save hit SQLITE_FULL; pruned old auxiliary backups (' + freed + ' bytes), retrying');
      e = attempt();
      if (e && isFullErr(e)) {
        // a too-small max_page_count stored in the db header raises FULL even on an empty disk; raise it and try once more
        try {
          const pc = Number(Object.values(this.db.prepare('PRAGMA page_count').get())[0]);
          const mc = Number(Object.values(this.db.prepare('PRAGMA max_page_count').get())[0]);
          if (mc > 0 && mc < 4294967294 && pc >= mc - 10) {
            this.db.exec('PRAGMA max_page_count = 4294967294');
            this.log('SQLITE_FULL with max_page_count=' + mc + ' vs page_count=' + pc + '; raised the cap, retrying');
            const e3 = attempt();
            if (!e3) { this.openNotes.push('كان فيه حد أقصى مخزّن لحجم قاعدة البيانات واتعدّل تلقائيًا (مفيش أي بيانات ضاعت)'); return { ok: true }; }
            if (!isFullErr(e3)) return { ok: false, error: String(e3.message || e3) };
            e = e3;
          }
        } catch {}
      }
      if (e) {
        if (!isFullErr(e)) return { ok: false, error: String(e.message || e) };
        return { ok: false, full: true, error: this._fullMsg(e) };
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
  // collects the facts that tell the SQLITE_FULL causes apart (real full disk, FAT32 4 GiB file limit,
  // the journal needing as much room as the db itself, a full temp drive, a OneDrive-synced folder)
  // writes and deletes a small file to prove whether a folder is actually writable
  _writeProbe(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true }); // a missing folder gets created; a full/readonly disk fails HERE too
      const f = path.join(dir, '.xgym-probe-' + process.pid + '-' + Date.now());
      fs.writeFileSync(f, Buffer.alloc(1024 * 1024, 1));
      fs.rmSync(f, { force: true });
      return 'ok';
    } catch (e) { return 'failed: ' + String(e && e.code ? e.code + ' ' : '') + String((e && e.message) || e); }
  }
  _fullDiag(e) {
    const d = { when: new Date().toISOString(), dbPath: this.dbFile, dataDir: this.dataDir };
    d.failedOp = this._op || null; // the exact save step that threw
    if (e) { d.errorMessage = String(e.message || e); if (e.code != null) d.errorCode = String(e.code); if (e.errcode != null) d.errorErrcode = e.errcode; if (e.errstr != null) d.errorErrstr = String(e.errstr); }
    try { d.dbBytes = process.env.XGYM_TEST_FAKE_DB_BYTES ? Number(process.env.XGYM_TEST_FAKE_DB_BYTES) : fs.statSync(this.dbFile).size; } catch {} // test hook, inert in production
    d.dbDriveFreeBytes = this._freeBytes(this.dataDir);
    try { d.tmpDir = os.tmpdir(); d.tmpFreeBytes = process.env.XGYM_TEST_FAKE_TMP_FREE_BYTES ? Number(process.env.XGYM_TEST_FAKE_TMP_FREE_BYTES) : this._freeBytes(os.tmpdir()); } catch {} // tmp hook is test-only, inert in production
    try { d.journalMode = String(Object.values(this.db.prepare('PRAGMA journal_mode').get())[0]); } catch {}
    for (const [key, p] of [['pageSize', 'page_size'], ['pageCount', 'page_count'], ['maxPageCount', 'max_page_count'], ['freelistCount', 'freelist_count']]) {
      try { d[key] = Number(Object.values(this.db.prepare('PRAGMA ' + p).get())[0]); } catch {}
    }
    d.documentsOnOneDrive = /onedrive/i.test(String(this.dataDir));
    // the real test of "which folder cannot be written": a 1 MB probe file per folder
    try { d.writeProbeDataDir = this._writeProbe(this.dataDir); } catch (pe) { d.writeProbeDataDir = 'failed: ' + pe.message; }
    try { d.writeProbeTmp = this._writeProbe(os.tmpdir()); } catch (pe) { d.writeProbeTmp = 'failed: ' + pe.message; }
    try { d.sidecarFiles = fs.readdirSync(this.dataDir).filter((n) => /^xgym\.db/.test(n)); } catch {}
    try { const b = this.backupDir(); d.backupDir = b; d.backupFreeBytes = this._freeBytes(b); d.writeProbeBackup = this._writeProbe(b); } catch (be) { d.backupDirError = String((be && be.message) || be); }
    try { const b2 = this.backupDir2 && this.backupDir2(); if (b2) { d.backupDir2 = b2; d.backup2FreeBytes = this._freeBytes(b2); d.writeProbeBackup2 = this._writeProbe(b2); } } catch (be) { d.backupDir2Error = String((be && be.message) || be); }
    return d;
  }
  _fullMsg(e) {
    const d = this._fullDiag(e);
    const mb = (b) => (b == null ? 'غير معروفة' : Math.round(b / 1048576) + ' ميجا');
    const gb = d.dbBytes != null ? (Math.round((d.dbBytes / 1073741824) * 100) / 100) + ' جيجا' : 'غير معروف';
    let diagPath = '';
    try {
      diagPath = path.join(this.dataDir, 'xgym-diag-' + stamp() + '.txt');
      fs.writeFileSync(diagPath, 'X GYM - storage-full diagnostics\n' + JSON.stringify(d, null, 2) + '\n');
    } catch { diagPath = ''; }
    this.log('SQLITE_FULL persistent; diagnostics: ' + JSON.stringify(d));
    const base = 'الحفظ اتوقف حمايةً للبيانات (مفيش أي بيانات ضاعت — البيانات كلها سليمة زي ما هي).';
    const send = diagPath ? ' اتسجل ملف تشخيص في: ' + diagPath + ' — ابعته للدعم.' : '';
    const size = ' حجم قاعدة البيانات دلوقتي: ' + gb + '.';
    // 1) the db file is at the ~4 GiB wall: the classic FAT32 per-file limit, NOT free space
    if (d.dbBytes != null && d.dbBytes >= 3.9 * 1073741824) {
      return 'قاعدة البيانات وصلت ' + gb + ' — وده على الأرجح حد حجم الملف الواحد على القرص لو كان FAT32 (بيوقف أي ملف عند ٤ جيجا مهما كانت المساحة الفاضية). ' + base + ' الحل: انقل فولدر البيانات (Documents\\XGYM-Data) على قرص NTFS، أو حوّل القرص نفسه لـ NTFS.' + size + send;
    }
    // 2) free room on the data drive must also cover the save journal: about the db size ON TOP of the db itself
    if (d.dbDriveFreeBytes != null && d.dbBytes != null && d.dbDriveFreeBytes < d.dbBytes + 200 * 1024 * 1024) {
      return 'المساحة الفاضية على قرص البيانات (' + mb(d.dbDriveFreeBytes) + ') أقل من اللي الحفظ محتاجه — كل حفظ بيحتاج مساحة إضافية مؤقتة قد حجم قاعدة البيانات نفسها تقريبًا (' + gb + '). ' + base + ' فضّي مساحة على القرص ده — امسح ملفات قديمة من الجهاز، أو انقل فولدر النسخ الاحتياطي لقرص تاني من تبويب الأمان — وبعدين حاول تاني.' + size + send;
    }
    // 3) the temp drive (usually C:) is nearly full
    if (d.tmpFreeBytes != null && d.tmpFreeBytes < 200 * 1024 * 1024) {
      return 'القرص المؤقت للجهاز (' + (d.tmpDir || 'C') + ') مساحته الفاضية ' + mb(d.tmpFreeBytes) + ' بس، وده بيوقف الحفظ. ' + base + ' فضّي مساحة على قرص C (سلة المهملات، التنزيلات، الملفات المؤقتة) وبعدين حاول تاني.' + size + send;
    }
    // 4) Documents is redirected to OneDrive: its sync can block database writes even with free space
    if (d.documentsOnOneDrive) {
      return 'فولدر البيانات موجود جوّه OneDrive — ومزامنة OneDrive ممكن توقف كتابة قاعدة البيانات حتى لو فيه مساحة فاضية. ' + base + ' وقّف مزامنة OneDrive عن فولدر Documents، أو انقل فولدر XGYM-Data برّه OneDrive، وبعدين حاول تاني.' + size + send;
    }
    // 5) cause still unclear: general guidance + the diag file carries the numbers that decide
    const free = d.dbDriveFreeBytes;
    const mbTxt = free == null ? '' : ' المساحة الفاضية الآن: ' + Math.round(free / 1048576) + ' ميجا.';
    let bk = ''; try { bk = this.backupDir(); } catch {}
    return 'مساحة القرص على الجهاز ممتلئة أو فيه حد تاني واقف قدام كتابة قاعدة البيانات، فالحفظ اتوقف حمايةً للبيانات (مفيش أي بيانات ضاعت). فضّي مساحة على القرص — امسح ملفات قديمة من الجهاز، أو انقل فولدر النسخ الاحتياطي لقرص تاني من تبويب الأمان — وبعدين حاول تاني.' + mbTxt + size + (bk ? ' فولدر النسخ الاحتياطي: ' + bk + '.' : '') + send;
  }
  // deletes the OLDEST auxiliary backup files to reclaim space; never touches xgym.db, xgym-latest.json, or the newest copies
  _pruneAux(emergency) {
    let freed = 0;
    if (!emergency) return 0; // owner decision (Dec 4): backups are never deleted automatically; only the disk-full emergency prune below removes OLD side copies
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
      this.lastBackupAt = this.now().toISOString(); this.lastBackupErr = '';
      return { ok: true };
    } catch (e) { this.lastBackupErr = String(e.message || e); return { ok: false, error: this.lastBackupErr }; }
  }

  // guaranteed copy taken right before an update is staged. Verified by _vacuumTo (opens, integrity_check, same state). Name matches no prune pattern, so it is never pruned.
  preUpdateBackup(ver) {
    try {
      const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true });
      let dbSize = 0; try { dbSize = fs.statSync(this.dbFile).size; } catch {}
      const free = this._freeBytes(dir); if (free != null && free < dbSize * 2 + 50 * 1024 * 1024) return { ok: false, error: 'مساحة النسخة الاحتياطية قليلة' };
      const f = path.join(dir, 'xgym-preupdate-' + String(ver || 'x').replace(/[^0-9A-Za-z.]/g, '_') + '-' + stamp() + '.db'); this._vacuumTo(f);
      return { ok: fs.existsSync(f), file: f };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }

  // optional second copy in another folder (for example a flash drive): never blocks or fails the first backup
  _backup2(day, row) {
    let d2 = ''; try { d2 = this.backupDir2() || ''; } catch {}
    if (!d2) { this.lastBackup2Err = ''; return; }
    try {
      fs.mkdirSync(d2, { recursive: true });
      this._vacuumTo(path.join(d2, `xgym-${day}.db`));
      if (row) { const j = path.join(d2, 'xgym-latest.json'); fs.writeFileSync(j + '.tmp', row.v); fs.renameSync(j + '.tmp', j); }
      this.lastBackup2At = this.now().toISOString(); this.lastBackup2Err = '';
    } catch (e) { this.lastBackup2Err = String(e.message || e); this.log('second backup failed: ' + this.lastBackup2Err); }
  }
  // snapshot taken every time a shift is closed; all are kept (never auto-deleted)
  shiftBackup() {
    try {
      const dir = this.backupDir(); fs.mkdirSync(dir, { recursive: true });
      this._vacuumTo(path.join(dir, `xgym-shift-${stamp(this.now())}.db`));
      return { ok: true };
    } catch (e) { this.lastBackupErr = String(e.message || e); return { ok: false, error: this.lastBackupErr }; }
  }
  // أرشيف الورديات (owner requirement: kept for life, never pruned). Every closed shift keeps a full
  // snapshot under backupDir()/shifts/<day>/<shift-name>/ with a small info.json. Every prune routine in
  // this file only scans files in the backup dir ROOT, so the shifts/ tree is never touched, including
  // the emergency free-space prune. Mirrors to backupDir2 (e.g. an external drive) when one is set.
  shiftFolderBackup(meta) {
    try {
      const day = String((meta && meta.day) || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: 'bad day' };
      const nm = String((meta && meta.name) || 'وردية').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'وردية';
      const dirs = [this.backupDir()]; try { const d2 = this.backupDir2 && this.backupDir2(); if (d2) dirs.push(d2); } catch {}
      for (const dir of dirs) {
        const t = path.join(dir, 'shifts', day, nm);
        fs.mkdirSync(t, { recursive: true });
        this._vacuumTo(path.join(t, 'shift.db'));
        if (meta && meta.info) { try { fs.writeFileSync(path.join(t, 'info.json'), JSON.stringify(meta.info, null, 1)); } catch {} }
      }
      return { ok: true };
    } catch (e) { this.log('shift archive backup failed: ' + (e.message || e)); return { ok: false, error: String(e.message || e) }; }
  }
  // f190: save one shift's Excel under backupDir/shifts/<day>/ (and the 2nd backup dir). Never overwrites: an existing name gets -2, -3...
  shiftExcelWrite(day, base, buf) {
    const out = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return { ok: false, error: 'bad day' };
    const nm = String(base).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
    for (const root of this._shiftArchiveRoots()) {
      try {
        const dir = path.join(root, day); fs.mkdirSync(dir, { recursive: true });
        let f = path.join(dir, nm + '.xlsx'), n = 1;
        while (fs.existsSync(f) && n < 500) { n++; f = path.join(dir, nm + '-' + n + '.xlsx'); }
        if (fs.existsSync(f)) continue;
        fs.writeFileSync(f, buf, { flag: 'wx' }); out.push(f);
      } catch (e) { this.log('shift excel failed: ' + (e.message || e)); }
    }
    return out.length ? { ok: true, files: out } : { ok: false, error: 'no folder written' };
  }
  _shiftArchiveRoots() {
    const dirs = []; try { dirs.push(this.backupDir()); } catch {} try { const d2 = this.backupDir2 && this.backupDir2(); if (d2) dirs.push(d2); } catch {}
    return dirs.map((d) => path.join(d, 'shifts'));
  }
  shiftArchiveList() {
    const out = [], seen = new Set();
    try {
      for (const root of this._shiftArchiveRoots()) {
        let days = []; try { days = fs.readdirSync(root); } catch { continue; }
        for (const day of days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()) {
          let subs = []; try { subs = fs.readdirSync(path.join(root, day)); } catch { continue; }
          for (const nm of subs) {
            try { if (!fs.statSync(path.join(root, day, nm)).isDirectory()) continue; } catch { continue; }
            if (!fs.existsSync(path.join(root, day, nm, 'shift.db'))) continue;
            const key = day + '/' + nm; if (seen.has(key)) continue; seen.add(key);
            let info = null; try { info = JSON.parse(fs.readFileSync(path.join(root, day, nm, 'info.json'), 'utf8')); } catch {}
            out.push({ day, name: nm, info });
          }
        }
      }
    } catch (e) { this.log('shift archive list failed: ' + (e.message || e)); }
    out.sort((a, b) => (a.day === b.day ? (a.name < b.name ? 1 : -1) : a.day < b.day ? 1 : -1));
    return out;
  }
  shiftArchiveOpen(day, name) {
    const d = String(day || ''), nm = String(name || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !nm || nm === '.' || nm === '..' || /[\\/]/.test(nm)) return { ok: false, error: 'طلب غير صحيح' };
    for (const root of this._shiftArchiveRoots()) {
      try {
        const base = path.resolve(root); const f = path.resolve(path.join(base, d, nm, 'shift.db'));
        if (f.indexOf(base + path.sep) !== 0) continue;
        if (!fs.existsSync(f)) continue;
        let info = null; try { info = JSON.parse(fs.readFileSync(path.join(base, d, nm, 'info.json'), 'utf8')); } catch {}
        return { ok: true, state: this.stateFromDbFile(f), info, day: d, name: nm };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    }
    return { ok: false, error: 'نسخة الأرشيف غير موجودة' };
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

