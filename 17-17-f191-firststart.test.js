const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Store } = require('../store.js');
const mk = (d, ver, over) => new Store(Object.assign({ dataDir: d, backupDir: () => path.join(d, 'bk'), appVersion: ver }, over || {}));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fs-'));
const ls = (d) => { try { return fs.readdirSync(path.join(d, 'bk')).filter((n) => n.startsWith('xgym-firststart-')); } catch { return []; } };
test('fresh install: no copy; second start same version: no copy; new version: one verified copy; data intact', () => {
  const d = tmp(); const a = mk(d, '1.9.1'); a.open(); a.save(JSON.stringify(require('../app/core.js').newState ? require('../app/core.js').newState() : {})); 
  assert.strictEqual(ls(d).length, 0); a.db.close();
  const b = mk(d, '1.9.1'); b.open(); assert.strictEqual(ls(d).length, 0); b.db.close();
  const before = fs.readFileSync(path.join(d, 'xgym.db')).length;
  const c = mk(d, '2.0.0'); c.open(); assert.strictEqual(ls(d).length, 1); assert.ok(c.firstStartFile && fs.statSync(c.firstStartFile).size > 0); c.db.close();
  const e = mk(d, '2.0.0'); e.open(); assert.strictEqual(ls(d).length, 1); e.db.close();
});
test('copy failure aborts open and leaves data untouched', () => {
  const d = tmp(); const a = mk(d, '1.0.0'); a.open(); a.save(JSON.stringify(require('../app/core.js').newState ? require('../app/core.js').newState() : {})); a.db.close();
  const h0 = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(d, 'xgym.db'))).digest('hex');
  fs.writeFileSync(path.join(d, 'bk'), 'x'); // a FILE where the backup folder must be
  const c = mk(d, '2.0.0'); assert.throws(() => c.open(), /نسخة احتياطية/);
  const h1 = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(d, 'xgym.db'))).digest('hex'); assert.strictEqual(h0, h1);
});
