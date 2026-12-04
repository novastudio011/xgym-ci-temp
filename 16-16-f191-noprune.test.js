// shift archive folders (backupDir/shifts/**) and pre-update backups are never deleted by any prune path, including the disk-full emergency prune
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Store } = require('../store.js'); const XC = require('../app/core.js');
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'np-')); const bk = path.join(d, 'bk'), bk2 = path.join(d, 'bk2'); const st = new Store({ dataDir: path.join(d, 'data'), backupDir: () => bk, backupDir2: () => bk2, log() {} }); st.open(); st.save(JSON.stringify(XC.newState())); return { d, bk, bk2, st }; };
const tree = (r) => { const o = []; const w = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const q = path.join(x, e.name); o.push(q); if (e.isDirectory()) w(q); } }; try { w(r); } catch {} return o.sort(); };
test('emergency prune removes only old side copies; shift archive folders and pre-update backups stay byte for byte', () => {
  const { bk, bk2, st } = mk();
  for (const root of [bk, bk2]) {
    for (let i = 1; i <= 15; i++) { const day = '2026-11-' + String(i).padStart(2, '0'); for (const sub of ['S1-ahmed', 'S2-mona']) { const dd = path.join(root, 'shifts', day, sub); fs.mkdirSync(dd, { recursive: true }); fs.writeFileSync(path.join(dd, 'xgym.db'), 'db' + i); fs.writeFileSync(path.join(dd, 'info.json'), '{}'); } fs.writeFileSync(path.join(root, 'shifts', day, 'shift.xlsx'), 'x'); }
    for (let i = 1; i <= 40; i++) { const dd = '2026-10-' + String(i % 28 + 1).padStart(2, '0'); fs.writeFileSync(path.join(root, 'xgym-' + dd + '-' + i + '.db'), 'old'); fs.writeFileSync(path.join(root, 'xgym-pre-restore-' + i + '.json'), 'p'); fs.writeFileSync(path.join(root, 'xgym-preupdate-1.5.1-2026110' + (i % 9) + '-' + i + '.db'), 'u'); }
    for (let i = 1; i <= 12; i++) fs.writeFileSync(path.join(root, 'xgym-shift-' + i + '.db'), 's');
  }
  const snap = (r) => tree(path.join(r, 'shifts')).map((p) => p + ':' + (fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : 'D'));
  const pre = [snap(bk), snap(bk2)]; const upd = fs.readdirSync(bk).filter((n) => /preupdate/.test(n)).sort();
  const freed = st._pruneAux(true); assert.ok(freed > 0, 'the prune did run and freed old side copies');
  assert.deepEqual([snap(bk), snap(bk2)], pre, 'shift archive folders unchanged');
  assert.deepEqual(fs.readdirSync(bk).filter((n) => /preupdate/.test(n)).sort(), upd, 'pre-update backups unchanged');
  assert.equal(st._pruneAux(false), 0, 'normal mode never prunes');
  assert.deepEqual([snap(bk), snap(bk2)], pre);
});
test('preUpdateBackup writes a verified db that opens and holds the state, and is not matched by any prune group', () => {
  const { bk, st } = mk(); const S = XC.newState(); S.marker7 = 7; assert.ok(st.save(JSON.stringify(S)).ok); const r = st.preUpdateBackup('1.5.1'); assert.ok(r.ok && fs.existsSync(r.file));
  const { DatabaseSync } = require('node:sqlite'); const c = new DatabaseSync(r.file); assert.ok(JSON.parse(c.prepare("SELECT v FROM kv WHERE k='state'").get().v).marker7 === 7); c.close();
  st._pruneAux(true); assert.ok(fs.existsSync(r.file));
});
test('no code in main.js or store.js deletes anything under the shifts archive root', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'store.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const dels = src.split('\n').filter((l) => /rmSync|unlinkSync|rmdirSync|fs\.rm\(/.test(l));
  for (const l of dels) assert.ok(!/shift/i.test(l.replace(/xgym-shift-/g, '')), 'delete line mentions shifts: ' + l.slice(0, 120));
});
