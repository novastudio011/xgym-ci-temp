// 1.8.0 audit log search and stale-backup warning. Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f177-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c()); X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  for (let i = 0; i < 400; i++) X.shiftTx(S, { type: 'in', amt: String(1 + i), why: i === 123 ? 'سبب-مميز-123' : 'حركة ' + i }, { now: new Date(Date.now() + i * 5000), rand });
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  try {
    await waitPage('login.html'); await run(`document.getElementById('acct').value='admin';document.getElementById('pw').value='9630';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    await run(`window.confirm=()=>true;window.alert=()=>{};1`);
    await run(`tab='rep';render();1`); await wait(900);
    const rows = () => run(`document.querySelectorAll('#auditT tr').length-1`);
    ck('audit log shows the first 50 of all entries', (await rows()) === 50);
    ck('count line shows total', await run(`/من [0-9]+/.test(document.getElementById('app').innerText)&&document.getElementById('auditMore')!==null`));
    await run(`document.getElementById('auditMore').click();1`); await wait(300); ck('"عرض المزيد" adds 200 rows', (await rows()) === 250);
    await run(`(()=>{const e=document.getElementById('auq');e.value='سبب-مميز-123';e.dispatchEvent(new Event('change'))})()`); await wait(400);
    ck('search finds exactly the one entry', (await rows()) === 1 && (await run(`document.getElementById('auditT').innerText.includes('سبب-مميز-123')`)));
    await run(`(()=>{const e=document.getElementById('auq');e.value='ليس-موجود-أبدا';e.dispatchEvent(new Event('change'))})()`); await wait(400); ck('no match shows zero rows', (await rows()) === 0);
    await run(`window.auditQ='';window.auditN=50;refreshInfo=()=>{};XI.lastBackupErr='';XI.lastBackupAt=new Date(Date.now()-72*3600*1000).toISOString();render();1`); await wait(300);
    ck('old successful backup (72h) shows the stale warning', await run(`document.getElementById('warn').innerText.includes('أكتر من يوم ونص')`));
    await run(`XI.lastBackupAt=new Date(Date.now()-3600*1000).toISOString();render();1`); await wait(300);
    ck('recent backup (1h) shows no stale warning', await run(`!document.getElementById('warn').innerText.includes('أكتر من يوم ونص')`));
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
