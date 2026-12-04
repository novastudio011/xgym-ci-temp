// 1.8.0 cashier permissions panel (manager only) enforced in the main process. Real Electron UI + IPC. XGYM_ROLE=manager | cashier.
// Real: panel clicks, save path, IPC checks on stored state. Simplified: seeded gym payment, fridge items and sales.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f176-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c()); X.addMember(S, { name: 'منى علي', phone: '01000000002' }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  X.sell(S, { mem: S.mem[0].id, plan: 1, start: X.today(new Date()), disc: '0', promo: '', discWhy: '', paid: '400', method: 'نقدي' }, c());
  X.sell(S, { mem: S.mem[1].id, plan: 1, start: X.today(new Date()), disc: '0', promo: '', discWhy: '', paid: '400', method: 'نقدي' }, c());
  X.frOpenShiftOp(S, { cashier: 'F1', open: '0' }, c());
  const a = X.frAddItem(S, { name: 'مياه', price: '10', barcode: '700001', qty: '100' }, c()), b = X.frAddItem(S, { name: 'بروتين', price: '300', barcode: '700002', qty: '100' }, c());
  X.frSell(S, { lines: [{ id: a.id, qty: 1 }] }, c()); X.frSell(S, { lines: [{ id: b.id, qty: 1 }] }, c()); X.frSell(S, { lines: [{ id: a.id, qty: 2 }] }, c());
  if (ROLE !== 'manager') X.setCashPerm(S, { gymRefund: false, frEdit: false, frAddProduct: false, voidMax: '100' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const load = () => run(`JSON.parse(window.xg.load())`);
  const call = (cd) => run(`(async()=>{try{return await ${cd}}catch(e){return {ok:false,error:String(e&&e.message||e)}}})()`);
  try {
    const acct = ROLE === 'manager' ? ['admin', '9630'] : ['S3', '2580'];
    await waitPage('login.html'); await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    await run(`window.confirm=()=>true;window.alert=()=>{};window.print=()=>{};1`);
    let D = await load(); const sales = D.fr.sales, payId = D.pays[0].id, payId2 = D.pays[1].id;
    if (ROLE === 'manager') {
      await run(`tab='plans';render();1`); await wait(600);
      ck('panel shows every permission, all on by default', await run(`document.querySelectorAll('.cpk').length===${X.CASHPERM.length}&&[...document.querySelectorAll('.cpk')].every(x=>x.checked)`));
      await run(`(()=>{document.querySelector('.cpk[data-k=frVoid]').checked=false;document.querySelector('.cpk[data-k=gymStop]').checked=false;document.getElementById('cpmax').value='150';document.querySelector('[data-a=setcp]').click();1})()`); await wait(900);
      D = await load(); const cp = D.settings.cashPerm || {};
      ck('manager toggles saved (void off, stop off, limit 150), others untouched', cp.frVoid === false && cp.gymStop === false && cp.voidMax === 150 && cp.frEdit !== false && cp.gymRefund !== false);
      await run(`tab='plans';render();1`); await wait(500);
      ck('panel reloads showing the saved state', await run(`!document.querySelector('.cpk[data-k=frVoid]').checked&&document.querySelector('.cpk[data-k=frEdit]').checked&&document.getElementById('cpmax').value==='150'`));
      const v = await call(`window.xg.frVoid(${sales[1].id},'اختبار المدير')`);
      ck('manager is never limited by the cashier rules (big void works)', v && v.ok === true);
      const rf = await call(`window.xg.gymRefund(${payId},'اختبار')`); ck('manager refund works', rf && rf.ok === true);
      ck('log records the permission change', D.log.some((l) => /صلاحيات الكاشير/.test(l.a || l.act || JSON.stringify(l))));
    } else {
      ck('cashier has no permissions panel', await run(`tab='plans';try{render()}catch(e){};document.querySelectorAll('.cpk').length===0`));
      let r = await call(`window.xg.gymRefund(${payId},'x')`); ck('refund off: cashier blocked', r && r.ok === false && /المدير/.test(r.error || ''));
      r = await call(`window.xg.frEditSale(${sales[0].id},[{id:1,qty:3}],'x')`); ck('edit off: cashier blocked', r && r.ok === false && /المدير/.test(r.error || ''));
      r = await call(`window.xg.frCatOp('add',{name:'جديد',price:'5',barcode:'700099',qty:'3'})`); ck('add product off: cashier blocked', r && r.ok === false && /المدير/.test(r.error || ''));
      r = await call(`window.xg.frVoid(${sales[1].id},'x')`); ck('void above the 100 limit: blocked', r && r.ok === false && /الحد/.test(r.error || ''));
      r = await call(`window.xg.frVoid(${sales[0].id},'غلط')`); ck('void under the limit still works (on)', r && r.ok === true);
      r = await call(`window.xg.gymStopSub(${D.subs[1].id},'x')`); ck('stop sub still on: works', r && r.ok === true);
      D = await load(); const t = JSON.parse(JSON.stringify(D)); t.settings.cashPerm = { voidMax: 0 };
      const sv = await run(`window.xg.save(${JSON.stringify(JSON.stringify(t))})`).catch((e) => ({ ok: false })); await wait(500);
      D = await load(); ck('cashier cannot reopen the locks by saving a changed settings block', D.settings.cashPerm && D.settings.cashPerm.gymRefund === false && D.settings.cashPerm.voidMax === 100);
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
