const test = require('node:test'); const assert = require('node:assert/strict');
const X = require('../app/core.js'); const crypto = require('crypto');
const T0 = new Date('2026-11-10T09:00:00Z'); const at = (d) => ({ now: d || T0, rand: (n) => crypto.randomBytes(n) });
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; }; const bad = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.error, re); return r; };
function fresh() { const S = X.newState(); for (let i = 0; i < 4; i++) X.addMember(S, { name: 'عضو ' + (i + 1), phone: '0100000000' + (i + 1) }, at()); ok(X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, at())); ok(X.addPlan(S, { name: 'PT 10', price: '1000', days: '60', sessions: '10' }, at())); ok(X.addPlan(S, { name: 'شهري', price: '400', days: '30' }, at())); return S; }
test('PT package: trainer, sessions, limit, void, commission report; no money moves', () => {
  const S = fresh(); const tr = ok(X.addTrainer(S, { name: 'كابتن علي', pct: '30' }, at())).trainer; bad(X.addTrainer(S, { name: 'كابتن علي', pct: 10 }, at())); bad(X.addTrainer(S, { name: 'x', pct: 120 }, at()));
  const pl = S.plans.find((p) => p.sessions); const r = ok(X.sell(S, { mem: S.mem[0].id, plan: pl.id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, at())); const sub = r.sub;
  bad(X.ptSession(S, { sub: sub.id }, at()), /المدرب/); ok(X.setSubTrainer(S, { sub: sub.id, trainer: tr.id }, at()));
  const pays = JSON.stringify(S.pays); const rep0 = X.report(S, '2026-01-01', '2027-01-01', T0);
  for (let k = 0; k < 10; k++) ok(X.ptSession(S, { sub: sub.id }, at())); bad(X.ptSession(S, { sub: sub.id }, at()), /انتهت حصص/);
  assert.equal(JSON.stringify(S.pays), pays); assert.deepEqual(X.report(S, '2026-01-01', '2027-01-01', T0).net, rep0.net);
  const t1 = X.trainerReport(S, '2026-11-01', '2026-11-30')[0]; assert.equal(t1.sessions, 10); assert.equal(t1.value, 1000); assert.equal(t1.commission, 300);
  bad(X.voidPtSession(S, { id: S.pt[0].id, why: '' }, at()), /السبب/); ok(X.voidPtSession(S, { id: S.pt[0].id, why: 'غلط' }, at())); assert.equal(X.trainerReport(S, '2026-11-01', '2026-11-30')[0].commission, 270); ok(X.ptSession(S, { sub: sub.id }, at()));
  const m = S.subs[0]; bad(X.setSubTrainer(S, { sub: 9999, trainer: tr.id }, at())); assert.deepEqual(X.validate(S), []);
});
test('PT refused for non-session plan, frozen, expired', () => {
  const S = fresh(); const tr = ok(X.addTrainer(S, { name: 'م', pct: 10 }, at())).trainer; const mp = S.plans.find((p) => !p.sessions);
  const a = ok(X.sell(S, { mem: S.mem[0].id, plan: mp.id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, at())).sub; bad(X.ptSession(S, { sub: a.id, trainer: tr.id }, at()), /ليس باقة/);
  const pl = S.plans.find((p) => p.sessions); const b = ok(X.sell(S, { mem: S.mem[1].id, plan: pl.id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, at())).sub;
  ok(X.freezeSub(S, { sub: b.id, why: 'سفر' }, at())); bad(X.ptSession(S, { sub: b.id, trainer: tr.id }, at()), /مجمّد|مجمد/); bad(X.ptSession(S, { sub: b.id, trainer: tr.id }, at(new Date('2027-03-01T09:00:00Z'))));
});
test('classes: capacity, duplicates, day rule, needs active subscription, cancel frees seat, attendance', () => {
  const S = fresh(); const mp = S.plans.find((p) => !p.sessions);
  for (let k = 0; k < 3; k++) ok(X.sell(S, { mem: S.mem[k].id, plan: mp.id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, at()));
  bad(X.addClass(S, { name: 'يوجا', cap: 0, time: '18:00', dow: [1] }, at())); bad(X.addClass(S, { name: 'يوجا', cap: 2, time: '25:00', dow: [1] }, at()));
  const c = ok(X.addClass(S, { name: 'يوجا', cap: 2, time: '18:00', dow: [2] }, at())).cls; // 2026-11-10 is Tuesday
  const d = '2026-11-10'; const b1 = ok(X.bookClass(S, { cls: c.id, mem: S.mem[0].id, date: d }, at())).booking; bad(X.bookClass(S, { cls: c.id, mem: S.mem[0].id, date: d }, at()), /بالفعل/);
  ok(X.bookClass(S, { cls: c.id, mem: S.mem[1].id, date: d }, at())); bad(X.bookClass(S, { cls: c.id, mem: S.mem[2].id, date: d }, at()), /مكتملة/);
  ok(X.cancelBooking(S, { id: b1.id }, at())); ok(X.bookClass(S, { cls: c.id, mem: S.mem[2].id, date: d }, at())); bad(X.bookClass(S, { cls: c.id, mem: S.mem[3].id, date: '2026-11-11' }, at()), /لا تعمل/);
  bad(X.bookClass(S, { cls: c.id, mem: S.mem[3].id, date: '2026-11-17' }, at()), /اشتراك/);
  const day = X.classDay(S, d)[0]; assert.equal(day.booked, 2); assert.equal(day.left, 0); ok(X.markAttended(S, { id: S.bookings[1].id }, at())); bad(X.cancelBooking(S, { id: S.bookings[1].id }, at()), /الحضور/);
  assert.deepEqual(X.validate(S), []);
});
test('fridge shift across midnight: shift sales keep both sides, day report splits, shift stays listed and open', () => {
  const S = X.newState(); const t = (iso) => ({ now: new Date(iso), rand: (n) => crypto.randomBytes(n) });
  ok(X.openShiftOp(S, { type: 'evening', cashier: 'g', open: '0' }, t('2026-11-10T18:00:00Z'))); ok(X.frOpenShiftOp(S, { cashier: 'ف', open: '50' }, t('2026-11-10T18:00:00Z')));
  const id = ok(X.frAddItem(S, { name: 'مياه', price: '10', barcode: '', qty: '100' }, t('2026-11-10T18:00:00Z'))).id;
  ok(X.frSell(S, { lines: [{ id, qty: 2 }] }, t('2026-11-10T21:30:00Z'))); ok(X.frSell(S, { lines: [{ id, qty: 3 }] }, t('2026-11-10T22:30:00Z')));
  const fs = X.frOpenShift(S); assert.equal(X.frShiftSales(S, fs), 50); assert.equal(X.frReport(S, '2026-11-11', '2026-11-11').total, 30); assert.equal(X.frReport(S, '2026-11-10', '2026-11-10').total, 20);
  assert.equal(X.frReport(S, '2026-11-11', '2026-11-11').shifts.length, 1, 'the open shift is listed on the new day too'); assert.equal(X.frOpenShift(S).id, fs.id);
  assert.equal(X.frReport(S, '2026-11-10', '2026-11-11').total, 50);
});
