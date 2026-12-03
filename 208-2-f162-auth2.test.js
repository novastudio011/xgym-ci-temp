const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Auth } = require('../auth.js');
const mk = () => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), 'auth.json'); let t = 1e12; const a = new Auth({ file: f, now: () => t }); a.load(); return { a, f, adv: (ms) => { t += ms; } }; };
test('initial accounts admin/9630 (manager) and S3/2580 (cashier), stored as hashes only', () => { const { a, f } = mk(); const s = fs.readFileSync(f, 'utf8'); assert.ok(!s.includes('9630') && !s.includes('2580')); const r = a.login('admin', '9630'); assert.ok(r.ok && r.role === 'manager' && r.mustChange); a.logout(); const c = a.login('S3', '2580'); assert.ok(c.ok && c.role === 'cashier' && c.mustChange); });
test('each account only accepts its own password; unknown account rejected', () => { const { a } = mk(); assert.ok(!a.login('admin', '2580').ok); assert.ok(!a.login('S3', '9630').ok); assert.ok(!a.login('root', '9630').ok); assert.ok(!a.login('__proto__', '9630').ok); });
test('lockout after 3 wrong tries, then clears with time', () => { const { a, adv } = mk(); for (let i = 0; i < 3; i++) assert.ok(!a.login('admin', 'x').ok); assert.ok(!a.login('admin', '9630').ok); adv(6000); assert.ok(a.login('admin', '9630').ok); });
test('change password: needs login, current, 8+ chars, match, differs, not the other account password; persists', () => {
  const { a, f } = mk(); assert.ok(!a.changePassword('9630', 'abcdefgh', 'abcdefgh').ok); a.login('admin', '9630');
  assert.ok(!a.changePassword('bad', 'abcdefgh', 'abcdefgh').ok); assert.ok(!a.changePassword('9630', 'short', 'short').ok); assert.ok(!a.changePassword('9630', 'abcdefgh', 'abcdefgx').ok);
  assert.ok(!a.changePassword('9630', '2580', '2580').ok); assert.ok(a.changePassword('9630', 'abcdefgh', 'abcdefgh').ok); assert.ok(!a.mustChange());
  assert.match(a.changePassword('abcdefgh', 'abcdefgh', 'abcdefgh').error, /تختلف/);
  const b = new Auth({ file: f }); b.load(); assert.ok(!b.login('admin', '9630').ok); assert.ok(b.login('admin', 'abcdefgh').ok); assert.ok(!fs.readFileSync(f, 'utf8').includes('abcdefgh')); });
test('only the manager can reset the cashier password; it forces a change; cashier cannot', () => {
  const { a } = mk(); a.login('S3', '2580'); assert.ok(!a.resetCashier('2580', 'abcdefgh', 'abcdefgh').ok); a.logout();
  a.login('admin', '9630'); assert.ok(!a.resetCashier('wrong', 'abcdefgh', 'abcdefgh').ok); assert.ok(!a.resetCashier('9630', '9630', '9630').ok); assert.ok(a.resetCashier('9630', 'Cash#2026x', 'Cash#2026x').ok); a.logout();
  assert.ok(!a.login('S3', '2580').ok); const c = a.login('S3', 'Cash#2026x'); assert.ok(c.ok && c.mustChange); });
test('corrupt auth file recreates defaults; one-account file from the old build keeps its admin password', () => {
  const { f } = mk(); fs.writeFileSync(f, '{bad'); const b = new Auth({ file: f }); b.load(); assert.ok(b.login('admin', '9630').ok);
  const old = new Auth({ file: path.join(path.dirname(f), 'o.json') }); old.load(); const rec = old.users.admin; fs.writeFileSync(f, JSON.stringify({ v: 1, user: 'admin', ...rec, mustAdvise: false })); const n = new Auth({ file: f }); n.load(); assert.ok(n.login('admin', '9630').ok && !n.mustChange()); });
test('upgrade from a two-account (1.5.x) auth file: BOTH passwords survive, F1 is added with its default', () => {
  const { a, f } = mk(); a.login('admin', '9630'); assert.ok(a.changePassword('9630', 'Mgr#2026x', 'Mgr#2026x').ok); a.logout();
  a.login('S3', '2580'); assert.ok(a.changePassword('2580', 'Cash#2026x', 'Cash#2026x').ok); a.logout();
  const d = JSON.parse(fs.readFileSync(f, 'utf8')); const adminHash = d.users.admin.hash, s3Hash = d.users.S3.hash;
  delete d.users.F1; fs.writeFileSync(f, JSON.stringify(d));            // exactly what a 1.5.x install has on disk
  const n = new Auth({ file: f }); n.load();                            // the 1.6.0 app opens it
  const d2 = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(d2.users.admin.hash, adminHash); assert.equal(d2.users.S3.hash, s3Hash);  // untouched
  assert.ok(n.login('admin', 'Mgr#2026x').ok && !n.mustChange()); n.logout();
  assert.ok(n.login('S3', 'Cash#2026x').ok && !n.mustChange()); n.logout();
  const r = n.login('F1', '3690'); assert.ok(r.ok && r.role === 'fridge' && n.mustChange()); // new account, forced change
});
test('switch manager -> cashier needs a manager session; back to admin needs the admin password', () => {
  const { a } = mk(); assert.ok(!a.switchToCashier().ok); a.login('S3', '2580'); assert.ok(!a.switchToCashier().ok); a.logout();
  a.login('admin', '9630'); const r = a.switchToCashier(); assert.ok(r.ok); assert.equal(a.role, 'cashier'); assert.equal(a.mustChange(), false);   // no forced change in a switched session
  assert.ok(!a.switchToCashier().ok);                                       // a cashier session cannot switch
  assert.ok(!a.login('admin', 'wrong').ok); assert.equal(a.role, 'cashier'); // wrong password: still cashier
  assert.ok(a.login('admin', '9630').ok); assert.equal(a.role, 'manager');
});

test('lockout counter survives a restart (new Auth object, same file)', () => {
  const os = require('os'), fs2 = require('fs'), path2 = require('path');
  const dir = fs2.mkdtempSync(path2.join(os.tmpdir(), 'xga-')); const file = path2.join(dir, 'auth.json'); let t = 1000000;
  const mk = () => { const a = new (require('../auth.js').Auth)({ file, now: () => t }); a.load(); return a; };
  let a = mk(); for (let i = 0; i < 5; i++) a.login('S3', 'wrong-pass-' + i);
  const r1 = a.login('S3', '2580'); assert.equal(r1.locked, true);
  a = mk(); // "restart"
  const r2 = a.login('S3', '2580'); assert.equal(r2.locked, true, 'lock must survive restart');
  t += 400000; const r3 = a.login('S3', '2580'); assert.equal(r3.ok, true);
  a = mk(); assert.equal(a.fails, 0);
  // clock moved far back: the wait never exceeds the longest delay
  a = mk(); for (let i = 0; i < 9; i++) a.login('S3', 'bad' + i); t -= 10 * 86400000; a = mk(); assert.ok(a.lockUntil <= t + 300000);
});


test('fridge account F1/3690 (role fridge): login, forced change, own password only, new password cannot match any other account', () => {
  const { a, f, adv } = mk(); const s = fs.readFileSync(f, 'utf8'); assert.ok(!s.includes('3690'));
  const r = a.login('F1', '3690'); assert.ok(r.ok && r.role === 'fridge' && r.mustChange); a.logout();
  assert.ok(!a.login('F1', '9630').ok); assert.ok(!a.login('admin', '3690').ok); assert.ok(!a.login('S3', '3690').ok);
  adv(6000); // the three wrong tries above triggered the 5 s lock
  assert.ok(a.login('F1', '3690').ok);
  assert.ok(!a.changePassword('3690', '9630', '9630').ok);          // shorter than 8 chars anyway
  assert.ok(!a.changePassword('3690', '2580', '2580').ok);
  assert.ok(a.changePassword('3690', 'Frd#2026w', 'Frd#2026w').ok); a.logout();
  assert.ok(a.login('admin', '9630').ok); assert.ok(a.changePassword('9630', 'Adm#2026x', 'Adm#2026x').ok); a.logout();
  assert.ok(a.login('F1', 'Frd#2026w').ok);
  assert.ok(!a.changePassword('Frd#2026w', 'Adm#2026x', 'Adm#2026x').ok); // matches the manager's live password, not only one fixed "other"
  assert.ok(a.changePassword('Frd#2026w', 'Frd#2026x', 'Frd#2026x').ok); a.logout();
  assert.ok(a.login('F1', 'Frd#2026x').ok);
  a.login('F1', 'Frd#2026x'); assert.ok(!a.switchToCashier().ok);    // the fridge role cannot hand the screen to the cashier
  assert.ok(!a.resetCashier('Frd#2026x', 'Xyz#2026q', 'Xyz#2026q').ok); // and cannot reset anyone's password
});
