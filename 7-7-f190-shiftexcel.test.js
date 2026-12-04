const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const X = require('../app/core.js');
const { Store } = require('../store.js');
const { writeXlsx, unzip } = require('../frxlsx.js');
const rand = (n) => crypto.randomBytes(n);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'xgym-x-'));
function mk(dir) { const bk = path.join(dir, 'bk'), bk2 = path.join(dir, 'bk2'); return { st: new Store({ dataDir: path.join(dir, 'data'), backupDir: () => bk, backupDir2: () => bk2, log: () => {} }), bk, bk2 }; }
function build() {
  const S = X.newState(); let t = new Date('2026-11-02T09:00:00+02:00').getTime(); const c = () => ({ now: new Date((t += 60000)), rand });
  X.addMember(S, { name: 'عضو إكسل', phone: '01001112223' }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'كريم', open: '100' }, c());
  X.sell(S, { mem: S.mem[0].id, plan: 1, start: '2026-11-02', disc: '0', payMode: 'full', paid: '', method: 'نقدي' }, c());
  return { S, c };
}
test('f190: closed shift gives a real xlsx with summary + payments, nothing changes in state', () => {
  const { S, c } = build(); const r = X.closeShift(S, { actual: '500', note: 'x' }, c()); assert.ok(r.ok || r.error);
  const before = JSON.stringify(S);
  const sh = S.shifts.find((x) => x.closed); const x = X.shiftXlsx(S, 'gym', sh.id);
  assert.ok(x && x.day === '2026-11-02' && x.sheets.length >= 3);
  const buf = writeXlsx(x.sheets); assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const z = unzip(buf); assert.ok(z.has('xl/workbook.xml') && z.has('xl/worksheets/sheet1.xml'));
  assert.ok(z.get('xl/worksheets/sheet2.xml').toString('utf8').includes('عضو إكسل'));
  assert.equal(JSON.stringify(S), before);
  assert.equal(X.shiftXlsx(S, 'gym', 99999), null);
});
test('f190: write goes to both folders, per day, never overwrites', () => {
  const d = tmp(); const { st, bk, bk2 } = mk(d); st.open();
  const buf = Buffer.from('PK-test');
  const a = st.shiftExcelWrite('2026-11-02', 'gym-shift-1-morning-2026-11-02', buf);
  const b = st.shiftExcelWrite('2026-11-02', 'gym-shift-1-morning-2026-11-02', Buffer.from('second'));
  assert.ok(a.ok && b.ok && a.files.length === 2);
  for (const root of [bk, bk2]) {
    const dir = path.join(root, 'shifts', '2026-11-02');
    assert.equal(fs.readFileSync(path.join(dir, 'gym-shift-1-morning-2026-11-02.xlsx'), 'utf8'), 'PK-test');
    assert.equal(fs.readFileSync(path.join(dir, 'gym-shift-1-morning-2026-11-02-2.xlsx'), 'utf8'), 'second');
  }
  assert.equal(st.shiftExcelWrite('../evil', 'a', buf).ok, false);
});
