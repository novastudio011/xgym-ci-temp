// f169 shift archive: close a shift -> dated folder with a named subfolder appears in the backup dir;
// the cashier sees folder names only and is blocked from opening; the manager opens the snapshot and
// sees the real numbers. Run: XGYM_TEST_DIR=/tmp/xa electron --no-sandbox test/f169-archive-electron.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR;
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud'));
process.env.XGYM_TEST_NOOPEN = '1'; app.setPath('pictures', path.join(DIR, 'pics'));
require('../main.js');
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'f169-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800); w.show(); w.focus(); wc.focus(); const run = (c) => wc.executeJavaScript(c, true);
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (wc.getURL().split('/').pop() === p) { await wait(700); if (p === 'index.html') await run(`window.print=()=>{};window.confirm=()=>true;1`); return true; } await wait(100); } return false; };
  try {
    ck('login screen', await waitPage('login.html'));
    // version visible in the app header on every screen, matching the build version

    await run(`document.getElementById('acct').value='admin';document.getElementById('pw').value='9630';document.getElementById('go').click();1`); await wait(1700);
    await run(`n1.value='Mg#Arch2026x';n2.value='Mg#Arch2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('manager in the app', await waitPage('index.html'));
    ck('app header shows the version from the build (إصدار X.Y.Z)', await run(`(()=>{const t=document.querySelector('header').innerText;return /إصدار \\d+\\.\\d+\\.\\d+/.test(t)&&t.includes(XI.version)})()`));
    await run(`tab='sec';render();1`); await wait(600);
    ck('About card in the security tab shows the same version', await run(`(()=>{const b=document.body.innerText;return b.includes('عن البرنامج')&&b.includes('الإصدار '+(XI.version||''))})()`));

    ck('license card (manager, read-only): owner, gym, perpetual, 6 months support, delivery date and license number shown', await run(`(()=>{const c=document.getElementById('lic');if(!c)return false;const t=c.innerText;return t.includes('هاني علي السلموني')&&t.includes('X GYM جاردينيا')&&t.includes('ترخيص دائم')&&t.includes('٦ شهور من تاريخ التسليم')&&t.includes('05/12/2026')&&t.includes('XGYM-2026-0001')&&!/ينتهي في|تنتهي في/.test(t)})()`));
    ck('license card: support end date 05/06/2027 shown with the 6 months, no English Perpetual, no device-count text, no machine-code or print buttons', await run(`(()=>{const c=document.getElementById('lic');if(!c)return false;const t=c.innerText;return t.includes('حتى 05/06/2027')&&!/Perpetual/i.test(t)&&!/جهاز واحد/.test(t)&&!c.querySelector('button')&&licSupportEnd()==='05/06/2027'})()`));
    // member + shift + one cash sale
    await run(`tab='members';render();mn.value='عضو أرشيف تجريبي';mp.value='01055554444';act('addmem');1`); await wait(600);
    await run(`tab='cash';render();cn.value='كريم';cty.value='evening';co.value='100';act('openshift');1`); await wait(700);
    await run(`tab='sell';render();sm.value=String(S.mem[0].id);sa.value='400';act('sell');1`); await wait(900);
    ck('sale recorded', await run(`S.pays.length===1&&S.pays[0].amt===400`));
    // close the shift as the manager (expected 500, actual 450 -> forced note)
    await run(`tab='cash';render();ca.value='450';cnote.value='فرق تجريبي للأرشيف';act('closeshift');1`); await wait(1200);
    ck('shift closed with the diff', await run(`(()=>{const s=S.shifts[S.shifts.length-1];return s.closed===true&&s.diff===-50})()`));
    // the archive folder exists on disk: bk/shifts/<today>/<named subfolder>/shift.db + info.json
    // the app files shift folders under the Cairo day (TZ Africa/Cairo), so the test asks for the Cairo day too.
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const droot = path.join(DIR, 'bk', 'shifts', day); let sub = '';
    try { sub = fs.readdirSync(droot).filter((n) => { try { return fs.statSync(path.join(droot, n)).isDirectory(); } catch { return false; } })[0] || ''; } catch {}
    ck('dated archive folder with a named shift subfolder exists', !!sub);
    const sdir = path.join(droot, sub);
    ck('snapshot db + info.json inside the subfolder', !!sub && fs.existsSync(path.join(sdir, 'shift.db')) && fs.existsSync(path.join(sdir, 'info.json')));
    let info = {}; try { info = JSON.parse(fs.readFileSync(path.join(sdir, 'info.json'), 'utf8')); } catch {}
    ck('info.json holds cashier, actual 450 and diff -50', info.cashier === 'كريم' && info.actual === 450 && info.diff === -50);
    ck('subfolder name carries the shift type and cashier', /وردية/.test(sub) && /كريم/.test(sub));
    // the archive card renders in the manager cash view with one entry
    await run(`archList=null;tab='cash';render();1`); await wait(1200);
    ck('manager sees the archive card with the closed shift row', await run(`(()=>{const b=document.body.innerText;return b.includes('أرشيف الورديات')&&b.includes('كريم')})()`));
    // hand the screen to the cashier: names only, opening blocked
    await run(`window.xg.switchToCashier();1`); await wait(1500);
    ck('cashier view active', await run(`IS_MGR===false`));
    ck('cashier: license card is NOT visible (no #lic, no owner name, no license number)', await run(`(()=>{const lic=!!document.getElementById('lic');const t=document.body.innerText;return !lic&&!t.includes('هاني علي السلموني')&&!t.includes('XGYM-2026-0001')})()`) );
    await run(`archList=null;tab='cash';render();1`); await wait(1200);
    const cl = await run(`(async()=>{const l=await window.xg.shiftArchiveList();return {n:l.length,info:l[0]&&l[0].info!==undefined}})()`);
    ck('cashier lists folder names but gets no numbers (info stripped)', cl.n >= 1 && cl.info === false);
    const blocked = await run(`(async()=>{try{await window.xg.shiftArchiveOpen('${day}','${sub.replace(/'/g, '')}');return 'OPENED'}catch(e){return 'BLOCKED'}})()`);
    ck('cashier open attempt is blocked by the manager gate', blocked === 'BLOCKED');
    ck('cashier archive card shows the manager-login gate, no amounts', await run(`(()=>{const b=document.body.innerText;return b.includes('دخول المدير')&&!b.includes('450')})()`));
    // back to the manager through the in-app gate, then open the archived shift
    await run(`window.xg.switchToManager('Mg#Arch2026x');1`); await wait(1700);
    ck('manager back in the app', await waitPage('index.html'));
    const op = await run(`(async()=>{const l=await window.xg.shiftArchiveList();const e=l[0];const r=await window.xg.shiftArchiveOpen(e.day,e.name);if(!r.ok)return {ok:0,err:r.error};const AS=JSON.parse(r.state);const sh=AS.shifts.filter(x=>x.closed).slice(-1)[0];return {ok:1,actual:sh.actual,diff:sh.diff,cashier:sh.cashier,pays:AS.pays.length}})()`);
    ck('manager opens the archived snapshot: actual 450, diff -50, 1 payment', op.ok === 1 && op.actual === 450 && op.diff === -50 && op.cashier === 'كريم' && op.pays === 1);
    await run(`tab='cash';render();1`); await wait(1200);
    await run(`archOpenIx(0);1`); await wait(900);
    ck('in-app archive view renders the read-only shift report', await run(`(()=>{const b=document.body.innerText;return b.includes('للعرض فقط')&&b.includes('فرق تجريبي للأرشيف')})()`));
    // reports screen: the new yesterday preset sets from=to=yesterday
    await run(`tab='rep';render();1`); await wait(700);
    const y = await run(`(()=>{act('repyest');const ok=repFrom===repTo&&repFrom===XC.addDays(today(),-1);return ok})()`);
    ck('yesterday preset sets from=to=yesterday', y === true);
    ck('yesterday preset button exists next to today/this month/last month', await run(`(()=>{tab='rep';render();return !!document.querySelector('[data-a=repyest]')&&!!document.querySelector('[data-a=repday]')&&!!document.querySelector('[data-a=repmonth]')&&!!document.querySelector('[data-a=repprev]')})()`));
  } catch (e) { ck('run completed without exceptions: ' + e.message, false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}, 1200));
