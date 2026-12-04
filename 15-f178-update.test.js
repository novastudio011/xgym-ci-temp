const test = require('node:test'); const assert = require('node:assert/strict'); const crypto = require('crypto'); const fs = require('fs'); const os = require('os'); const path = require('path');
const U = require('../update.js'); const B = require('../boot.js');
const K = crypto.generateKeyPairSync('ed25519'); const priv = K.privateKey.export({ type: 'pkcs8', format: 'pem' }), pub = K.publicKey.export({ type: 'spki', format: 'pem' });
const K2 = crypto.generateKeyPairSync('ed25519'); const pub2 = K2.publicKey.export({ type: 'spki', format: 'pem' });
const mk = (files, ver = '1.7.2') => U.pack(ver, 'ملاحظات', files || { 'app/index.html': '<html>new</html>', 'main.js': '// new' }, priv);
test('good package verifies', () => { const r = U.verify(mk(), pub, '1.7.1'); assert.equal(r.ok, true); assert.equal(r.version, '1.7.2'); assert.equal(r.files['main.js'].toString(), '// new'); });
test('wrong key is refused', () => assert.match(U.verify(mk(), pub2, '1.7.1').error, /توقيع/));
test('tampered content is refused', () => { const j = JSON.parse(mk()); j.files['main.js'] = Buffer.from('// evil').toString('base64'); assert.match(U.verify(JSON.stringify(j), pub, '1.7.1').error, /توقيع/); });
test('tampered version is refused', () => { const j = JSON.parse(mk()); j.version = '9.9.9'; assert.match(U.verify(JSON.stringify(j), pub, '1.7.1').error, /توقيع/); });
test('same or older version refused', () => { assert.match(U.verify(mk(null, '1.7.1'), pub, '1.7.1').error, /أحدث/); assert.match(U.verify(mk(null, '1.6.9'), pub, '1.7.1').error, /أحدث/); assert.equal(U.verify(mk(null, '1.10.0'), pub, '1.9.9').ok, true); });
test('signed but forbidden/unsafe paths are refused (activation, key, traversal, absolute, unknown)', () => {
  for (const p of ['activation.js', 'activation-pub.pem', 'update-pub.pem', 'actsvc.js', '../evil.js', '/etc/x', 'app/../../x.js', 'node_modules/x.js', 'app/sub/x.js', 'a\\b.js']) assert.equal(U.verify(mk({ [p]: 'x' }), pub, '1.7.1').ok, false, p);
});
test('garbage and empty files refused', () => { for (const t of ['', 'nope', '{}', '{"format":"xgupd1"}', JSON.stringify({ format: 'xgupd1', version: '1.8.0', files: {}, sig: 'x' })]) assert.equal(U.verify(t, pub, '1.7.1').ok, false); });
test('stage copies old code, lays new files over it, keeps data/other files, leaves no .tmp', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-')); const base = path.join(d, 'base'); fs.mkdirSync(path.join(base, 'app'), { recursive: true }); fs.mkdirSync(path.join(base, 'node_modules/x'), { recursive: true });
  fs.writeFileSync(path.join(base, 'main.js'), '// old'); fs.writeFileSync(path.join(base, 'store.js'), '// store'); fs.writeFileSync(path.join(base, 'app/index.html'), 'old'); fs.writeFileSync(path.join(base, 'node_modules/x/i.js'), 'n');
  const v = U.verify(mk(), pub, '1.7.1'); const dest = path.join(d, 'v1.7.2'); U.stage(base, dest, v);
  assert.equal(fs.readFileSync(path.join(dest, 'main.js'), 'utf8'), '// new'); assert.equal(fs.readFileSync(path.join(dest, 'store.js'), 'utf8'), '// store'); assert.equal(fs.readFileSync(path.join(dest, 'app/index.html'), 'utf8'), '<html>new</html>');
  assert.equal(fs.existsSync(path.join(dest, 'node_modules')), false); assert.equal(fs.existsSync(dest + '.tmp'), false); assert.equal(fs.readFileSync(path.join(base, 'main.js'), 'utf8'), '// old');
});
test('boot: healthy update runs; unhealthy twice is dropped (rollback) and stays dropped', () => {
  const ex = () => true; let st = { ver: '1.7.2', dir: '/x/v1.7.2', tried: 0, healthy: false };
  let d = B.decide(st, ex); assert.equal(d.use, 'update'); assert.equal(d.state.tried, 1); st = d.state;
  d = B.decide(st, ex); assert.equal(d.use, 'update'); assert.equal(d.state.tried, 2); st = d.state;
  d = B.decide(st, ex); assert.equal(d.use, 'builtin'); assert.equal(d.state.disabled, true); st = d.state;
  d = B.decide(st, ex); assert.equal(d.use, 'builtin');
  const h = B.decide({ ver: '1.7.2', dir: '/x', tried: 5, healthy: true }, ex); assert.equal(h.use, 'update'); assert.equal(h.state.tried, 0);
  assert.equal(B.decide(null, ex).use, 'builtin'); assert.equal(B.decide({ ver: '1', dir: '/gone', tried: 0 }, () => false).use, 'builtin');
});
test('boot.run really loads the update main when healthy and the built-in main after rollback', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-')); const ud = path.join(d, 'ud'), bi = path.join(d, 'bi'), up = path.join(ud, 'updates', 'v2'); fs.mkdirSync(up, { recursive: true }); fs.mkdirSync(bi, { recursive: true });
  fs.writeFileSync(path.join(bi, 'main.js'), 'module.exports="builtin"'); fs.writeFileSync(path.join(up, 'main.js'), 'module.exports="update"');
  fs.writeFileSync(path.join(ud, 'updates', 'current.json'), JSON.stringify({ ver: '1.7.2', dir: up, tried: 0, healthy: false }));
  assert.equal(B.run(ud, bi), 'update'); assert.equal(B.run(ud, bi), 'update'); delete require.cache[path.join(up, 'main.js')];
  assert.equal(B.run(ud, bi), 'builtin'); assert.equal(global.__XG_BOOT.rolledBack, true); assert.equal(JSON.parse(fs.readFileSync(path.join(ud, 'updates', 'current.json'), 'utf8')).disabled, true); assert.equal(B.run(ud, bi), 'builtin');
});
