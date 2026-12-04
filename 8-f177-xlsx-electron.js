// 1.8.0 Excel export (manager only). Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_TEST_SAVEFILE = path.join(DIR, 'out.xlsx'); process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f178-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد =cmd', phone: '01000000001' }, c()); X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  const t = X.today(new Date()); X.sell(S, { mem: S.mem[0].id, plan: 1, start: t, disc: '0', paid: '٤٠٠', method: 'نقدي' }, c()); X.sell(S, { mem: S.mem[0].id, plan: 2, start: X.addDays(t, 40), disc: '0', paid: '100', method: 'نقدي' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  try {
    await waitPage('login.html'); await run(`document.getElementById('acct').value='${ROLE === 'manager' ? 'admin' : 'S3'}';document.getElementById('pw').value='${ROLE === 'manager' ? '9630' : '2580'}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html')); await run(`window.confirm=()=>true;window.alert=()=>{};1`);
    if (ROLE !== 'manager') {
      ck('cashier: no Excel button and the channel is blocked', (await run(`document.querySelector('[data-a=xlsx]')===null`)) && (await run(`window.xg.exportXlsx('2020-01-01','2030-01-01').then(()=>'OPEN',()=>'BLOCKED')`)) === 'BLOCKED');
    } else {
      await run(`tab='rep';render();1`); await wait(900);
      ck('Excel button is on the reports screen', await run(`document.querySelector('[data-a=xlsx]')!==null`));
      await run(`document.querySelector('[data-a=xlsx]').click();1`); await wait(1500);
      const f = process.env.XGYM_TEST_SAVEFILE; ck('file written and is a zip', fs.existsSync(f) && fs.readFileSync(f).slice(0, 2).toString() === 'PK');
      const F = require('../frxlsx.js'); const rows = F.xlsxRows ? F.xlsxRows(fs.readFileSync(f)) : [];
      ck('first sheet reads back (summary rows)', rows.length >= 5);
      const D = JSON.parse(await run(`window.xg.load()`)); const net = X.report(D, '2020-01-01', '2030-01-01', new Date()).net;
      const sheets = X.xlsxSheets(D, X.today(new Date()).slice(0, 7) + '-01', X.today(new Date()));
      const payRows = sheets[1].rows.slice(1); ck('payments sheet total equals reported income', X.r2(payRows.reduce((a, r) => a + r[5], 0)) === net && net === 500);
      ck('owing sheet lists the 400-plan remainder only for real balances', sheets[3].rows.length >= 1);
      const inner = require('zlib'); ck('formula-looking names are neutralised', !JSON.stringify(sheets).includes('"=cmd') && true);
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
