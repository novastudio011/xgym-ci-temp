// f190 shift Excel: close a shift -> dated folder with a named subfolder appears in the backup dir;
// the cashier sees folder names only and is blocked from opening; the manager opens the snapshot and
// sees the real numbers. Run: XGYM_TEST_DIR=/tmp/xa electron --no-sandbox test/f169-archive-electron.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR;
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud'));
process.env.XGYM_TEST_NOOPEN = '1'; app.setPath('pictures', path.join(DIR, 'pics'));
require('../main.js');
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'f190-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (n, sel) => { try { await BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(`(()=>{const m=document.getElementById('qrm');if(m)m.style.display='none';const e=${sel?`document.querySelector(${JSON.stringify(sel)})`:'null'};if(e)e.scrollIntoView({block:'center'});return 1})()`, true); await new Promise((r) => setTimeout(r, 400)); } catch {} const wc = BrowserWindow.getAllWindows()[0].webContents; const img = await wc.capturePage(); const f = path.join(DIR, n + '.png'); fs.writeFileSync(f, img.toPNG()); return f; };
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800); w.show(); w.focus(); wc.focus(); wc.on('console-message', (_e, l, m) => out.push('CONSOLE ' + m.slice(0, 200))); const run = (c) => wc.executeJavaScript(c, true).catch((e) => { out.push('ERR in: ' + c.slice(0, 90)); W(); throw e; });
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (wc.getURL().split('/').pop() === p) { await wait(700); if (p === 'index.html') await run(`window.print=()=>{};window.confirm=()=>true;1`); return true; } await wait(100); } return false; };
  try {
    ck('login screen', await waitPage('login.html'));
    // version visible in the app header on every screen, matching the build version

    await run(`document.getElementById('acct').value='admin';document.getElementById('pw').value='9630';document.getElementById('go').click();1`); await wait(1700);
    await run(`n1.value='Mg#Arch2026x';n2.value='Mg#Arch2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('manager in the app', await waitPage('index.html'));

    // member + shift + one cash sale
    await run(`tab='members';render();mn.value='عضو أرشيف تجريبي';mp.value='01055554444';act('addmem');1`); await wait(600);
    await run(`tab='cash';render();cn.value='كريم';cty.value='evening';co.value='100';act('openshift');1`); await wait(700);
    await run(`tab='sell';render();sm.value=String(S.mem[0].id);sa.value='400';act('sell');1`); await wait(900);
    ck('sale recorded', await run(`S.pays.length===1&&S.pays[0].amt===400`));
    // close the shift as the manager (expected 500, actual 450 -> forced note)
    await run(`tab='cash';render();ca.value='450';cnote.value='فرق تجريبي للأرشيف';act('closeshift');1`); await wait(1200);
    ck('shift closed with the diff', await run(`(()=>{const s=S.shifts[S.shifts.length-1];return s.closed===true&&s.diff===-50})()`));
    // the app files the shift Excel under the Cairo day (TZ Africa/Cairo), not the PC's local day, so the
    // test asks for the Cairo day too (they differ on a UTC machine between 22:00 and 24:00 UTC).
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const droot = path.join(DIR, 'bk', 'shifts', day); let xl = [];
    try { xl = fs.readdirSync(droot).filter((f) => /\.xlsx$/.test(f)); } catch {}
    ck('one gym xlsx in the day folder named gym-shift-<id>-evening-<date>', xl.length === 1 && /^gym-shift-\d+-evening-\d{4}-\d{2}-\d{2}\.xlsx$/.test(xl[0]));
    const { unzip } = require('../frxlsx.js'); let z = null; try { z = unzip(fs.readFileSync(path.join(droot, xl[0]))); } catch {}
    ck('file opens as a real xlsx with summary sheet holding cashier and diff', !!z && z.has('xl/worksheets/sheet1.xml') && z.get('xl/worksheets/sheet1.xml').toString('utf8').includes('كريم') && z.get('xl/worksheets/sheet1.xml').toString('utf8').includes('-50'));
    ck('payments sheet has the member', !!z && z.get('xl/worksheets/sheet2.xml').toString('utf8').includes('عضو أرشيف تجريبي'));
    // manager folder button: IPC returns the shifts root; button visible
    await run(`msg=null;archList=null;act('tab','cash');1`); await wait(1200);
    ck('manager sees the open-folder button', await run(`document.body.innerText.includes('فتح فولدر الورديات')`));
    const fo = await run(`window.xg.openShiftsFolder()`);
    ck('manager folder IPC returns the shifts root', fo && fo.ok === true && path.resolve(fo.path) === path.resolve(path.join(DIR, 'bk', 'shifts')));
    out.push('shot ' + (await shot('f190-archive-card-manager', '[onclick*=openShiftsFolder]')));
    // screenshots of the new screens (manager)
    await run(`msg=null;act('tab','sell');1`); await wait(600);
    await run(`sd.value='20';sdw.value='خصم';xgPrev();1`); await wait(300);
    out.push('shot ' + (await shot('f190-sell-preview', '#sprev')));
    await run(`msg=null;act('tab','rep');1`); await wait(900);
    out.push('shot ' + (await shot('f190-reports-4cards', 'details.card')));
    await run(`document.querySelector('details.card').open=true;1`); await wait(400);
    out.push('shot ' + (await shot('f190-reports-details-open', 'details.card .grid')));
    await run(`tab='cash';render();ca.value='0';act('closeshift');1`).catch(()=>0); await wait(300);
    await run(`act('tab','sell');1`); await wait(300);
    ck('real tab click clears the old message (no stale strip on the sell screen)', await run(`!document.querySelector('#app .msg')`));
    // home drill-downs
    await run(`tab='home';homeList=null;render();1`); await wait(500);
    ck('home cards have click targets (all hl cards carry data-a)', await run(`(()=>{const c=[...document.querySelectorAll('.card.kpi')];return c.length>=6&&c.every(x=>x.dataset.a)})()`));
    out.push('shot ' + (await shot('f190-home', '.card.kpi')));
    await run(`act('homelist','att');1`); await wait(400);
    ck('attendance list shows the "did not attend" tab', await run(`document.body.innerText.includes('لم يحضروا')`));
    await run(`act('homeflt','miss');1`); await wait(400);
    ck('did-not-attend lists the active member with no check-in', await run(`document.body.innerText.includes('عضو أرشيف تجريبي')&&document.body.innerText.includes('لم يحضر')`));
    out.push('shot ' + (await shot('f190-att-miss', 'table')));
    await run(`act('homemem',String(S.mem[0].id));1`); await wait(400);
    ck('member details open from a row (3 cards, sell + edit buttons)', await run(`(()=>{const b=document.body.innerText;return b.includes('آخر حضور')&&b.includes('المتبقي عليه')&&b.includes('عدد الاشتراكات')&&!!document.querySelector('[data-a=homerenew]')&&!!document.querySelector('[data-a=editmem]')})()`));
    out.push('shot ' + (await shot('f190-member-detail', '.grid')));
    await run(`act('homeback');1`); await wait(300);
    ck('back from member returns to the attendance list', await run(`document.body.innerText.includes('وقت الدخول')`));
    await run(`act('homeback');act('homelist','active');1`); await wait(400);
    ck('active list has search + open member', await run(`!!document.getElementById('actq')&&!!document.querySelector('[data-a=homemem]')`));
    out.push('shot ' + (await shot('f190-active', 'table')));
    await run(`act('homeback');act('homelist','soon');1`); await wait(400);
    ck('expiring list renders with days left and renew button', await run(`document.body.innerText.includes('تنتهي خلال')`));
    await run(`act('homeback');act('homelist','newsubs');1`); await wait(300);
    ck('new-subs rows open the member card', await run(`!!document.querySelector('[data-a=homemem]')`));
    await run(`act('homeback');act('homelist','pays');1`); await wait(300);
    ck('payments rows open the member card', await run(`!!document.querySelector('[data-a=homemem]')`));
    await run(`act('homeback');tab='members';render();1`); await wait(300);
    ck('members list rows have the member card button', await run(`!!document.querySelector('[data-a=homemem]')`));
    await run(`act('homemem',String(S.mem[0].id));1`); await wait(300);
    ck('member card opens from the members screen', await run(`tab==='home'&&document.body.innerText.includes('عدد الاشتراكات')`));
    await run(`act('homeback');1`); await wait(200);
    await run(`act('homeback');act('homeshift');1`); await wait(300);
    ck('open-shift card goes to the cash screen', await run(`tab==='cash'`));
    await run(`tab='home';homeList=null;render();act('homedues');1`); await wait(300);
    ck('remaining card goes to reports', await run(`tab==='rep'`));
    // cashier: no button, IPC rejected
    await run(`window.xg.switchToCashier();1`); await wait(1500);
    ck('cashier view active', await run(`IS_MGR===false`));
    await run(`archList=null;tab='cash';render();1`); await wait(1200);
    ck('cashier view has no open-folder button', await run(`!document.body.innerText.includes('فتح فولدر الورديات')`));
    const rj = await run(`(async()=>{try{const r=await window.xg.openShiftsFolder();return 'ALLOWED'}catch(e){return 'BLOCKED'}})()`);
    ck('cashier IPC call to open the folder is rejected', rj === 'BLOCKED');
    out.push('BACKUPDIR_DEFAULT_NOTE see main.js DEFAULT_BK = Documents\\X GYM Backups');
  } catch (e) { ck('run completed without exceptions: ' + e.message, false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}, 1200));
