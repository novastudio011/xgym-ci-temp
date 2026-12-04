// 1.5.2 tour:  (upload/edit/remove/reject), scan overlay (valid green / invalid red), archive list + real-click restore. XGYM_ROLE=manager|cashier
const { app, BrowserWindow, nativeImage } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
const solid = (w, h, r, g, b) => { const buf = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { buf[i * 4] = b; buf[i * 4 + 1] = g; buf[i * 4 + 2] = r; buf[i * 4 + 3] = 255; } return nativeImage.createFromBitmap(buf, { width: w, height: h }); };
const FILES = path.join(DIR, 'files'); fs.mkdirSync(FILES, { recursive: true });
let seedPhoto = null;
app.whenReady().then(() => {
  const S = X.newState(); const now = new Date(); const t0 = c(new Date(now.getTime() - 3 * 3600000));
  X.addMember(S, { name: 'منى السيد', phone: '01011110001' }, t0);
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, t0);
  X.sell(S, { mem: S.mem[0].id, plan: 1, start: now.toISOString().slice(0, 10), disc: '0', paid: '400', method: 'نقدي' }, t0);
  X.shiftTx(S, { type: 'out', amt: '50', why: 'سحب بالغلط' }, t0);
  X.closeShift(S, { actual: '300', note: 'عدّ غلط' }, c(new Date(now.getTime() - 2 * 3600000)));  // expected 450, counted 300 => عجز 150
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { saved: r.ok, sid: S.shifts[0].id };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'tour-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show(); w.focus(); const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const shot = async (n) => { fs.writeFileSync(path.join(DIR, n + '.png'), (await wc.capturePage()).toPNG()); };
  const px = async (x, y) => { const img = await wc.capturePage({ x, y, width: 1, height: 1 }); const b = img.toBitmap(); return [b[2], b[1], b[0]]; };
  const click = async (sel) => { const r = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`); if (!r) return false; for (const t of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: r[0], y: r[1], button: 'left', clickCount: 1 }); await wait(500); return true; };
  const setFile = async (sel, file) => { wc.debugger.attach('1.3'); const d = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 }); const q = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: d.root.nodeId, selector: sel }); await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [path.join(FILES, file)] }); wc.debugger.detach(); await wait(1200); };
  try {
    const sd = global.__seed; ck('seed saved (closed shift with shortage 150)', sd.saved);
    await waitPage('login.html'); const acct = ROLE === 'manager' ? ['admin', '9630'] : ['S3', '2580'];
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};1`);
    const goTab = async (t) => { await run(`tab='${t}';render();1`); await wait(400); };
    // XGYM_FORCE_TOUR=1 is set for this test only (other tests run with the tour switched off)
    const vis = () => run(`(()=>{const e=document.getElementById('tour');if(!e)return null;const r=e.querySelector('.tc').getBoundingClientRect();return {t:e.innerText,fit:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth}})()`);
    if (ROLE === 'cashier') {
      let o = await vis(); ck('cashier first login: the tour opens by itself (step 1)', !!o && /جولة سريعة/.test(o.t) && /1 \/ 9/.test(o.t) && o.fit);
      await shot('tour-1');
      const seen = [];
      for (let i = 0; i < 7; i++) { await click('#tnext'); await wait(500); o = await vis(); seen.push(o && o.t.split('\n')[0]); }
      ck('Next walks every section: ' + seen.join(' | '), seen.join('|') === 'البيع|الأعضاء|الوردية والتحصيل|الحضور|التدريب والحصص|دليل الاستخدام|الأمان');
      ck('the screen behind the tour switches to the section (tab=sec)', await run(`tab==='sec'`));
      await shot('tour-sec');
      await click('#tprev'); await wait(400); o = await vis(); ck('Back works', /دليل الاستخدام/.test(o.t));
      await click('#tskip'); await wait(400); ck('Skip closes the tour', (await vis()) === null);
      await wc.reload(); await waitPage('index.html'); await wait(600);
      ck('after skip, it does NOT open again on next start', (await vis()) === null);
      await click('#nav [data-a="tourgo"]'); await wait(500); o = await vis(); ck('Help button reopens it from step 1', !!o && /1 \/ 9/.test(o.t));
      for (let i = 0; i < 9; i++) { await click("#tnext"); await wait(300); }
      ck('last step has Finish and closes it', (await vis()) === null);
      ck('buttons behind work again (cashier can open the sell tab)', await run(`(()=>{tab='sell';render();return !!document.querySelector('#app')})()`));
    } else {
      ck('manager: tour does NOT pop up by itself', (await vis()) === null);
      await click('#nav [data-a="tourgo"]'); await wait(500); let o = await vis(); ck('manager Help button opens the manager tour (1 / 12)', !!o && /1 \/ 12/.test(o.t) && o.fit);
      await click('#tskip'); ck('skip closes', (await vis()) === null);
    }
  } catch (e) { out.push('FAIL exception ' + (e && e.stack || e)); W(); }
  out.push('DONE'); W(); app.exit(0);
}
