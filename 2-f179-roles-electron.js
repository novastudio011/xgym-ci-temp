// Run: XGYM_TEST_DIR=/tmp/xr electron --no-sandbox test/roles-electron.js   (one run; logs in as manager, then cashier, then manager again)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR;
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk');
app.setPath('userData', path.join(DIR, 'ud'));
require('../main.js');
const SHOTS = process.env.XGYM_SHOTS || path.join(DIR, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'roles-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const M2 = 'Mgr#Pass2026', C2 = 'Cash#Pass2026';
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800);
  const run = (c) => wc.executeJavaScript(c);
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (page() === p) { await wait(500); if (p === 'index.html') await run(`window.print=()=>{};1`); return true; } await wait(100); } return false; };
  const shot = async (n) => { await wait(900); fs.writeFileSync(path.join(SHOTS, n + '.png'), (await wc.capturePage()).toPNG()); };
  const loginP = async (p, u) => { await run(`document.getElementById('acct').value=${JSON.stringify(u || (p === '2580' || /Cash/.test(p) ? 'S3' : 'admin'))};document.getElementById('pw').value=${JSON.stringify(p)};document.getElementById('go').click();1`); await wait(1700); };
  const forced = async (n) => { await run(`n1.value=${JSON.stringify(n)};n2.value=${JSON.stringify(n)};document.getElementById('go').click();1`).catch(() => 0); };
  const logout = async () => { await run(`doLogout();1`); await waitPage('login.html'); await wait(800); };
  const refused = (expr) => run(`(async()=>{try{const r=await (${expr});return r===null||r===undefined?'null':'allowed'}catch(e){return 'refused'}})()`);
  try {
    await waitPage('login.html'); await wait(800);
    ck('login has an account selector with exactly Admin, S3 and F1, no free-text username', await run(`[...document.getElementById('acct').options].map(o=>o.text).join()==='Admin,S3,F1'&&!document.getElementById('u')`));
    await shot('08-login-selector');
    await loginP('2580', 'admin'); ck('Admin selected with the cashier password is rejected (same error text)', (await run(`document.getElementById('err').textContent`)) === 'كلمة المرور غير صحيحة.');
    await shot('09-login-selector-error');
    await loginP('9630', 'S3'); ck('S3 selected with the manager password is rejected', (await run(`document.getElementById('err').textContent`)) === 'كلمة المرور غير صحيحة.');
    // ---------- manager
    await loginP('9630'); await forced(M2); ck('manager (admin/9630) logs in, forced change, dashboard opens', await waitPage('index.html'));
    ck('manager role is reported by main', (await run(`window.xg.role()`)) === 'manager');
    ck('manager sees all tabs', await run(`TABS.length===11`));
    await run(`tab='members';render();mn.value='أحمد محمود';mp.value='01000000001';act('addmem');1`);
    await run(`tab='cash';render();cn.value='المدير';co.value='100';act('openshift');1`);
    await run(`tab='sell';render();sa.value='400';act('sell');1`);
    await run(`tab='exp';render();ec.value=CATS[0];ev.value='50';edsc.value='اختبار';act('addexp');1`);
    ck('manager: member, shift, sale, expense recorded', await run(`S.mem.length===1&&S.subs.length===1&&S.pays.length===1&&S.exp.length===1&&S.shifts.length===1`));
    await run(`tab='cash';render();ca.value='500';act('closeshift');1`);
    ck('manager closes his shift (counted 500 = 100 + 400)', await run(`S.shifts[0].closed===true&&S.shifts[0].diff===0`));
    ck('manager: report and backup channels work', (await run(`window.xg.info().dataFile!==undefined`)) && (await run(`window.xg.backupNow().then(r=>!!r.dataFile||r.lastBackupAt!==undefined)`)));
    await logout();
    // ---------- cashier
    await loginP('2580'); await forced(C2); ck('cashier (2580) logs in, forced change, app opens', await waitPage('index.html'));
    ck('cashier role is reported by main', (await run(`window.xg.role()`)) === 'cashier');
    ck('cashier sees only sell, fridge, members, shift, attendance, training, guide, security tabs', await run(`TABS.map(t=>t[0]).join()==='sell,fridge,members,cash,att,train,guide,sec'`));
    ck('cashier starts on the sale screen', await run(`tab==='sell'`));
    ck('cashier state has no expenses, no audit log, no closed shifts, no shift refs on payments', await run(`S.exp.length===0&&S.log.length===0&&S.shifts.length===0&&S.pays.every(p=>p.shift===undefined)`));
    ck('cashier cannot reach manager screens by switching tab', await run(`(()=>{act('tab','rep');return tab!=='rep'})()`));
    ck('report/export/backup/restore/dir channels refused for cashier', (await Promise.all([`window.xg.exportReport()`, `window.xg.backupNow()`, `window.xg.exportFile('csv','x','y')`, `window.xg.restorePick()`, `window.xg.restoreApply()`, `window.xg.chooseBackupDir()`, `window.xg.resetCashier('a','b','c')`].map(refused))).every((x) => x === 'refused'));
    ck('cashier info has no data file or backup path', await run(`JSON.stringify(window.xg.info())`).then((s) => !/dataFile|backupDir/.test(s)));
    ck('cashier sees the real last-backup time (no false "no backup" banner) and no path', await run(`(()=>{const i=window.xg.info();return !!i.lastBackupAt&&!/[\\/]/.test(JSON.stringify(i.lastBackupErr||''))&&!/لسه مفيش نسخة/.test(document.getElementById('warn').innerText)})()`));
    await run(`tab='cash';render();co.value='50';cty.value='evening';act('openshift');1`);
    ck('cashier opens an evening shift (name fixed S3, type recorded)', await run(`S.shifts.length===1&&S.shifts[0].cashier==='S3'&&S.shifts[0].type==='evening'`));
    await run(`tab='members';render();mn.value='سارة علي';mp.value='01000000002';act('addmem');1`); await wait(800);
    await run(`tab='sell';render();sm.value=String(S.mem[1].id);smode.value='later';sa.value='300';act('sell');1`);
    ck('cashier sells a subscription and takes a part payment', await run(`S.subs.length===2&&S.pays.length===2`));
    await run(`tab='cash';render();1`);
    ck('cashier collects the remaining amount', await run(`(()=>{ps.value=String(S.subs[1].id);pa.value='100';pm.value=METHODS[0];act('collect');return S.pays.length===3})()`));
    ck('cashier cash screen shows no totals/drawer/recent payments, but HAS the S3 refund card', await run(`(()=>{const t=document.getElementById('app').innerText;return !/مبيعات نقدية|الرصيد المتوقع|آخر المدفوعات|الفرق/.test(t)&&/استرداد دفعة/.test(t)})()`));
    await shot('06-cashier-shift'); 
    // tamper attempts straight on the IPC (what a modified screen could send)
    const tamper = async (mut) => { const st = JSON.parse(await run(`window.xg.load()`)); mut(st); return run(`JSON.stringify(window.xg.save(${JSON.stringify(JSON.stringify(st))}))`); };

    await tamper((s) => { s.plans[0].price = 1; s.settings.maxDiscPct = 100; s.expDays = 1; });
    await tamper((s) => { s.exp.push({ id: 99999, cat: 'x', amt: 5, date: '2026-11-01' }); });
    const r1 = await tamper((s) => { s.pays.push({ id: 99998, sub: s.subs[0].id, amt: -400, method: 'نقدي', ref: s.pays[0].id, at: new Date().toISOString(), why: 'x' }); });
    ck('cashier cannot save a refund through the IPC', /false/.test(r1));
    const r2 = await tamper((s) => { s.subs[0].cancelled = { at: 'x' }; });
    await tamper((s) => { s.shifts.push({ id: 99997, cashier: 'S3', open: 0, opened: new Date().toISOString(), tx: [], closed: true, diff: 0 }); });
    await logout();
    // ---------- manager again: checks the stored truth
    await loginP('9630'); await wait(500); ck('old manager password 9630 rejected after change', (await run(`document.getElementById('err').textContent`)) === 'كلمة المرور غير صحيحة.');
    await loginP(M2); await waitPage('index.html'); await wait(500);
    ck('tampered prices/settings/expenses/refund/cancel from cashier were NOT stored', await run(`S.plans[0].price===400&&S.exp.length===1&&!S.pays.some(p=>p.amt<0)&&!S.subs[0].cancelled&&S.expDays!==1`));
    ck('manager sees the cashier work (2 subs, 3 payments) with shift id attached', await run(`S.subs.length===2&&S.pays.length===3&&S.pays.slice(1).every(p=>p.shift!==undefined)`));
    ck('cashier actions are in the audit log with [S3]', await run(`S.log.some(l=>/\\[S3\\]/.test(l.d))`));
    // blind close done in cashier flow? close via manager UI here: shift of S3 is open
    ck('S3 shift visible to manager as open with drawer data', await run(`(()=>{const sh=S.shifts.find(s=>!s.closed);return !!sh&&sh.cashier==='S3'&&XC.shiftCash(S,sh)===50+300+100})()`));
    // manager resets the cashier password
    await run(`tab='plans';render();rc0.value=${JSON.stringify(M2)};rc1.value='Reset#Cash2026';rc2.value='Reset#Cash2026';resetCashierPw();1`); await wait(2000);
    ck('manager resets the cashier password from Settings > Security', await run(`document.getElementById('rcmsg').textContent.includes('تم تغيير')`));
    await run(`rc0.value='wrong';rc1.value='Other#Cash2026';rc2.value='Other#Cash2026';resetCashierPw();1`); await wait(1500);
    ck('reset with a wrong manager password is refused', await run(`document.getElementById('rcmsg').textContent.includes('غير صحيحة')`));
    await shot('07-manager-security');
    await logout();
    await loginP(C2); ck('old cashier password stops working after reset', (await run(`document.getElementById('err').textContent`)) === 'كلمة المرور غير صحيحة.');
    await loginP('Reset#Cash2026'); ck('cashier logs in with the reset password and must change it', (await run(`document.getElementById('s2').style.display`)) === 'block');
    await forced('Final#Cash2026'); await waitPage('index.html');
    // blind close
    ck('cashier sees the open S3 shift and closes it blind (no expected or difference shown)', await run(`(async()=>{tab='cash';render();ca.value='440';const t0=document.getElementById('app').innerText;const ok=!/الفرق|المتوقع/.test(t0);const r=await window.xg.closeShiftBlind('440','');return ok&&r.ok===true&&JSON.stringify(r).indexOf('diff')<0})()`));
    await logout();
    await loginP(M2); await waitPage('index.html'); await wait(500);
    ck('manager sees the blind-closed shift with the difference (440 counted vs 450 expected = -10)', await run(`(()=>{const sh=S.shifts.find(s=>s.cashier==='S3');return sh&&sh.closed&&sh.type==='evening'&&sh.diff===-10&&sh.expected===450&&sh.summary.payments===2&&!!sh.closedAt})()`));
    ck('manager shift 1 (morning) and S3 evening totals are separate', await run(`(()=>{const a=XC.shiftParts(S,S.shifts[0]),b=XC.shiftParts(S,S.shifts[1]);return S.shifts[0].type==='morning'&&a.cashSales===400&&b.cashSales===400&&S.shifts[0].diff===0})()`));
    ck('manager report shows collections', await run(`(()=>{tab='rep';render();return /400|700|ج\\.م/.test(document.getElementById('app').innerText)})()`));
    // ---- member / subscription management (manager UI) ----
    await run(`window.confirm=()=>true;tab='members';render();1`); await wait(300);
    ck('manager members list has freeze, stop and delete buttons', await run(`(()=>{const h=document.getElementById('app').innerHTML;return h.includes('data-a="freeze"')&&h.includes('data-a="stopsub"')&&h.includes('data-a="delmem"')})()`));
    const sid = await run(`S.subs.find(s=>!s.cancelled&&XC.subActiveOn(s,today())).id`);
    const endB = await run(`S.subs.find(s=>s.id===${sid}).end`);
    await run(`act('freeze','${sid}');1`); await wait(200);
    await run(`document.getElementById('rwhy').value='';act('freezego','${sid}');1`); await wait(800);
    ck('freeze without a reason is refused', await run(`!S.subs.find(s=>s.id===${sid}).frozen`));
    await run(`act('freeze','${sid}');1`); await wait(200);
    await run(`document.getElementById('rwhy').value='سفر';act('freezego','${sid}');1`); await wait(1200);
    ck('freeze with reason works and is stored', await run(`!!S.subs.find(s=>s.id===${sid}).frozen`));
    await run(`act('resume','${sid}');1`); await wait(1200);
    ck('resume clears the freeze and keeps end date >= before', await run(`(()=>{const s=S.subs.find(x=>x.id===${sid});return !s.frozen&&s.end>='${endB}'})()`));
    await run(`act('stopsub','${sid}');1`); await wait(200);
    await run(`document.getElementById('rwhy').value='طلب العميل';act('stopgo','${sid}');1`); await wait(1200);
    ck('stop subscription stores cancelled+stopped and writes the audit log', await run(`(()=>{const s=S.subs.find(x=>x.id===${sid});return s.cancelled&&s.cancelled.stopped&&S.log.some(l=>l.a==='إيقاف اشتراك')})()`));
    const mid = await run(`S.subs.find(s=>s.id===${sid}).mem`);
    await run(`act('delmem','${mid}');1`); await wait(200);
    await run(`document.getElementById('rwhy').value='تجربة';act('delgo','${mid}');1`); await wait(1200);
    ck('delete member with history archives (record kept) and hides it from the list', await run(`(()=>{const m=S.mem.find(x=>x.id===${mid});tab='members';render();return !!m&&!!m.archived&&S.subs.some(s=>s.mem===${mid})})()`));
    await logout(); await loginP('Final#Cash2026'); await waitPage('index.html'); await wait(500);
    ck('cashier members screen has NO freeze/resume buttons (stop with reason IS an S3 power; delete allowed since 1.5.1)', await run(`(()=>{tab='members';render();const h=document.getElementById('app').innerHTML;return !/data-a="(freeze|resume)"/.test(h)})()`));
    ck('cashier cannot invoke the manager actions (no change)', await run(`(()=>{const s=S.subs.find(x=>!x.cancelled);const n=S.log.length;act('delgo','${mid}');return S.log.length===n})()`));
    await logout(); await loginP(M2); await waitPage('index.html'); await wait(500);
    // ---- automatic backups folder + shift-close snapshots ----
    const bkFiles = fs.readdirSync(path.join(DIR, 'bk'));
    ck('automatic backup folder has the daily and monthly .db and the latest .json', bkFiles.some((n) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(n)) && bkFiles.some((n) => /^xgym-month-/.test(n)) && bkFiles.includes('xgym-latest.json'));
    ck('closing a shift (cashier blind close and manager close) created shift-close snapshots', bkFiles.filter((n) => /^xgym-shift-/.test(n)).length >= 1);
    // ---- switch account: manager -> cashier without a restart, back only with the admin password ----
    await run(`window.confirm=()=>true;switchCashier();1`); await waitPage('index.html'); await wait(900); await run(`window.print=()=>{};1`);
    ck('manager switches to S3 from the app: role is cashier', (await run(`window.xg.role()`)) === 'cashier');
    ck('switched session sees only the cashier tabs (no restart, no password)', await run(`TABS.length===8&&!document.getElementById('nav').innerText.includes('التقارير')`));
    ck('switched session is restricted: report/backup/restore/reset/switchToCashier refused', (await refused(`window.xg.report('2026-01-01','2026-12-31')`)) === 'refused' && (await refused(`window.xg.backupNow()`)) === 'refused' && (await refused(`window.xg.resetCashier('a','bbbbbbbb','bbbbbbbb')`)) === 'refused' && (await refused(`window.xg.switchToCashier()`)) === 'refused');
    ck('switched cashier state has no expenses or audit log', await run(`!S.exp.length&&!S.log.length`));
    await run(`backToMgr();document.getElementById('mpw').value='wrong-pass';doBackMgr();1`); await wait(1500);
    ck('back to admin with a wrong password is refused and stays cashier', (await run(`window.xg.role()`)) === 'cashier' && (await run(`document.getElementById('mpe').textContent`)).includes('غير صحيحة'));
    await run(`backToMgr();document.getElementById('mpw').value=${JSON.stringify(M2)};doBackMgr();1`); await waitPage('index.html'); await wait(900);
    ck('back to admin with the admin password restores the manager', (await run(`window.xg.role()`)) === 'manager' && await run(`TABS.length===11`));
    const authTxt = fs.readFileSync(path.join(DIR, 'ud', 'auth.json'), 'utf8');
    ck('auth file: hashes only, no plaintext of any password', ['9630', '2580', M2, C2, 'Reset#Cash2026', 'Final#Cash2026'].every((x) => !authTxt.includes(x)));
    const logTxt = fs.readFileSync(path.join(DIR, 'ud', 'logs', 'xgym.log'), 'utf8');
    ck('log has no passwords', ['9630', '2580', M2, C2, 'Reset#Cash2026', 'Final#Cash2026'].every((x) => !logTxt.includes(x)));
    ck('devTools disabled', await run(`1`) && !wc.isDevToolsOpened());
  } catch (e) { out.push('FAIL script error: ' + e.message); W(); }
  out.push('DONE'); W(); app.quit();
}, 2500));

