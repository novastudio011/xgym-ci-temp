// 1.8.0 transfer subscription (manager only). Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f184-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KP = crypto.generateKeyPairSync('ed25519'); const PUBF = path.join(DIR, 'upd-pub.pem'); fs.writeFileSync(PUBF, KP.publicKey.export({ type: 'spki', format: 'pem' })); process.env.XGYM_UPD_PUBKEY = PUBF; process.env.XGYM_TEST_NOEXIT = '1';
const U = require('../update.js'); const PRIV = KP.privateKey.export({ type: 'pkcs8', format: 'pem' });
const GOOD = path.join(DIR, 'good.xgupd'), BAD = path.join(DIR, 'bad.xgupd'), OLD = path.join(DIR, 'old.xgupd');
fs.writeFileSync(GOOD, U.pack('99.0.0', 'تحديث تجريبي', { 'app/NEWFILE.txt': 'hello' }, PRIV)); const bj = JSON.parse(fs.readFileSync(GOOD, 'utf8')); bj.files['app/NEWFILE.txt'] = Buffer.from('evil').toString('base64'); fs.writeFileSync(BAD, JSON.stringify(bj)); fs.writeFileSync(OLD, U.pack('0.0.1', 'x', { 'app/N.txt': 'x' }, PRIV));
app.whenReady().then(() => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c()); X.addMember(S, { name: 'منى علي', phone: '01000000002' }, c()); X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  X.sell(S, { mem: S.mem[0].id, plan: S.plans[0].id, start: X.today(new Date()), disc: '0', paid: '400', method: 'نقدي' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const load = () => run(`JSON.parse(window.xg.load())`);
  try {
    const mg = ROLE === 'manager';
    await waitPage('login.html'); await run(`document.getElementById('acct').value='${mg ? 'admin' : 'S3'}';document.getElementById('pw').value='${mg ? '9630' : '2580'}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html')); await run(`window.confirm=()=>true;window.alert=()=>{};1`);
    await run(`tab='sec';render();1`); await wait(600);
    const txt = () => run(`document.getElementById('app').innerText`);
    if (!mg) { ck('cashier: no update card', !/تحديث البرنامج/.test(await txt())); ck('cashier: update channels blocked', (await run(`window.xg.updatePick().then(()=>'OPEN',()=>'BLOCKED')`)) === 'BLOCKED' && (await run(`window.xg.updateApply().then(()=>'OPEN',()=>'BLOCKED')`)) === 'BLOCKED'); }
    else {
      ck('manager sees update card', /تحديث البرنامج/.test(await txt()));
      const D0 = await load(); const ud = path.join(app.getPath('userData'), 'updates', 'current.json');
      process.env.XGYM_TEST_UPDATEFILE = BAD; let r = await run(`window.xg.updatePick()`); ck('tampered file refused', r.ok === false && /توقيع/.test(r.error));
      r = await run(`window.xg.updateApply()`); ck('apply without a verified file refused', r.ok === false && !fs.existsSync(ud));
      process.env.XGYM_TEST_UPDATEFILE = OLD; r = await run(`window.xg.updatePick()`); ck('older version refused', r.ok === false && /أحدث/.test(r.error));
      process.env.XGYM_TEST_UPDATEFILE = GOOD; r = await run(`window.xg.updatePick()`); ck('signed newer file accepted and previewed', r.ok === true && r.version === '99.0.0');
      r = await run(`window.xg.updateApply()`); ck('f191: apply refused while a shift is open, nothing staged', r.ok === false && /وردية مفتوحة/.test(r.error || '') && !fs.existsSync(ud));
      await run(`tab='cash';render();ca.value='0';cnote.value='test';act('closeshift');1`).catch(() => 0); await wait(1500);
      r = await run(`window.xg.updateApply()`); ck('apply ok', r.ok === true); if (r.ok !== true) ck('ERR '+JSON.stringify(r)+' open='+JSON.stringify(((await load()).shifts||[]).filter((x)=>!x.closed).map((x)=>x.id)), false);
      const st = JSON.parse(fs.readFileSync(ud, 'utf8')); ck('current.json points to new version, not yet healthy', st.ver === '99.0.0' && st.healthy === false && fs.existsSync(path.join(st.dir, 'main.js')) && fs.readFileSync(path.join(st.dir, 'app/NEWFILE.txt'), 'utf8') === 'hello');
      ck('new folder has the old screens too (full copy)', fs.existsSync(path.join(st.dir, 'app/index.html')) && !fs.existsSync(path.join(st.dir, 'activation.js')) === false);
      const D1 = await load(); ck('member data untouched by the update', JSON.stringify(D1.mem) === JSON.stringify(D0.mem) && JSON.stringify(D1.subs) === JSON.stringify(D0.subs) && JSON.stringify(D1.pays) === JSON.stringify(D0.pays));
      const bdir = process.env.XGYM_BACKUP_DIR; ck('a backup was taken before the update', !bdir || fs.readdirSync(bdir).length > 0);
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
