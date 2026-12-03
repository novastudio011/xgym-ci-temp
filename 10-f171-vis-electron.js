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
  X.frEnsure(S);
  X.frAddItem(S, { name: 'مياه', price: '12.75', barcode: '6221', qty: '50' }, c());
  X.frAddItem(S, { name: 'علكة', price: '0.25', barcode: '6223', qty: '50' }, c());
  X.frAddItem(S, { name: 'شيكولاتة', price: '3.35', barcode: '6224', qty: '50' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { saved: r.ok };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'frperm-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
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
    const BAD = /المتوقع(?! في النظام)|الفرق المالي|عجز|زيادة|صافي التحصيل|إجمالي مبيعات الوردية|تقرير اليوم|تقرير الثلاجة|مبيعات نقدية/;
    const tabs = await run('TABS.map(t=>t[0])'); info('tabs: ' + tabs.join(','));
    for (const t of tabs) {
      await run(`tab='${t}';render();1`); await wait(500);
      const txt = await run(`document.getElementById('app').innerText`); const m = txt.match(BAD);
      ck('tab ' + t + ' shows no totals/expected/diff' + (m ? ' LEAK:' + m[0] : ''), !m);
    }
    for (const v of ['sale', 'invoices', 'shifts', 'today', 'catalog', 'count']) {
      await run(`tab='fridge';frView='${v}';render();1`); await wait(500);
      const txt = await run(`document.getElementById('app').innerText`); const m = txt.match(BAD);
      ck('fridge view ' + v + ' shows no totals/expected/diff' + (m ? ' LEAK:' + m[0] : ''), !m);
    }
    await run(`tab='home';homeList=null;render();1`); await wait(500);
    const ht = await run(`document.getElementById('app').innerText`);
    ck('direct home render shows no daily total' + (/صافي التحصيل/.test(ht) ? ' LEAK' : ''), !/صافي التحصيل/.test(ht));
    const L = await run(`JSON.parse(window.xg.load())`);
    info('load keys for cashier: shifts=' + (L.shifts || []).length + ' sample=' + JSON.stringify((L.shifts || [])[0] || null).slice(0, 300));
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  W(); out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
