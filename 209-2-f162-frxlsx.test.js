const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const X = require('../frxlsx.js');
// fixtures embedded as base64: the suite builds its own files in the OS temp dir, on every platform
const FX = { 'test-products.xlsx': 'UEsDBBQAAAAIALGlfl0U68C67gAAANgBAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbK2Ru04DMRBFe77Ccot2vaFACGWTgkcJSIQPGNmzD8UveSZh8/fMbqRIUEBDZdl37vGRvd5OwasjFhpTbPWqbrTCaJMbY9/qj91zdacVMUQHPkVs9QlJbzdX690pIykpR2r1wJzvjSE7YACqU8YoSZdKAJZt6U0Gu4cezU3T3BqbImPkimeGFtgjdnDwrJ4mOT+bSF+rh/PgfFerIWc/WmCJzZwaKb6KeRkdqjco/AJBxszkzWcqexoQmcyyrOrfccfofkhXqetGiy7ZQ5BKTbkguAUWfH3hX/8hQgMUdO9c5DnpnyW+sS8iZvmYzRdQSwMEFAAAAAgAsaV+XdZ+xcDxAAAAdwEAABQAAAB4bC9zaGFyZWRTdHJpbmdzLnhtbG2QQU7EMAxF95wi8p5JYQEIJZkFEieAA0RtmEZqk9KkCNZQqLhIASGhapjFcBLnNqQjFWbRne3n/79ltrwvC3Knaqet4XC0SIAok9pMmxWH66vLwzMgzkuTycIaxeFBOViKA+acJ1FqHIfc++qcUpfmqpRuYStlIrmxdSl9bOsVdVWtZOZypXxZ0OMkOaGl1AZIahvjOZwCaYy+bdTF1I8JWjAvsA9P2OM6tIx6weg43SNr3OIwS96iagiPocOvOR5JG17x/Y9NgbtxH14IbvAnlsPezqT/Dt3ovLvsY4ZvcTMqSWij0zN+hu5/hcbPiV9QSwMEFAAAAAgAsaV+XQPYSoT/AAAAdQIAABgAAAB4bC93b3Jrc2hlZXRzL3NoZWV0MS54bWx1kt1ugyAYhs93FYTzyY/WLQvYrDO7gu0CiNJqpmCA2O3ux2ShlKZnfO8j3/MaZfvveQKrNHbUikNSYAik6nQ/qhOHnx/vj88QWCdULyatJIc/0sJ988DO2nzZQUoH/AJlORycW14Qst0gZ2ELvUjlyVGbWTg/mhOyi5Gi3y7NE6IY12gWo4IN27JWOOEXG30Gxjfxcfd3eCUQOA6tn9cGM7Q2DHX/7JAycs3eUkavWZuyMjLk3ZcGNDagydNV1oBu6S5zh7SmlGCc9WoDK/EdbRm1ZaLNBIcyvPKuyM0BPN1qA6D3tFXUVom2zrRVWJJJ2xCTm93o8mEZin9M8wtQSwECFAMUAAAACACxpX5dFOvAuu4AAADYAQAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAIALGlfl3WfsXA8QAAAHcBAAAUAAAAAAAAAAAAAACAAR8BAAB4bC9zaGFyZWRTdHJpbmdzLnhtbFBLAQIUAxQAAAAIALGlfl0D2EqE/wAAAHUCAAAYAAAAAAAAAAAAAACAAUICAAB4bC93b3Jrc2hlZXRzL3NoZWV0MS54bWxQSwUGAAAAAAMAAwDJAAAAdwMAAAAA', 'test-products.csv': '77u/2KfZhNin2LPZhSzYp9mE2LPYudixLNin2YTYqNin2LHZg9mI2K8s2KfZhNmD2YXZitipCtmF2YrYp9mHINi12LrZitix2KksNSw2MjIxMDAxLDMwCti02YjZg9mI2YTYp9iq2KksMTUuNSw3MDAxLDIwCg==', 'test-nohead.csv': '2YXZitin2Ycg2LXYutmK2LHYqTs1OzYyMjEwMDE7MzAK2LTZiNmD2YjZhNin2KrYqTsxNS41OzcwMDE7MjAK' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frxlsx-'));
for (const [nm, b] of Object.entries(FX)) fs.writeFileSync(path.join(dir, nm), Buffer.from(b, 'base64'));
const fx = (nm) => fs.readFileSync(path.join(dir, nm));
test('xlsx with Arabic header: shared strings, numbers, a missing barcode cell', () => {
  const r = X.parseProductFile('p.xlsx', fx('test-products.xlsx'));
  assert.ok(r.ok); assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0], { name: 'مياه صغيرة', price: '5', barcode: '6221001', qty: '30', _row: 2 });
  assert.equal(r.rows[2].barcode, ''); assert.equal(r.rows[2].name, 'عصير مانجو');
});
test('csv with BOM and header', () => {
  const r = X.parseProductFile('p.csv', fx('test-products.csv'));
  assert.ok(r.ok); assert.equal(r.rows.length, 2); assert.equal(r.header, true);
});
test('csv without header falls back to name,price,barcode,qty order; semicolon separator', () => {
  const r = X.parseProductFile('p.csv', fx('test-nohead.csv'));
  assert.ok(r.ok); assert.equal(r.header, false); assert.equal(r.rows[1].barcode, '7001');
});
test('empty and garbage files are rejected clearly', () => {
  assert.ok(!X.parseProductFile('p.xlsx', Buffer.from('not a zip')).ok);
  assert.ok(!X.parseProductFile('p.csv', Buffer.from('')).ok);
  assert.ok(!X.parseProductFile('p.csv', Buffer.from('   \n  ')).ok); // blank lines only
});
