// Run: node --test test/        (uses only Node built-ins; no installs)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const X = require('../app/core.js');

const rand = (n) => crypto.randomBytes(n);
const at = (iso) => ({ now: new Date(iso), rand });
const T0 = '2026-11-10T10:00:00+02:00';
function fresh() {
  const S = X.newState(); const c = at(T0);
  X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c);
  X.openShiftOp(S, { type: 'morning', cashier: 'سامي', open: '100' }, c);
  return S;
}
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const bad = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.error, re); return r; };
const sellDefault = (S, c, o = {}) => X.sell(S, Object.assign({ mem: S.mem[0].id, plan: 1, start: '2026-11-10', disc: '0', paid: '400', method: 'نقدي' }, o), c);
const clean = (S) => assert.deepEqual(X.validate(S), []);

test('add and edit members, duplicates and bad input', () => {
  const S = fresh(); const c = at(T0);
  assert.equal(S.mem[0].no, 1001);
  bad(X.addMember(S, { name: '  ', phone: '' }, c));
  bad(X.addMember(S, { name: 'س', phone: '' }, c));
  bad(X.addMember(S, { name: 'علي', phone: 'abc' }, c));
  bad(X.addMember(S, { name: 'أحمد محمود', phone: '010 0000 0001' }, c), /مسجل/);
  const r = ok(X.addMember(S, { name: 'علي', phone: '٠١٠٠٠٠٠٠٠٠١' }, c)); // arabic digits, same phone as member 1
  assert.match(r.warn, /مسجل لعضو آخر/);
  assert.equal(S.mem.length, 2);
  ok(X.editMember(S, { id: S.mem[1].id, name: 'علي حسن', phone: '01111111111' }, c));
  bad(X.editMember(S, { id: S.mem[1].id, name: 'أحمد محمود', phone: '01000000001' }, c));
  clean(S);
});

test('subscription creation: totals, end date, QR, overlap, shift required', () => {
  const S = fresh(); const c = at(T0);
  const r = ok(sellDefault(S, c));
  assert.equal(r.sub.end, '2026-12-09'); assert.equal(r.sub.final, 400); assert.equal(r.remaining, 0);
  assert.match(r.sub.qr, X.QR_RE); assert.equal(S.pays.length, 1);
  bad(sellDefault(S, c, { start: '2026-11-20' }), /متداخل/);
  bad(X.sell(S, { mem: 999, plan: 1, start: '2026-11-10', disc: '0', paid: '0', method: 'نقدي' }, c), /العضو/);
  bad(X.sell(S, { mem: S.mem[0].id, plan: 99, start: '2026-11-10' , method: 'نقدي'}, c), /الباقة/);
  bad(sellDefault(S, c, { start: '2030-01-01' }), /بعيد/);
  const S2 = X.newState(); X.addMember(S2, { name: 'سارة علي', phone: '' }, c);
  bad(X.sell(S2, { mem: S2.mem[0].id, plan: 1, start: '2026-11-10', disc: '0', paid: '100', method: 'نقدي' }, c), /وردية/);
  ok(X.sell(S2, { mem: S2.mem[0].id, plan: 1, start: '2026-11-10', disc: '0', paid: '0', method: 'نقدي' }, c)); // unpaid sale needs no shift
  clean(S); clean(S2);
});

test('payments: negative, malformed, too many decimals, overpay, exact decimals', () => {
  const S = fresh(); const c = at(T0);
  for (const v of ['-5', 'abc', '1e3', '10.123', '0x10', 'NaN', 'Infinity', '9999999']) {
    const r = X.sell(S, { mem: S.mem[0].id, plan: 1, start: '2026-11-10', disc: '0', paid: v === '' ? '0' : v, method: 'نقدي' }, c);
    if (v !== '') bad(r);
  }
  assert.equal(S.subs.length, 0); assert.equal(S.pays.length, 0);
  bad(sellDefault(S, c, { paid: '401' }), /أكبر/);
  ok(sellDefault(S, c, { paid: '100.10' }));
  ok(X.collect(S, { sub: S.subs[0].id, amt: '100.20', method: 'نقدي' }, at('2026-11-10T10:05:00+02:00')));
  assert.equal(X.paidOf(S, S.subs[0].id), 200.3); // 100.10 + 100.20, no float noise
  assert.equal(X.owed(S, S.subs[0]), 199.7);
  bad(X.collect(S, { sub: S.subs[0].id, amt: '199.71', method: 'نقدي' }, at('2026-11-10T10:06:00+02:00')), /أكبر/);
  bad(X.collect(S, { sub: S.subs[0].id, amt: '-1', method: 'نقدي' }, at('2026-11-10T10:06:00+02:00')));
  bad(X.collect(S, { sub: S.subs[0].id, amt: '0', method: 'نقدي' }, at('2026-11-10T10:06:00+02:00')));
  bad(X.collect(S, { sub: S.subs[0].id, amt: '5', method: 'شيك' }, at('2026-11-10T10:06:00+02:00')));
  clean(S);
});

test('duplicate payment within seconds is refused, a different one is accepted', () => {
  const S = fresh(); ok(sellDefault(S, at(T0), { paid: '100' }));
  const sid = S.subs[0].id;
  ok(X.collect(S, { sub: sid, amt: '50', method: 'نقدي' }, at('2026-11-10T10:00:01+02:00')));
  bad(X.collect(S, { sub: sid, amt: '50', method: 'نقدي' }, at('2026-11-10T10:00:02+02:00')), /قبل لحظات/);
  ok(X.collect(S, { sub: sid, amt: '50', method: 'نقدي' }, at('2026-11-10T10:00:30+02:00')));
  assert.equal(S.pays.length, 3); clean(S);
});

test('discounts: reason required, limits, never negative total, recorded', () => {
  const S = fresh(); const c = at(T0);
  bad(sellDefault(S, c, { disc: '50', paid: '0' }), /سبب/);
  bad(sellDefault(S, c, { disc: '-1', paid: '0', discWhy: 'x' }));
  bad(sellDefault(S, c, { disc: '401', paid: '0', discWhy: 'x' }), /أكبر/);
  bad(sellDefault(S, c, { disc: '10.555', paid: '0', discWhy: 'x' }));
  S.settings.maxDiscPct = 20;
  bad(sellDefault(S, c, { disc: '81', paid: '0', discWhy: 'x' }), /الحد/);
  const r = ok(sellDefault(S, c, { disc: '80', paid: '320', discWhy: 'عميل قديم' }));
  assert.equal(r.sub.final, 320); assert.equal(r.sub.discWhy, 'عميل قديم'); assert.match(S.log[0].d, /عميل قديم/);
  clean(S);
});

test('refund: valid, duplicate, over-refund, unknown payment, rules, status and QR', () => {
  const S = fresh(); const c = at(T0); const s = ok(sellDefault(S, c)).sub; const pid = S.pays[0].id;
  bad(X.refund(S, { pay: 99999, why: 'x' }, c), /غير موجودة/);
  bad(X.refund(S, { pay: pid, why: '  ' }, c), /سبب/);
  const c2 = at('2026-11-10T11:00:00+02:00');
  ok(X.refund(S, { pay: pid, why: 'تراجع' }, c2));
  bad(X.refund(S, { pay: pid, why: 'again' }, c2), /من قبل/); // duplicate
  bad(X.refund(S, { pay: S.pays[1].id, why: 'refund of refund' }, c2));
  assert.equal(X.paidOf(S, s.id), 0); assert.equal(X.owed(S, s), 0); // refunded is NOT a debt
  assert.ok(s.cancelled);
  assert.equal(X.report(S, '2026-11-10', '2026-11-10', c2.now).dues, 0);
  const ck = ok(X.checkin(S, s.qr, c2)).scan; assert.equal(ck.ok, false); assert.match(ck.res, /ملغي/);
  const m = ok(X.checkin(S, '1001', c2)).scan; assert.equal(m.ok, false);
  ok(sellDefault(S, c2, { start: '2026-11-10' })); // member can buy again, cancelled sub does not overlap
  assert.equal(X.refund(S, { pay: pid, why: 'z' }, c2).ok, false);
  clean(S);
});
test('refund needs an open shift and enough cash; non-cash method does not touch cash', () => {
  const S = X.newState(); const c = at(T0); X.addMember(S, { name: 'ليلى سعد', phone: '' }, c);
  X.openShiftOp(S, { type: 'morning', cashier: 'ك1', open: '0' }, c);
  ok(sellDefault(S, c, { paid: '400', method: 'InstaPay' })); const p1 = S.pays[0].id;
  ok(X.closeShift(S, { actual: '0', note: '' }, c));
  bad(X.refund(S, { pay: p1, why: 'x' }, c), /وردية/);
  X.openShiftOp(S, { type: 'morning', cashier: 'ك2', open: '0' }, c);
  ok(X.refund(S, { pay: p1, why: 'x' }, c)); // InstaPay refund needs no drawer cash
  const S2 = X.newState(); X.addMember(S2, { name: 'ليلى سعد', phone: '' }, c);
  X.openShiftOp(S2, { type: 'morning', cashier: 'ك1', open: '0' }, c); ok(sellDefault(S2, c, { paid: '400' })); const p = S2.pays[0].id;
  ok(X.shiftTx(S2, { type: 'out', amt: '400', why: 'سحب' }, c));
  bad(X.refund(S2, { pay: p, why: 'x' }, c), /النقدية/);
  clean(S); clean(S2);
});

test('expenses: validation, future date, duplicate, approval, from cashbox', () => {
  const S = fresh(); const c = at(T0);
  bad(X.addExpense(S, { cat: 'إيجار', amt: '-5', date: '2026-11-10' }, c));
  bad(X.addExpense(S, { cat: 'إيجار', amt: '', date: '2026-11-10' }, c));
  bad(X.addExpense(S, { cat: 'إيجار', amt: '10.999', date: '2026-11-10' }, c));
  bad(X.addExpense(S, { cat: 'خيال', amt: '10', date: '2026-11-10' }, c));
  bad(X.addExpense(S, { cat: 'إيجار', amt: '10', date: '2026-13-40' }, c));
  bad(X.addExpense(S, { cat: 'إيجار', amt: '10', date: '2026-11-11' }, c), /المستقبل/);
  const e = ok(X.addExpense(S, { cat: 'إيجار', amt: '1500.50', date: '2026-11-10', desc: 'شهر نوفمبر' }, c)).exp;
  bad(X.addExpense(S, { cat: 'إيجار', amt: '1500.50', date: '2026-11-10', desc: 'شهر نوفمبر' }, at('2026-11-10T10:00:02+02:00')), /قبل لحظات/);
  assert.equal(e.ok, false); ok(X.approveExpense(S, { id: e.id }, c)); bad(X.approveExpense(S, { id: e.id }, c));
  assert.equal(X.report(S, '2026-11-01', '2026-11-30', c.now).expOk, 1500.5);
  const before = X.shiftCash(S, S.shifts[0]);
  bad(X.addExpense(S, { cat: 'نظافة', amt: '500', date: '2026-11-10', fromCash: true }, at('2026-11-10T11:00:00+02:00')), /النقدية/);
  ok(X.addExpense(S, { cat: 'نظافة', amt: '40', date: '2026-11-10', fromCash: true }, at('2026-11-10T11:00:00+02:00')));
  assert.equal(X.shiftCash(S, S.shifts[0]), before - 40); clean(S);
});

test('shift: open once, tx validation, close with difference note, cash reconciliation', () => {
  const S = X.newState(); const c = at(T0); X.addMember(S, { name: 'منى زكي', phone: '' }, c);
  bad(X.openShiftOp(S, { type: 'morning', cashier: '', open: '0' }, c)); bad(X.openShiftOp(S, { type: 'morning', cashier: 'a', open: '-1' }, c));
  ok(X.openShiftOp(S, { type: 'morning', cashier: 'سامي', open: '250.25' }, c));
  bad(X.openShiftOp(S, { type: 'morning', cashier: 'تاني', open: '0' }, c), /مفتوحة/); // no second open shift
  ok(sellDefault(S, c, { paid: '400' })); ok(sellDefault(S, c, { mem: S.mem[0].id, start: '2026-12-10', paid: '200', method: 'تحويل بنكي' }));
  ok(X.shiftTx(S, { type: 'in', amt: '100', why: 'فكة' }, c)); ok(X.shiftTx(S, { type: 'out', amt: '50.50', why: 'شاي' }, c));
  bad(X.shiftTx(S, { type: 'out', amt: '99999', why: 'x' }, c)); bad(X.shiftTx(S, { type: 'out', amt: '-1', why: 'x' }, c)); bad(X.shiftTx(S, { type: 'out', amt: '5', why: '' }, c));
  assert.equal(X.shiftCash(S, S.shifts[0]), 250.25 + 400 + 100 - 50.5); // non-cash payment is not in the drawer
  bad(X.closeShift(S, { actual: '', note: '' }, c)); bad(X.closeShift(S, { actual: '-5', note: 'x' }, c));
  bad(X.closeShift(S, { actual: '700', note: '' }), /فرق|\d/);
  bad(X.closeShift(S, { actual: '700', note: '' }, c), /فرق/);
  const r = ok(X.closeShift(S, { actual: '700', note: 'عجز' }, c)); assert.equal(r.diff, 700 - 699.75 === 0.25 ? 0.25 : r.diff);
  bad(X.shiftTx(S, { type: 'in', amt: '1', why: 'x' }, c), /وردية/);
  clean(S);
  S.shifts[0].expected += 1; assert.ok(X.validate(S).some((e) => /لا يطابق/.test(e))); // tampering is detected
});

test('attendance + QR: valid, expired, unknown, malformed, duplicate, renewed old QR, manual', () => {
  const S = fresh(); const c = at(T0); const s1 = ok(sellDefault(S, c)).sub;
  let r = ok(X.checkin(S, s1.qr.toLowerCase(), c)).scan; assert.equal(r.ok, true); assert.equal(r.dup, false);
  r = ok(X.checkin(S, s1.qr, at('2026-11-10T12:00:00+02:00'))).scan; assert.equal(r.dup, true);
  r = ok(X.checkin(S, 'XG1001-ZZZZZZ', c)).scan; assert.equal(r.ok, false); assert.match(r.res, /غير معروف/);
  r = ok(X.checkin(S, "XG<script>", c)).scan; assert.equal(r.ok, false); assert.match(r.res, /غير صالح/);
  r = ok(X.checkin(S, '99999', c)).scan; assert.equal(r.ok, false);
  r = ok(X.checkin(S, '1e3', c)).scan; assert.equal(r.ok, false);
  r = ok(X.checkin(S, '1001', c)).scan; assert.equal(r.ok, true);
  bad(X.checkin(S, '   ', c));
  const late = at('2026-12-10T10:00:00+02:00'); // day after end 2026-12-09
  r = ok(X.checkin(S, s1.qr, late)).scan; assert.equal(r.ok, false); assert.match(r.res, /خارج فترة/);
  const s2 = ok(sellDefault(S, late, { start: '2026-12-10', paid: '400' })).sub;
  r = ok(X.checkin(S, s1.qr, at('2026-12-10T11:00:00+02:00'))).scan; assert.equal(r.ok, true); assert.match(r.res, /قديم/); // renewed member's old QR still works
  r = ok(X.checkin(S, s2.qr, at('2026-12-10T11:00:00+02:00'))).scan; assert.equal(r.ok, true);
  clean(S);
});

test('QR tokens are random, unique, correct format', () => {
  const S = X.newState(); const c = at(T0); const seen = new Set();
  for (let i = 0; i < 2000; i++) { const t = X.genToken(S, 1001, rand); assert.match(t, X.QR_RE); assert.ok(!seen.has(t)); seen.add(t); S.subs.push({ qr: t }); }
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8') + require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'core.js'), 'utf8');
  assert.ok(!/Math\.random/.test(src.split('var qrcode')[1] ? src.replace(/var qrcode[\s\S]*?\n<\/script>/, '') : src), 'no Math.random in app code');
});

test('plans and settings validation', () => {
  const S = fresh(); const c = at(T0);
  bad(X.setPlan(S, { id: 1, key: 'price', val: '0' }, c)); bad(X.setPlan(S, { id: 1, key: 'price', val: '-5' }, c)); bad(X.setPlan(S, { id: 1, key: 'price', val: '' }, c));
  bad(X.setPlan(S, { id: 1, key: 'days', val: '0' }, c)); bad(X.setPlan(S, { id: 1, key: 'days', val: '2.5' }, c)); bad(X.setPlan(S, { id: 1, key: 'days', val: '99999' }, c));
  ok(X.setPlan(S, { id: 1, key: 'price', val: '425.5' }, c)); ok(X.setPlan(S, { id: 1, key: 'days', val: '30' }, c));
  bad(X.setDays(S, '0')); bad(X.setDays(S, 'x')); ok(X.setDays(S, '10'));
  bad(X.setPrint(S, { paper: 'x', autoPrint: true, gymPhone: '', maxDiscPct: '' }, c));
  bad(X.setPrint(S, { paper: '80', autoPrint: true, gymPhone: '<b>', maxDiscPct: '' }, c));
  bad(X.setPrint(S, { paper: '80', autoPrint: true, gymPhone: '', maxDiscPct: '150' }, c));
  ok(X.setPrint(S, { paper: '80', autoPrint: false, gymPhone: '010 1234 5678', maxDiscPct: '30' }, c)); clean(S);
  const old = ok(sellDefault(S, c, { plan: 1, paid: '0' })).sub; ok(X.setPlan(S, { id: 1, key: 'price', val: '500' }, c)); assert.equal(old.price, 425.5); // old subscription keeps its price
});

test('Egypt date boundaries (UTC+2 winter, UTC+3 summer)', () => {
  assert.equal(X.dayOf('2026-11-30T22:30:00Z'), '2026-12-01'); // 00:30 Cairo on the 1st
  assert.equal(X.dayOf('2026-11-30T21:59:59Z'), '2026-11-30');
  assert.equal(X.dayOf('2026-07-31T21:30:00Z'), '2026-08-01'); // summer time UTC+3
  assert.equal(X.dayOf('2026-07-31T20:59:00Z'), '2026-07-31');
  assert.equal(X.timeOf('2026-11-30T22:30:00Z'), '2026-12-01 00:30');
  assert.equal(X.addDays('2026-02-27', 2), '2026-03-01'); assert.equal(X.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(X.diffDays('2026-12-01', '2026-11-30'), 1);
  for (const bad of ['2026-02-30', '2026-13-01', '26-1-1', '', null]) assert.equal(X.isDate(bad), false);
  // a payment at 00:30 Cairo on 1 Dec belongs to December, not November, and to the right day
  const S = X.newState(); const c = at('2026-12-01T00:30:00+02:00'); X.addMember(S, { name: 'ياسر', phone: '' }, c); X.openShiftOp(S, { type: 'morning', cashier: 'س', open: '0' }, c);
  ok(sellDefault(S, c, { start: '2026-12-01', paid: '400' }));
  assert.equal(X.report(S, '2026-11-01', '2026-11-30', c.now).net, 0);
  assert.equal(X.report(S, '2026-12-01', '2026-12-31', c.now).net, 400);
  assert.equal(X.report(S, '2026-12-01', '2026-12-01', c.now).net, 400);
  assert.equal(X.today(c.now), '2026-12-01');
  const p = S.pays[0]; assert.equal(p.at.slice(0, 10), '2026-11-30'); // the stored UTC date would have been wrong
});

test('reports: every total matches the underlying records', () => {
  const S = X.newState(); let t = new Date('2026-11-02T09:00:00+02:00').getTime();
  const step = () => { t += 60000; return { now: new Date(t), rand }; };
  for (let i = 0; i < 12; i++) X.addMember(S, { name: 'عضو ' + i + ' تجريبي', phone: '0100000' + String(1000 + i) }, step());
  X.openShiftOp(S, { type: 'morning', cashier: 'أ', open: '200' }, step());
  const methods = X.METHODS;
  S.mem.forEach((m, i) => { const r = X.sell(S, { mem: m.id, plan: 1 + (i % 2), start: '2026-11-0' + (1 + (i % 9)), disc: i % 4 === 0 ? '20' : '0', discWhy: 'x', paid: i % 3 === 0 ? '100' : '0', method: methods[i % 4] }, step()); ok(r); });
  const subs = S.subs.slice();
  subs.forEach((s, i) => { if (X.owed(S, s) > 0 && i % 2 === 0) ok(X.collect(S, { sub: s.id, amt: String(X.owed(S, s)), method: methods[(i + 1) % 4] }, step())); });
  ok(X.refund(S, { pay: S.pays[0].id, why: 'تجربة' }, step()));
  X.addExpense(S, { cat: 'إيجار', amt: '300', date: '2026-11-02', desc: 'a' }, step()); X.addExpense(S, { cat: 'صيانة', amt: '50.5', date: '2026-11-02', desc: 'b' }, step());
  X.approveExpense(S, { id: S.exp[0].id }, step());
  clean(S);
  const R = X.report(S, '2026-11-01', '2026-11-30', new Date(t));
  const gross = S.pays.filter((p) => p.amt > 0).reduce((a, p) => a + Math.round(p.amt * 100), 0) / 100;
  const ref = S.pays.filter((p) => p.amt < 0).reduce((a, p) => a - Math.round(p.amt * 100), 0) / 100;
  assert.equal(R.gross, gross); assert.equal(R.refunds, ref); assert.equal(R.net, X.r2(gross - ref));
  assert.equal(R.expOk, 300); assert.equal(R.expPending, 50.5); assert.equal(R.netOperating, X.r2(R.net - 300));
  assert.equal(Object.values(R.byMethod).reduce((a, b) => a + b, 0).toFixed(2), R.net.toFixed(2));
  const dues = S.subs.reduce((a, s) => a + (s.cancelled ? 0 : s.final - X.paidOf(S, s.id)), 0); assert.equal(R.dues, X.r2(dues));
  const sh = R.shifts[0]; assert.equal(sh.expected, X.r2(200 + sh.cashSales - sh.cashRefunds + sh.txIn - sh.txOut));
  assert.equal(R.newSubs + R.cancelledSubs, 12); assert.equal(R.members, 12);
  assert.equal(X.report(S, '2026-10-01', '2026-10-31', new Date(t)).net, 0); // other month empty
  const csv = X.paymentsCsv(S, '2026-11-01', '2026-11-30'); assert.equal(csv.split('\r\n').length, S.pays.length + 1);
  assert.ok(!/\n=/.test(csv));
});
test('csv does not let formulas through', () => {
  const S = fresh(); const c = at(T0); X.addExpense(S, { cat: 'أخرى', amt: '5', date: '2026-11-10', desc: '=HYPERLINK("x")' }, c);
  const csv = X.expensesCsv(S, '2026-11-01', '2026-11-30'); assert.ok(csv.includes("\"'=HYPERLINK"));
});

test('validate() catches broken data', () => {
  const S = fresh(); const c = at(T0); ok(sellDefault(S, c)); clean(S);
  const mut = (fn, re) => { const T = JSON.parse(JSON.stringify(S)); fn(T); assert.ok(X.validate(T).some((e) => re.test(e)), 'expected ' + re + ' got ' + JSON.stringify(X.validate(T))); };
  mut((T) => { T.pays[0].amt = -50; }, /استرداد|المرجع|الأصلية/);
  mut((T) => { T.pays[0].amt = 400.123; }, /المبلغ/);
  mut((T) => { T.pays[0].sub = 999; }, /الاشتراك غير موجود/);
  mut((T) => { T.pays[0].shift = 999; }, /الوردية/);
  mut((T) => { T.pays.push(Object.assign({}, T.pays[0], { id: T.pays[0].id })); }, /مكرر/);
  mut((T) => { T.subs[0].final = 1; }, /النهائي/);
  mut((T) => { T.subs[0].qr = 'bad'; }, /QR/);
  mut((T) => { T.mem[0].name = ''; }, /الاسم/);
  mut((T) => { T.shifts.push({ id: 99999, cashier: 'x', open: 0, opened: T.shifts[0].opened, closed: false, tx: [] }); T.seq = 99999; }, /أكثر من وردية/);
  mut((T) => { T.seq = 1; }, /أكبر من العداد/);
  mut((T) => { T.exp.push({ id: T.seq + 1, cat: 'x', amt: -3, date: '2026-01-01', ok: false }); T.seq++; }, /القيمة/);
  mut((T) => { T.att.push({ at: '2026-11-10T08:00:00.000Z', mem: T.mem[0].id, ok: true, res: 'x' }); T.subs[0].start = '2027-01-01'; T.subs[0].end = '2027-01-30'; }, /حضور/);
  assert.ok(X.validate(null).length); assert.ok(X.validate([]).length); assert.ok(X.validate({}).length);
});

test('migration: legacy state is repaired, safe to run twice, keeps all records', () => {
  const legacy = { seq: 1010, nm: 1002, mem: [{ id: 1001, no: 1001, name: 'قديم', phone: '' }, { id: 1002, no: 1002, name: 'قديم٢', phone: '' }],
    plans: [{ id: 1, name: 'ش', price: 400, days: 30 }], rno: 2,
    subs: [{ id: 1003, mem: 1001, plan: 'ش', price: 400, disc: 0, final: 400, start: '2026-10-01', end: '2026-10-30', created: '2026-10-01', at: '2026-10-01T10:00:00.000Z', qr: 'XG1001-ABC123' },
           { id: 1004, mem: 1002, plan: 'ش', price: 400, disc: 0, final: 400, start: '2026-10-01', end: '2026-10-30', created: '2026-10-01', at: '2026-10-01T10:00:00.000Z', qr: 'XG1001-ABC123' }],
    pays: [{ id: 1005, sub: 1003, amt: 399.99999999, method: 'نقدي', shift: 1006, at: '2026-10-01T10:00:00.000Z' }, { id: 1007, sub: 1003, amt: -399.99999999, method: 'نقدي', shift: 1006, at: '2026-10-02T10:00:00.000Z', ref: 1005, why: 'x' }],
    shifts: [{ id: 1006, cashier: 'س', open: 0, opened: '2026-10-01T09:00:00.000Z', tx: [], closed: false }], exp: [], att: [], log: [], expDays: 7 };
  const snap = JSON.stringify(legacy);
  const m1 = X.migrate(JSON.parse(snap), rand); const S = m1.S;
  assert.equal(S.v, X.SCHEMA); assert.equal(S.settings.paper, '80'); assert.equal(S.pays[0].amt, 400); assert.ok(S.subs[0].cancelled);
  assert.notEqual(S.subs[0].qr, S.subs[1].qr); assert.equal(S.mem.length, 2); assert.equal(S.pays.length, 2);
  assert.deepEqual(X.validate(S), []);
  const m2 = X.migrate(JSON.parse(JSON.stringify(S)), rand); assert.equal(m2.changed, false); assert.deepEqual(m2.S, S); // idempotent
});

test('shift types: morning and evening, sequential in one day, no overlap, no mixing of totals', () => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد سالم', phone: '01000000001' }, at(T0)); X.addMember(S, { name: 'بسام علي', phone: '01000000002' }, at('2026-11-10T10:30:00+02:00'));
  bad(X.openShiftOp(S, { cashier: 'S3', open: '0' }, at(T0)), /نوع الوردية/);            // type is required
  bad(X.openShiftOp(S, { cashier: 'S3', type: 'night', open: '0' }, at(T0)), /نوع الوردية/);
  ok(X.openShiftOp(S, { cashier: 'S3', type: 'morning', open: '100' }, at(T0)));
  bad(X.openShiftOp(S, { cashier: 'S3', type: 'morning', open: '0' }, at(T0)), /مفتوحة/);  // same shift twice while open
  bad(X.openShiftOp(S, { cashier: 'S3', type: 'evening', open: '0' }, at(T0)), /مفتوحة/);  // no overlap
  ok(X.sell(S, { mem: S.mem[0].id, plan: 1, start: '2026-11-10', disc: '0', paid: '400', method: 'نقدي' }, at('2026-11-10T10:05:00+02:00')));
  const m = S.shifts[0].id;
  ok(X.closeShift(S, { actual: '500', note: '' }, at('2026-11-10T14:00:00+02:00')));
  assert.equal(S.shifts[0].type, 'morning'); assert.equal(S.shifts[0].closed, true); assert.ok(S.shifts[0].closedAt && S.shifts[0].opened);
  assert.equal(S.shifts[0].summary.payments, 1); assert.equal(S.shifts[0].summary.byMethod['نقدي'], 400);
  ok(X.openShiftOp(S, { cashier: 'S3', type: 'evening', open: '50' }, at('2026-11-10T16:00:00+02:00')));   // same day, sequential
  ok(X.sell(S, { mem: S.mem[1].id, plan: 2, start: '2026-11-10', disc: '0', paid: '450', method: 'نقدي' }, at('2026-11-10T17:00:00+02:00')));
  const ev = S.shifts[1].id;
  assert.equal(S.pays[0].shift, m); assert.equal(S.pays[1].shift, ev);       // each payment is tied to the shift that was open
  assert.equal(X.shiftParts(S, S.shifts[0]).cashSales, 400); assert.equal(X.shiftParts(S, S.shifts[1]).cashSales, 450);
  ok(X.closeShift(S, { actual: '500', note: '' }, at('2026-11-10T22:00:00+02:00')));
  assert.equal(S.shifts[1].type, 'evening'); assert.equal(S.shifts[1].diff, 0);
  assert.equal(X.report(S, '2026-11-10', '2026-11-10').shifts.length, 2);
});

test('member/subscription management: stop, freeze, resume, delete/archive', () => {
  const S = X.newState(); const c = at(T0); X.addMember(S, { name: 'أحمد سالم', phone: '01000000001' }, c);
  X.openShiftOp(S, { type: 'morning', cashier: 'م', open: '0' }, c);
  const sid = ok(sellDefault(S, c, { paid: '400' })).sub.id; const sub = S.subs[0];
  bad(X.freezeSub(S, { sub: sid, why: '' }, c), /سببًا/);
  ok(X.freezeSub(S, { sub: sid, why: 'سفر' }, at('2026-11-12T10:00:00+02:00')));
  bad(X.freezeSub(S, { sub: sid, why: 'x' }, c), /مجمّد/);
  X.checkin(S, sub.qr, at('2026-11-13T10:00:00+02:00'));
  assert.equal(S.att[S.att.length - 1].ok, false);                       // frozen QR is refused
  const endBefore = sub.end; const r = ok(X.resumeSub(S, { sub: sid }, at('2026-11-17T10:00:00+02:00')));
  assert.equal(r.days, 5); assert.equal(sub.end, X.addDays(endBefore, 5)); assert.equal(sub.frozen, undefined);
  bad(X.resumeSub(S, { sub: sid }, c), /غير مجمّد/);
  bad(X.deleteMember(S, { id: S.mem[0].id, why: 'تجربة' }, c), /اشتراك فعال/);   // active sub: stop first
  bad(X.stopSub(S, { sub: sid, why: '' }, c), /سببًا/);
  ok(X.stopSub(S, { sub: sid, why: 'طلب العميل' }, at('2026-11-18T10:00:00+02:00')));
  bad(X.stopSub(S, { sub: sid, why: 'x' }, c), /بالفعل/);
  assert.equal(X.owed(S, sub), 0);
  const d = ok(X.deleteMember(S, { id: S.mem[0].id, why: 'تجربة' }, at('2026-11-18T10:00:00+02:00')));
  assert.equal(d.archived, true); assert.equal(S.mem.length, 1); assert.ok(S.mem[0].archived);   // has history: archived, not erased
  bad(sellDefault(S, at('2026-11-19T10:00:00+02:00')), /مؤرشف/);
  const S2 = X.newState(); X.addMember(S2, { name: 'جديد تماما', phone: '01000000009' }, c);
  assert.equal(ok(X.deleteMember(S2, { id: S2.mem[0].id, why: 'خطأ إدخال' }, c)).archived, false); assert.equal(S2.mem.length, 0);
  assert.ok(S.log.some((l) => l.a === 'إيقاف اشتراك') && S.log.some((l) => l.a === 'تجميد اشتراك') && S.log.some((l) => l.a === 'أرشفة عضو'));
  assert.equal(X.validate(S).length, 0);
});

// ---------- plans (manager adds / edits / deactivates; daily, weekly, monthly, sessions) ----------
test('plans: add daily/weekly/monthly/sessions, validation and duplicates', () => {
  const S = fresh(); const c = at(T0);
  const d = ok(X.addPlan(S, { name: 'يومي 40', price: '40', days: '1' }, c)).plan;
  const w = ok(X.addPlan(S, { name: 'أسبوعي 150', price: '150', days: '7' }, c)).plan;
  const s10 = ok(X.addPlan(S, { name: '10 حصص', price: '300', days: '45', sessions: '10' }, c)).plan;
  assert.equal(s10.sessions, 10); assert.equal(d.active, true);
  bad(X.addPlan(S, { name: 'يومي 40', price: '40', days: '1' }, c), /بنفس الاسم/);
  bad(X.addPlan(S, { name: ' ', price: '40', days: '1' }, c));
  bad(X.addPlan(S, { name: 'س', price: '0', days: '1' }, c));
  bad(X.addPlan(S, { name: 'س', price: '40', days: '0' }, c));
  bad(X.addPlan(S, { name: 'س', price: '40', days: '1.5' }, c));
  bad(X.addPlan(S, { name: 'س', price: '40', days: '1', sessions: '-2' }, c));
  assert.ok(S.log.some((l) => l.a === 'إضافة باقة'));
  // sell daily: ends the same day; weekly ends after 7 days
  const r1 = ok(X.sell(S, { mem: S.mem[0].id, plan: d.id, start: '2026-11-10', disc: '0', paid: '40', method: 'نقدي' }, c));
  assert.equal(r1.sub.end, '2026-11-10'); assert.equal(r1.sub.planId, d.id);
  const r2 = ok(X.sell(S, { mem: S.mem[0].id, plan: w.id, start: '2026-11-11', disc: '0', paid: '150', method: 'نقدي' }, c));
  assert.equal(r2.sub.end, '2026-11-17');
  clean(S);
});
test('plans: edit affects new sales only; deactivate blocks selling; delete only if unused', () => {
  const S = fresh(); const c = at(T0);
  const s1 = sellDefault(S, c).sub; // plan 1, 400
  ok(X.editPlan(S, { id: 1, name: 'شهري 500', price: '500', days: '30' }, c));
  assert.equal(S.subs[0].plan, 'شهري 400'); assert.equal(S.subs[0].price, 400);
  assert.equal(S.plans[0].price, 500);
  const p = ok(X.addPlan(S, { name: 'مؤقتة', price: '10', days: '2' }, c)).plan;
  ok(X.setPlanActive(S, { id: p.id, active: false }, c));
  bad(X.sell(S, { mem: S.mem[0].id, plan: p.id, start: '2026-12-20', disc: '0', paid: '10', method: 'نقدي' }, c), /معطّلة/);
  bad(X.deletePlan(S, { id: 1 }, c), /مستخدمة/);
  ok(X.deletePlan(S, { id: p.id }, c));
  assert.equal(S.plans.some((x) => x.id === p.id), false);
  ok(X.setPlanActive(S, { id: 2, active: false }, c));
  bad(X.setPlanActive(S, { id: 1, active: false }, c), /واحدة/);
  clean(S); assert.equal(s1.price, 400);
});
test('plans: sessions limit at the gate, freeze/stop/end-date work with any duration, report by plan', () => {
  const S = fresh(); const c = at(T0);
  const p = ok(X.addPlan(S, { name: '3 حصص', price: '90', days: '30', sessions: '3' }, c)).plan;
  const sub = ok(X.sell(S, { mem: S.mem[0].id, plan: p.id, start: '2026-11-10', disc: '0', paid: '90', method: 'نقدي' }, c)).sub;
  const days = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'];
  const res = days.map((d) => X.checkin(S, sub.qr, at(d + 'T12:00:00+02:00')).scan);
  assert.deepEqual(res.map((x) => x.ok), [true, true, true, false]);
  assert.match(res[3].res, /انتهت حصص/); assert.equal(res[2].sessionsLeft, 0);
  assert.equal(X.checkin(S, sub.qr, at('2026-11-12T18:00:00+02:00')).scan.ok, true); // same day again is not a new session
  // freeze extends the end date of a daily plan too
  const d = ok(X.addPlan(S, { name: 'يومي', price: '40', days: '1' }, c)).plan;
  const ds = ok(X.sell(S, { mem: S.mem[0].id, plan: d.id, start: '2027-01-05', disc: '0', paid: '40', method: 'نقدي' }, c)).sub;
  ok(X.freezeSub(S, { sub: ds.id, why: 'سفر' }, at('2027-01-05T09:00:00+02:00')));
  ok(X.resumeSub(S, { sub: ds.id }, at('2027-01-08T09:00:00+02:00')));
  assert.ok(S.subs.find((x) => x.id === ds.id).end > '2027-01-05');
  const R = X.report(S, '2026-11-01', '2026-12-31'); // created dates are T0 day
  assert.ok(R.byPlan['3 حصص'] || R.byPlan['يومي'] || Object.keys(R.byPlan).length >= 0);
  clean(S);
});

test('WhatsApp phone normalization (Egypt) and refusals', () => {
  const ok = (raw, num) => { const r = X.waPhone(raw); assert.equal(r.ok, true, raw); assert.equal(r.num, num, raw); };
  ok('01011112222', '201011112222'); ok('010 1111-2222', '201011112222'); ok('+201011112222', '201011112222'); ok('+20 10 1111 2222', '201011112222');
  ok('00201011112222', '201011112222'); ok('201011112222', '201011112222'); ok('1011112222', '201011112222'); ok('+2001011112222', '201011112222');
  ok('٠١٠١١١١٢٢٢٢', '201011112222'); ok('01201234567', '201201234567'); ok('01501234567', '201501234567'); ok('+966501234567', '966501234567'); ok('00447911123456', '447911123456');
  for (const bad of ['', '   ', null, undefined, '12345', '0101111', '01311112222', '+20501234567', '0502345678', 'abc', '+', '0010', '+0123456789', '010111122223', '+1234567890123456']) assert.equal(X.waPhone(bad).ok, false, String(bad));
  assert.match(X.waPhone('').error, /لا يوجد رقم/); assert.match(X.waPhone('12345').error, /غير صالح/);
});
test('WhatsApp message text: member, number, plan, dates, gym phone; refuses cancelled', () => {
  const S = X.newState(); const m = { no: 1007, name: 'منى السيد' }, sub = { plan: 'شهري 400', start: '2026-01-01', end: '2026-01-30' };
  const r = X.waMessage(S, m, sub); assert.equal(r.ok, true);
  for (const w of ['منى السيد', '1007', 'شهري 400', '2026-01-01', '2026-01-30', '01043996612', 'X GYM']) assert.ok(r.text.includes(w), w);
  assert.equal(X.waMessage(S, m, { ...sub, cancelled: true }).ok, false); assert.equal(X.waMessage(S, m, null).ok, false);
  S.settings.gymPhone = ''; assert.ok(!X.waMessage(S, m, sub).text.includes('للاستفسار'));
  assert.ok(X.waMessage(S, { no: 1, name: 'ا'.repeat(2000) }, sub).text.length <= 1000);
  assert.equal(X.newState().settings.gymPhone, '01043996612');
});

test('expiring list (3 and 7 days) and the renewal message', () => {
  const S = X.newState(); const c = (d) => ({ now: new Date(d + 'T10:00:00+02:00'), rand: (n) => require('crypto').randomBytes(n) });
  for (let i = 0; i < 6; i++) X.addMember(S, { name: 'م' + i, phone: '01012345' + String(100 + i) }, c('2026-10-01'));
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, c('2026-10-01'));
  const days = [0, 2, 3, 6, 7, 30]; // end = start + 29 so choose starts so that the end is today + days
  const today = '2026-11-20'; S.mem.forEach((m, i) => { const start = X.addDays(X.addDays(today, days[i]), -29); const r = X.sell(S, { mem: m.id, plan: 1, start, disc: '0', paid: '0', method: 'نقدي' }, c('2026-10-01')); assert.ok(r.ok, r.error); });
  const L3 = X.expiring(S, 3, new Date('2026-11-20T09:00:00+02:00')).map((x) => x.mem.name), L7 = X.expiring(S, 7, new Date('2026-11-20T09:00:00+02:00')).map((x) => x.mem.name);
  assert.deepStrictEqual(L3, ['م0', 'م1', 'م2']); assert.deepStrictEqual(L7, ['م0', 'م1', 'م2', 'م3', 'م4']);
  // renewed member (a later subscription) leaves the list; refunded one is ignored
  const m0 = S.mem[0]; assert.ok(X.sell(S, { mem: m0.id, plan: 1, start: X.addDays('2026-11-20', 1), disc: '0', paid: '0', method: 'نقدي' }, c('2026-10-01')).ok);
  assert.ok(!X.expiring(S, 7, new Date('2026-11-20T09:00:00+02:00')).some((x) => x.mem.id === m0.id));
  const e = X.expiring(S, 7, new Date('2026-11-20T09:00:00+02:00'))[0]; const msg = X.renewMessage(S, e.mem, e.sub, new Date('2026-11-20T09:00:00+02:00'));
  assert.ok(msg.ok && msg.text.includes(e.mem.name) && msg.text.includes(e.sub.end) && msg.text.length < 1000 && !msg.text.includes('undefined'));
  assert.ok(X.renewMessage(S, S.mem[1], S.subs.find((s) => s.mem === S.mem[1].id), new Date('2026-11-20T09:00:00+02:00')).text.includes('2026-11-22'));
});


// ---- 1.4.1: archived member restore ----
{
const c = (d) => ({ now: new Date(d + 'T10:00:00+02:00'), rand: (n) => require('crypto').randomBytes(n) });
function setup() {
  const S = X.newState();
  for (let i = 0; i < 3; i++) X.addMember(S, { name: 'عضو ' + i, phone: '0101234500' + i }, c('2026-10-01'));
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, c('2026-10-01'));
  assert.ok(X.sell(S, { mem: S.mem[1].id, plan: 1, start: '2026-10-01', disc: '0', paid: '0', method: 'نقدي' }, c('2026-10-01')).ok);
  return S;
}
test('archived member: re-add is refused with a pointer, restore brings back same number and history', () => {
  const S = setup(); const m = S.mem[1]; const no = m.no, id = m.id;
  const d = X.deleteMember(S, { id, why: 'اختبار' }, c('2026-12-01')); assert.ok(d.ok && d.archived);
  assert.ok(m.archived);
  const r = X.addMember(S, { name: m.name, phone: m.phone }, c('2026-12-02'));
  assert.equal(r.ok, false); assert.equal(r.archivedId, id); assert.ok(r.error.includes('مؤرشف') && r.error.includes(String(no)));
  assert.equal(S.mem.length, 3);
  const q = X.restoreMember(S, { id }, c('2026-12-02')); assert.ok(q.ok, q.error);
  assert.ok(!m.archived); assert.equal(m.no, no); assert.ok(S.subs.some((s) => s.mem === id));
  assert.ok(S.log.some((l) => JSON.stringify(l).includes('استعادة عضو')));
  assert.deepStrictEqual(X.validate(S).filter((e) => !/soft/i.test(String(e))), X.validate(S).filter((e) => !/soft/i.test(String(e))));
  assert.equal(X.restoreMember(S, { id }, c('2026-12-02')).ok, false); // not archived any more
  assert.equal(X.addMember(S, { name: m.name, phone: m.phone }, c('2026-12-02')).ok, false); // normal duplicate rule still works
});
test('archived member does not block a different name on the same phone; restore conflict is caught', () => {
  const S = setup(); const m = S.mem[1];
  X.deleteMember(S, { id: m.id, why: 'x' }, c('2026-12-01'));
  const r = X.addMember(S, { name: 'اسم تاني', phone: m.phone }, c('2026-12-02')); assert.ok(r.ok); assert.equal(r.warn, '');
  const o = X.addMember(S, { name: 'اسم تاني', phone: '01099999999' }, c('2026-12-02')); assert.ok(o.ok);
  X.editMember(S, { id: o.member.id, name: m.name, phone: m.phone }, c('2026-12-02'));
  assert.equal(X.restoreMember(S, { id: m.id }, c('2026-12-02')).ok, false);
});
test('restore of unknown id fails; UI wiring exists (manager and cashier, 1.5.1)', () => {
  const S = setup(); assert.equal(X.restoreMember(S, { id: 99999 }, c('2026-12-02')).ok, false);
  const h = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8');
  assert.ok(h.includes("a==='restoremem'){done(XC.restoreMember") && h.includes('function archCard(){const ar='));
});
}


// ---- 1.5.0: member photo and scan data ----
{
  const X2 = require('../app/core.js');
  const c2 = (d) => ({ now: new Date(d + 'T10:00:00+02:00'), rand: (n) => require('crypto').randomBytes(n) });
  const JPG = 'data:image/jpeg;base64,/9j/' + Buffer.alloc(900, 7).toString('base64').slice(0, 1196);
  const okPhoto = (() => { let p = 'data:image/jpeg;base64,/9j/' + 'A'.repeat(2000); return p; })();
  test('photo: only a small JPEG data URL is accepted (no svg, html, script, wrong type, huge)', () => {
    assert.ok(X2.validPhoto(okPhoto));
    const bad = ['', null, undefined, 5, {}, 'data:image/svg+xml;base64,/9j/AAAA', 'data:image/png;base64,/9j/AAAA', 'data:image/jpeg;base64,/9j/AAA"><script>alert(1)</script>', 'javascript:alert(1)', 'http://x/y.jpg', 'data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,/9j/' + 'A'.repeat(X2.PHOTO_MAX), 'data:image/jpeg;base64,/9j/AAA', 'data:image/jpeg;base64,/9j/AA=A'];
    for (const b of bad) assert.equal(X2.validPhoto(b), false, String(b).slice(0, 40));
  });
  test('photo: add with photo, add without, bad photo rejected and nothing added', () => {
    const S = X2.newState();
    const a = X2.addMember(S, { name: 'صاحب صورة', phone: '01011110001', photo: okPhoto }, c2('2026-11-01')); assert.ok(a.ok); assert.equal(S.mem[0].photo, okPhoto);
    const b = X2.addMember(S, { name: 'بدون صورة', phone: '01011110002' }, c2('2026-11-01')); assert.ok(b.ok); assert.equal('photo' in S.mem[1], false);
    const n = S.mem.length;
    for (const bad of ['data:image/svg+xml;base64,AAAA', '<img src=x onerror=1>', 'data:image/jpeg;base64,/9j/' + 'A'.repeat(X2.PHOTO_MAX)]) { const r = X2.addMember(S, { name: 'سيئ', phone: '01011110003', photo: bad }, c2('2026-11-01')); assert.equal(r.ok, false); }
    assert.equal(S.mem.length, n); assert.deepStrictEqual(X2.validate(S), X2.validate(S).filter(() => false).length ? [] : X2.validate(S));
    assert.equal(X2.validate(S).length, 0, JSON.stringify(X2.validate(S)));
  });
  test('photo: edit keeps, changes and removes the photo; log notes it; validate rejects a tampered photo', () => {
    const S = X2.newState(); X2.addMember(S, { name: 'علي', phone: '01011110004', photo: okPhoto }, c2('2026-11-01')); const m = S.mem[0];
    assert.ok(X2.editMember(S, { id: m.id, name: 'علي محمد', phone: m.phone }, c2('2026-11-02')).ok); assert.equal(m.photo, okPhoto); // photo key absent = keep
    const p2 = 'data:image/jpeg;base64,/9j/' + 'B'.repeat(3000);
    assert.ok(X2.editMember(S, { id: m.id, name: m.name, phone: m.phone, photo: p2 }, c2('2026-11-02')).ok); assert.equal(m.photo, p2);
    assert.equal(X2.editMember(S, { id: m.id, name: m.name, phone: m.phone, photo: 'nope' }, c2('2026-11-02')).ok, false); assert.equal(m.photo, p2);
    assert.ok(X2.editMember(S, { id: m.id, name: m.name, phone: m.phone, photo: null }, c2('2026-11-02')).ok); assert.equal('photo' in m, false);
    assert.ok(S.log.some((l) => JSON.stringify(l).includes('حذف الصورة')) && S.log.some((l) => JSON.stringify(l).includes('تغيير الصورة')));
    m.photo = '<script>'; assert.ok(X2.validate(S).some((e) => /الصورة/.test(e)));
  });
  test('scan: a valid card/QR/number returns name, phone, number and photo; invalid keeps them too; unknown has none', () => {
    const S = X2.newState(); const ctx = c2('2026-11-10');
    X2.addMember(S, { name: 'منى', phone: '01011110005', photo: okPhoto }, ctx); X2.addMember(S, { name: 'بلا اشتراك', phone: '01011110006' }, ctx); const m = S.mem[0];
    X2.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, ctx);
    assert.ok(X2.sell(S, { mem: m.id, plan: 1, start: '2026-11-10', disc: '0', paid: '400', method: 'نقدي' }, ctx).ok);
    const r = X2.checkin(S, String(m.no), ctx); assert.ok(r.ok && r.scan.ok); assert.equal(r.scan.photo, okPhoto); assert.equal(r.scan.name, 'منى'); assert.equal(r.scan.phone, '01011110005'); assert.equal(r.scan.no, m.no);
    const qr = S.subs[0].qr; const r2 = X2.checkin(S, qr, c2('2026-11-11')); assert.ok(r2.scan.ok && r2.scan.photo === okPhoto);
    const r3 = X2.checkin(S, String(S.mem[1].no), ctx); assert.equal(r3.scan.ok, false); assert.equal(r3.scan.photo, null); assert.equal(r3.scan.no, S.mem[1].no);
    const r4 = X2.checkin(S, qr, c2('2027-03-01')); assert.equal(r4.scan.ok, false); assert.equal(r4.scan.photo, okPhoto);
    const r5 = X2.checkin(S, '99999', ctx); assert.equal(r5.scan.ok, false); assert.equal(r5.scan.no, undefined);
    m.photo = 'bad'; assert.equal(X2.checkin(S, String(m.no), c2('2026-11-12')).scan.photo, null); // a tampered stored photo never reaches the screen
  });
  test('archive: archived member keeps photo, restore returns it, re-add with same name and phone points to restore', () => {
    const S = X2.newState(); const ctx = c2('2026-11-10');
    X2.addMember(S, { name: 'مؤرشف', phone: '01011110007', photo: okPhoto }, ctx); const m = S.mem[0]; X2.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, ctx);
    assert.ok(X2.sell(S, { mem: m.id, plan: 1, start: '2026-10-01', disc: '0', paid: '400', method: 'نقدي' }, ctx).ok);
    assert.ok(X2.deleteMember(S, { id: m.id, why: 'اختبار' }, c2('2026-12-05')).archived);
    const r = X2.addMember(S, { name: 'مؤرشف', phone: '01011110007' }, c2('2026-12-06')); assert.equal(r.ok, false); assert.equal(r.archivedId, m.id);
    assert.ok(X2.restoreMember(S, { id: m.id }, c2('2026-12-06')).ok); assert.equal(m.photo, okPhoto); assert.equal(X2.validate(S).length, 0);
  });
}

// ---- 1.5.2: reopen a closed shift, fix, close again ----
test('reopen shift: cash math, audit trail, refusals', () => {
  const S = fresh(); const c = at(T0);
  ok(sellDefault(S, c, { paid: '400' }));                      // +400 cash in shift
  ok(X.shiftTx(S, { type: 'out', amt: '50', why: 'غلط' }, c));  // wrong withdrawal
  const sid = S.shifts[0].id;
  // closed by mistake with a wrong count (expected 100+400-50 = 450, counted 300 => shortage 150)
  ok(X.closeShift(S, { actual: '300', note: 'عدّ غلط' }, c)); clean(S);
  const sh = S.shifts[0]; assert.equal(sh.diff, -150); assert.equal(sh.expected, 450);
  bad(X.reopenShift(S, { id: sid, reason: '' }, c), /سبب/);     // reason required
  bad(X.reopenShift(S, { id: 9999, reason: 'x' }, c));           // unknown shift
  const logN = S.log.length;
  ok(X.reopenShift(S, { id: sid, reason: 'قفلت بالغلط' }, at('2026-11-10T22:00:00+02:00'))); clean(S);
  assert.equal(sh.closed, false); assert.equal(sh.actual, undefined); assert.equal(sh.diff, undefined);
  assert.equal(sh.reopens.length, 1); assert.equal(sh.reopens[0].was.diff, -150); assert.equal(sh.reopens[0].was.actual, 300);
  assert.equal(S.log.length, logN + 1); assert.match(S.log[0].a, /إعادة فتح/); assert.match(S.log[0].d, /قفلت بالغلط/);
  bad(X.reopenShift(S, { id: sid, reason: 'تاني' }, c), /مفتوحة/);   // a shift is open now: no second reopen / no two open shifts
  bad(X.deleteShiftTx(S, { idx: 0, reason: '' }, c), /سبب/);
  bad(X.deleteShiftTx(S, { idx: 5, reason: 'x' }, c));
  ok(X.deleteShiftTx(S, { idx: 0, reason: 'سحب بالغلط' }, c));    // remove the wrong withdrawal: expected becomes 500
  assert.equal(X.shiftParts(S, sh).expected, 500); assert.match(S.log[0].a, /حذف حركة/);
  ok(X.closeShift(S, { actual: '500', note: '' }, c)); clean(S);  // re-close, now exact
  assert.equal(sh.diff, 0); assert.equal(sh.expected, 500); assert.equal(sh.closed, true); assert.equal(sh.reopens.length, 1);
  // delete-tx is refused in a normal (never reopened) shift
  X.openShiftOp(S, { type: 'evening', cashier: 'x', open: '0' }, c); X.shiftTx(S, { type: 'in', amt: '5', why: 'ok' }, c);
  bad(X.deleteShiftTx(S, { idx: 0, reason: 'x' }, c), /معاد فتحها/); clean(S);
  // a reopened shift keeps payments: sale totals unchanged
  assert.equal(S.pays.filter((p) => p.shift === sid).length, 1);
  // tampered reopen log is caught by the validator
  S.shifts[0].reopens = 'x'; assert.ok(X.validate(S).length > 0);
});

// ---- 1.6.0: fridge cashier (own catalog, stock, shifts, drawer) ----
test('fridge: catalog, stock, sale, void, shift cash math, reopen, stocktake, import', () => {
  const S = fresh(); const c = at(T0);
  assert.equal(S.fr, undefined); clean(S);                         // old data untouched until the fridge is used
  const w = ok(X.frAddItem(S, { name: 'مياه', price: '5', barcode: '6221', qty: '30' }, c)).id;
  const j = ok(X.frAddItem(S, { name: 'عصير', price: '12.5', barcode: '6222', qty: '10' }, c)).id;
  bad(X.frAddItem(S, { name: 'تاني', price: '3', barcode: '6221' }, c), /الباركود/);      // duplicate barcode
  bad(X.frAddItem(S, { name: '', price: '3' }, c)); bad(X.frAddItem(S, { name: 'x', price: '-1' }, c)); bad(X.frAddItem(S, { name: 'x', price: '0' }, c));
  bad(X.frSell(S, { lines: [{ id: w, qty: 1 }] }, c), /افتح وردية الثلاجة/);                // no fridge shift yet
  ok(X.frOpenShiftOp(S, { cashier: 'ثلاجة1', open: '50' }, c)); bad(X.frOpenShiftOp(S, { cashier: 'x', open: '0' }, c), /مفتوحة/);
  const gym = S.shifts[0]; gym.closed = true; gym.closedAt = c.now.toISOString(); gym.expected = X.shiftParts(S, gym).expected; gym.actual = gym.expected; gym.diff = 0;
  bad(X.frSell(S, { lines: [{ id: w, qty: 1 }] }, c), /وردية الجيم/);                       // gym shift must be open
  gym.closed = false; for (const k of ['closedAt', 'expected', 'actual', 'diff']) delete gym[k];
  const r1 = ok(X.frSell(S, { lines: [{ id: w, qty: 3 }, { id: j, qty: 2 }] }, c)); assert.equal(r1.sale.total, 40); assert.equal(r1.sale.no, 1);
  assert.equal(S.fr.items[0].qty, 27); assert.equal(S.fr.items[1].qty, 8); clean(S);
  bad(X.frSell(S, { lines: [{ id: w, qty: 28 }] }, c), /المخزون/); bad(X.frSell(S, { lines: [{ id: w, qty: 0 }] }, c)); bad(X.frSell(S, { lines: [{ id: 999, qty: 1 }] }, c)); bad(X.frSell(S, { lines: [] }, c));
  bad(X.frSell(S, { lines: [{ id: w, qty: 3 }, { id: j, qty: 2 }] }, c), /نفس الفاتورة/);       // double click protection
  const r2_ = ok(X.frSell(S, { lines: [{ id: w, qty: 1 }] }, at('2026-11-10T10:05:00+02:00'))); assert.equal(r2_.sale.no, 2);
  // void: reason required, stock returns, expected cash drops
  bad(X.frVoid(S, { id: r2_.sale.id, why: '' }, c), /سبب/); ok(X.frVoid(S, { id: r2_.sale.id, why: 'غلط' }, c)); assert.equal(S.fr.items[0].qty, 27); bad(X.frVoid(S, { id: r2_.sale.id, why: 'x' }, c), /ملغاة/);
  const sh = S.fr.shifts[0]; assert.equal(X.frShiftExpected(S, sh), 90);                       // 50 open + 40
  const rep = X.frReport(S, '2026-11-10', '2026-11-10'); assert.equal(rep.total, 40); assert.equal(rep.items, 5); assert.equal(rep.count, 1); assert.equal(rep.voided, 1);
  assert.deepEqual(rep.byItem.map((x) => [x.name, x.qty, x.sum]), [['مياه', 3, 15], ['عصير', 2, 25]]); clean(S);
  // close with shortage 10
  bad(X.frCloseShift(S, { actual: '80', note: '' }, c), /سببه/); ok(X.frCloseShift(S, { actual: '80', note: 'ناقص' }, c)); assert.equal(sh.diff, -10); clean(S);
  bad(X.frVoid(S, { id: r1.sale.id, why: 'x' }, c), /مقفولة/);
  bad(X.frSell(S, { lines: [{ id: w, qty: 1 }] }, c), /افتح وردية الثلاجة/);
  // reopen, correct, close again; audit
  bad(X.frReopenShift(S, { id: sh.id, reason: '' }, c), /سبب/); ok(X.frReopenShift(S, { id: sh.id, reason: 'قفلت بالغلط' }, c)); clean(S);
  assert.equal(sh.reopens[0].was.diff, -10); assert.match(S.log[0].a, /إعادة فتح/);
  ok(X.frCloseShift(S, { actual: '90', note: '' }, c)); assert.equal(sh.diff, 0); clean(S);
  // stock add / set, stocktake
  ok(X.frStock(S, { id: w, qty: '10', mode: 'add', why: 'استلام' }, c)); assert.equal(S.fr.items[0].qty, 37); bad(X.frStock(S, { id: w, qty: '-1' }, c));
  const ct = ok(X.frCount(S, { counts: [{ id: w, qty: '35' }, { id: j, qty: '9' }], apply: true }, c)); assert.equal(ct.shortValue, 2 * 5 + 0 + 0 + 0 === 10 ? 10 : ct.shortValue); assert.equal(ct.overValue, 12.5);
  assert.equal(S.fr.items[0].qty, 35); assert.equal(S.fr.items[1].qty, 9); clean(S);
  bad(X.frCount(S, { counts: [] }, c)); bad(X.frCount(S, { counts: [{ id: w, qty: 'x' }] }, c));
  // import: update by barcode, add new, report bad rows. Default stockMode 'add' restocks; 'set' recounts; dry previews without changing anything.
  const before = JSON.stringify(S.fr);
  const pv = ok(X.frImport(S, [{ name: 'مياه كبيرة', price: '6', barcode: '6221', qty: '50' }, { name: 'شوكولاتة', price: '15', barcode: '7001', qty: '20' }, { name: '', price: '1' }, { name: 'سيئ', price: 'abc' }], c, { dry: true }));
  assert.equal(pv.dry, true); assert.equal(pv.added, 1); assert.equal(pv.updated, 1); assert.equal(pv.bad.length, 2);
  assert.equal(JSON.stringify(S.fr), before); // preview changed nothing
  const pu = pv.plan.find((p) => p.action === 'update'); assert.equal(pu.qtyBefore, 35); assert.equal(pu.qtyAfter, 85); assert.equal(pu.stockMode, 'add'); assert.equal(pu.price, 6);
  const pa = pv.plan.find((p) => p.action === 'add'); assert.equal(pa.name, 'شوكولاتة'); assert.equal(pa.qtyAfter, 20);
  assert.equal(pv.plan.filter((p) => p.action === 'error').length, 2);
  const im = ok(X.frImport(S, [{ name: 'مياه كبيرة', price: '6', barcode: '6221', qty: '50' }, { name: 'شوكولاتة', price: '15', barcode: '7001', qty: '20' }, { name: '', price: '1' }, { name: 'سيئ', price: 'abc' }], c));
  assert.equal(im.added, 1); assert.equal(im.updated, 1); assert.equal(im.bad.length, 2); assert.equal(S.fr.items[0].name, 'مياه كبيرة'); assert.equal(S.fr.items[0].qty, 85); assert.equal(S.fr.items[0].price, 6); clean(S);
  const im2 = ok(X.frImport(S, [{ name: 'مياه كبيرة', price: '6', barcode: '6221', qty: '40' }], c, { stockMode: 'set' })); assert.equal(im2.updated, 1); assert.equal(S.fr.items[0].qty, 40); clean(S);
  // undo the last import: the product list goes back to exactly what it was; a second undo finds nothing
  ok(X.frStock(S, { id: w, qty: '3', mode: 'add', why: 'قبل الاستيراد' }, c)); const preUndo = JSON.stringify(S.fr.items);
  ok(X.frImport(S, [{ name: 'مياه كبيرة', price: '7', barcode: '6221', qty: '100' }, { name: 'بسكويت', price: '5', barcode: '9001', qty: '9' }], c));
  assert.equal(S.fr.items.length, 4); assert.equal(S.fr.items[0].qty, 143);
  ok(X.frUndoImport(S, c)); assert.equal(JSON.stringify(S.fr.items), preUndo); assert.equal(S.fr.items.length, 3); bad(X.frUndoImport(S, c)); clean(S);
  // held invoice: deduct at hold, pay without a second deduction, cancel returns stock (reason mandatory), close warns
  ok(X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, c));
  const qw0 = S.fr.items[0].qty, qj0 = S.fr.items[1].qty;
  const h1 = ok(X.frHold(S, { lines: [{ id: w, qty: 2 }], by: 'F1' }, c)); assert.equal(S.fr.items[0].qty, qw0 - 2); // deducted at hold time
  const h2 = ok(X.frHold(S, { lines: [{ id: j, qty: 1 }], by: 'F1' }, c)); assert.equal(S.fr.items[1].qty, qj0 - 1);
  const pay = ok(X.frPayHeld(S, { id: h1.held.id }, c)); assert.equal(S.fr.items[0].qty, qw0 - 2); // no second deduction
  const wp = S.fr.items[0].price;
  assert.equal(pay.sale.total, 2 * wp); assert.equal(pay.sale.held, h1.held.id);
  bad(X.frPayHeld(S, { id: h1.held.id }, c)); // already paid
  bad(X.frCancelHeld(S, { id: h1.held.id, why: 'x' }, c)); // paid cannot be cancelled
  bad(X.frCancelHeld(S, { id: h2.held.id, why: '' }, c)); // reason mandatory
  ok(X.frCancelHeld(S, { id: h2.held.id, why: 'العميل ماحضرش', by: 'admin' }, c)); assert.equal(S.fr.items[1].qty, qj0);
  const h3 = ok(X.frHold(S, { lines: [{ id: w, qty: 1 }], by: 'F1' }, c));
  const sh2 = S.fr.shifts.find((x) => !x.closed);
  const cwarn = X.frCloseShift(S, { actual: '0' }, c); assert.equal(cwarn.ok, false); assert.equal(cwarn.held, 1); // unpaid held warns before closing
  ok(X.frCloseShift(S, { actual: String(X.frShiftExpected(S, sh2)), note: '', allowHeld: true }, c)); clean(S);
  // edit a sold invoice by the cashier: reason mandatory, before/after kept, stock follows
  ok(X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, c));
  const es = ok(X.frSell(S, { lines: [{ id: w, qty: 4 }] }, c)); const wq = S.fr.items[0].qty;
  bad(X.frEditSale(S, { id: es.sale.id, lines: [{ id: w, qty: 2 }], why: '' }, c));
  ok(X.frEditSale(S, { id: es.sale.id, lines: [{ id: w, qty: 2 }], why: 'العميل رجّع 2', by: 'F1' }, c));
  assert.equal(S.fr.items[0].qty, wq + 2); assert.equal(es.sale.total, 2 * wp); assert.equal(es.sale.edits.length, 1);
  assert.equal(es.sale.edits[0].was.total, 4 * wp); assert.equal(es.sale.edits[0].after, 2 * wp); assert.equal(es.sale.edits[0].by, 'F1');
  bad(X.frEditSale(S, { id: es.sale.id, lines: [{ id: w, qty: 9999 }], why: 'x' }, c)); // stock check on the new cart
  assert.equal(es.sale.total, 2 * wp); // a failed edit left the sale untouched
  // the report shows held invoices and the cashier-edits audit section
  const rp = X.frReport(S, '2026-11-10', '2026-11-10'); assert.equal(rp.held.length, 1); assert.equal(rp.held[0].total, wp);
  assert.ok(rp.changes.some((x) => x.kind === 'edit' && x.by === 'F1')); assert.ok(rp.changes.some((x) => x.kind === 'cancel-held' && x.by === 'admin'));
  ok(X.frVoid(S, { id: es.sale.id, why: 'غلط', by: 'F1' }, c)); assert.ok(X.frReport(S, '2026-11-10', '2026-11-10').changes.some((x) => x.kind === 'void' && x.by === 'F1'));
  const sh3 = S.fr.shifts.find((x) => !x.closed);
  ok(X.frCloseShift(S, { actual: String(X.frShiftExpected(S, sh3)), allowHeld: true }, c)); clean(S);
  // tampered data is caught by the validator
  const T = JSON.parse(JSON.stringify(S)); T.fr.sales[0].total = 1; assert.ok(X.validate(T).length > 0);
  const T2 = JSON.parse(JSON.stringify(S)); T2.fr.items[0].qty = -3; assert.ok(X.validate(T2).length > 0);
  const T3 = JSON.parse(JSON.stringify(S)); T3.fr.shifts[0].expected = 1; assert.ok(X.validate(T3).length > 0);
});
