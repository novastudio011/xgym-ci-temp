const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const X = require('../app/core.js');
const { Store } = require('../store.js');
const rand = (n) => crypto.randomBytes(n);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-t-'));
function mk(dir) { const bk = path.join(dir, 'bk'); return new Store({ dataDir: path.join(dir, 'data'), backupDir: () => bk, log: () => {} }); }
function build(n = 3) {
  const S = X.newState(); let t = new Date('2026-11-02T09:00:00+02:00').getTime(); const c = () => ({ now: new Date((t += 60000)), rand });
  for (let i = 0; i < n; i++) X.addMember(S, { name: 'عضو ' + i + ' تجريبي', phone: '0100' + String(1000000 + i) }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'س', open: '100' }, c());
  S.mem.forEach((m) => X.sell(S, { mem: m.id, plan: 1, start: '2026-11-02', disc: '0', paid: '400', method: 'نقدي' }, c()));
  return S;
}

test('new install: open, save, close, reopen = same data (restart persistence)', () => {
  const d = tmp(); let st = mk(d); assert.equal(st.open(), null);
  const S = build(); assert.deepEqual(st.save(JSON.stringify(S)), { ok: true }); st.close();
  st = mk(d); const back = JSON.parse(st.open()); assert.deepEqual(back, S); st.close();
});

test('save refuses inconsistent data and writes nothing', () => {
  const d = tmp(); const st = mk(d); st.open(); const S = build(); st.save(JSON.stringify(S));
  const good = st.readState();
  for (const mut of [(T) => { T.pays[0].amt = -1; }, (T) => { T.pays[0].amt = 12.345; }, (T) => { T.pays.push({ ...T.pays[0], id: 99999 }); T.seq = 99999; T.pays[T.pays.length - 1].amt = 99999; },
    (T) => { T.exp.push({ id: T.seq + 1, cat: 'x', amt: -5, date: '2026-11-02', ok: true }); T.seq++; }, (T) => { T.subs[0].qr = T.subs[1].qr; },
    (T) => { T.shifts.push({ id: T.seq + 1, cashier: 'x', open: 0, opened: T.shifts[0].opened, closed: false, tx: [] }); T.seq++; }]) {
    const T = JSON.parse(good); mut(T); const r = st.save(JSON.stringify(T)); assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(st.readState(), good);
  }
  assert.equal(st.save('[]').ok, false); assert.equal(st.save('null').ok, false); assert.equal(st.save('{not json').ok, false); assert.equal(st.save(12345).ok, false);
  assert.equal(st.readState(), good); st.close();
});

test('duplicate refund / refund over original / unknown original cannot be saved even if the screen is bypassed', () => {
  const d = tmp(); const st = mk(d); st.open(); const S = build(); const c = { now: new Date('2026-11-03T10:00:00+02:00'), rand };
  X.refund(S, { pay: S.pays[0].id, why: 'x' }, c); assert.equal(st.save(JSON.stringify(S)).ok, true);
  const T = JSON.parse(JSON.stringify(S)); const r1 = T.pays.find((p) => p.ref);
  T.pays.push({ ...r1, id: ++T.seq }); assert.equal(st.save(JSON.stringify(T)).ok, false);
  const U = JSON.parse(JSON.stringify(S)); U.pays.find((p) => p.ref).amt = -500; assert.equal(st.save(JSON.stringify(U)).ok, false);
  const V = JSON.parse(JSON.stringify(S)); V.pays.find((p) => p.ref).ref = 424242; assert.equal(st.save(JSON.stringify(V)).ok, false);
  st.close();
});

test('legacy database (old build, real SQLite file) migrates; original copy kept; data intact; second open is clean', () => {
  const src = '/tmp/aud/X-GYM-audit/database/xgym-demo.db';
  if (!fs.existsSync(src)) return;
  const d = tmp(); fs.mkdirSync(path.join(d, 'data')); fs.copyFileSync(src, path.join(d, 'data', 'xgym.db'));
  const old = JSON.parse(new DatabaseSync(src, { readOnly: true }).prepare("select v from kv where k='state'").get().v);
  let st = mk(d); const json = st.open(); const S = JSON.parse(json);
  assert.equal(S.v, X.SCHEMA); for (const k of ['mem', 'subs', 'pays', 'shifts', 'exp', 'att']) assert.equal(S[k].length, old[k].length, k);
  assert.ok(fs.readdirSync(path.join(d, 'bk')).some((n) => n.startsWith('xgym-pre-migration')), 'pre-migration copy exists');
  const pre = fs.readdirSync(path.join(d, 'bk')).find((n) => n.startsWith('xgym-pre-migration'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'bk', pre), 'utf8')), old); // untouched copy of the original
  assert.equal(st.save(json).ok, true); // app keeps working on legacy data
  st.close(); st = mk(d); assert.equal(st.open(), json); st.close();
});

test('corrupt state row is repaired from the daily snapshot', () => {
  const d = tmp(); let st = mk(d); st.open(); const S = build(); st.save(JSON.stringify(S)); st.db.prepare("UPDATE kv SET v='{broken' WHERE k='state'").run(); st.close();
  st = mk(d); const j = st.open(); assert.deepEqual(JSON.parse(j), S); st.close();
});

test('backup: verified .db copies, latest.json, and the copy opens with the same state', () => {
  const d = tmp(); const st = mk(d); st.open(); const S = build(); st.save(JSON.stringify(S));
  assert.equal(st.doBackup().ok, true);
  const files = fs.readdirSync(path.join(d, 'bk')); assert.ok(files.some((n) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(n))); assert.ok(files.includes('xgym-latest.json'));
  const f = files.find((n) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(n));
  const c = new DatabaseSync(path.join(d, 'bk', f), { readOnly: true }); assert.deepEqual(JSON.parse(c.prepare("select v from kv where k='state'").get().v), S); c.close();
  assert.ok(!files.some((n) => n.endsWith('.tmp')));
  const bad = new Store({ dataDir: path.join(d, 'data'), backupDir: () => path.join(d, 'data', 'xgym.db', 'sub'), log: () => {} }); bad.db = st.db;
  assert.equal(bad.doBackup().ok, false); assert.ok(bad.lastBackupErr); st.close();
});

test('restore: valid file works, safety copies are made, data verified; state replaced atomically', () => {
  const d = tmp(); const st = mk(d); st.open(); const A = build(3); st.save(JSON.stringify(A));
  const B = build(5); const p = st.restorePrepare(JSON.stringify(B)); assert.equal(p.ok, true); assert.equal(p.summary.members, 5);
  const r = st.restoreApply(p.state); assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(st.readState()), JSON.parse(p.state));
  const files = fs.readdirSync(path.join(d, 'bk')); assert.ok(files.some((n) => n.startsWith('xgym-pre-restore-') && n.endsWith('.db'))); const js = files.find((n) => n.startsWith('xgym-pre-restore-') && n.endsWith('.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'bk', js), 'utf8')), A); // the old data is recoverable
  assert.equal(st.save(st.readState()).ok, true); st.close();
});

test('restore: invalid / malicious / incompatible backups are rejected and nothing changes', () => {
  const d = tmp(); const st = mk(d); st.open(); const A = build(); st.save(JSON.stringify(A)); const before = st.readState();
  const G = () => JSON.parse(JSON.stringify(A));
  const cases = {
    empty: '', notjson: '{oops', array: '[]', number: '5', nullv: 'null', wrongapp: JSON.stringify({ hello: 'x' }),
    fourkeysOnly: JSON.stringify({ mem: [1], subs: [], pays: [], plans: [] }),
    futureSchema: JSON.stringify({ ...G(), v: 99 }),
    negativePay: (() => { const T = G(); T.pays[0].amt = -400; return JSON.stringify(T); })(),
    orphanPay: (() => { const T = G(); T.pays[0].sub = 777; return JSON.stringify(T); })(),
    dupIds: (() => { const T = G(); T.mem[1].id = T.mem[0].id; return JSON.stringify(T); })(),
    xssQr: (() => { const T = G(); T.subs[0].qr = '<img src=x onerror=alert(1)>'; return JSON.stringify(T); })(),
    xssDate: (() => { const T = G(); T.subs[0].end = '</td><script>alert(1)</script>'; return JSON.stringify(T); })(),
    badTypes: (() => { const T = G(); T.mem = 'x'; return JSON.stringify(T); })(),
    nanAmount: '{"mem":[],"plans":[],"subs":[],"pays":[{"id":1,"amt":1e999}]}',
    dupRefund: (() => { const T = G(); const c = { now: new Date('2026-11-03T10:00:00+02:00'), rand }; X.refund(T, { pay: T.pays[0].id, why: 'x' }, c); const r = T.pays.find((p) => p.ref); T.pays.push({ ...r, id: ++T.seq }); return JSON.stringify(T); })(),
  };
  for (const [name, text] of Object.entries(cases)) { const p = st.restorePrepare(text); assert.equal(p.ok, false, 'case ' + name); assert.ok(p.errors.length, name); }
  assert.equal(st.readState(), before); // nothing was touched
  // a counter that is too low is a repairable defect: it is raised to the highest id (no collisions), not rejected
  { const T = G(); T.seq = 5; const p = st.restorePrepare(JSON.stringify(T)); assert.equal(p.ok, true); const R = JSON.parse(p.state); assert.ok(R.seq >= Math.max(...R.pays.map((x) => x.id), ...R.subs.map((x) => x.id))); }
  // a legacy file missing settings/log is accepted and repaired (not crashed)
  const L = G(); delete L.settings; delete L.log; delete L.v; assert.equal(st.restorePrepare(JSON.stringify(L)).ok, true);
  st.close();
});

test('performance with a realistic year: 3000 members, 3500 subs, 9000 payments', () => {
  const S = X.newState(); let t = new Date('2026-01-01T09:00:00+02:00').getTime(); const c = () => ({ now: new Date((t += 4000)), rand });
  for (let i = 0; i < 3000; i++) X.addMember(S, { name: 'عضو رقم ' + i, phone: '01' + String(100000000 + i) }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'س', open: '0' }, c());
  for (let i = 0; i < 3500; i++) { const m = S.mem[i % 3000]; const st = X.addDays('2026-01-01', Math.floor(i / 12) * 31 % 330 + (i >= 3000 ? 40 : 0)); const r = X.sell(S, { mem: m.id, plan: 1, start: st, disc: '0', paid: '150', method: 'نقدي' }, c()); if (r.ok) { X.collect(S, { sub: r.sub.id, amt: '100', method: 'InstaPay' }, c()); X.collect(S, { sub: r.sub.id, amt: '150', method: 'نقدي' }, c()); } }
  const bytes = JSON.stringify(S).length; console.log('  state size MB', (bytes / 1e6).toFixed(2), 'subs', S.subs.length, 'pays', S.pays.length);
  const t1 = Date.now(); const errs = X.validate(S); const tv = Date.now() - t1; assert.deepEqual(errs, []);
  const t2 = Date.now(); X.report(S, '2026-01-01', '2026-12-31', new Date(t)); const tr = Date.now() - t2;
  const d = tmp(); const st = mk(d); st.open(); const t3 = Date.now(); assert.equal(st.save(JSON.stringify(S)).ok, true); const ts = Date.now() - t3;
  const t4 = Date.now(); assert.equal(st.doBackup().ok, true); const tb = Date.now() - t4;
  console.log(`  validate ${tv}ms, report ${tr}ms, save(validate+write) ${ts}ms, backup(2 verified copies) ${tb}ms`);
  const K = process.env.CI ? 4 : 1; // shared CI disks vary a lot (Windows runner: save 0.5 s one run, 4.8 s the next); the strict limits stay for local runs
  assert.ok(ts < 3000 * K && tv < 1500 * K && tr < 1000 * K, 'too slow'); st.close();
});

test('shift-close backup keeps ALL snapshots (never auto-deleted, owner decision Dec 4); a .db backup can be read and restored through the normal checks', async () => {
  const d = tmp(); const st = mk(d); st.open(); const A = build(4); st.save(JSON.stringify(A));
  for (let i = 0; i < 33; i++) { st.now = () => new Date(Date.UTC(2026, 10, 1, 0, i)); assert.equal(st.shiftBackup().ok, true); }
  const shiftFiles = fs.readdirSync(path.join(d, 'bk')).filter((n) => /^xgym-shift-/.test(n)); assert.equal(shiftFiles.length, 33);
  const B = build(2); assert.equal(st.save(JSON.stringify(B)).ok, true);
  const text = st.stateFromDbFile(path.join(d, 'bk', shiftFiles.sort()[0]));          // an old snapshot (4 members)
  const p = st.restorePrepare(text); assert.equal(p.ok, true); assert.equal(p.summary.members, 4);
  assert.equal(st.restoreApply(p.state).ok, true); assert.equal(JSON.parse(st.readState()).mem.length, 4);
  assert.throws(() => st.stateFromDbFile(path.join(d, 'nothing.db')));
  st.close();
});

test('second backup folder: same verified copy written to another drive; a bad folder reports an error and never breaks the first backup', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xgb2-')), d2 = path.join(d, 'usb');
  const st = new Store({ dataDir: path.join(d, 'data'), backupDir: () => path.join(d, 'bk'), backupDir2: () => d2, log: () => {} }); st.open(); st.save(JSON.stringify(X.newState()));
  assert.ok(st.doBackup().ok); assert.ok(st.lastBackup2At && !st.lastBackup2Err);
  const f = fs.readdirSync(d2); assert.ok(f.some((x) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(x)) && f.includes('xgym-latest.json'));
  assert.strictEqual(st.stateFromDbFile(path.join(d2, f.find((x) => x.endsWith('.db')))), st.readState());
  const blocked = path.join(d, 'afile'); fs.writeFileSync(blocked, 'x'); st.backupDir2 = () => path.join(blocked, 'sub');
  assert.ok(st.doBackup().ok, 'first backup still works'); assert.ok(st.lastBackup2Err, 'error reported'); st.backupDir2 = () => ''; st.doBackup(); assert.strictEqual(st.lastBackup2Err, ''); st.close();
});


test('rollback safety: a file from a NEWER schema is refused (nothing migrated, nothing written); a same-schema gap fill keeps an untouched pre-migration copy', () => {
  const d = tmp(); let st = mk(d); st.open(); const S = build(); st.save(JSON.stringify(S)); const goodJson = st.readState(); st.close();
  // 1) newer schema: hand-write v = SCHEMA+1 straight into the db file
  const dbf = path.join(d, 'data', 'xgym.db'); { const db = new DatabaseSync(dbf); const T = JSON.parse(goodJson); T.v = X.SCHEMA + 1; db.prepare("UPDATE kv SET v=? WHERE k='state'").run(JSON.stringify(T)); db.close(); }
  const before = fs.readFileSync(dbf); st = mk(d);
  assert.throws(() => st.open(), /أحدث من البرنامج/);
  try { st.close(); } catch {}
  { const db = new DatabaseSync(dbf); const v = JSON.parse(db.prepare("SELECT v FROM kv WHERE k='state'").get().v).v; db.close(); assert.equal(v, X.SCHEMA + 1, 'the newer file must keep its own version number'); }
  // 2) same schema but missing newer fields: a copy is written BEFORE the fill
  const d2 = tmp(); let s2 = mk(d2); s2.open(); s2.save(JSON.stringify(build())); s2.close();
  const f2 = path.join(d2, 'data', 'xgym.db'); { const db = new DatabaseSync(f2); const T = JSON.parse(db.prepare("SELECT v FROM kv WHERE k='state'").get().v); delete T.settings; delete T.log; db.prepare("UPDATE kv SET v=? WHERE k='state'").run(JSON.stringify(T)); db.close(); }
  s2 = mk(d2); s2.open(); s2.close();
  const copies = fs.readdirSync(path.join(d2, 'bk')).filter((n) => /^xgym-pre-migration-/.test(n)); assert.ok(copies.length >= 1, 'pre-migration copy missing: ' + fs.readdirSync(path.join(d2, 'bk')).join(','));
});
