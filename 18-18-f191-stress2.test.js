// f191 stress: repeated shift open/close, restart in the middle of an open shift, failed write during a shift close, discount + partial payment drift. Throwaway temp folder.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const X = require('../app/core.js'); const { Store } = require('../store.js');
const rand = (n) => crypto.randomBytes(n); let t = new Date('2026-03-01T09:00:00+02:00').getTime(); const c = () => ({ now: new Date((t += 60000)), rand });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-s2-')); const mk = () => new Store({ dataDir: dir, backupDir: () => path.join(dir, 'bk'), appVersion: '1.9.1' });
test('300 open/close cycles with sales, discount and partial pay: no drift, every close exact, saves ok', () => {
  const st = mk(); st.open(); const S = X.newState();
  for (let i = 0; i < 400; i++) X.addMember(S, { name: 'عضو ' + i, phone: '01' + String(100000000 + i) }, c());
  let owed = 0, collected = 0, ms0 = Date.now();
  for (let k = 0; k < 300; k++) {
    assert.ok(X.openShiftOp(S, { type: k % 2 ? 'evening' : 'morning', cashier: 'س', open: '0' }, c()).ok);
    const m = S.mem[k % 400];
    const r = X.sell(S, { mem: m.id, plan: 1, start: '2026-03-01', disc: '33.33', discWhy: 'اختبار', paid: '100.10', method: 'نقدي' }, c());
    assert.ok(r.ok, JSON.stringify(r)); collected += 100.10;
    const sub = S.subs[S.subs.length - 1]; const left = X.r2 ? X.r2(sub.final - 100.10) : Math.round((sub.final - 100.10) * 100) / 100;
    if (left > 0) { const q = X.collect(S, { sub: sub.id, amt: '50.25', method: 'نقدي' }, c()); assert.ok(q.ok, JSON.stringify(q)); collected += 50.25; }
    const sh = S.shifts.find((x) => !x.closed); const exp = X.shiftCash ? X.shiftCash(S, sh) : null;
    const cl = X.closeShift(S, { actual: String(exp), note: '' }, c()); assert.ok(cl.ok && cl.diff === 0, 'close ' + k + ' ' + JSON.stringify(cl));
    if (k % 25 === 0) { const sv = st.save(JSON.stringify(S)); assert.ok(sv.ok, JSON.stringify(sv)); }
  }
  assert.ok(st.save(JSON.stringify(S)).ok);
  const sum = Math.round(S.pays.reduce((n, p) => n + p.amt, 0) * 100) / 100; assert.strictEqual(sum, Math.round(collected * 100) / 100);
  assert.deepStrictEqual(X.validate(S), []); console.log('cycles ms', Date.now() - ms0, 'pays', S.pays.length); st.db.close();
});
test('restart in the middle of an open shift: shift, sales and expected cash survive reopen', () => {
  const st = mk(); const j = st.open(); const S = JSON.parse(j);
  assert.ok(X.openShiftOp(S, { type: 'morning', cashier: 'ك', open: '200' }, c()).ok);
  assert.ok(X.sell(S, { mem: S.mem[5].id, plan: 1, start: '2026-04-01', disc: '0', paid: '150', method: 'نقدي' }, c()).ok);
  const e1 = X.shiftCash(S, S.shifts.find((x) => !x.closed)); assert.ok(st.save(JSON.stringify(S)).ok); st.db.close();
  const st2 = mk(); const S2 = JSON.parse(st2.open()); const sh = S2.shifts.find((x) => !x.closed);
  assert.ok(sh && !sh.closed, 'shift still open after restart'); assert.strictEqual(X.shiftCash(S2, sh), e1); assert.strictEqual(e1, 350); st2.db.close();
});
test('failed write during shift close (disk full): close is refused, stored state unchanged, retry works', () => {
  const st = mk(); const S = JSON.parse(st.open()); const before = st.readState();
  const sh = S.shifts.find((x) => !x.closed); const exp = X.shiftCash(S, sh); assert.ok(X.closeShift(S, { actual: String(exp), note: '' }, c()).ok);
  process.env.XGYM_TEST_FULL_ALWAYS = '1'; const bad = st.save(JSON.stringify(S)); delete process.env.XGYM_TEST_FULL_ALWAYS;
  assert.strictEqual(bad.ok, false); assert.strictEqual(st.readState(), before, 'stored state untouched by the failed write');
  const ok = st.save(JSON.stringify(S)); assert.ok(ok.ok); assert.ok(JSON.parse(st.readState()).shifts.every((x) => x.closed)); st.db.close();
});
