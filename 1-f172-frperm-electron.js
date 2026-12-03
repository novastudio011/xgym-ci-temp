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

    if (ROLE === 'fridge') {
      // ================= F1, the fridge cashier: the 9:09 decision applies to him =================
      ck('default screen is the fridge', (await run('tab')) === 'fridge');
      // ---- money hiding (the "الغي عنو" part) ----
      const S0 = await run(`JSON.parse(window.xg.load())`);
      ck('[9:09] load gives F1 no fridge shift money (open stripped, no expected/actual/diff)', (S0.fr.shifts || []).every((s) => s.open === 0 && s.expected === undefined && s.actual === undefined && s.diff === undefined));
      // ---- allowed: open the shift through the real UI ----
      await run(`tab='fridge';frView='sale';frMsg=null;render();1`); await wait(400);
      await run(`document.getElementById('frco').value='10.50';1`);
      await click('#app [data-a="fropen"]'); await wait(700);
      ck('[9:09] F1 opens the fridge shift through the UI', !!(await frLoad()).shifts.find((s) => !s.closed));
      // ---- sell a piaster-tricky cart through the real scanner path: 2x12.75 + 3x0.25 = 26.25 ----
      await typeScan('6221'); await typeScan('6221'); await typeScan('6223'); await typeScan('6223'); await typeScan('6223');
      const cartShown = await run(`(document.querySelector('#app .rtot')||{}).innerText||''`);
      ck('shown cart total exact to the piaster (2x12.75 + 3x0.25 = 26.25): ' + cartShown.replace(/\n/g, ' '), /26\.25/.test(cartShown));
      const lineShown = await run(`[...document.querySelectorAll('#app table td')].map(e=>e.innerText).join('|')`);
      ck('shown line totals exact (25.5 and 0.75)', /25\.5/.test(lineShown) && /0\.75/.test(lineShown));
      await click('#app [data-a="frsell"]'); await wait(1800);
      let F = await frLoad();
      ck('sale recorded with exact total 26.25', F.sales.length === 1 && F.sales[0].total === 26.25);
      ck('stock deducted exactly (مياه 50-2, علكة 50-3)', (await qtyOf('6221')) === 48 && (await qtyOf('6223')) === 47);
      // 1.7.1: the fridge invoice opens in a PREVIEW first; nothing is printed until Print is pressed
      const pvTxt = await run(`(document.getElementById('pvpaper')||{innerText:''}).innerText.replace(/[^0-9.]/g,' ').replace(/\\s+/g,' ')`);
      ck('invoice preview shows the exact total to the piaster: ' + pvTxt.trim(), /26\.25/.test(pvTxt));
      ck('nothing printed yet while the preview is open', ((await run('window.__prints')) || 0) === 0);
      await click('#pvprint'); await wait(500);
      ck('Print pressed in the preview: window.print called once', (await run('window.__prints')) === 1);
      const rcpt = await run(`document.getElementById('rcpt').innerText.replace(/[^0-9.]/g,' ').replace(/\\s+/g,' ')`);
      ck('printed receipt total exact to the piaster: ' + rcpt.trim(), /26\.25/.test(rcpt));
      // ---- held invoice: 2x3.35 = 6.70, deducted once ----
      await typeScan('6224'); await typeScan('6224');
      await click('#app [data-a="frhold"]'); await wait(900);
      F = await frLoad();
      ck('held invoice total exact (2x3.35 = 6.70)', F.held.length === 1 && F.held[0].total === 6.7);
      await click('#app [data-a="frpay"]'); await wait(1200);
      await run(`(()=>{const m=document.getElementById('qrm');if(m)m.style.display='none';return 1})()`); // close the invoice preview (no print)
      F = await frLoad();
      ck('pay held: sale 6.70 recorded, stock deducted once (شيكولاتة 48)', F.sales.length === 2 && F.sales[1].total === 6.7 && (await qtyOf('6224')) === 48);
      // ---- [9:09] capabilities the decision grants him ----
      const catBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="catalog"]')`);
      ck('[9:09] F1 can reach the products screen (يضيف منتجات) - actual: ' + (catBtn ? 'reachable' : 'NO products button in his nav'), catBtn);
      if (catBtn) {
        await click('#app [data-a="frview"][data-id="catalog"]'); await wait(500);
        await run(`document.getElementById('fcna').value='مياه غازية';document.getElementById('fcpr').value='7.75';document.getElementById('fcbc').value='6225';document.getElementById('fcq').value='10';1`);
        await click('#app [data-a="fradd"]'); await wait(700);
        ck('[9:09] F1 adds a product through the UI', !!(await frLoad()).items.find((x) => x.barcode === '6225' && x.price === 7.75));
        await click('#app [data-a="frimport"]'); await wait(2500);
        const impIt = (await frLoad()).items.find((x) => x.barcode === '6226');
        ck('[9:09] F1 imports a products file through the UI (صودا 9.25 x12): ' + JSON.stringify(impIt || null), !!impIt && impIt.price === 9.25 && impIt.qty === 12);
        const impSum = await run(`(frMsg&&frMsg[0]==='s')||!!document.querySelector('#app .ok')`);
        ck('[9:09] F1 sees the import result summary', !!impSum);
      }
      const catOp = await run(`window.xg.frCatOp('add',{name:'مياه إضافية',price:'7.75',barcode:'6228',qty:'10',why:'',active:true}).then(r=>r&&r.ok?'OK':'ERR:'+(r&&r.error)).catch(e=>'BLOCKED')`);
      ck('[9:09] F1 catalog operation allowed by the backend (add product): ' + catOp, catOp === 'OK');
      const cntBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="count"]')`);
      ck('[9:09] F1 can reach the stocktake screen (يعمل جرد) - actual: ' + (cntBtn ? 'reachable' : 'NO stocktake button in his nav'), cntBtn);
      if (cntBtn) {
        await click('#app [data-a="frview"][data-id="count"]'); await wait(500);
        await run(`frCnt={1:'48'};render();1`); await wait(300);
        await click('#app [data-a="frcount"]'); await wait(900);
        const recs = (await frLoad()).counts || [];
        ck('[9:09] F1 records a stocktake through the UI (no stock change)', recs.length >= 1 && recs[recs.length - 1].rows.some((r) => r.item === 1 && r.counted === 48) && (await qtyOf('6221')) === 48);
        const lastRec = recs[recs.length - 1] || { rows: [] };
        ck('[9:09] stocktake record in F1 data carries no prices', lastRec.rows.every((r) => r.price === undefined));
      }
      const cntRec = await run(`window.xg.frCountRec([{id:1,qty:'48'}],false).then(r=>r&&r.ok?'OK':'ERR:'+(r&&r.error)).catch(e=>'BLOCKED')`);
      ck('[9:09] F1 stocktake allowed by the backend: ' + cntRec, cntRec === 'OK');
      const cntMoney = await run(`window.xg.frCountRec([{id:1,qty:'48'}],false).then(r=>r&&r.ok&&r.rec&&r.rec.rows&&r.rec.rows[0]&&('price' in r.rec.rows[0]||'shortValue' in r)?'MONEY-LEAK':'CLEAN').catch(e=>'BLOCKED')`);
      ck('[9:09] stocktake result to F1 carries no money values: ' + cntMoney, cntMoney === 'CLEAN');
      const imp = await run(`window.xg.frImportPick().then(()=>'OPEN').catch(e=>'BLOCKED')`);
      ck('[9:09] F1 can import products (يستورد) - actual backend answer: ' + imp, imp === 'OPEN');
      // ---- [9:09] money he must NOT see ----
      const todayBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="today"]')`);
      info('F1 nav has a تقرير اليوم button: ' + todayBtn);
      if (todayBtn) {
        await click('#app [data-a="frview"][data-id="today"]'); await wait(600);
        const todayTxt = await run(`document.getElementById('app').innerText`);
        ck('[9:09] F1 must not see fridge takings/reports - actual: today report reachable, shows مبيعات اليوم money: ' + /مبيعات اليوم/.test(todayTxt), !(/مبيعات اليوم/.test(todayTxt) && /ج.م/.test(todayTxt.split('مبيعات اليوم')[0])));
      } else ck('[9:09] F1 has no reports screen (money hidden)', true);
      await run(`tab='fridge';frView='shifts';frShiftId=0;render();1`); await wait(400);
      const shList = await run(`document.getElementById('app').innerText`);
      ck('[9:09] shifts list shows F1 no expected/actual/diff', !/المتوقع/.test(shList) && !/الفعلي/.test(shList));
      await click('#app [data-a="frsh"]'); await wait(500);
      const drill = await run(`document.getElementById('app').innerText`);
      ck('[9:09] shift drill-down must not show F1 the shift takings (التلاجة عملت كام) - actual shows إجمالي مبيعات الوردية: ' + /إجمالي مبيعات الوردية/.test(drill), !/إجمالي مبيعات الوردية/.test(drill));
      // blind close through the real UI
      await click('#app [data-a="frclosebox"]'); await wait(400);
      const box = await run(`document.getElementById('qrm').innerText`);
      ck('[9:09] close box shows F1 no expected cash', !/المتوقع/.test(box));
      await run(`document.getElementById('frca').value='36';document.getElementById('frcn').value='';1`);
      await run(`frCloseGo(false);1`); await wait(1200);
      ck('[9:09] F1 closes the shift blind (no figures shown)', (await frLoad()).shifts.every((s) => s.closed));
      const reopen = await run(`(()=>{const sh=JSON.parse(window.xg.load()).fr.shifts.slice(-1)[0];return window.xg.frReopen(sh.id,'اختبار').then(r=>r&&r.ok?'OK':'ERR:'+(r&&r.error)).catch(e=>'BLOCKED')})()`);
      info('F1 reopen closed shift (decision silent): ' + reopen);
      ck('no renderer errors ' + JSON.stringify((await run('window.__errs')) || []).slice(0, 3), ((await run('window.__errs')) || []).length === 0);
    } else {
      // ================= S3, the gym cashier: the owner decided he runs the fridge too, with F1's rules =================
      const tabs = await run(`TABS.map(t=>t[0]).join(',')`);
      ck('[9:09] S3 has the fridge tab - tabs: ' + tabs, tabs.split(',').includes('fridge'));
      const S0 = await run(`JSON.parse(window.xg.load())`);
      ck('[9:09] S3 load hides fridge shift money (open stripped, no expected/actual/diff)', (S0.fr.shifts || []).every((s) => s.open === 0 && s.expected === undefined && s.actual === undefined && s.diff === undefined));
      ck('[9:09] S3 load hides stocktake prices', (S0.fr.counts || []).every((cn) => (cn.rows || []).every((r) => r.price === undefined)));
      // ---- open the fridge shift through the real UI ----
      await run(`tab='fridge';frView='sale';frMsg=null;render();1`); await wait(400);
      await run(`document.getElementById('frco').value='10.50';1`);
      await click('#app [data-a="fropen"]'); await wait(700);
      ck('[9:09] S3 opens the fridge shift through the UI', !!(await frLoad()).shifts.find((s) => !s.closed));
      // ---- one sale through the real scanner path: 1x12.75 + 2x0.25 = 13.25 ----
      await typeScan('6221'); await typeScan('6223'); await typeScan('6223');
      const cartS = await run(`(document.querySelector('#app .rtot')||{}).innerText||''`);
      ck('S3 shown cart total exact to the piaster (12.75 + 2x0.25 = 13.25): ' + cartS.replace(/\n/g, ' '), /13\.25/.test(cartS));
      await click('#app [data-a="frsell"]'); await wait(1800);
      const pvS = await run(`(document.getElementById('pvpaper')||{innerText:''}).innerText.replace(/[^0-9.]/g,' ')`);
      ck('S3 invoice preview opens first with the exact total 13.25, nothing printed', /13\.25/.test(pvS) && ((await run('window.__prints')) || 0) === 0);
      await click('#pvprint'); await wait(500);
      ck('S3 Print in the preview prints once', (await run('window.__prints')) === 1);
      const FS = await frLoad();
      ck('S3 sale recorded with exact total 13.25', FS.sales.length === 1 && FS.sales[0].total === 13.25);
      ck('S3 stock deducted exactly (مياه 50-1, علكة 50-2)', (await qtyOf('6221')) === 49 && (await qtyOf('6223')) === 48);
      // ---- sub-nav: products + stocktake reachable, today report absent ----
      const catBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="catalog"]')`);
      ck('[9:09] S3 can reach the products screen (يضيف منتجات)', catBtn);
      if (catBtn) {
        await click('#app [data-a="frview"][data-id="catalog"]'); await wait(500);
        await run(`document.getElementById('fcna').value='مياه غازية';document.getElementById('fcpr').value='7.75';document.getElementById('fcbc').value='6225';document.getElementById('fcq').value='10';1`);
        await click('#app [data-a="fradd"]'); await wait(700);
        ck('[9:09] S3 adds a product through the UI', !!(await frLoad()).items.find((x) => x.barcode === '6225' && x.price === 7.75));
        await click('#app [data-a="frimport"]'); await wait(2500);
        const impIt = (await frLoad()).items.find((x) => x.barcode === '6226');
        ck('[9:09] S3 imports a products file through the UI (صودا 9.25 x12): ' + JSON.stringify(impIt || null), !!impIt && impIt.price === 9.25 && impIt.qty === 12);
      }
      const cntBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="count"]')`);
      ck('[9:09] S3 can reach the stocktake screen (يعمل جرد)', cntBtn);
      if (cntBtn) {
        await click('#app [data-a="frview"][data-id="count"]'); await wait(500);
        await run(`frCnt={1:'49'};render();1`); await wait(300);
        await click('#app [data-a="frcount"]'); await wait(900);
        const recs = (await frLoad()).counts || [];
        ck('[9:09] S3 records a stocktake through the UI (no stock change)', recs.length >= 1 && recs[recs.length - 1].rows.some((r) => r.item === 1 && r.counted === 49) && (await qtyOf('6221')) === 49);
        const lastRec = recs[recs.length - 1] || { rows: [] };
        ck('[9:09] stocktake record in S3 data carries no prices', lastRec.rows.every((r) => r.price === undefined));
      }
      const todayBtn = await run(`!!document.querySelector('[data-a="frview"][data-id="today"]')`);
      ck('[9:09] S3 has NO today-report button (التقارير مغيّبة عنه)', !todayBtn);
      // ---- backend capabilities ----
      const catOp = await run(`window.xg.frCatOp('add',{name:'عصير',price:'5.50',barcode:'6227',qty:'6',why:'',active:true}).then(r=>r&&r.ok?'OK':'ERR:'+(r&&r.error)).catch(e=>'BLOCKED')`);
      ck('[9:09] S3 catalog operation allowed by the backend: ' + catOp, catOp === 'OK');
      const cntRec = await run(`window.xg.frCountRec([{id:1,qty:'49'}],false).then(r=>r&&r.ok?'OK':'ERR:'+(r&&r.error)).catch(e=>'BLOCKED')`);
      ck('[9:09] S3 stocktake allowed by the backend: ' + cntRec, cntRec === 'OK');
      const cntMoney = await run(`window.xg.frCountRec([{id:1,qty:'49'}],false).then(r=>r&&r.ok&&r.rec&&r.rec.rows&&r.rec.rows[0]&&('price' in r.rec.rows[0]||'shortValue' in r)?'MONEY-LEAK':'CLEAN').catch(e=>'BLOCKED')`);
      ck('[9:09] stocktake result to S3 carries no money values: ' + cntMoney, cntMoney === 'CLEAN');
      const imp = await run(`window.xg.frImportPick().then(()=>'OPEN').catch(e=>'BLOCKED')`);
      ck('[9:09] S3 can import products (يستورد) - backend answer: ' + imp, imp === 'OPEN');
      // ---- money he must NOT see: shifts list + drill-down ----
      await run(`tab='fridge';frView='shifts';frShiftId=0;render();1`); await wait(400);
      const shList = await run(`document.getElementById('app').innerText`);
      ck('[9:09] shifts list shows S3 no expected/actual/diff', !/المتوقع/.test(shList) && !/الفعلي/.test(shList));
      await click('#app [data-a="frsh"]'); await wait(500);
      const drill = await run(`document.getElementById('app').innerText`);
      ck('[9:09] shift drill-down shows S3 no shift takings (التلاجة عملت كام)', !/إجمالي مبيعات الوردية/.test(drill));
      // ---- blind close through the real UI ----
      await click('#app [data-a="frclosebox"]'); await wait(400);
      const box = await run(`document.getElementById('qrm').innerText`);
      ck('[9:09] close box shows S3 no expected cash', !/المتوقع/.test(box));
      await run(`document.getElementById('frca').value='36';document.getElementById('frcn').value='';1`);
      await run(`frCloseGo(false);1`); await wait(1200);
      ck('[9:09] S3 closes the fridge shift blind (no figures shown)', (await frLoad()).shifts.every((s) => s.closed));
      ck('no renderer errors ' + JSON.stringify((await run('window.__errs')) || []).slice(0, 3), ((await run('window.__errs')) || []).length === 0);
    }
  } catch (e) { ck('CRASH ' + (e && e.message) + ' @ ' + String((e && e.stack) || '').split('\n')[1], false); }
  W(); out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
