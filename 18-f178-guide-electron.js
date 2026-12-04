// 1.8.0 transfer subscription (manager only). Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f183-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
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
    const txt = () => run(`document.getElementById('app').innerText`);
    if (mg) { await run(`tab='home';render();1`); await wait(500); ck('manager home shows the OPEN SHIFT revenue card (does not reset at midnight)', /تحصيل الوردية المفتوحة/.test(await txt()) && /400/.test(await run(`document.getElementById('kpishift').innerText`))); ck('manager: first-run checklist visible', /خطوات البداية/.test(await txt())); await run(`act('hidecl');1`); await wait(600); ck('checklist can be hidden and stays hidden', !/خطوات البداية/.test(await txt()) && (await load()).settings.checklistOff === true); }
    else { await run(`tab='home';render();1`).catch(() => 0); ck('cashier: no checklist', !/خطوات البداية/.test(await txt())); }
    await run(`tab='guide';render();1`); await wait(500); ck('guide shows Arabic sections', /البيع والاشتراك/.test(await txt()) && /إغلاق الوردية/.test(await txt()));
    if (mg) { await run(`tab='sec';render();1`); await wait(600); const t2 = await txt(); ck('hardware card present with printer and scanner tests', /فحص الأجهزة/.test(t2) && /اسكن هنا|السكانر/.test(t2));
      await run(`(()=>{const i=document.getElementById('hwscan');i.value='XG-ABC123';hwKey({key:'Enter',preventDefault(){}});return 1})()`); ck('scanner test reports the scanned code', /9 حرف/.test(await run(`document.getElementById('hwres').innerText`)));
      await run(`document.getElementById('hwscan').value='';hwKey({key:'Enter',preventDefault(){}});1`); ck('scanner test complains when nothing arrives', /فاضية/.test(await run(`document.getElementById('hwres').innerText`))); }
    else { await run(`tab='sec';render();1`); await wait(500); ck('cashier: no hardware card', !/فحص الأجهزة/.test(await txt())); }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
