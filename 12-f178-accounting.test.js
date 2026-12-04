// Accounting suite: every figure must reconcile. Sum of payments = reported income; waive creates NO payment and changes no drawer or income figure.
const test = require('node:test'); const assert = require('node:assert/strict');
const X = require('../app/core.js'); const crypto = require('crypto');
const T0 = new Date('2026-11-10T09:00:00Z'); const at = (d) => ({ now: d || T0, rand: (n) => crypto.randomBytes(n) });
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const bad = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.error, re); return r; };
function fresh(n = 3) { const S = X.newState(); for (let i = 0; i < n; i++) X.addMember(S, { name: 'عضو ' + (i + 1), phone: '0100000000' + (i + 1) }, at()); X.openShiftOp(S, { type: 'morning', cashier: 'سامي', open: '100' }, at()); S.plans.push({ id: 9, name: 'شهري 700', price: 700, days: 30 }, { id: 10, name: 'تلات شهور 1500', price: 1500, days: 90 }, { id: 11, name: 'ألف', price: 1000, days: 30 }); return S; }
const sell = (S, o, now) => X.sell(S, Object.assign({ mem: S.mem[0].id, plan: 9, start: '2026-11-10', disc: '0', method: 'نقدي' }, o), at(now));
const rep = (S) => X.report(S, '2026-01-01', '2027-12-31', T0);
const sum = (a) => X.r2(a.reduce((x, y) => x + y, 0));
// independent re-computation, written differently from core.js on purpose
function recon(S) {
  const pos = sum(S.pays.filter((p) => p.amt > 0).map((p) => p.amt)), neg = sum(S.pays.filter((p) => p.amt < 0).map((p) => -p.amt));
  const r = rep(S);
  assert.equal(r.gross, pos, 'gross = sum of positive payments'); assert.equal(r.refunds, neg, 'refunds = sum of refunds'); assert.equal(r.net, X.r2(pos - neg), 'net income = payments - refunds');
  assert.equal(sum(Object.values(r.byMethod)), r.net, 'methods add up to net');
  let dues = 0; for (const s of S.subs) { if (s.cancelled) continue; const paid = sum(S.pays.filter((p) => p.sub === s.id).map((p) => p.amt)); const rem = X.r2(s.final - paid - ((s.waived && s.waived.amt) || 0)); assert.ok(rem >= 0, 'no negative balance'); dues += rem; }
  assert.equal(r.dues, X.r2(dues), 'dues = sum of (final - paid - waived)');
  const sh = S.shifts.find((x) => !x.closed);
  if (sh) { const cash = sum(S.pays.filter((p) => p.shift === sh.id && p.method === 'نقدي').map((p) => p.amt)); const tx = sum((sh.tx || []).map((t) => (t.t === 'in' ? t.amt : -t.amt))); assert.equal(X.shiftCash(S, sh), X.r2(sh.open + cash + tx), 'drawer = opening + cash payments + moves'); }
  assert.deepEqual(X.validate(S), [], 'validate clean'); return r;
}
test('sale in full, partial, discount: every figure reconciles', () => {
  const S = fresh(); ok(sell(S, { payMode: 'full' })); ok(sell(S, { mem: S.mem[1].id, payMode: 'later', paid: '300', plan: 10, start: '2026-11-10' })); ok(sell(S, { mem: S.mem[2].id, payMode: 'full', disc: '100', discWhy: 'اتفاق', plan: 11 }));
  const r = recon(S); assert.equal(r.gross, 700 + 300 + 900); assert.equal(r.dues, 1200);
});
test('Arabic digits and separators give the same money', () => {
  const S = fresh(); ok(sell(S, { paid: '٧٠٠' })); ok(sell(S, { mem: S.mem[1].id, paid: '1,000', plan: 11 })); ok(sell(S, { mem: S.mem[2].id, paid: '٣٠٠.٥٠', plan: 10 }));
  const r = recon(S); assert.equal(r.gross, 700 + 1000 + 300.5); assert.equal(r.dues, 1500 - 300.5);
});
test('rounding: cents never drift, sums are exact to 2 places', () => {
  const S = fresh(); S.plans.push({ id: 12, name: 'غريب', price: 333.33, days: 30 }); let r;
  for (let i = 0; i < 3; i++) { r = ok(sell(S, { mem: S.mem[i].id, plan: 12, payMode: 'later', paid: '0.10' })); }
  for (let i = 0; i < 3; i++) ok(X.collect(S, { sub: S.subs[i].id, amt: '111.11', method: 'نقدي' }, at()));
  assert.equal(recon(S).gross, X.r2(3 * 0.1 + 3 * 111.11)); assert.equal(rep(S).dues, X.r2(3 * (333.33 - 0.1 - 111.11)));
  bad(X.collect(S, { sub: S.subs[0].id, amt: '10.001', method: 'نقدي' }, at())); bad(X.collect(S, { sub: S.subs[0].id, amt: '9999', method: 'نقدي' }, at()), /أكبر|المتبقي|زيادة/);
});
test('collect on the right subscription only; overpay and cancelled refused', () => {
  const S = fresh(); const a = ok(sell(S, { payMode: 'later', paid: '0' })).sub; bad(X.collect(S, { sub: a.id, amt: '701', method: 'نقدي' }, at())); ok(X.collect(S, { sub: a.id, amt: '700', method: 'نقدي' }, at())); bad(X.collect(S, { sub: a.id, amt: '1', method: 'نقدي' }, at())); recon(S);
});
test('refund: income drops by the refund, subscription stops, no balance left on a cancelled sub', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'full' })); const pay = S.pays[0]; ok(X.refund(S, { pay: pay.id, why: 'اعتذار' }, at())); const rr = recon(S);
  assert.equal(rr.net, 0); assert.equal(rr.refunds, 700); assert.equal(rr.dues, 0); assert.ok(S.subs[0].cancelled); bad(X.refund(S, { pay: pay.id, why: 'تاني' }, at()));
  assert.equal(X.shiftCash(S, S.shifts[0]), 100, 'drawer back to the opening cash');
});
test('freeze and resume change dates only, never money', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'later', paid: '400' })); const before = JSON.stringify(rep(S).byMethod) + rep(S).dues + S.pays.length;
  ok(X.freezeSub(S, { sub: r.sub.id, why: 'سفر' }, at())); ok(X.resumeSub(S, { sub: r.sub.id }, at(new Date(T0.getTime() + 3 * 86400000)))); assert.equal(JSON.stringify(rep(S).byMethod) + rep(S).dues + S.pays.length, before); recon(S);
});
test('renewal does not double count and keeps each subscription separate', () => {
  const S = fresh(); ok(sell(S, { payMode: 'full' })); ok(sell(S, { payMode: 'full', start: '2026-12-10' })); const r = recon(S); assert.equal(r.gross, 1400); assert.equal(r.dues, 0);
});
test('shift close: expected cash matches the drawer and a difference needs a reason', () => {
  const S = fresh(); ok(sell(S, { payMode: 'full' })); ok(sell(S, { mem: S.mem[1].id, payMode: 'full', method: X.METHODS[1], plan: 11 })); ok(X.shiftTx(S, { type: 'out', amt: '50', why: 'نظافة' }, at())); recon(S);
  const sh = S.shifts[0]; assert.equal(X.shiftCash(S, sh), 100 + 700 - 50); bad(X.closeShift(S, { actual: '700' }, at()), /سبب|فرق/); const c = ok(X.closeShift(S, { actual: '750', note: '' }, at())); assert.equal(c.diff, 0);
  assert.equal(S.shifts[0].expected, 750); recon(S);
});
test('the case: member paid in full while having an old unpaid subscription', () => {
  const S = fresh(); ok(sell(S, { plan: 11, paid: '0', start: '2026-09-01', payMode: 'later' })); ok(sell(S, { plan: 11, payMode: 'full', start: '2026-11-10' }));
  const owing = S.subs.filter((s) => X.owed(S, s) > 0); assert.equal(owing.length, 1); assert.equal(owing[0].start, '2026-09-01'); assert.equal(recon(S).dues, 1000);
  const incomeBefore = rep(S).net; ok(X.waiveBalance(S, { sub: owing[0].id, why: 'اشتراك قديم اتسجل غلط' }, at())); const r = recon(S); assert.equal(r.dues, 0); assert.equal(r.net, incomeBefore);
});
test('WAIVE creates no payment and leaves drawer, income, methods and shift totals identical; reason is logged', () => {
  const S = fresh(); ok(sell(S, { payMode: 'later', paid: '200' })); ok(sell(S, { mem: S.mem[1].id, payMode: 'full', plan: 11 })); const sub = S.subs[0];
  const snap = () => JSON.stringify({ pays: S.pays, drawer: X.shiftCash(S, S.shifts[0]), parts: X.shiftParts(S, S.shifts[0]), r: (({ gross, refunds, net, byMethod, netOperating }) => ({ gross, refunds, net, byMethod, netOperating }))(rep(S)) });
  const before = snap(), n = S.pays.length, dues0 = rep(S).dues; assert.equal(dues0, 500);
  bad(X.waiveBalance(S, { sub: sub.id, why: '' }, at()), /سبب/); assert.equal(snap(), before);
  ok(X.waiveBalance(S, { sub: sub.id, why: 'اتفاق مع العضو' }, at())); assert.equal(S.pays.length, n, 'no payment row'); assert.equal(snap(), before, 'drawer and income identical');
  assert.equal(rep(S).dues, 0); assert.equal(rep(S).waived, 500); assert.equal(sub.waived.amt, 500); assert.ok(S.log.some((l) => /إعفاء متبقي/.test(l.a) && /اتفاق مع العضو/.test(l.a + l.d)), 'reason in the log');
  bad(X.waiveBalance(S, { sub: sub.id, why: 'تاني' }, at())); bad(X.waiveBalance(S, { sub: S.subs[1].id, why: 'مدفوع' }, at())); ok(X.closeShift(S, { actual: String(X.shiftCash(S, S.shifts[0])) }, at())); recon(S);
});
test('random 300-step sessions: every invariant holds after every step (5 seeds)', () => {
  for (let seed = 1; seed <= 5; seed++) {
    let st = seed * 7919; const rnd = (n) => { st = (st * 1103515245 + 12345) & 0x7fffffff; return st % n; };
    const S = fresh(3); let day = 0;
    for (let i = 0; i < 300; i++) {
      const now = new Date(T0.getTime() + day * 3600000 * 6), k = rnd(9), m = S.mem[rnd(3)].id; const start = X.addDays(X.today(now), rnd(40) - 20);
      if (k === 0) sell(S, { mem: m, plan: [9, 10, 11][rnd(3)], start, payMode: 'full' }, now);
      else if (k === 1) sell(S, { mem: m, plan: [9, 10, 11][rnd(3)], start, payMode: 'later', paid: String(rnd(500)) }, now);
      else if (k === 2) sell(S, { mem: m, plan: 9, start, paid: String(rnd(700)), disc: String(rnd(60)), discWhy: 'خصم' }, now);
      else if (k === 3 && S.subs.length) X.collect(S, { sub: S.subs[rnd(S.subs.length)].id, amt: String(1 + rnd(300)), method: ['نقدي', X.METHODS[1]][rnd(2)] }, at(now));
      else if (k === 4 && S.pays.length) X.refund(S, { pay: S.pays[rnd(S.pays.length)].id, why: 'اختبار' }, at(now));
      else if (k === 5 && S.subs.length) X.waiveBalance(S, { sub: S.subs[rnd(S.subs.length)].id, why: 'اختبار' }, at(now));
      else if (k === 6 && S.subs.length) X.freezeSub(S, { sub: S.subs[rnd(S.subs.length)].id, why: 'اختبار' }, at(now));
      else if (k === 7 && S.subs.length) X.resumeSub(S, { sub: S.subs[rnd(S.subs.length)].id }, at(now));
      else if (k === 8) X.shiftTx(S, { type: ['in', 'out'][rnd(2)], amt: String(1 + rnd(40)), why: 'حركة' }, at(now));
      day++; if (i % 20 === 0) recon(S);
    }
    recon(S);
  }
});
test('transfer a subscription to another member: money, drawer and income do not move; clashes and bad targets refused', () => {
  const S = fresh(); const r = ok(sell(S, { payMode: 'later', paid: '300' })); const snap = () => JSON.stringify({ p: S.pays, d: X.shiftCash(S, S.shifts[0]), n: rep(S).net, due: rep(S).dues });
  const before = snap(); bad(X.transferSub(S, { sub: r.sub.id, to: S.mem[1].id, why: '' }, at()), /سبب/); bad(X.transferSub(S, { sub: r.sub.id, to: S.mem[0].id, why: 'x' }, at()), /نفس/); bad(X.transferSub(S, { sub: r.sub.id, to: 9999, why: 'x' }, at()));
  ok(X.transferSub(S, { sub: r.sub.id, to: S.mem[1].id, why: 'هدية لأخوه' }, at())); assert.equal(S.subs[0].mem, S.mem[1].id); assert.equal(snap(), before); recon(S);
  assert.ok(S.log.some((l) => /نقل اشتراك/.test(l.a) && /هدية لأخوه/.test(l.d))); ok(sell(S, { mem: S.mem[2].id, payMode: 'full', start: '2026-11-10' })); bad(X.transferSub(S, { sub: S.subs[0].id, to: S.mem[2].id, why: 'تعارض' }, at()), /نفس الفترة/);
});
test('midnight: an open shift keeps ALL its money across 00:00; the calendar-day figure splits at midnight, nothing closes or resets by itself', () => {
  const S = X.newState(); const t = (iso) => ({ now: new Date(iso), rand: (n) => crypto.randomBytes(n) });
  X.addMember(S, { name: 'عضو ليلي', phone: '01011112222' }, t('2026-11-10T18:00:00Z')); X.addMember(S, { name: 'عضو تاني', phone: '01011112223' }, t('2026-11-10T18:00:00Z'));
  ok(X.openShiftOp(S, { type: 'evening', cashier: 'سامي', open: '100' }, t('2026-11-10T18:00:00Z'))); // 20:00 Cairo, Nov 10
  const pl = S.plans[0];
  ok(X.sell(S, { mem: S.mem[0].id, plan: pl.id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, t('2026-11-10T21:30:00Z'))); // 23:30 Cairo
  const sh = S.shifts[0];
  const before = X.report(S, '2026-11-10', '2026-11-10', new Date('2026-11-10T21:59:00Z')); assert.equal(before.net, 400); assert.equal(X.shiftNet(S, sh), 400);
  const after0 = X.report(S, '2026-11-11', '2026-11-11', new Date('2026-11-10T22:01:00Z')); assert.equal(after0.net, 0, 'new calendar day starts at 0'); assert.equal(X.shiftNet(S, sh), 400, 'but the open shift still shows its money');
  assert.equal(X.openShift(S).id, sh.id, 'shift is still open at 00:01'); assert.equal(sh.closed, false);
  ok(X.sell(S, { mem: S.mem[1].id, plan: pl.id, start: '2026-11-11', disc: '0', method: 'نقدي', payMode: 'full' }, t('2026-11-10T22:30:00Z'))); // 00:30 Cairo Nov 11
  assert.equal(X.report(S, '2026-11-11', '2026-11-11', new Date('2026-11-10T22:31:00Z')).net, 400); assert.equal(X.report(S, '2026-11-10', '2026-11-10', new Date('2026-11-10T22:31:00Z')).net, 400);
  assert.equal(X.report(S, '2026-11-10', '2026-11-11', new Date('2026-11-10T22:31:00Z')).net, 800); assert.equal(X.shiftNet(S, sh), 800, 'shift total = both sides of midnight');
  assert.equal(X.shiftCash(S, sh), 900, 'drawer = opening 100 + both sales'); assert.equal(X.openShift(S).id, sh.id);
  const d = X.openShiftOp(S, { type: 'morning', cashier: 'x', open: '0' }, t('2026-11-10T23:00:00Z')); assert.equal(d.ok, false, 'cannot open a second shift while one is open');
  const c = ok(X.closeShift(S, { actual: '900', note: '' }, t('2026-11-11T05:00:00Z'))); assert.equal(c.diff, 0);
});
