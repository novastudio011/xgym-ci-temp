// 1.8.0 transfer subscription (manager only). Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f181-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
    await run(`tab='train';render();1`); await wait(600);
    const txt = () => run(`document.getElementById('app').innerText`);
    ck('train tab shows PT + classes', /باقات التدريب/.test(await txt()) && /الحصص الجماعية/.test(await txt()));
    if (!mg) {
      ck('cashier: no commission / add trainer / add class', !/المدربون والعمولات/.test(await txt()) && !/إضافة حصة جماعية/.test(await txt()));
    } else {
      ck('manager sees commission + add class', /المدربون والعمولات/.test(await txt()) && /إضافة حصة جماعية/.test(await txt()));
      await run(`tn.value='كابتن علي';tp.value='30';act('taddgo');1`); await wait(700);
      await run(`cn.value='يوجا';ct.value='18:00';cc.value='2';document.querySelectorAll('.cdow').forEach(e=>e.checked=true);act('caddgo');1`); await wait(700);
      let D = await load(); ck('trainer and class saved', D.trainers.length === 1 && D.classes.length === 1);
      await run(`document.querySelector('[data-a=cbook]').click();1`); await wait(700); D = await load(); ck('booking saved via button', D.bookings.length === 1);
      await run(`document.querySelector('[data-a=cattend]').click();1`); await wait(700); D = await load(); ck('attendance saved', D.bookings[0].attended === true);
      ck('commission table renders', /كابتن علي/.test(await txt()));
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
