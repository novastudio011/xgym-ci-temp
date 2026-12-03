// Fridge click-all: every fridge screen (sale, invoices + drill-down, shifts + drill-down, today, catalog, stocktake),
// every data-a button clicked, every field filled, app must survive with zero script errors. Prints a COVER list per screen.
// XGYM_ROLE=manager|fridge
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
app.whenReady().then(() => {
  const b64 = fs.readFileSync(path.join(__dirname, 'fridge-products.xlsx.b64'), 'utf8'); fs.writeFileSync(path.join(DIR, 'pick.xlsx'), Buffer.from(b64, 'base64')); process.env.XGYM_TEST_PICKFILE = path.join(DIR, 'pick.xlsx');
  const S = X.newState();
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  X.frEnsure(S);
  X.frAddItem(S, { name: 'مياه', price: '5', barcode: '6221', qty: '30' }, c());
  X.frAddItem(S, { name: 'عصير', price: '12.5', barcode: '6222', qty: '30' }, c());
  X.frAddItem(S, { name: 'علكة', price: '3', barcode: '6223', qty: '5' }, c());
  X.frOpenShiftOp(S, { cashier: 'S3', open: '0' }, c());
  const ids = () => S.fr.items.map((x) => x.id);
  const [i1, i2] = ids();
  X.frSell(S, { lines: [{ id: i1, qty: 2 }] }, c());
  X.frHold(S, { lines: [{ id: i2, qty: 1 }], by: 'S3' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { saved: r.ok };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'clickallfr-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); }; const cov = (s) => { out.push('COVER ' + s); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show(); w.focus(); const run = (cd) => wc.executeJavaScript(cd, true);
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  try {
    ck('seed saved', !!global.__seed.saved);
    await waitPage('login.html'); const acct = ROLE === 'manager' ? ['admin', '9630'] : ['F1', '3690'];
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in as ' + acct[0], await waitPage('index.html'));
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)));window.addEventListener('unhandledrejection',e=>window.__errs.push('P:'+(e.reason&&e.reason.message||e.reason)));1`);
    const screens = [
      ['sale', `frView='sale'`],
      ['invoices', `frView='invoices';frInvId=0`],
      ['invoice-drilldown', `frView='invoices';frInvId=(FR().sales[0]||{}).id||0`],
      ['shifts', `frView='shifts';frShiftId=0`],
      ['shift-drilldown', `frView='shifts';frShiftId=(FR().shifts[0]||{}).id||0`],
      ['today', `frView='today'`],
      ['catalog', `frView='catalog'`],
      ['stocktake', `frView='count'`],
    ];
    for (const [name, set] of screens) {
      await run(`tab='fridge';frMsg=null;frEditId=0;${set};render();1`); await wait(400);
      const present = await run(`!!document.getElementById('app') && document.getElementById('app').innerText.length>0`);
      const acts = await run(`[...new Set([...document.querySelectorAll('#app [data-a]')].map(e=>e.dataset.a))]`);
      const fields = await run(`[...document.querySelectorAll('#app input,#app select,#app textarea')].map(e=>e.id||e.name||e.type)`);
      cov(`${name}: buttons=[${(acts || []).join(',')}] fields=[${(fields || []).join(',')}]`);
      ck('screen ' + name + ' renders', !!present);
      let bad = [];
      for (const a of acts || []) {
        const before = await run(`window.__errs.length`);
        await run(`(()=>{const e=document.querySelector('#app [data-a="${a}"]:not([disabled])');if(!e)return 0;try{e.click()}catch(x){window.__errs.push('click '+x.message)}return 1})()`).catch(() => 0);
        await wait(120);
        const after = await run(`window.__errs.length`).catch(() => -1);
        if (after !== before || page() !== 'index.html') bad.push(a + ':' + (await run(`window.__errs.slice(-1)[0]||''`).catch(() => '?')) + ':' + page());
        if (page() !== 'index.html') break;
        await run(`(()=>{const m=document.getElementById('qrm');if(m)m.style.display='none';tab='fridge';frMsg=null;frEditId=0;${set};render();1})()`).catch(() => 0);
      }
      ck('screen ' + name + ': clicked all ' + (acts || []).length + ' buttons without a script error' + (bad.length ? ' BAD ' + bad.join(' | ') : ''), bad.length === 0);
      let fbad = 0;
      for (const f of fields || []) {
        const r = await run(`(()=>{const e=document.getElementById('${f}');if(!e||e.disabled)return 'skip';try{if(e.type==='date'){e.value='2026-11-30'}else if(e.type==='checkbox'){e.click()}else{e.value=e.inputmode==='decimal'||e.inputmode==='numeric'?'1':'اختبار'}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}catch(x){return 'ERR '+x.message}return 'ok'})()`).catch((e) => 'ERR ' + e.message);
        if (String(r).startsWith('ERR')) { fbad++; out.push('FIELDBAD ' + name + ' ' + f + ' ' + r); }
        await run(`(()=>{const m=document.getElementById('qrm');if(m)m.style.display='none';tab='fridge';frMsg=null;frEditId=0;${set};render();1})()`).catch(() => 0);
      }
      ck('screen ' + name + ': filled all ' + (fields || []).length + ' fields without a script error', fbad === 0);
    }
    const errs = await run(`window.__errs`); ck('no script errors collected (' + errs.length + ') ' + errs.slice(0, 3).join(' | '), errs.length === 0);
    fs.writeFileSync(path.join(DIR, 'clickallfr.png'), (await wc.capturePage()).toPNG());
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
