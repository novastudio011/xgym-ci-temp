const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs');
const X = require('../frxlsx.js');
// /tmp/test-products.* are built by the CI step before this test runs (see ci-run); build them inline here instead
const { execSync } = require('child_process');
test('xlsx with Arabic header: shared strings, numbers, a missing barcode cell', () => {
  const r = X.parseProductFile('p.xlsx', fs.readFileSync('/tmp/test-products.xlsx'));
  assert.ok(r.ok); assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0], { name: 'مياه صغيرة', price: '5', barcode: '6221001', qty: '30', _row: 2 });
  assert.equal(r.rows[2].barcode, ''); assert.equal(r.rows[2].name, 'عصير مانجو');
});
test('csv with BOM and header', () => {
  const r = X.parseProductFile('p.csv', fs.readFileSync('/tmp/test-products.csv'));
  assert.ok(r.ok); assert.equal(r.rows.length, 2); assert.equal(r.header, true);
});
test('csv without header falls back to name,price,barcode,qty order; semicolon separator', () => {
  const r = X.parseProductFile('p.csv', fs.readFileSync('/tmp/test-nohead.csv'));
  assert.ok(r.ok); assert.equal(r.header, false); assert.equal(r.rows[1].barcode, '7001');
});
test('empty and garbage files are rejected clearly', () => {
  assert.ok(!X.parseProductFile('p.xlsx', Buffer.from('not a zip')).ok);
  assert.ok(!X.parseProductFile('p.csv', Buffer.from('')).ok);
  assert.ok(!X.parseProductFile('p.csv', Buffer.from('   \n  ')).ok); // blank lines only
});
