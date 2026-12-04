// 1.8.0 remaining balance: pay-in-full / pay-later choice on the real sale screen, owing list and waive (manager only). Real Electron UI.
// XGYM_ROLE=manager | cashier. Real: the real screens, clicks, save path. Simplified: seeded member and plan, test activation seed.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); app.setPath('documents', path.join(DIR, 'docs'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = () => ({ now: new Date(), rand });
const out = []; const R = path.join(DIR, 'f175-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => {
  const S = X.newState(); X.addMember(S, { name: 'أحمد محمود', phone: '01000000001' }, c()); X.addMember(S, { name: 'منى علي', phone: '01000000002' }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c()); S.plans.push({ id: 9, name: 'شهري 700', price: 700, days: 30 });
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S));
  require('../main.js'); setTimeout(main, 1500);
});
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show();
  const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const load = () => run(`JSON.parse(window.xg.load())`);
  const sellNow = async (mem, mode, paid, disc, why, start) => { await run(`tab='sell';render();1`); await wait(500);
    await run(`(()=>{const q=(i,x)=>{const e=document.getElementById(i);e.value=x;e.dispatchEvent(new Event('change'))};q('sm','${mem}');q('sp','9');q('smode','${mode}');if('${paid}')q('sa','${paid}');q('sd','${disc || 0}');${start ? `q('ss','${start}');` : ''}q('sdw','${why || ''}');return 1})()`); await wait(300);
    const vis = await run(`document.getElementById('saw').style.display`); await run(`document.querySelector('[data-a=sell]').click();1`); await wait(900); return vis; };
  try {
    const acct = ROLE === 'manager' ? ['admin', '9630'] : ['S3', '2580'];
    await waitPage('login.html'); await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    await run(`window.confirm=()=>true;window.alert=()=>{};window.print=()=>{};1`);
    const m1 = (await load()).mem[0].id, m2 = (await load()).mem[1].id;
    await run(`tab='sell';render();1`); await wait(500);
    ck('sale screen offers full / later choice, full is the default', await run(`(()=>{const s=document.getElementById('smode');return !!s&&s.value==='full'&&s.options.length===2})()`));
    ck('under "full" the paid box is hidden (nothing to leave unpaid)', (await run(`document.getElementById('saw').style.display`)) === 'none');
    await sellNow(m1, 'full', '', 0, '');
    let D = await load(); const s1 = D.subs[0];
    ck('full sale: one subscription, payment equals the full 700, payMode saved', D.subs.length === 1 && s1.payMode === 'full' && D.pays.length === 1 && D.pays[0].amt === 700);
    ck('full sale leaves no remaining balance', (await run(`XC.owed(S,S.subs[0])`)) === 0);
    const vis = await sellNow(m2, 'later', '300', 0, '');
    ck('"later" shows the paid box', vis === '');
    D = await load(); ck('later sale: 300 paid, 400 remaining', D.subs.length === 2 && (await run(`XC.owed(S,S.subs[1])`)) === 400);
    await sellNow(m1, 'full', '', 100, 'اتفاق على سعر أقل', await run(`XC.addDays(XC.today(),90)`)); D = await load();
    ck('full + discount: pays the discounted 600, no remaining', D.subs.length === 3 && D.subs[2].final === 600 && (await run(`XC.owed(S,S.subs[2])`)) === 0);
    if (ROLE === 'manager') {
      await run(`tab='rep';render();1`); await wait(900);
      ck('owing list shows exactly the one owing member with 400', (await run(`document.querySelectorAll('#owelist table tr').length`)) === 2 && /400/.test(await run(`document.getElementById('owelist').innerText`)));
      await run(`document.getElementById('ww').value='اتفاق مع المدير';1`);
      await run(`document.querySelector('[data-a=waive]').click();1`); await wait(900);
      D = await load(); ck('waive recorded with reason, nothing deleted (3 subs, 3 pays kept)', !!D.subs[1].waived && D.subs[1].waived.amt === 400 && D.subs.length === 3 && D.pays.length === 3);
      await run(`tab='rep';render();1`); await wait(700);
      ck('after waive the owing list is empty and the report shows the waived 400', /لا يوجد متبقي/.test(await run(`document.getElementById('owelist').innerText`)) && /400/.test(await run(`document.body.innerText`)));
    } else {
      ck('cashier has no waive control anywhere', !(await run(`!!document.querySelector('[data-a=waive]')`)) && (await run(`typeof XC.waiveBalance`)) === 'function');
      await run(`(()=>{const s=JSON.parse(window.xg.load());s.subs[1].waived={amt:400,why:'forged',at:new Date().toISOString()};return window.xg.save(JSON.stringify(s))})()`).catch(() => 0); await wait(600);
      D = await load(); ck('a cashier save that forges a waive is not accepted (remaining still 400)', !D.subs[1].waived);
    }
  } catch (e) { ck('CRASH ' + (e && e.message), false); }
  out.push('DONE'); W(); setTimeout(() => app.exit(0), 300);
}
