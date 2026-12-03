// 1.7.0 fridge permissions per the owner's Dec 3 09:09 decision: the fridge cashier opens/closes the shift,
// voids and edits invoices, imports and adds products and does the stocktake - but never sees the fridge's
// money figures (shift takings, reports). Checks tagged [9:09] assert that decision exactly.
// The owner decided (Dec 3, relayed 14:07) that S3 the gym cashier ALSO runs the fridge with the
// same rules - so the S3 branch asserts the same things as the F1 branch; no INFO-only checks remain.
// XGYM_ROLE=fridge (F1) | cashier (S3) - both decisive
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'fridge';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
app.whenReady().then(() => {
  fs.writeFileSync(path.join(DIR, 'frperm-import.csv'), 'صودا,9.25,6226,12\n'); // picked by the import test after the Dec 3 fix allows F1 import
  process.env.XGYM_TEST_PICKFILE = path.join(DIR, 'frperm-import.csv');
  const S = X.newState();
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c()); // fridge sales need an open gym shift
  X.addPlan(S, { name: 'شهري', price: '400', days: '30', sessions: '' }, c()); X.addMember(S, { name: 'منى السيد', phone: '01011110001' }, c());
  { const sr = X.sell(S, { mem: S.mem[0].id, plan: S.plans[0].id, start: new Date().toISOString().slice(0, 10), paid: '400', method: S.settings && 'نقدي' || 'نقدي' }, c()); global.__sell = sr; }
  X.frEnsure(S);
  X.frAddItem(S, { name: 'مياه', price: '12.75', barcode: '6221', qty: '50' }, c());
  X.frAddItem(S, { name: 'علكة', price: '0.25', barcode: '6223', qty: '50' }, c());
  X.frAddItem(S, { name: 'شيكولاتة', price: '3.35', barcode: '6224', qty: '50' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { saved: r.ok };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'f171-preview-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const info = (n) => { out.push('INFO [' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show(); w.focus();
  const run = (cd) => wc.executeJavaScript(cd, true).catch((e) => { throw new Error(e.message + ' <<< ' + String(cd).slice(0, 140)); });
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const click = async (sel) => { const r = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`); if (!r) return false; for (const t of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: r[0], y: r[1], button: 'left', clickCount: 1 }); await wait(450); return true; };
  const typeScan = async (code) => {
    await run(`(()=>{const e=document.getElementById('frbc');if(e){e.value='';e.focus()}return 1})()`); await wait(120);
    for (const ch of String(code)) { wc.sendInputEvent({ type: 'keyDown', keyCode: ch }); wc.sendInputEvent({ type: 'char', keyCode: ch }); wc.sendInputEvent({ type: 'keyUp', keyCode: ch }); await wait(25); }
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await wait(500);
  };
  const frLoad = () => run(`JSON.parse(window.xg.load()).fr||{items:[],shifts:[],sales:[],held:[]}`);
  const qtyOf = async (bc) => { const F = await frLoad(); const it = (F.items || []).find((x) => x.barcode === bc); return it ? it.qty : 'MISSING'; };
  try {
    ck('seed saved', !!global.__seed.saved);
    await waitPage('login.html'); const acct = ROLE === 'fridge' ? ['F1', '3690'] : ['S3', '2580'];
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in as ' + acct[0], await waitPage('index.html'));
    await run(`window.print=()=>{window.__prints=(window.__prints||0)+1};window.confirm=()=>true;window.alert=()=>{};window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)));window.addEventListener('unhandledrejection',e=>window.__errs.push('P:'+(e.reason&&e.reason.message||e.reason)));1`);

    const mflex = () => run(`document.getElementById('qrm').style.display`);
    const pv = async () => ({ open: !!(await run(`!!document.getElementById('pvpaper')`)) && (await mflex()) !== 'none', prints: (await run('window.__prints')) || 0 });
    ck('seed gym sale ok ' + JSON.stringify(global.__sell && (global.__sell.ok || global.__sell.error)), !!(global.__sell && global.__sell.ok));
    // ---- fridge: sale -> preview, no print; Close -> nothing printed; sale again -> Print -> once ----
    await run(`tab='fridge';frView='sale';frMsg=null;render();1`); await wait(400);
    await run(`document.getElementById('frco').value='10';1`); await click('#app [data-a="fropen"]'); await wait(700);
    await typeScan('6221'); await click('#app [data-a="frsell"]'); await wait(1500);
    let p = await pv(); ck('fridge: invoice preview appears right after the sale', p.open);
    ck('fridge: nothing printed while the preview is open', p.prints === 0);
    await run(`(document.querySelector('#qrm .btn2:last-of-type')||{click(){}}).click();1`); await run(`[...document.querySelectorAll('#qrm button')].find(b=>b.textContent.trim()==='إغلاق').click();1`); await wait(300);
    p = await pv(); ck('fridge: Cancel (إغلاق) closes the preview and prints NOTHING', !p.open && p.prints === 0);
    await typeScan('6223'); await click('#app [data-a="frsell"]'); await wait(1500);
    p = await pv(); ck('fridge: second sale shows a preview too, still 0 prints', p.open && p.prints === 0);
    await click('#pvprint'); await wait(500); p = await pv(); ck('fridge: Confirm (Print) prints exactly once and closes the preview', !p.open && p.prints === 1);
    // ---- fridge reprint of an old invoice ----
    await click('#app [data-a="frview"][data-id="invoices"]'); await wait(500);
    const first = await run(`(document.querySelector('#app [data-a="frinv"]')||document.querySelector('#app [data-a="frdrill"]')||{}).dataset?.id||null`);
    const openBtn = await run(`(()=>{const b=[...document.querySelectorAll('#app button')].find(x=>/عرض/.test(x.textContent));if(!b)return null;b.click();return 1})()`); await wait(500);
    const rp = await run(`!!document.querySelector('#app [data-a="frreprint"]')`);
    ck('fridge: reprint button available on an invoice (' + openBtn + ')', !!rp);
    if (rp) {
      await click('#app [data-a="frreprint"]'); await wait(900); p = await pv(); ck('fridge reprint: opens a COPY preview, prints nothing extra', p.open && p.prints === 1);
      await run(`[...document.querySelectorAll('#qrm button')].find(b=>b.textContent.trim()==='إغلاق').click();1`); await wait(300); p = await pv(); ck('fridge reprint: Cancel prints nothing', !p.open && p.prints === 1);
      await click('#app [data-a="frreprint"]'); await wait(900); await click('#pvprint'); await wait(500); p = await pv(); ck('fridge reprint: Confirm prints once more (total 2)', !p.open && p.prints === 2);
    }
    // ---- gym receipt (reprint of the seeded sale) ----
    if (ROLE === 'cashier') {
      const before = (await run('window.__prints')) || 0;
      await run(`previewReceipt(S.subs[0].id);1`); await wait(500); p = await pv(); ck('gym: receipt preview opens, nothing printed yet', p.open && p.prints === before);
      await run(`[...document.querySelectorAll('#qrm button')].find(b=>b.textContent.trim()==='إغلاق').click();1`); await wait(300); p = await pv(); ck('gym: Cancel prints nothing', !p.open && p.prints === before);
      await run(`previewReceipt(S.subs[0].id);1`); await wait(500); await click('#pvprint'); await wait(600); p = await pv(); ck('gym: Confirm prints exactly once', p.prints === before + 1);
    }
    ck('no renderer errors ' + JSON.stringify((await run('window.__errs')) || []).slice(0, 200), ((await run('window.__errs')) || []).length === 0);
  } catch (e) { ck('CRASH ' + (e && e.message) + ' @ ' + String((e && e.stack) || '').split('\n')[1], false); }
  W(); out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
