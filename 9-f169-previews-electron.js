// Receipt preview, report preview, PNG save, auto backup, window fit. Manager, real mouse clicks. Run: XGYM_W=1366 XGYM_H=768 XGYM_TEST_DIR=/tmp/xpv electron --no-sandbox test/previews-electron.js
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const WW = +(process.env.XGYM_W || 1366), HH = +(process.env.XGYM_H || 768);
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs')); process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (iso) => ({ now: new Date(iso), rand });
{ const S = X.newState(); for (let i = 0; i < 40; i++) X.addMember(S, { name: 'عضو ' + i, phone: '' }, c('2026-10-05T10:00:00+03:00'));
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '0' }, c('2026-10-05T09:00:00+03:00'));
  X.sell(S, { mem: S.mem[0].id, plan: 1, start: '2026-10-05', disc: '0', paid: '400', method: 'نقدي' }, c('2026-10-05T10:00:00+03:00')); X.sell(S, { mem: S.mem[1].id, plan: 2, start: '2026-11-20', disc: '0', paid: '450', method: 'فودافون كاش' }, c('2026-11-20T10:00:00+02:00'));
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S)); st.close(); }
require('../main.js');
const out = []; const R = path.join(DIR, 'previews-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + WW + 'x' + HH + '] ' + n); W(); }; const docsDir = () => path.join(DIR, 'docs'); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; const FIT = w.isMaximized() ? w.getNormalBounds() : w.getBounds(); w.setSize(WW, HH); w.show(); w.focus();
  const run = (cd) => wc.executeJavaScript(cd, true);
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (wc.getURL().split('/').pop() === p) { await wait(700); if (p === 'index.html') await run(`window.__p=0;window.print=()=>{window.__p++};window.confirm=()=>true;1`); return true; } await wait(100); } return false; };
  const click = async (sel) => { const r = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:'center',inline:'center'});const b=e.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`); if (!r) return false; await wait(150); const o = { x: r.x, y: r.y, button: 'left', clickCount: 1 }; wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y }); wc.sendInputEvent({ type: 'mouseDown', ...o }); wc.sendInputEvent({ type: 'mouseUp', ...o }); await wait(400); return true; };
  try {
    ck('automatic backup exists right after start with no manual step (daily .db, monthly .db, latest.json)', fs.existsSync(process.env.XGYM_BACKUP_DIR) && fs.readdirSync(process.env.XGYM_BACKUP_DIR).some((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)) && fs.existsSync(path.join(process.env.XGYM_BACKUP_DIR, 'xgym-latest.json')));
    await waitPage('login.html'); await wait(500);
    await run(`document.getElementById('acct').value='admin';document.getElementById('pw').value='9630';document.getElementById('go').click();1`); await wait(1700);
    await run(`n1.value='Mgr#Pass2026';n2.value='Mgr#Pass2026';document.getElementById('go').click();1`).catch(() => 0);
    ck('manager in the app', await waitPage('index.html'));
    const b = FIT; const wa = require('electron').screen.getPrimaryDisplay().workArea;
    ck('window fits inside the screen work area (' + JSON.stringify(b) + ' vs ' + JSON.stringify(wa) + ')', b.x >= wa.x - 1 && b.y >= wa.y - 1 && b.x + b.width <= wa.x + wa.width + 1 && b.y + b.height <= wa.y + wa.height + 1);
    ck('no false "no backup" banner for the manager (backup already done)', !(await run(`/لسه مفيش نسخة/.test(document.getElementById('warn').innerText)`)));
    // sale -> receipt preview
    await run(`tab='sell';render();sm.value=String(S.mem[5].id);sa.value='400';1`); await click('[data-a=sell]'); await wait(600);
    ck('after a sale the RECEIPT PREVIEW opens (not a blind print) and nothing printed yet', await run(`!!document.getElementById('pvpaper')&&window.__p===0`));
    const rtxt = await run(`document.getElementById('pvpaper').innerText`);
    ck('preview shows brand, member name, plan, amount, receipt number', /GYM/.test(rtxt) && /عضو 5/.test(rtxt) && /400/.test(rtxt) && /شهري 400/.test(rtxt) && /\d/.test(rtxt));
    const vis = await run(`(()=>{const p=document.getElementById('pvpaper').getBoundingClientRect();return {w:p.width,h:p.height,iw:innerWidth,ih:innerHeight,btn:!!document.getElementById('pvprint')&&document.getElementById('pvprint').getBoundingClientRect().bottom<=innerHeight}})()`);
    ck('receipt preview and its buttons are visible on screen (' + JSON.stringify(vis) + ')', vis.w > 100 && vis.h > 100 && vis.btn);
    await click('#pvsave'); await wait(900);
    const rd = path.join(DIR, 'pics', 'X-GYM-Receipts'); const rf = fs.existsSync(rd) ? fs.readdirSync(rd) : [];
    let okpng = false; if (rf[0]) { const bf = fs.readFileSync(path.join(rd, rf[0])); okpng = bf.slice(1, 4).toString() === 'PNG' && bf.readUInt32BE(16) > 150 && bf.readUInt32BE(20) > 150 && bf.length > 3000; }
    ck('"save as PNG" writes a real receipt picture file (' + rf.join() + ')', okpng);
    await click('#pvprint'); ck('Print button in the preview prints once and closes the preview', (await run(`window.__p`)) === 1 && (await run(`document.getElementById('qrm').style.display`)) === 'none');
    // reprint from list -> preview
    ck('receipt printout content element filled (print path)', await run(`/400/.test(document.getElementById('rcpt').innerText)`));
    // reports
    await run(`tab='rep';render();1`); await wait(400);
    await click('[data-a=repmonth]');
    await click('[data-a=reppv]'); await wait(500);
    ck('REPORT PREVIEW opens with the range, totals and payment methods', await run(`(()=>{const t=document.getElementById('pvpaper').innerText;return /تقرير الفترة/.test(t)&&t.includes(repFrom)&&/صافي الإيرادات/.test(t)&&/نقدي/.test(t)&&/الاشتراكات الجديدة حسب الباقة/.test(t)})()`));
    const rt = await run(`document.getElementById('pvpaper').innerText`); out.push('INFO '+rt.replace(/\s+/g,' ').slice(0,200));
    const exp = await run(`(()=>{const R=XC.report(S,repFrom,repTo);return [money(R.net),String(R.newSubs)]})()`);
    ck('report preview numbers equal the report screen/engine (net ' + exp[0] + ')', rt.includes(exp[0].replace(/\s+/g, ' ').trim()) || rt.replace(/\s+/g, '').includes(exp[0].replace(/\s+/g, '')));
    await click('#pvsave'); await wait(900);
    const pd = path.join(DIR, 'pics', 'X-GYM-Reports'); const pf = fs.existsSync(pd) ? fs.readdirSync(pd) : [];
    ck('report "save as PNG" writes a real picture (' + pf.join() + ')', pf.length === 1 && fs.readFileSync(path.join(pd, pf[0])).slice(1, 4).toString() === 'PNG');
    fs.writeFileSync(path.join(DIR, 'report-preview.png'), (await wc.capturePage()).toPNG());
    await click('#pvprint'); ck('report Print button prints once', (await run(`window.__p`)) === 2 && /تقرير الفترة/.test(await run(`document.getElementById('rcpt').innerText`)));
    await run(`tab='rep';render();1`); await click('[data-a=repday]'); await click('[data-a=reppv]');
    ck('report preview for "today" range works', await run(`document.getElementById('pvpaper').innerText.includes(today())`)); await click('.pvbx .btn2:last-of-type');
    // members tab: reprint via list button if exists
    await run(`tab='sell';render();1`);
    ck('"preview/print last receipt" (settings) opens the preview', await (async () => { await run(`tab='plans';render();1`).catch(() => 0); await run(`tab='${'plans'}';render();1`); const ok = await click('[data-a=testprint]'); await wait(400); return ok && (await run(`!!document.getElementById('pvpaper')`)); })());

    // report as PDF (no printer needed)
    await run(`document.getElementById('qrm').style.display='none';tab='rep';render();1`); await click('[data-a=repmonth]'); await click('[data-a=reppv]'); const hasB = await run(`!!document.getElementById('pvpdf')`); await click('#pvpdf'); await wait(2500); out.push('INFO pdf button present=' + hasB + ' status=' + (await run(`(document.getElementById('pvst')||{}).textContent`)));
    const pdd = path.join(DIR, 'ud'); const docs = app.getPath('documents'); const pdfs = fs.existsSync(path.join(docs, 'X-GYM-Reports')) ? fs.readdirSync(path.join(docs, 'X-GYM-Reports')) : [];
    let pdfOk = false; if (pdfs[0]) { const b = fs.readFileSync(path.join(docs, 'X-GYM-Reports', pdfs[0])); pdfOk = b.slice(0, 5).toString() === '%PDF-' && b.length > 4000; fs.copyFileSync(path.join(docs, 'X-GYM-Reports', pdfs[0]), path.join(DIR, 'report.pdf')); }
    ck('report "save PDF" writes a real PDF file (' + pdfs.join() + ')', pdfOk);
    { const pdfPages = (file) => { const txt = fs.readFileSync(file, 'latin1'); let n = (txt.match(/\/Type\s*\/Page[^s]/g) || []).length; if (n) return n; const z = require('zlib'); const re = /stream\r?\n/g; let m; while ((m = re.exec(txt))) { const e = txt.indexOf('endstream', m.index); if (e < 0) continue; try { const out = z.inflateSync(Buffer.from(txt.slice(m.index + m[0].length, e), 'latin1')).toString('latin1'); n += (out.match(/\/Type\s*\/Page[^s]/g) || []).length; } catch {} } if (!n) { try { n = +(require('child_process').execSync('pdfinfo ' + file).toString().match(/Pages:\s+(\d+)/) || [0, 0])[1]; } catch {} } return n; }; const np = pdfPages(path.join(DIR, 'report.pdf')); ck('PDF is exactly 1 A4 page (no blank pages) pages=' + np, np === 1); }
    ck('after the PDF the preview is back on screen and the page is normal', await run(`!!document.getElementById('pvpaper')&&document.getElementById('rcpt').style.display==='none'`)); await run(`document.getElementById('qrm').style.display='none';1`);
    // expiring list
    await run(`(()=>{const t=today();const s=S.subs[S.subs.length-1];s.end=XC.addDays(t,2);tab='home';render();return 1})()`);
    ck('expiring list shows the member ending in 2 days under 3 days and 7 days', await run(`(()=>{const c=document.getElementById('expcard');return !!c&&/باقي|يوم/.test(c.innerText)&&c.querySelectorAll('[data-a=renewmsg]').length>=0&&c.innerText.includes(S.mem.find(m=>m.id===S.subs[S.subs.length-1].mem).name)})()`));
    await click('[data-a=expd][data-id="3"]'); ck('3-day filter keeps him', await run(`document.getElementById('expcard').innerText.includes(S.mem.find(m=>m.id===S.subs[S.subs.length-1].mem).name)`));
    await run(`S.subs[S.subs.length-1].end=XC.addDays(today(),5);render();1`); ck('3-day filter drops a member ending in 5 days; 7-day keeps him', !(await run(`document.getElementById('expcard').innerText.includes(S.mem.find(m=>m.id===S.subs[S.subs.length-1].mem).name)`))); await click('[data-a=expd][data-id="7"]'); ck('7-day filter shows him', await run(`document.getElementById('expcard').innerText.includes(S.mem.find(m=>m.id===S.subs[S.subs.length-1].mem).name)`));
    await run(`S.mem.find(m=>m.id===S.subs[S.subs.length-1].mem).phone='01012345678';render();1`);
    const rm = await run(`(async()=>{const s=S.subs[S.subs.length-1];const m=S.mem.find(x=>x.id===s.mem);const ms=XC.renewMessage(S,m,s);return window.xg.waOpenText('201012345678',ms.text)})()`);
    ck('renewal button path: WhatsApp link with the message is produced (' + String(rm.url).slice(0, 40) + '...)', rm.ok && /^https:\/\/wa\.me\/201012345678\?text=/.test(rm.url) && decodeURIComponent(rm.url).includes('X GYM'));
    ck('renewal button exists in the list for a member with a valid number', await run(`document.querySelectorAll('#expcard [data-a=renewmsg]').length>=1`));
    ck('bad number / empty text refused by the main process', (await run(`window.xg.waOpenText('abc','x')`)).ok === false && (await run(`window.xg.waOpenText('201012345678','')`)).ok === false);
    // second backup folder
    const d2 = path.join(DIR, 'usb'); process.env.XGYM_TEST_PICKDIR = d2; const i2 = await run(`window.xg.chooseBackupDir2()`);
    ck('second backup folder chosen: copy written to it, no error, shown in info', i2.backupDir2 === d2 && !i2.lastBackup2Err && !!i2.lastBackup2At && fs.existsSync(d2) && fs.readdirSync(d2).some((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)) && fs.existsSync(path.join(d2, 'xgym-latest.json')));
    process.env.XGYM_TEST_PICKDIR = process.env.XGYM_BACKUP_DIR; ck('same folder as the first is refused', !!(await run(`window.xg.chooseBackupDir2()`)).error); delete process.env.XGYM_TEST_PICKDIR;
    ck('second backup button exists in settings', await run(`tab='rep';render();!!document.getElementById('bk2')`));
    const i3 = await run(`window.xg.clearBackupDir2()`); ck('second backup can be switched off', i3.backupDir2 === '' && !i3.lastBackup2Err);
    // self-test screen (manager): runs to the end and writes the plain text result file
    await run(`document.getElementById('qrm').style.display='none';tab='sec';render();1`); await click('#stgo'); for (let i = 0; i < 40 && !fs.existsSync(path.join(docsDir(), 'X-GYM-SelfTest')); i++) await wait(500); await wait(1500);
    const sd = path.join(docsDir(), 'X-GYM-SelfTest'); const sf = fs.existsSync(sd) ? fs.readdirSync(sd) : []; const stxt = sf[0] ? fs.readFileSync(path.join(sd, sf[0]), 'utf8') : '';
    ck('self-test wrote its result file (' + sf.length + ' file)', sf.length === 1 && /RESULT: \d+ PASS, \d+ FAIL/.test(stxt));
    const m = /RESULT: (\d+) PASS, (\d+) FAIL/.exec(stxt); out.push('INFO selftest ' + (m ? m[0] : '?') + ' | ' + stxt.split('\n').filter((l) => /^FAIL/.test(l)).join(' ; '));
    ck('self-test: no FAIL lines except the window-size line (this test forces a window larger than its virtual 1280x1024 screen)', !stxt.split('\n').some((l) => /^FAIL/.test(l) && !/window fits/.test(l)) && !!m);
    ck('self-test file has no member names or phone numbers', !/عضو \d|01\d{9}/.test(stxt));
    ck('no uncaught page errors in the log', !/renderer error|promise:/.test(fs.readFileSync(path.join(DIR, 'ud', 'logs', 'xgym.log'), 'utf8')));
    fs.writeFileSync(path.join(DIR, 'receipt-preview.png'), (await wc.capturePage()).toPNG());
  } catch (e) { out.push('FAIL script error: ' + e.message); W(); }
  out.push('DONE'); W(); app.exit(0);
}, 1500));

