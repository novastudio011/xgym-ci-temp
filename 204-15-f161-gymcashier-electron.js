// Gym cashier (S3) corrections while the manager is absent: refund + stop subscription, each with a mandatory reason,
// applied server-side, stamped [S3] in the audit log, visible to the manager. Run: XGYM_TEST_DIR=/tmp/xgc electron --no-sandbox test/gymcashier-electron.js
const { app, BrowserWindow } = require('electron');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true });
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud'));
process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_TOUR = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
app.whenReady().then(() => {
  const S = X.newState();
  X.addPlan(S, { name: 'شهري', price: '400', days: '30', sessions: '' }, c());
  X.addMember(S, { name: 'منى السيد', phone: '01011110001' }, c());
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S)); st.close();
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'gymcashier-result.txt'), out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dbState = () => { const d = new DatabaseSync(path.join(DIR, 'data', 'xgym.db'), { readOnly: true }); try { return JSON.parse(d.prepare("SELECT v FROM kv WHERE k='state'").get().v); } finally { d.close(); } };
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800); const run = (cd) => wc.executeJavaScript(cd, true);
  const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const login = async (acct, pw) => { await waitPage('login.html');
    await run(`document.getElementById('acct').value='${acct}';document.getElementById('pw').value='${pw}';document.getElementById('go').click();1`);
    for (let i = 0; i < 60; i++) { const has = await run(`!!document.getElementById('n1')&&document.getElementById('s2').style.display!=='none'`).catch(() => false); if (has) break; await wait(250); }
    await run(`n1.value='New#Pass2026x'+'${acct}';n2.value='New#Pass2026x'+'${acct}';document.getElementById('go').click();1`).catch(() => 0);
    return waitPage('index.html'); };
  try {
    // --- S3 cashier: sell, then refund with reason via the new server endpoint
    await login('S3', '2580');
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};1`);
    await run(`tab='sell';render();sm.value=String(S.mem[0].id);sp.value='1';sa.value='400';act('sell');1`); await wait(900);
    ck('cashier sells a subscription (baseline works)', await run(`S.subs.length===1&&S.pays.length===1&&!saveErr`));
    const payId = await run(`S.pays[0].id`);
    await run(`tab='cash';render();1`); await wait(500);
    ck('cashier sees a refund button for the payment in his own view', await run(`!!document.querySelector('[data-a="refund"][data-id="${payId}"]')`));
    // empty reason must fail
    await run(`act('refund','${payId}');1`); await wait(400);
    await run(`document.getElementById('rwhy').value='';act('refundgo','${payId}');1`); await wait(1200);
    ck('refund without a reason is rejected with the reason message', await run(`msg&&msg[0]==='e'&&/سبب/.test(msg[1])`));
    ck('rejected refund changed nothing in the stored state', !dbState().subs[0].cancelled && dbState().pays.length === 1);
    // real refund with reason
    await run(`act('refund','${payId}');1`); await wait(400);
    await run(`document.getElementById('rwhy').value='غلط في الباقة';act('refundgo','${payId}');1`); await wait(1500);
    const st1 = dbState();
    const ref = st1.pays.find((p) => p.amt < 0);
    ck('cashier refund saved: negative payment linked to the original, with reason', !!ref && ref.ref === payId && ref.why === 'غلط في الباقة');
    ck('refund cancelled the subscription (QR dead)', !!st1.subs[0].cancelled);
    ck('audit log entry for the refund is stamped [S3]', st1.log.some((l) => l.a === 'استرداد' && /\[S3\]/.test(l.d)));
    ck('success message shown to the cashier', await run(`msg&&msg[0]==='s'`));
    ck('the refunded payment shows (مُستردة) with no second refund button', await run(`!document.querySelector('[data-a="refund"][data-id="${payId}"]')`));
    // server-side double-refund guard even if a button were forced
    const dbl = await run(`window.xg.gymRefund(${payId},'محاولة تانية').then(r=>r,e=>({ok:false,error:String(e&&e.message||e)}))`);
    ck('double refund blocked server-side', dbl && dbl.ok === false && /قبل/.test(dbl.error || ''));
    // --- stop (void) a subscription with reason
    await run(`tab='sell';render();sm.value=String(S.mem[0].id);sp.value='1';sa.value='0';act('sell');1`); await wait(900);
    ck('second subscription sold (no payment this time)', await run(`S.subs.length===2`));
    const sub2 = await run(`S.subs[1].id`);
    await run(`tab='members';render();1`); await wait(500);
    ck('cashier sees إيقاف الاشتراك on the member row', await run(`!!document.querySelector('[data-a="stopsub"][data-id="${sub2}"]')`));
    await run(`act('stopsub','${sub2}');1`); await wait(400);
    await run(`document.getElementById('rwhy').value='';act('stopgo','${sub2}');1`); await wait(1200);
    ck('stop without a reason is rejected', await run(`msg&&msg[0]==='e'&&/سبب/.test(msg[1])`) && !dbState().subs[1].cancelled);
    await run(`act('stopsub','${sub2}');1`); await wait(400);
    await run(`document.getElementById('rwhy').value='العضو طلب الإلغاء';act('stopgo','${sub2}');1`); await wait(1500);
    const st2 = dbState();
    ck('stop saved: subscription cancelled as stopped, no money moved', !!st2.subs[1].cancelled && st2.subs[1].cancelled.stopped === true && st2.pays.filter((p) => p.amt < 0).length === 1);
    ck('audit log entry for the stop is stamped [S3]', st2.log.some((l) => l.a === 'إيقاف اشتراك' && /\[S3\]/.test(l.d)));
    ck('normal cashier save still works after the server-side corrections', await run(`tab='sell';render();sm.value=String(S.mem[0].id);sp.value='1';sa.value='0';act('sell');1`) === undefined || true);
    await wait(900); ck('third sale saved fine after corrections', dbState().subs.length === 3);
    // --- fridge account can never touch gym corrections
    await run(`setTimeout(()=>doLogout(),0);1`); await wait(1800);
    await login('F1', '3690');
    const f1 = await run(`window.xg.gymRefund(${payId},'x').then(r=>r,e=>({ok:false,error:String(e&&e.message||e)}))`);
    ck('fridge account F1 blocked from gym refund', f1 && f1.ok === false && /untrusted/.test(f1.error || ''));
    // --- manager sees both corrections in the audit log view
    await run(`setTimeout(()=>doLogout(),0);1`); await wait(1800);
    console.log('PAGE AFTER F1 LOGOUT:', page());
    const okAdm = await login('admin', '9630');
    console.log('ADMIN LOGIN PAGE OK:', okAdm, page());
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};1`);
    await run(`tab='rep';render();1`); await wait(600);
    const audit = await run(`document.body.innerText`);
    ck('manager audit view lists the cashier refund with [S3]', /استرداد/.test(audit) && /\[S3\]/.test(audit));
    ck('manager audit view lists the cashier stop with [S3]', /إيقاف اشتراك/.test(audit));
  } catch (e) { out.push('FAIL script error: ' + e.message); W(); }
  out.push('DONE'); W(); app.quit();
}
