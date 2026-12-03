// 1.7.0 fridge money math: every total exact to the piaster (2 decimals), checked against
// integer-piaster reference arithmetic (no floats in the reference). Run: node --test test/f169-frmath.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const X = require('../app/core.js');

const ctx = () => ({ now: new Date(), rand: (n) => crypto.randomBytes(n) });
// integer-piaster helpers: the reference never uses float multiplication for money
const P = (egp) => Math.round(egp * 100); // "12.75" -> 1275 piasters (from a 2-decimal number)
const E = (p) => p / 100;

function seedState() {
  const S = X.newState();
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, ctx()); // fridge sales need an open gym shift
  return S;
}
function addItems(S, defs) {
  X.frEnsure(S);
  const ids = {};
  for (const d of defs) { const r = X.frAddItem(S, { name: d[0], price: d[1], barcode: d[2] || '', qty: d[3] == null ? '' : String(d[3]) }, ctx()); assert.ok(r.ok, d[0]); ids[d[0]] = r.id; }
  return ids;
}

test('parseMoney: exact piasters, Arabic digits and decimal separator, comma thousands', () => {
  assert.equal(X.parseMoney('12.75').val, 12.75);
  assert.equal(X.parseMoney('0.05').val, 0.05);
  assert.equal(X.parseMoney('١٢٫٧٥').val, 12.75); // Arabic-Indic digits + Arabic decimal separator
  assert.equal(X.parseMoney('1,234.50').val, 1234.5);
  assert.equal(X.parseMoney('7').val, 7);
  assert.ok(!X.parseMoney('1.005').ok); // third decimal refused, never silently rounded
  assert.ok(!X.parseMoney('-5').ok);
  assert.ok(!X.parseMoney('').ok);
  assert.equal(X.parseMoney('', { empty: 0 }).val, 0);
  assert.ok(!X.parseMoney('0').ok);
  assert.equal(X.parseMoney('0', { allowZero: true }).val, 0);
  assert.ok(!X.parseMoney('1000000.01').ok); // over MAXAMT
  assert.equal(X.parseMoney('1000000').val, 1000000);
});

test('r2: float traps land on the exact piaster', () => {
  assert.equal(X.r2(0.1 + 0.2), 0.3);
  assert.equal(X.r2(2.55 * 3), 7.65);
  assert.equal(X.r2(0.29 * 3), 0.87);
  assert.equal(X.r2(4.35 * 3), 13.05);
  assert.equal(X.r2(1.115 * 100), 111.5);
  assert.equal(X.r2(19.99 * 3), 59.97);
});

test('fridge cart: known float-trap combinations total to the exact piaster', () => {
  const S = seedState();
  const ids = addItems(S, [['a', '0.10', '1', 100], ['b', '0.20', '2', 100], ['c', '2.55', '3', 100], ['d', '19.99', '4', 100], ['e', '0.29', '5', 100], ['f', '4.35', '6', 100]]);
  X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, ctx());
  const sell = (lines) => { const r = X.frSell(S, { lines }, ctx()); assert.ok(r.ok, JSON.stringify(r)); return r.sale; };
  assert.equal(sell([{ id: ids.a, qty: 1 }, { id: ids.b, qty: 1 }]).total, 0.30); // 0.1+0.2
  assert.equal(sell([{ id: ids.c, qty: 3 }]).total, 7.65);
  assert.equal(sell([{ id: ids.e, qty: 3 }]).total, 0.87);
  assert.equal(sell([{ id: ids.d, qty: 3 }]).total, 59.97);
  assert.equal(sell([{ id: ids.f, qty: 3 }]).total, 13.05);
  const mixed = sell([{ id: ids.a, qty: 7 }, { id: ids.c, qty: 2 }, { id: ids.d, qty: 1 }, { id: ids.e, qty: 11 }]);
  // reference in piasters: 7*10 + 2*255 + 1*1999 + 11*29 = 70+510+1999+319 = 2898
  assert.equal(mixed.total, E(2898));
});

test('fridge cart: 600 random carts match integer-piaster reference exactly', () => {
  let seed = 20261203;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const S = seedState();
  X.frEnsure(S);
  const items = [];
  for (let i = 0; i < 25; i++) {
    const piasters = 5 + Math.floor(rnd() * 200000); // 0.05 .. 2000.00
    const r = X.frAddItem(S, { name: 'p' + i, price: E(piasters).toFixed(2), barcode: 'B' + i, qty: '100000' }, ctx());
    assert.ok(r.ok);
    items.push({ id: r.id, p: piasters });
  }
  X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, ctx());
  for (let n = 0; n < 600; n++) {
    const nLines = 1 + Math.floor(rnd() * 8);
    const lines = []; let ref = 0;
    for (let k = 0; k < nLines; k++) {
      const it = items[Math.floor(rnd() * items.length)];
      const qty = 1 + Math.floor(rnd() * 20);
      lines.push({ id: it.id, qty });
      ref += it.p * qty; // core merges duplicate ids into one line with summed qty; multiplication per merged line equals this sum of piasters
    }
    const r = X.frSell(S, { lines }, ctx());
    assert.ok(r.ok, 'cart ' + n);
    assert.equal(r.sale.total, E(ref), 'cart ' + n + ' lines ' + JSON.stringify(lines));
    // every stored line price is itself an exact piaster value
    for (const l of r.sale.lines) assert.ok(X.isMoney(l.price), 'line price not exact');
  }
});

test('shift expected, close difference and report: exact to the piaster end to end', () => {
  const S = seedState();
  const ids = addItems(S, [['مياه', '12.75', '10', 50], ['عصير', '7.50', '11', 50], ['علكة', '0.25', '12', 50]]);
  X.frOpenShiftOp(S, { cashier: 'F1', open: '100.25' }, ctx());
  const sh = X.frOpenShift(S);
  X.frSell(S, { lines: [{ id: ids['مياه'], qty: 2 }] }, ctx()); // 25.50
  X.frSell(S, { lines: [{ id: ids['عصير'], qty: 3 }] }, ctx()); // 22.50
  X.frSell(S, { lines: [{ id: ids['علكة'], qty: 7 }] }, ctx()); // 1.75
  // expected = 100.25 + 25.50 + 22.50 + 1.75 = 150.00
  assert.equal(X.frShiftExpected(S, sh), 150.00);
  // close short 5 piasters with a note
  const cl = X.frCloseShift(S, { actual: '149.95', note: 'عجز ٥ قروش' }, ctx());
  assert.ok(cl.ok);
  assert.equal(sh.expected, 150.00);
  assert.equal(sh.actual, 149.95);
  assert.equal(sh.diff, -0.05);
  // report: totals exact, voided excluded
  const day = X.today(new Date());
  const R = X.frReport(S, day, day);
  assert.equal(R.total, 49.75); // 25.50+22.50+1.75
  assert.equal(R.count, 3);
  assert.equal(R.items, 12);
  const byWater = R.byItem.find((x) => x.name === 'مياه');
  assert.equal(byWater.sum, 25.50);
  assert.equal(byWater.qty, 2);
  assert.equal(R.shifts.length, 1);
  assert.equal(R.shifts[0].expected, 150.00);
  assert.equal(R.shifts[0].diff, -0.05);
});

test('void and edit recompute shift expected to the piaster', () => {
  const S = seedState();
  const ids = addItems(S, [['مياه', '12.75', '10', 50], ['عصير', '7.50', '11', 50]]);
  X.frOpenShiftOp(S, { cashier: 'F1', open: '50.05' }, ctx());
  const sh = X.frOpenShift(S);
  const s1 = X.frSell(S, { lines: [{ id: ids['مياه'], qty: 1 }] }, ctx()).sale; // 12.75
  const s2 = X.frSell(S, { lines: [{ id: ids['عصير'], qty: 1 }] }, ctx()).sale; // 7.50
  assert.equal(X.frShiftExpected(S, sh), 70.30); // 50.05+12.75+7.50
  const ed = X.frEditSale(S, { id: s1.id, lines: [{ id: ids['مياه'], qty: 3 }], why: 'العميل زوّد', by: 'F1' }, ctx());
  assert.ok(ed.ok);
  assert.equal(ed.sale.total, 38.25); // 3*12.75
  assert.equal(ed.sale.edits[0].was.total, 12.75);
  assert.equal(X.frShiftExpected(S, sh), 95.80); // 50.05+38.25+7.50
  const vd = X.frVoid(S, { id: s2.id, why: 'غلط', by: 'F1' }, ctx());
  assert.ok(vd.ok);
  assert.equal(X.frShiftExpected(S, sh), 88.30); // 50.05+38.25
  const day = X.today(new Date());
  const R = X.frReport(S, day, day);
  assert.equal(R.total, 38.25); // voided sale excluded
  assert.equal(R.voided, 1);
  assert.equal(R.changes.length, 2); // the edit and the void, both with reasons and names
});

test('held invoice: total kept to the piaster, stock deducted once across hold->pay', () => {
  const S = seedState();
  const ids = addItems(S, [['شوكولاتة', '3.35', '20', 10]]);
  X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, ctx());
  const h = X.frHold(S, { lines: [{ id: ids['شوكولاتة'], qty: 3 }], by: 'F1' }, ctx());
  assert.ok(h.ok);
  assert.equal(h.held.total, 10.05); // 3*3.35
  assert.equal(S.fr.items[0].qty, 7); // deducted at hold
  const p = X.frPayHeld(S, { id: h.held.id }, ctx());
  assert.ok(p.ok);
  assert.equal(p.sale.total, 10.05); // same total, to the piaster
  assert.equal(S.fr.items[0].qty, 7); // NOT deducted again
  const sh = X.frOpenShift(S);
  assert.equal(X.frShiftExpected(S, sh), 10.05);
});

test('stocktake shortage/over values in exact piasters', () => {
  const S = seedState();
  const ids = addItems(S, [['مياه', '12.75', '10', 30], ['عصير', '0.55', '11', 30]]);
  const r = X.frCount(S, { counts: [{ id: ids['مياه'], qty: '28' }, { id: ids['عصير'], qty: '33' }], apply: false, by: 'F1' }, ctx());
  assert.ok(r.ok);
  assert.equal(r.shortValue, 25.50); // -2 * 12.75
  assert.equal(r.overValue, 1.65); // +3 * 0.55
});

test('import: Arabic-digit prices parse to exact piasters; add vs set stock modes', () => {
  const S = seedState();
  X.frEnsure(S);
  const r1 = X.frImport(S, [{ name: 'مياه', price: '١٢٫٧٥', barcode: '10', qty: '30' }], ctx(), { stockMode: 'add' });
  assert.ok(r1.ok);
  assert.equal(S.fr.items[0].price, 12.75);
  assert.equal(S.fr.items[0].qty, 30);
  const r2 = X.frImport(S, [{ name: 'مياه', price: '12.75', barcode: '10', qty: '5' }], ctx(), { stockMode: 'add' });
  assert.equal(S.fr.items[0].qty, 35); // restock adds
  const r3 = X.frImport(S, [{ name: 'مياه', price: '12.75', barcode: '10', qty: '20' }], ctx(), { stockMode: 'set' });
  assert.equal(S.fr.items[0].qty, 20); // recount sets
  const und = X.frUndoImport(S, ctx());
  assert.ok(und.ok);
  assert.equal(S.fr.items[0].qty, 35); // undo restores the exact prior list
});

test('close with exact match needs no note; mismatch without note refused (piaster-level)', () => {
  const S = seedState();
  const ids = addItems(S, [['مياه', '0.05', '10', 10]]);
  X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, ctx());
  X.frSell(S, { lines: [{ id: ids['مياه'], qty: 1 }] }, ctx()); // expected 0.05
  const noNote = X.frCloseShift(S, { actual: '0.04', note: '' }, ctx());
  assert.ok(!noNote.ok); // one-piaster difference is caught
  const exact = X.frCloseShift(S, { actual: '0.05', note: '' }, ctx());
  assert.ok(exact.ok);
  assert.equal(exact.diff, 0);
});
