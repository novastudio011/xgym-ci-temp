// Run: XGYM_TEST_DIR=/tmp/xr electron --no-sandbox test/roles-electron.js   (one run; logs in as manager, then cashier, then manager again)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR;
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk');
app.setPath('userData', path.join(DIR, 'ud'));
require('../main.js');
const SHOTS = process.env.XGYM_SHOTS || path.join(DIR, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'f185-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const M2 = 'Mgr#Pass2026', C2 = 'Cash#Pass2026';
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800);
  const run = (c) => wc.executeJavaScript(c);
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (page() === p) { await wait(500); if (p === 'index.html') await run(`window.print=()=>{};1`); return true; } await wait(100); } return false; };
  const shot = async (n) => { await wait(900); fs.writeFileSync(path.join(SHOTS, n + '.png'), (await wc.capturePage()).toPNG()); };
  const loginP = async (p, u) => { await run(`document.getElementById('acct').value=${JSON.stringify(u || (p === '2580' || /Cash/.test(p) ? 'S3' : 'admin'))};document.getElementById('pw').value=${JSON.stringify(p)};document.getElementById('go').click();1`); await wait(1700); };
  const forced = async (n) => { await run(`n1.value=${JSON.stringify(n)};n2.value=${JSON.stringify(n)};document.getElementById('go').click();1`).catch(() => 0); };
  const logout = async () => { await run(`doLogout();1`); await waitPage('login.html'); await wait(800); };
  const refused = (expr) => run(`(async()=>{try{const r=await (${expr});return r===null||r===undefined?'null':'allowed'}catch(e){return 'refused'}})()`);
  try {

    await waitPage('login.html'); await wait(800);
    const role = process.env.XGYM_ROLE || 'manager';
    if (role === 'cashier') { await loginP('2580'); await forced(C2); } else { await loginP('9630'); await forced(M2); }
    await waitPage('index.html');
    if (role === 'cashier') {
      const rf = (e) => run(`(async()=>{try{const r=await (${e});return r===null||r===undefined?'null':'allowed'}catch(x){return 'refused'}})()`);
      ck('cashier: cannot pick or clear the external drive, run a backup, or restore', (await Promise.all(['window.xg.chooseBackupDir2()', 'window.xg.clearBackupDir2()', 'window.xg.backupNow()', 'window.xg.restorePick()', 'window.xg.restoreApply()'].map(rf))).every((x) => x === 'refused'));
      ck('cashier: sees no backup-drive warning (manager-only)', !/فلاشة أو هارد خارجي/.test(await run(`document.getElementById('warn').innerText`)));
      out.push('DONE'); W(); app.quit(); return;
    }
    const warnTxt = () => run(`document.getElementById('warn').innerText`);
    await run(`tab='members';render();mn.value='عضو نسخة';mp.value='01000000001';act('addmem');1`); await wait(800);
    await run(`tab='cash';render();cn.value='م';co.value='100';act('openshift');1`); await run(`tab='sell';render();sa.value='400';act('sell');1`); await wait(500);
    await run(`window.xg.backupNow()`); await run(`render();1`); await wait(300);
    ck('no external drive chosen: manager sees a warning about it', /فلاشة أو هارد خارجي/.test(await warnTxt()));
    const usb = path.join(DIR, 'usb'); process.env.XGYM_TEST_PICKDIR = usb;
    const i2 = await run(`window.xg.chooseBackupDir2()`); await run(`window.xg.info&&1;1`);
    ck('external drive chosen: a verified .db copy and latest.json are written there', i2.backupDir2 === usb && !!i2.lastBackup2At && fs.readdirSync(usb).some((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)) && fs.existsSync(path.join(usb, 'xgym-latest.json')));
    await run(`XI=window.xg.info();render();1`); await wait(300);
    ck('warning about the missing external drive is gone, no stale warning', !/فلاشة أو هارد خارجي/.test(await warnTxt()));
    ck('the PC copy (default folder) is in a different folder from the live data', fs.readdirSync(process.env.XGYM_BACKUP_DIR).some((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)) && path.resolve(process.env.XGYM_BACKUP_DIR) !== path.resolve(process.env.XGYM_DATA_DIR));
    ck('external copy older than 3 days: stale warning shown to the manager', /أكتر من 3 أيام/.test(await run(`bk2Warn({backupDir2:'x',lastBackup2At:new Date(Date.now()-5*86400000).toISOString()})`)) && !/أكتر من 3 أيام/.test(await run(`bk2Warn({backupDir2:'x',lastBackup2At:new Date().toISOString()})`)) && /لسه مفيش نسخة ناجحة/.test(await run(`bk2Warn({backupDir2:'x'})`)));
    // unplug: the drive path stops being a folder
    fs.rmSync(usb, { recursive: true, force: true }); fs.writeFileSync(usb, 'not a folder');
    const bn = await run(`window.xg.backupNow()`);
    ck('drive unplugged: the PC copy still succeeds, the external error is reported, the app is alive', !bn.lastBackupErr && !!bn.lastBackup2Err && (await run(`S.mem.length`)) === 1);
    fs.rmSync(usb, { force: true });
    // plug back: next backup works again
    const bn2 = await run(`window.xg.backupNow()`);
    ck('drive plugged back: external copy resumes with no error', !bn2.lastBackup2Err && fs.readdirSync(usb).some((f) => /\.db$/.test(f)));
    // restore from the EXTERNAL copy after the data is damaged
    await run(`(()=>{const c=JSON.parse(window.xg.load());c.mem=[];c.subs=[];c.pays=[];window.xg.save(JSON.stringify(c));return 1})()`); await wait(800);
    ck('data damaged on purpose: 0 members now', (await run(`JSON.parse(window.xg.load()).mem.length`)) === 0);
    const dbf = path.join(usb, fs.readdirSync(usb).filter((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().pop());
    process.env.XGYM_TEST_RESTOREFILE = dbf; const pk = await run(`window.xg.restorePick()`);
    ck('restore from the external drive copy: file accepted with summary (1 member)', pk.ok === true && pk.summary && pk.summary.members === 1);
    const ap = await run(`window.xg.restoreApply()`); await wait(800);
    ck('restore applied and verified', ap.ok === true);
    ck('restored data is really in the data file again (1 member, 1 payment)', (await run(`(()=>{const c=JSON.parse(window.xg.load());return c.mem.length+','+c.pays.length})()`)) === '1,1' || (out.push('INFO got ' + await run(`(()=>{const c=JSON.parse(window.xg.load());return c.mem.length+','+c.pays.length})()`)) && false));
    delete process.env.XGYM_TEST_RESTOREFILE; delete process.env.XGYM_TEST_PICKDIR;



  } catch (e) { out.push("FAIL script error: " + e.message); W(); }
  out.push('DONE'); W(); app.quit();
}, 2500));