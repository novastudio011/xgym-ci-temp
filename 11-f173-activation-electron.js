// 1.8.0 activation lock, real Electron app. XGYM_ROLE=manager (full lifecycle) | cashier | fridge (see only ok/not ok, no expiry, no card)
// Real: the real main process, the real signed tokens (test key pair made here), the real lock screen and settings card.
// Simplified: the machine id is a fixed test value; expiry is a few seconds away so the lock can be seen without waiting days.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1'; process.env.XGYM_TEST_MACHINE = 'ci-machine-A'; process.env.XGYM_ACT_NOSEED = '1';
const A = require('../activation.js');
const kp = crypto.generateKeyPairSync('ed25519'); const pubFile = path.join(DIR, 'test-pub.pem'); fs.writeFileSync(pubFile, kp.publicKey.export({ type: 'spki', format: 'pem' })); process.env.XGYM_ACT_PUBKEY = pubFile;
const DEV = A.deviceCodeFromId('ci-machine-A'), OTHER = A.deviceCodeFromId('ci-machine-B');
const sign = (p) => { const b = A.b64u(Buffer.from(JSON.stringify(p))); return b + '.' + A.b64u(crypto.sign(null, Buffer.from(b, 'ascii'), kp.privateKey)); };
const act = (o) => 'XG1-' + sign(Object.assign({ t: 'act', v: 1, kid: 'K' + crypto.randomBytes(3).toString('hex'), dev: DEV, dn: 'X GYM', ed: 'X GYM', iat: new Date().toISOString(), exp: null, tm: 'permanent', sx: true }, o));
const rev = (kids) => 'XR1-' + sign({ t: 'rev', v: 1, kids });
const dayIso = (d) => new Date(Date.now() + d * 86400000).toISOString();
const crypto2 = require('crypto'); const { Store } = require('../store.js'); const X = require('../app/core.js');
const out = []; const R = path.join(DIR, 'f173-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ACTF = path.join(DIR, 'data', 'activation.json');
const preTok = ROLE === 'manager' ? null : act({ exp: dayIso(30), sx: false });
app.whenReady().then(() => {
  const S = X.newState(); const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  if (preTok) fs.writeFileSync(ACTF, JSON.stringify({ token: preTok, owner: 'هاني علي السلموني' }));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true);
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p, n = 80) => { for (let i = 0; i < n; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const login = async (a, pw) => { await run(`document.getElementById('acct').value='${a}';document.getElementById('pw').value='${pw}';document.getElementById('go').click();1`); await wait(1800); await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0); };
  const apply = async (t) => { await run(`document.getElementById('tok').value=${JSON.stringify(t)};document.getElementById('go').click();1`); await wait(1200); return run(`document.getElementById('err').textContent`); };
  try {
    if (ROLE === 'manager') {
      ck('fresh install opens the activation screen, not login', await waitPage('activate.html'));
      ck('device code shown', (await run(`document.getElementById('dev').textContent`)) === DEV);
      const body = (await run(`document.body.innerText`)); ck('lock screen has no login fields', !(await run(`!!document.getElementById('pw')`)));
      let e = await apply('garbage'); ck('garbage code refused with message', /غير صحيح/.test(e) && page() === 'activate.html');
      e = await apply(act({ dev: OTHER })); ck('code for another device refused', /مش لهذا الجهاز/.test(e) && page() === 'activate.html');
      const tampered = act({ exp: dayIso(5) }); const bad = tampered.slice(0, 20) + (tampered[20] === 'A' ? 'B' : 'A') + tampered.slice(21);
      e = await apply(bad); ck('tampered code refused', /غير صحيح/.test(e) && page() === 'activate.html');
      const bypass = await run(`window.xg.login('admin','9630').then(r=>JSON.stringify(r),x=>'ERR')`); ck('login refused while locked (IPC)', /ERR|false/.test(bypass));
      const kid = 'KTEST1'; e = await apply(act({ kid, exp: dayIso(3), sx: true })); ck('valid 3-day code accepted', /تم التفعيل/.test(e) || page() === 'login.html');
      ck('then login screen appears', await waitPage('login.html'));
      await login('admin', '9630'); ck('manager signs in after activation', await waitPage('index.html'));
      await run(`tab='sec';render();1`); await wait(900);
      ck('settings card shows active + owner', /مفعّل/.test(await run(`document.getElementById('actst').textContent`)) && (await run(`document.getElementById('actowner').value`)) === 'هاني علي السلموني');
      ck('manager sees expiry date and the 14-day warning', (await run(`!!document.getElementById('actexp')`)) && (await run(`!!document.getElementById('actwarn')`)));
      await run(`document.getElementById('actowner').value='اسم آخر';document.getElementById('actownerb').click();1`); await wait(700);
      ck('owner name editable and saved', JSON.parse(fs.readFileSync(ACTF, 'utf8')).owner === 'اسم آخر');
      const DB = path.join(DIR, 'data', 'xgym.db'); const h = () => crypto.createHash('sha256').update(fs.readFileSync(DB)).digest('hex'); const before = h();
      // expiry while running: swap to a token that ends in 3 s through the real manager box
      const short = act({ kid: 'KSHORT', exp: new Date(Date.now() + 3000).toISOString() });
      const r2 = await run(`window.xg.actApply(${JSON.stringify(short)}).then(r=>JSON.stringify(r))`); ck('manager can enter a renewal code in the app', /true/.test(r2));
      await wait(6000);
      ck('app locks itself at expiry (back on activation screen)', page() === 'activate.html');
      ck('data kept at expiry (database file byte-identical, ' + fs.statSync(DB).size + ' bytes)', h() === before && fs.statSync(DB).size > 0);
      ck('expired message shown', /انتهت مدة التفعيل/.test(await run(`document.getElementById('err').textContent`)));
      e = await apply(act({ kid: 'KPERM', exp: null })); ck('new permanent code unlocks again', await waitPage('login.html'));
      await login('admin', 'New#Pass2026x'); ck('data still there after relock/unlock (login works, app opens)', await waitPage('index.html'));
      // revocation
      const r3 = await run(`window.xg.actRevoke(${JSON.stringify(rev(['KPERM']))}).then(r=>JSON.stringify(r))`); ck('signed revocation code accepted', /true/.test(r3));
      await wait(2500); ck('revoked key locks the app', page() === 'activate.html');
      const badRev = await run(`window.xg.actRevoke('XR1-abc.def').then(r=>JSON.stringify(r))`); ck('fake revocation code refused', /false/.test(badRev));
      e = await apply(act({ kid: 'KPERM2' })); await waitPage('login.html');
      ck('another key still works after revoking the first (revocation names only its keys)', page() === 'login.html');
      // deleting the activation file locks, data kept; the stored revoked list survives in the second place
      fs.unlinkSync(ACTF); await wait(0); await login('admin', 'New#Pass2026x'); await wait(1500);
      ck('deleting activation.json locks the app', await waitPage('activate.html', 60) || page() === 'activate.html');
      ck('revoked list survived the file delete (second copy)', JSON.parse(fs.readFileSync(path.join(DIR, 'ud', 'activation-state.json'), 'utf8')).revoked.includes('KPERM'));
      const ctx = await apply('XG1-' + 'x'.repeat(10) + '.' + 'y'.repeat(10)); ck('junk after delete still refused', /غير صحيح/.test(ctx));
    } else {
      ck('activated install goes straight to login', await waitPage('login.html'));
      const acct = ROLE === 'fridge' ? ['F1', '3690'] : ['S3', '2580']; await login(acct[0], acct[1]); ck('signed in as ' + acct[0], await waitPage('index.html'));
      const v = JSON.parse(await run(`window.xg.actView().then(r=>JSON.stringify(r))`));
      ck('cashier view has only ok flag: no expiry, term, key id or owner', v.ok === true && v.exp === undefined && v.daysLeft === undefined && v.kid === undefined && v.owner === undefined && v.permanent === undefined);
      await run(`tab='sec';render();1`); await wait(800);
      ck('no activation card on the cashier settings page', !(await run(`!!document.getElementById('actcard')`)));
      const txt = await run(`document.body.innerText`); ck('no expiry date text visible anywhere on screen', !/تنتهي في|باقي \d+ يوم/.test(txt) && !txt.includes(dayIso(30).slice(0, 7) + '-'));
      for (const ch of ['actApply', 'actRevoke', 'actOwner']) { const r = await run(`window.xg.${ch}('x').then(()=>'OK',()=>'BLOCKED')`); ck(ch + ' blocked for ' + ROLE, r === 'BLOCKED'); }
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
