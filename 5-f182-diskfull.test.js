// DISK-FULL suite (live gym bug 2026-12-01: "database or disk is full" on attendance save).
// Covers: SQLITE_FULL auto-recovery by pruning ONLY old auxiliary backups, the still-full
// fallback message (clear Arabic, no data loss), bounded monthly/side-copy retention in
// doBackup, and the low-space backup guard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const X = require('../app/core.js');
const { Store } = require('../store.js');
const rand = (n) => crypto.randomBytes(n);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-full-'));
const mk = (dir) => new Store({ dataDir: path.join(dir, 'data'), backupDir: () => path.join(dir, 'bk'), log: () => {} });
const c = () => ({ now: new Date('2026-12-01T16:30:00+02:00'), rand });
const pad2 = (n) => String(n).padStart(2, '0');

function seed(st) {
  st.open();
  const S = X.newState();
  const rp = X.addPlan(S, { name: 'شهري', price: '400', days: '30', sessions: '' }, c());
  assert.equal(rp.ok, true, 'plan');
  const rm = X.addMember(S, { name: 'عضو تجريبي أول', phone: '01000000001' }, c());
  assert.equal(rm.ok, true, 'member');
  const sv = st.save(JSON.stringify(S));
  assert.equal(sv.ok, true, 'seed save: ' + sv.error);
  return S;
}
function fakeAux(bk, nMonthly, nSide, nShift, nDaily) {
  fs.mkdirSync(bk, { recursive: true });
  const months = []; for (let y = 2020; y <= 2023; y++) for (let m = 1; m <= 12; m++) months.push(`xgym-month-${y}-${pad2(m)}.db`);
  months.slice(0, nMonthly).forEach((n) => fs.writeFileSync(path.join(bk, n), 'x'.repeat(100)));
  for (let i = 0; i < nSide; i++) fs.writeFileSync(path.join(bk, `xgym-pre-restore-2026-01-${pad2(i + 1)}T00-00-00-000Z.json`), '{}');
  for (let i = 0; i < nShift; i++) fs.writeFileSync(path.join(bk, `xgym-shift-2026-11-${pad2((i % 28) + 1)}T${pad2(i % 24)}-00-00-000Z.db`), 'x'.repeat(100));
  for (let i = 0; i < nDaily; i++) fs.writeFileSync(path.join(bk, `xgym-2026-${pad2((i % 12) + 1)}-${pad2((i % 28) + 1)}.db`), 'x'.repeat(100));
}
const count = (bk, re) => fs.readdirSync(bk).filter((n) => re.test(n)).length;
const cleanEnv = () => { delete process.env.XGYM_TEST_FULL_ONCE; delete process.env.XGYM_TEST_FULL_ALWAYS; delete process.env.XGYM_TEST_FAKE_FREE_BYTES; };

test('SQLITE_FULL once: prunes only OLD auxiliary backups, retries, save succeeds, data written', () => {
  cleanEnv();
  const dir = tmp(), st = mk(dir), bk = path.join(dir, 'bk');
  const S = seed(st);
  fakeAux(bk, 30, 12, 40, 100);
  process.env.XGYM_TEST_FULL_ONCE = '1';
  const rm = X.addMember(S, { name: 'عضو بعد الامتلاء', phone: '01000000002' }, c());
  assert.equal(rm.ok, true);
  const sv = st.save(JSON.stringify(S));
  assert.equal(sv.ok, true, 'save must succeed after pruning: ' + sv.error);
  const back = JSON.parse(st.readState());
  assert.ok(back.mem.some((m) => m.name === 'عضو بعد الامتلاء'), 'retried save really wrote the new member');
  assert.ok(back.mem.some((m) => m.name === 'عضو تجريبي أول'), 'old data intact');
  assert.ok(count(bk, /^xgym-month-/) <= 6, 'monthlies pruned to 6, got ' + count(bk, /^xgym-month-/));
  assert.ok(count(bk, /^xgym-pre-restore-/) <= 5, 'side copies pruned to 5, got ' + count(bk, /^xgym-pre-restore-/));
  assert.ok(count(bk, /^xgym-shift-/) <= 10, 'shift backups pruned to 10, got ' + count(bk, /^xgym-shift-/));
  assert.ok(count(bk, /^xgym-\d{4}-\d{2}-\d{2}\.db$/) <= 30, 'daily backups pruned to 30, got ' + count(bk, /^xgym-\d{4}-\d{2}-\d{2}\.db$/));
  assert.ok(st.openNotes.some((n) => n.includes('امتلأت مساحة القرص')), 'open note explains the auto-prune');
  st.close(); cleanEnv();
});

test('SQLITE_FULL twice (really full): clear actionable Arabic error, NO data written, state intact', () => {
  cleanEnv();
  const dir = tmp(), st = mk(dir);
  const S = seed(st);
  process.env.XGYM_TEST_FULL_ALWAYS = '1';
  const rm = X.addMember(S, { name: 'عضو لن يحفظ', phone: '01000000003' }, c());
  assert.equal(rm.ok, true);
  const sv = st.save(JSON.stringify(S));
  assert.equal(sv.ok, false, 'save must fail when the disk stays full');
  assert.equal(sv.full, true, 'flagged as disk-full');
  assert.ok(sv.error.includes('مساحة القرص'), 'Arabic disk-full message, got: ' + sv.error);
  assert.ok(sv.error.includes('مفيش أي بيانات ضاعت'), 'reassures no data loss');
  assert.ok(sv.error.includes('تبويب الأمان'), 'points to the security tab to move the backup folder');
  const back = JSON.parse(st.readState());
  assert.ok(!back.mem.some((m) => m.name === 'عضو لن يحفظ'), 'failed save wrote nothing');
  assert.ok(back.mem.some((m) => m.name === 'عضو تجريبي أول'), 'old data intact');
  st.close(); cleanEnv();
});

test('doBackup on a healthy disk deletes NOTHING (owner decision Dec 4: backups are never auto-deleted)', () => {
  cleanEnv();
  const dir = tmp(), st = mk(dir), bk = path.join(dir, 'bk');
  seed(st);
  fakeAux(bk, 30, 15, 0, 0);
  process.env.XGYM_TEST_FAKE_FREE_BYTES = String(10 * 1024 * 1024 * 1024);
  const r = st.doBackup();
  assert.equal(r.ok, true, 'backup works on a healthy disk: ' + r.error);
  assert.ok(count(bk, /^xgym-month-/) >= 30, 'old monthlies all kept, got ' + count(bk, /^xgym-month-/));
  assert.ok(count(bk, /^xgym-pre-restore-/) >= 15, 'side copies all kept, got ' + count(bk, /^xgym-pre-restore-/));
  st.close(); cleanEnv();
});

test('doBackup on a nearly-full disk: skips the full copy with a clear reason, still refreshes xgym-latest.json', () => {
  cleanEnv();
  const dir = tmp(), st = mk(dir), bk = path.join(dir, 'bk');
  seed(st);
  process.env.XGYM_TEST_FAKE_FREE_BYTES = '1';
  const r = st.doBackup();
  assert.equal(r.ok, false, 'full backup skipped');
  assert.ok(String(r.error).includes('مساحة القرص'), 'Arabic low-space reason, got: ' + r.error);
  assert.ok(st.lastBackupErr.includes('مساحة القرص'), 'lastBackupErr surfaces it in the security tab');
  assert.ok(fs.existsSync(path.join(bk, 'xgym-latest.json')), 'small JSON copy still refreshed');
  const latest = JSON.parse(fs.readFileSync(path.join(bk, 'xgym-latest.json'), 'utf8'));
  assert.ok(latest.mem.some((m) => m.name === 'عضو تجريبي أول'), 'latest.json holds the current state');
  st.close(); cleanEnv();
});

test('healthy disk, few aux files: pruning deletes nothing', () => {
  cleanEnv();
  const dir = tmp(), st = mk(dir), bk = path.join(dir, 'bk');
  const S = seed(st);
  fakeAux(bk, 5, 3, 4, 10);
  process.env.XGYM_TEST_FULL_ONCE = '1';
  const rm = X.addMember(S, { name: 'عضو إضافي', phone: '01000000004' }, c());
  assert.equal(rm.ok, true);
  assert.equal(st.save(JSON.stringify(S)).ok, true);
  assert.equal(count(bk, /^xgym-month-/), 5, 'few monthlies untouched');
  assert.equal(count(bk, /^xgym-pre-restore-/), 3, 'few side copies untouched');
  assert.equal(count(bk, /^xgym-shift-/), 4, 'few shift backups untouched');
  assert.equal(count(bk, /^xgym-\d{4}-\d{2}-\d{2}\.db$/), 10, 'few daily backups untouched');
  st.close(); cleanEnv();
});
