// Remaining balance: "pay in full now" never leaves a balance, "pay later" does, waive keeps everything, cashier cannot forge either.
const test = require('node:test'); const assert = require('node:assert/strict');
const X = require('../app/core.js');
const T0 = new Date('2026-11-10T09:00:00Z'); const at = (d) => ({ now: d, rand: (n) => require('crypto').randomBytes(n) });
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const bad = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.error, re); return r; };
function fresh() { const S = X.newState(); const c = at(T0); X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c); X.addMember(S, { name: 'منى علي', phone: '01000000002' }, c); X.openShiftOp(S, { type: 'morning', cashier: 'سامي', open: '100' }, c); S.plans.push({ id: 9, name: 'شهري 700', price: 700, days: 30 }); return S; }
const sell = (S, o) => X.sell(S, Object.assign({ mem: S.mem[0].id, plan: 9, start: '2026-11-10', disc: '0', method: 'نقدي' }, o), at(T0));
const dues = (S) => X.report(S, '2026-11-01', '2026-11-30', T0).dues;

test('the reported case: 700 plan, member agreed 500, paid 500 under the old way leaves 200 forever', () => {
  const S = fresh(); ok(sell(S, { paid: '500' })); assert.equal(dues(S), 200);
});
test('pay in full: payment equals the final price, balance is zero', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'full' })); assert.equal(r.remaining, 0); assert.equal(dues(S), 0);
  assert.equal(X.paidOf(S, r.sub.id), 700); assert.deepEqual(X.validate(S), []);
});
test('pay in full with a discount: pays the discounted price, zero balance', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'full', disc: '100', discWhy: 'اتفاق' })); assert.equal(r.sub.final, 600); assert.equal(dues(S), 0); assert.equal(X.paidOf(S, r.sub.id), 600);
});
test('pay in full refuses a typed amount that is not the final price (no silent leftover)', () => {
  const S = fresh(); bad(sell(S, { payMode: 'full', paid: '500' }), /دفع كامل/); assert.equal(S.subs.length, 0);
  ok(sell(S, { payMode: 'full', paid: '700' })); assert.equal(dues(S), 0);
});
test('pay later: leftover is a real balance, collected in parts, ends at zero', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'later', paid: '300' })); assert.equal(r.remaining, 400); assert.equal(dues(S), 400);
  ok(X.collect(S, { sub: r.sub.id, amt: '150', method: 'نقدي' }, at(new Date(T0.getTime() + 60000)))); assert.equal(dues(S), 250);
  ok(X.collect(S, { sub: r.sub.id, amt: '250', method: 'نقدي' }, at(new Date(T0.getTime() + 120000)))); assert.equal(dues(S), 0); assert.deepEqual(X.validate(S), []);
});
test('bad payMode is refused', () => { const S = fresh(); bad(sell(S, { payMode: 'xx', paid: '0' }), /اختر/); });
test('renewal does not double count: old paid sub stays 0, new sub adds only its own leftover', () => {
  const S = fresh(); ok(sell(S, { payMode: 'full' })); ok(sell(S, { payMode: 'later', paid: '200', start: '2026-12-10' })); assert.equal(dues(S), 500);
  const again = JSON.parse(JSON.stringify(S)); assert.equal(dues(again), 500);
});
test('waive: clears only the remaining, keeps price/payments, needs a reason, logged, in report', () => {
  const S = fresh(); const r = ok(sell(S, { paid: '500' })); const sid = r.sub.id;
  bad(X.waiveBalance(S, { sub: sid, why: '' }, at(T0)), /سبب/); assert.equal(dues(S), 200);
  ok(X.waiveBalance(S, { sub: sid, why: 'اتفاق على 500' }, at(T0)));
  assert.equal(dues(S), 0); assert.equal(S.subs[0].final, 700); assert.equal(X.paidOf(S, sid), 500); assert.equal(S.subs[0].waived.amt, 200);
  assert.ok(S.log.some((l) => l.a === 'إعفاء متبقي')); assert.equal(X.report(S, '2026-11-01', '2026-11-30', T0).waived, 200);
  bad(X.waiveBalance(S, { sub: sid, why: 'again' }, at(T0)), /لا يوجد/); assert.deepEqual(X.validate(S), []);
  bad(X.collect(S, { sub: sid, amt: '1', method: 'نقدي' }, at(new Date(T0.getTime() + 90000))));
});
test('validate catches a forged "full" subscription without the full payment, and an over-waive', () => {
  const S = fresh(); const r = ok(sell(S, { paid: '0', payMode: 'later' })); S.subs[0].payMode = 'full';
  assert.ok(X.validate(S).some((e) => /دفع كامل/.test(e)));
  S.subs[0].payMode = 'later'; S.subs[0].waived = { amt: 800, why: 'x', at: T0.toISOString() }; assert.ok(X.validate(S).some((e) => /المعفى/.test(e)));
});
test('exact report: 1000 plan, 1000 typed as paid, remaining must be 0 (old way and both new modes)', () => {
  for (const o of [{ paid: '1000' }, { payMode: 'later', paid: '1000' }, { payMode: 'full' }, { paid: '١٠٠٠' }, { paid: '1,000' }]) {
    const S = fresh(); S.plans.push({ id: 11, name: 'ألف', price: 1000, days: 30 });
    const r = ok(sell(S, Object.assign({ plan: 11 }, o))); assert.equal(r.remaining, 0, JSON.stringify(o)); assert.equal(dues(S), 0, JSON.stringify(o));
    assert.equal(X.paidOf(S, r.sub.id), 1000); const back = JSON.parse(JSON.stringify(S)); assert.equal(dues(back), 0);
  }
});
test('what CAN show 1000 owed on a member who paid 1000: an older unpaid subscription of the same member', () => {
  const S = fresh(); S.plans.push({ id: 11, name: 'ألف', price: 1000, days: 30 });
  ok(sell(S, { plan: 11, paid: '0', start: '2026-09-01' }));            // an earlier unpaid (for example a test) subscription
  ok(sell(S, { plan: 11, payMode: 'full', start: '2026-11-10' }));       // the real one, paid in full
  assert.equal(dues(S), 1000);
  const owing = S.subs.filter((s) => X.owed(S, s) > 0); assert.equal(owing.length, 1); assert.equal(owing[0].start, '2026-09-01');
});
