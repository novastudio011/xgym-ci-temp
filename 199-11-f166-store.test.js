// f166: SQLITE_FULL forensics — which save step threw, extended error fields, real write-probes
// per folder, sidecar files, and the max_page_count auto-heal. The hooks used here are test-only.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XC = require('../app/core.js');
const { Store } = require('../store.js');

const ctx = { now: new Date(), rand: (n) => require('crypto').randomBytes(n) };
const mk = () => { const S = XC.newState(); const rp = XC.addPlan(S, { name: 'شهري', price: '400', days: '30', sessions: '' }, ctx); assert.equal(rp.ok, true, 'plan'); const rm = XC.addMember(S, { name: 'عضو تجريبي', phone: '01000000001' }, ctx); assert.equal(rm.ok, true, 'member'); return S; };
const readDiag = (dir) => {
  const f = fs.readdirSync(dir).filter((n) => n.startsWith('xgym-diag-')).sort().pop();
  const txt = fs.readFileSync(path.join(dir, f), 'utf8');
  return JSON.parse(txt.slice(txt.indexOf('{')));
};
const cleanEnv = () => { delete process.env.XGYM_TEST_FULL_ONCE; delete process.env.XGYM_TEST_FULL_ALWAYS; delete process.env.XGYM_TEST_FULL_N; };

test('a persistent FULL names the failing step and the raw error in the diag file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-f166a-'));
  const s = new Store({ dataDir: dir, backupDir: () => path.join(dir, 'bk'), now: () => new Date() });
  s.open(); assert.ok(s.save(JSON.stringify(mk())).ok);
  process.env.XGYM_TEST_FULL_ALWAYS = '1';
  const sv = s.save(JSON.stringify(mk()));
  assert.equal(sv.ok, false); assert.equal(sv.full, true);
  const d = readDiag(dir);
  assert.equal(d.failedOp, 'start'); // the test hook throws before the transaction starts
  assert.match(d.errorMessage, /database or disk is full/);
  cleanEnv(); s.close();
});

test('the diag file carries real write-probe results, sidecars and page facts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-f166b-'));
  const s = new Store({ dataDir: dir, backupDir: () => path.join(dir, 'bk'), now: () => new Date() });
  s.open(); assert.ok(s.save(JSON.stringify(mk())).ok);
  process.env.XGYM_TEST_FULL_ALWAYS = '1';
  s.save(JSON.stringify(mk()));
  const d = readDiag(dir);
  assert.equal(d.writeProbeDataDir, 'ok');
  assert.equal(d.writeProbeTmp, 'ok');
  assert.equal(d.writeProbeBackup, 'ok');
  assert.ok(Array.isArray(d.sidecarFiles) && d.sidecarFiles.includes('xgym.db'));
  assert.equal(d.maxPageCount, 4294967294); // untouched db: the SQLite default cap
  assert.ok(d.pageCount > 0 && d.pageSize > 0);
  assert.ok(typeof d.freelistCount === 'number');
  cleanEnv(); s.close();
});

test('a too-small max_page_count in the db header is raised and the save then succeeds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-f166c-'));
  const s = new Store({ dataDir: dir, backupDir: () => path.join(dir, 'bk'), now: () => new Date() });
  s.open(); assert.ok(s.save(JSON.stringify(mk())).ok);
  const pc = Number(Object.values(s.db.prepare('PRAGMA page_count').get())[0]);
  s.db.exec('PRAGMA max_page_count = ' + pc); // a cap pinned at the current size: FULL on the next growth
  process.env.XGYM_TEST_FULL_N = '2'; // two synthetic FULLs, then the real save runs
  const sv = s.save(JSON.stringify(mk()));
  assert.equal(sv.ok, true); // the cap was detected and raised, so the third attempt landed
  const mc = Number(Object.values(s.db.prepare('PRAGMA max_page_count').get())[0]);
  assert.equal(mc, 4294967294);
  const notes = s.takeOpenNotes ? s.takeOpenNotes() : s.openNotes.splice(0);
  assert.ok(notes.some((n) => n.includes('حد أقصى')));
  cleanEnv(); s.close();
});

test('a normal cap is left alone: FULL after pruning still produces diagnostics, no cap change', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-f166d-'));
  const s = new Store({ dataDir: dir, backupDir: () => path.join(dir, 'bk'), now: () => new Date() });
  s.open(); assert.ok(s.save(JSON.stringify(mk())).ok);
  process.env.XGYM_TEST_FULL_ALWAYS = '1';
  const sv = s.save(JSON.stringify(mk()));
  assert.equal(sv.ok, false); assert.equal(sv.full, true);
  const mc = Number(Object.values(s.db.prepare('PRAGMA max_page_count').get())[0]);
  assert.equal(mc, 4294967294); // unchanged
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('xgym-diag-')));
  cleanEnv(); s.close();
});
