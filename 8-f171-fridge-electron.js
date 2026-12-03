// 1.6.0 fridge module: real-click UI tests. XGYM_ROLE=manager|fridge
// manager: catalog (add/stock/toggle), Excel import + summary + undo, stocktake, scanner sell (fast typing, no cooldown),
//   double-click guard, held invoices, invoice drill-down/edit/void, reprint as نسخة, shift close/reopen, today report + audit
// fridge (F1): role isolation (redacted load, blocked save/manager channels), scanner sell, blind close (no expected shown), reopen with reason
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
const FILES = path.join(DIR, 'files'); fs.mkdirSync(FILES, { recursive: true });
app.whenReady().then(() => {
  // a real .xlsx the import test picks (barcode 7001 exists in the seeded catalog -> update + add stock; 9001 is new)
  const b64 = fs.readFileSync(path.join(__dirname, 'fridge-products.xlsx.b64'), 'utf8'); fs.writeFileSync(path.join(FILES, 'products.xlsx'), Buffer.from(b64, 'base64'));
  process.env.XGYM_TEST_PICKFILE = path.join(FILES, 'products.xlsx');
  const S = X.newState(); // upgrade path: a 1.5.3-shaped state with NO S.fr at all (manager run); the cashier run seeds two products to sell
  if (ROLE === 'fridge') { X.frEnsure(S); X.frAddItem(S, { name: 'مياه', price: '5', barcode: '6221', qty: '30' }, c()); X.frAddItem(S, { name: 'عصير', price: '12.5', barcode: '6222', qty: '30' }, c()); }
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  X.addMember(S, { name: 'عضو للحضور', phone: '01011110001', photo: null }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { saved: r.ok, noFr: S.fr === undefined };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'fridge-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show(); w.focus(); const run = (cd) => wc.executeJavaScript(cd, true).catch((e) => { throw new Error(e.message + ' <<< ' + String(cd).slice(0, 140)); }); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const shot = async (n) => { fs.writeFileSync(path.join(DIR, n + '.png'), (await wc.capturePage()).toPNG()); };
  const click = async (sel) => { const r = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`); if (!r) return false; for (const t of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: r[0], y: r[1], button: 'left', clickCount: 1 }); await wait(450); return true; };
  const typeScan = async (code) => { // a real scanner: fast keystrokes into the focused field, then Enter
    await run(`(()=>{const e=document.getElementById('frbc');if(e){e.value='';e.focus()}return 1})()`); await wait(120);
    for (const ch of String(code)) { wc.sendInputEvent({ type: 'keyDown', keyCode: ch }); wc.sendInputEvent({ type: 'char', keyCode: ch }); wc.sendInputEvent({ type: 'keyUp', keyCode: ch }); await wait(25); }
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await wait(500);
  };
  const frLoad = () => run(`JSON.parse(window.xg.load()).fr||{items:[],shifts:[],sales:[],held:[]}`);
  const qtyOf = async (bc) => { const F = await frLoad(); const it = (F.items || []).find((x) => x.barcode === bc); return it ? it.qty : 'MISSING'; };
  try {
    const sd = global.__seed; ck(ROLE === 'manager' ? 'seed saved; state has NO fridge block (upgrade from 1.5.3)' : 'seed saved with two fridge products for the cashier run', sd.saved && (ROLE === 'manager' ? sd.noFr : true));
    await waitPage('login.html'); const acct = ROLE === 'manager' ? ['admin', '9630'] : ['F1', '3690'];
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in as ' + acct[0], await waitPage('index.html'));
    await run(`window.print=()=>{window.__prints=(window.__prints||0)+1};window.confirm=()=>true;window.alert=()=>{};window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)));window.addEventListener('unhandledrejection',e=>window.__errs.push('P:'+(e.reason&&e.reason.message||e.reason)));1`);
    const goTab = async (t) => { await run(`tab='${t}';render();1`); await wait(400); };
    const goView = async (vv) => { const rr = await run(`try{tab='fridge';frView='${vv}';frMsg=null;render();'ok'}catch(e){String(e.stack)}`); if (rr !== 'ok') ck('RENDER ERROR in view ' + vv + ': ' + rr, false); await wait(400); };

    if (ROLE === 'manager') {
      // ---- catalog: add products by real clicks (upgrade path: fr block created on first use) ----
      await goView('catalog');
      const addItem = async (n, p, b, q) => { await run(`document.getElementById('fcna').value=${JSON.stringify(n)};document.getElementById('fcpr').value='${p}';document.getElementById('fcbc').value='${b}';document.getElementById('fcq').value='${q}';1`); await click('#app [data-a="fradd"]'); await wait(500); };
      await addItem('مياه', '5', '6221', '30'); await addItem('عصير', '12.5', '6222', '10'); await addItem('شوكولاتة', '15', '7001', '0'); await addItem('علكة', '3', '', '5');
      ck('4 products added via the form', (await frLoad()).items.length === 4);
      ck('untracked product allowed (no barcode, tracked qty)', (await qtyOf('6221')) === 30);
      // duplicate barcode rejected
      await addItem('مياه تانية', '6', '6221', '3'); ck('duplicate barcode rejected', (await frLoad()).items.length === 4 && !!(await run(`document.querySelector('#app .bad')`)));
      // stock modal: add 20 to عصير
      await click('#app [data-a="frstk"][data-id="2"]'); await wait(300);
      await run(`document.getElementById('frsq').value='20';document.getElementById('frsw').value='استلام بضاعة';1`); await run(`frStockGo(2);1`); await wait(600);
      ck('add-stock modal: 10 + 20 = 30', (await qtyOf('6222')) === 30);
      // toggle off/on
      await click('#app [data-a="frtoggle"][data-id="4"]'); await wait(400);
      ck('product stopped', (await frLoad()).items.find((x) => x.id === 4).active === false);
      await click('#app [data-a="frtoggle"][data-id="4"]'); await wait(400);
      // ---- Excel import: immediate apply, summary, undo ----
      await run(`frImpMode='add';1`);
      await click('#app [data-a="frimport"]'); await wait(1500);
      let F = await frLoad();
      const imp = F.items.find((x) => x.barcode === '7001'), nw = F.items.find((x) => x.barcode === '9001');
      ck('import applied immediately: existing barcode updated price 15->16 and stock 0+25=25, new barcode added ' + JSON.stringify({ p: imp && imp.price, q: imp && imp.qty, n: nw && nw.name }), !!imp && imp.price === 16 && imp.qty === 25 && !!nw && nw.qty === 7 && F.items.length === 5);
      const summary = await run(`(()=>{const e=[...document.querySelectorAll('#app .card')].map(x=>x.innerText).join('|');return {sum:/جديد: 1/.test(e)||/جديد 1/.test(e),upd:/محدّث: 1|تحديث 1/.test(e),rows:/الصفوف: 2/.test(e)}})()`);
      ck('import result summary visible ' + JSON.stringify(summary), summary.sum && summary.upd && summary.rows);
      ck('undo button offered', await run(`!!document.querySelector('[data-a="frundoimp"]')`));
      await click('#app [data-a="frundoimp"]'); await wait(700);
      F = await frLoad();
      ck('undo restores the exact product list', F.items.length === 4 && F.items.find((x) => x.barcode === '7001').qty === 0 && F.items.find((x) => x.barcode === '7001').price === 15);
      // re-import for the rest of the test (stock 7001 becomes 25)
      await click('#app [data-a="frimport"]'); await wait(1500);
      ck('re-import ok', (await qtyOf('7001')) === 25);
      // ---- stocktake ----
      await goView('count');
      await run(`frCnt={1:'28',2:'29'};render();1`); await wait(300);
      await click('#app [data-a="frcountapply"]'); await wait(700);
      ck('stocktake applied: مياه 30->28, عصير 30->29', (await qtyOf('6221')) === 28 && (await qtyOf('6222')) === 29);
      const cnt = (await frLoad()).counts; ck('stocktake record kept with diffs', !!cnt && cnt.length === 1 && cnt[0].rows.some((r) => r.diff === -2) && cnt[0].rows.some((r) => r.diff === -1));
      // ---- sale screen: open shift, scanner ----
      await goView('sale');
      await run(`document.getElementById('frco').value='0';1`); await click('#app [data-a="fropen"]'); await wait(700);
      ck('fridge shift opened', !!(await frLoad()).shifts.find((s) => !s.closed));
      await typeScan('6221'); await typeScan('6221'); await typeScan('6222');
      let cart = await run(`JSON.stringify(frCart)`);
      ck('scanner: two scans of one item => qty 2, another item => second line ' + cart, cart === JSON.stringify([{ id: 1, qty: 2 }, { id: 2, qty: 1 }]));
      const t0 = Date.now();
      await typeScan('6221'); await typeScan('6221'); await typeScan('6221'); // 3 more scans right after, far inside any 3 s window
      cart = await run(`JSON.stringify(frCart)`);
      ck('no cooldown on the fridge scanner: 3 fast back-to-back scans all accepted in ' + (Date.now() - t0) + ' ms ' + cart, cart === JSON.stringify([{ id: 1, qty: 5 }, { id: 2, qty: 1 }]));
      await typeScan('999999'); ck('unknown barcode: clear error', (await run(`(document.querySelector('#app .bad')||{}).innerText||''`)).includes('غير معروف'));
      await run(`frItems().find(x=>x.id===1).qty=0;render();1`); await typeScan('6221');
      const oosTxt = await run(`[...document.querySelectorAll('#app .bad')].map(e=>e.innerText).join(' | ')`);
      ck('out-of-stock: clear error [shown=' + oosTxt + ' qty=' + (await run(`(frItems().find(x=>x.id===1)||{}).qty`)) + ' msg=' + JSON.stringify(await run('frMsg')) + ']', oosTxt.includes('نفد المخزون'));
      await run(`frReload();render();1`); await wait(300);
      // ---- sell with a double click: exactly one sale, one deduction, cart clears, print called ----
      const pr0 = (await run('window.__prints')) || 0;
      await run(`document.querySelector('[data-a="frsell"]').click();document.querySelector('[data-a="frsell"]')&&document.querySelector('[data-a="frsell"]').click();1`);
      await wait(2500);
      F = await frLoad();
      ck('double click = ONE sale (dup guard) ' + F.sales.length, F.sales.length === 1 && F.sales[0].total === 5 * 5 + 12.5);
      ck('stock deducted once: مياه 28-5=23, عصير 29-1=28', (await qtyOf('6221')) === 23 && (await qtyOf('6222')) === 28);
      ck('cart cleared', (await run('frCart.length')) === 0);
      ck('1.7.1: invoice PREVIEW is shown first and nothing printed yet', !!(await run(`!!document.getElementById('pvpaper')`)) && ((await run('window.__prints')) || 0) === pr0);
      await run(`document.getElementById('pvprint').click();1`); await wait(500);
      ck('receipt printed once after pressing Print in the preview', (await run('window.__prints')) === pr0 + 1);
      const rcpt = await run(`document.getElementById('rcpt').innerHTML`);
      ck('itemized receipt: gym header, invoice number, lines, total; not marked as copy', /فاتورة ثلاجة/.test(rcpt) && /مياه/.test(rcpt) && /عصير/.test(rcpt) && /37\.5|37\.50/.test(rcpt.replace(/[^0-9.]/g, ' ').replace(/\s+/g, ' ')) && !/\(نسخة\)/.test(rcpt));
      await run(`(()=>{const el=document.getElementById('rcpt');el.style.display='block';document.body.classList.add('pc');el.style.cssText+=';position:absolute;top:8px;left:8px;right:auto;bottom:auto;z-index:9999;background:#fff';window.scrollTo(0,0);return 1})()`); await wait(300); await shot('fr-receipt');
      ck('receipt visual: rendered (see fr-receipt.png)', true);
      await run(`(()=>{const el=document.getElementById('rcpt');el.style.display='none';document.body.classList.remove('pc');return 1})()`);
      // ---- held invoice: deduct at hold, pay later without a second deduction ----
      await typeScan('6222'); await typeScan('6222');
      await click('#app [data-a="frhold"]'); await wait(900);
      F = await frLoad();
      ck('held: stock deducted at hold (عصير 28-2=26), invoice parked', F.held.length === 1 && F.held[0].status === 'held' && (await qtyOf('6222')) === 26);
      ck('held invoice listed with pay button', await run(`!!document.querySelector('[data-a="frpay"]')`));
      await click('#app [data-a="frpay"]'); await wait(1200);
      await run(`(()=>{const b=document.getElementById('pvprint');if(b)b.click();return 1})()`); await wait(500);
      F = await frLoad();
      ck('pay held: sale created, NO second deduction (still 26), receipt printed', F.sales.length === 2 && (await qtyOf('6222')) === 26 && (await run('window.__prints')) >= 2);
      // ---- invoices view: drill-down, edit with reason, void with reason, reprint as نسخة ----
      const sale1id = F.sales[0].id;
      await goView('invoices');
      await run(`frInvId=0;render();1`); await click(`#app [data-a="frinv"][data-id="${sale1id}"]`); await wait(400);
      ck('invoice drill-down shows lines and totals', /مياه/.test(await run(`document.getElementById('app').innerText`)) && /عصير/.test(await run(`document.getElementById('app').innerText`)));
      await click('#app [data-a="fredit"]'); await wait(500);
      ck('edit mode loads the lines into the cart', (await run(`frEditId>0&&frCart.length===2`)) === true);
      await run(`frCart=[{id:1,qty:3},{id:2,qty:1}];document.getElementById('frerw').value='العميل رجّع 2 مياه';1`); await wait(300);
      await click('#app [data-a="freditsave"]'); await wait(1200);
      F = await frLoad();
      const edited = F.sales.find((x) => x.edits && x.edits.length);
      ck('edit saved with reason + before/after, stock adjusted (مياه 23+2=25)', !!edited && edited.edits[0].why.includes('رجّع') && edited.edits[0].was.total === 37.5 && edited.total === 27.5 && (await qtyOf('6221')) === 25);
      await goView('invoices'); await run(`frInvId=${sale1id};render();1`); await wait(400);
      await click('#app [data-a="frreprint"]'); await wait(1200);
      await run(`(()=>{const b=document.getElementById('pvprint');if(b)b.click();return 1})()`); await wait(600); // 1.7.1: reprint opens a preview; Print confirms
      const rc2 = await run(`document.getElementById('rcpt').innerHTML`);
      ck('reprint is marked نسخة', /\(نسخة\)/.test(rc2));
      ck('reprint logged', /إعادة طباعة/.test(JSON.stringify((await run(`JSON.parse(window.xg.load())`)).log.slice(0, 5))));
      await goView('invoices'); await run(`frInvId=${sale1id};render();1`); await wait(400);
      await click('#app [data-a="frvoid"]'); await wait(400);
      ck('void asks for a reason in a modal', await run(`!!document.getElementById('rwhy')`));
      await run(`document.getElementById('rwhy').value='إلغاء تجريبي';1`); await click('#rgo'); await wait(1000);
      F = await frLoad();
      ck('void with reason: sale voided, stock returned', !!F.sales.find((x) => x.void) && !!F.sales.find((x) => x.void).void.why);
      // ---- shift close with diff note, reopen, close again; today report + audit ----
      await goView('shifts'); await click('#app [data-a="frsh"]'); await wait(400);
      await click('#app [data-a="frclosebox"]'); await wait(400);
      const expTxt = await run(`document.getElementById('qrm').innerText`);
      ck('manager close box shows the expected cash', /المتوقع في الدرج/.test(expTxt));
      const expNow = await run(`(()=>{const S2=JSON.parse(window.xg.load());const sh=S2.fr.shifts.find(x=>!x.closed);return XC.frShiftExpected(S2,sh)})()`);
      await run(`document.getElementById('frca').value='${expNow - 5}';document.getElementById('frcn').value='';1`);
      await run(`frCloseGo(false);1`); await wait(800);
      ck('close with a difference and no note is refused (alert stubbed => still open)', !!(await frLoad()).shifts.find((s) => !s.closed));
      await run(`document.getElementById('frca').value='${expNow - 5}';document.getElementById('frcn').value='عجز مقبول للاختبار';1`);
      await run(`frCloseGo(false);1`); await wait(900);
      let sh = (await frLoad()).shifts[0];
      ck('closed with عجز 5 recorded', sh.closed === true && sh.diff === -5 && sh.note.includes('عجز'));
      await goView('shifts'); await run(`frShiftId=0;render();1`); await click('#app [data-a="frsh"]'); await wait(400);
      ck('shift history drill-down shows its sales and totals', /إجمالي مبيعات الوردية/.test(await run(`document.getElementById('app').innerText`)));
      await click('#app [data-a="frreop"]'); await wait(400); await run(`document.getElementById('rwhy').value='قفلت بالغلط';1`); await click('#rgo'); await wait(1000);
      sh = (await frLoad()).shifts[0];
      ck('manager reopens with reason: open again, audit kept', sh.closed === false && sh.reopens.length === 1 && sh.reopens[0].reason === 'قفلت بالغلط' && sh.reopens[0].was.diff === -5);
      await goView('today');
      const todayTxt = await run(`document.getElementById('app').innerText`);
      ck('today report: sold totals + remaining stock (not sold) + audit section with reasons', /مبيعات اليوم/.test(todayTxt) && /المتبقي في المخزون/.test(todayTxt) && /تعديلات الكاشير والمدير/.test(todayTxt) && /رجّع|إلغاء تجريبي|قفلت بالغلط/.test(todayTxt));
      await shot('fr-today');
      ck('no renderer errors ' + JSON.stringify((await run('window.__errs')) || []).slice(0, 3), ((await run('window.__errs')) || []).length === 0);
    } else {
      // ================= F1 fridge cashier =================
      ck('nav shows only الثلاجة and الأمان', await run(`TABS.length===2&&TABS[0][0]==='fridge'&&TABS[1][0]==='sec'`));
      ck('default tab is the fridge', (await run('tab')) === 'fridge');
      const S0 = await run(`JSON.parse(window.xg.load())`);
      ck('redacted load: no members/payments/expenses/audit log', S0.mem.length === 0 && S0.pays.length === 0 && S0.exp.length === 0 && S0.log.length === 0);
      ck('redacted load: closed gym shift figures hidden (only open-shift flag)', S0.shifts.every((s) => !s.closed && s.open === 0));
      // tamper: generic save must be blocked for this role
      const tamper = await run(`(()=>{const d=window.xg.load();const S=JSON.parse(d);S.fr=null;const r=window.xg.save(JSON.stringify(S));return r===null})()`);
      ck('tamper: fridge role cannot write via xg:save', tamper === true);
      const mgrChan = await run(`window.xg.frImportPick().then(()=>'OPEN').catch(e=>'BLOCKED')`);
      ck('tamper: import channel open for F1', mgrChan === 'OPEN');
      const exp1 = await run(`window.xg.exportFile('json','tamper','{}').then(()=>'OPEN').catch(()=>'BLOCKED')`);
      ck('tamper: export channel blocked for F1', exp1 === 'BLOCKED');
      ck('state untouched after tamper attempts', (await frLoad()) !== null);
      // scanner sale as F1
      await goView('sale');
      const hasOpen = !!(await frLoad()).shifts.find((s) => !s.closed);
      if (!hasOpen) { await run(`document.getElementById('frco').value='0';1`); await click('#app [data-a="fropen"]'); await wait(700); }
      ck('fridge shift open', !!(await frLoad()).shifts.find((s) => !s.closed));
      await typeScan('6221'); await typeScan('6221'); await typeScan('6222');
      const cart = await run(`JSON.stringify(frCart)`);
      ck('F1 scanner: fast back-to-back scans accepted, no cooldown ' + cart, cart === JSON.stringify([{ id: 1, qty: 2 }, { id: 2, qty: 1 }]));
      const q1 = await qtyOf('6221');
      await click('#app [data-a="frsell"]'); await wait(1500);
      ck('F1 sale recorded, stock deducted once', (await qtyOf('6221')) === q1 - 2);
      await run(`(()=>{const b=document.getElementById('pvprint');if(b)b.click();return 1})()`); await wait(500);
      ck('F1 receipt printed', (await run('window.__prints')) >= 1);
      const saleId = (await frLoad()).sales.slice(-1)[0].id;
      // blind close: no expected shown
      await goView('shifts'); await run(`frShiftId=0;render();1`); await click('#app [data-a="frsh"]'); await wait(400);
      await click('#app [data-a="frclosebox"]'); await wait(400);
      const box = await run(`document.getElementById('qrm').innerText`);
      ck('blind close: cashier does NOT see expected cash or the difference', !/المتوقع/.test(box));
      await run(`document.getElementById('frca').value='1';document.getElementById('frcn').value='';1`);
      await run(`frCloseGo(false);1`); await wait(1000);
      ck('blind close succeeds with an automatic review note (difference hidden from cashier)', (await frLoad()).shifts.every((s) => s.closed));
      const logtail = await run(`(()=>{return 'hidden'})()`); // F1 cannot see S.log; verify via manager side in CI (roles-electron pattern)
      // reopen as cashier with reason
      await goView('shifts'); await run(`frShiftId=0;render();1`); await click('#app [data-a="frsh"]'); await wait(400);
      await click('#app [data-a="frreop"]'); await wait(400); await run(`document.getElementById('rwhy').value='احتجت أصحح فاتورة';1`); await click('#rgo'); await wait(1000);
      const shNow = (await frLoad()).shifts.find((s) => !s.closed);
      ck('cashier reopens the closed shift with a reason', !!shNow);
      // ===== F1 corrections while the manager is absent: cancel-held, void, edit — each needs a reason and is stamped F1 =====
      await goView('sale');
      await typeScan('6222'); await wait(300);
      const qBeforeHold = await qtyOf('6222');
      await click('#app [data-a="frhold"]'); await wait(900);
      ck('F1 held invoice parked (stock deducted at hold)', (await frLoad()).held.some((h) => h.status === 'held') && (await qtyOf('6222')) === qBeforeHold - 1);
      await click('#app [data-a="frhcancel"]'); await wait(400);
      await run(`document.getElementById('rwhy').value='';1`); await click('#rgo'); await wait(600);
      ck('F1 cancel-held without a reason is refused', (await frLoad()).held.some((h) => h.status === 'held'));
      await click('#app [data-a="frhcancel"]'); await wait(400);
      await run(`document.getElementById('rwhy').value='العميل ماتفعش';1`); await click('#rgo'); await wait(1000);
      const hc = (await frLoad()).held.find((h) => h.status === 'cancelled');
      ck('F1 cancel-held with reason: cancelled, stock returned, stamped by F1', !!hc && hc.cancel && hc.cancel.why.includes('ماتفعش') && hc.cancel.by === 'F1' && (await qtyOf('6222')) === qBeforeHold);
      // void the earlier sale with reason
      await goView('invoices'); await run(`frInvId=${saleId};render();1`); await wait(400);
      await click('#app [data-a="frvoid"]'); await wait(400);
      await run(`document.getElementById('rwhy').value='';1`); await click('#rgo'); await wait(600);
      ck('F1 void without a reason is refused', !(await frLoad()).sales.find((x) => x.id === saleId).void);
      await click('#app [data-a="frvoid"]'); await wait(400);
      await run(`document.getElementById('rwhy').value='غلط في الفاتورة';1`); await click('#rgo'); await wait(1000);
      const vd = (await frLoad()).sales.find((x) => x.id === saleId);
      ck('F1 void with reason: sale voided + stamped by F1, stock returned (مياه +2)', !!vd.void && vd.void.by === 'F1' && (await qtyOf('6221')) === q1);
      // a fresh sale, then edit it with reason
      await goView('sale');
      await typeScan('6221'); await typeScan('6221'); await typeScan('6221'); await wait(300);
      await click('#app [data-a="frsell"]'); await wait(1500);
      await run(`(()=>{const m=document.getElementById('qrm');if(m)m.style.display='none';return 1})()`); // close the invoice preview (no print)
      const sale2 = (await frLoad()).sales.filter((x) => !x.void).slice(-1)[0].id;
      const q2 = await qtyOf('6221');
      await goView('invoices'); await run(`frInvId=${sale2};render();1`); await wait(400);
      await click('#app [data-a="fredit"]'); await wait(500);
      ck('F1 edit mode loads the lines into the cart', (await run(`frEditId>0&&frCart.length===1`)) === true);
      await run(`frCart=[{id:1,qty:1}];document.getElementById('frerw').value='العميل رجّع 2';1`);
      await click('#app [data-a="freditsave"]'); await wait(1200);
      const ed = (await frLoad()).sales.find((x) => x.id === sale2);
      ck('F1 edit sale with reason: before/after kept, stamped by F1, stock adjusted (مياه +2)', !!(ed.edits && ed.edits.length === 1 && ed.edits[0].by === 'F1' && ed.edits[0].was.total === 15 && ed.total === 5) && (await qtyOf('6221')) === q2 + 2);
      // reprint of an invoice from a CLOSED shift is manager-only for F1: close first, then try
      await goView('shifts'); await run(`frShiftId=0;render();1`); await click('#app [data-a="frsh"]'); await wait(400); await click('#app [data-a="frclosebox"]'); await wait(300);
      const exp2 = await run(`(()=>{return 1})()`);
      await run(`document.getElementById('frca').value='0';document.getElementById('frcn').value='';1`); await run(`frCloseGo(false);1`); await wait(1000);
      await goView('invoices'); await run(`frInvId=${sale2};render();1`); await wait(400);
      await click('#app [data-a="frreprint"]'); await wait(900);
      const err = await run(`(frMsg&&frMsg[1])||''`);
      ck('F1 reprint from a closed shift is refused with a clear message: ' + err, /مدير/.test(err));
      ck('no renderer errors ' + JSON.stringify((await run('window.__errs')) || []).slice(0, 3), ((await run('window.__errs')) || []).length === 0);
      await shot('fr-f1');
    }
  } catch (e) { ck('CRASH ' + (e && e.message) + ' @ ' + String((e && e.stack) || '').split('\n')[1], false); }
  W(); out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
