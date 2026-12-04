// Direct WhatsApp send + offers as the cashier, with a FAKE Baileys (no network). Run: XGYM_TEST_DIR=/tmp/xd electron --no-sandbox test/wadirect-electron.js
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true });
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud'));
process.env.XGYM_TEST_NOOPEN = '1'; process.env.XGYM_NO_WA_AUTOSTART = '1'; app.setPath('pictures', path.join(DIR, 'pics'));
const F = require('./fakewa'); global.__XG_WA_LOADER = F.loader;
const X = require('../app/core.js'); const { Store } = require('../store.js');
{ // seed: a manager-made offer and a plan, as stored data
  const S = X.newState(); const c = { now: new Date(), rand: (n) => crypto.randomBytes(n) };
  X.addPromo(S, { name: 'عرض الافتتاح', type: 'pct', value: '25' }, c); X.addPromo(S, { name: 'عرض قديم', type: 'pct', value: '10', to: '2020-01-01' }, c);
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); st.save(JSON.stringify(S)); st.close();
}
require('../main.js');
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'wadirect-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800); const run = (c) => wc.executeJavaScript(c, true);
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (wc.getURL().split('/').pop() === p) { await wait(700); if (p === 'index.html') await run(`window.print=()=>{};window.confirm=()=>true;1`); return true; } await wait(100); } return false; };
  const sale = async (name, phone, extra = '') => { await run(`tab='members';render();mn.value=${JSON.stringify(name)};mp.value=${JSON.stringify(phone)};act('addmem');1`); await wait(300); await run(`tab='sell';render();sm.value=String(S.mem[S.mem.length-1].id);sa.value='400';${extra}act('sell');1`); await wait(300); };
  try {
    let cashChanged = false, mgrChanged = false;
    const loginAs = async (mg) => { await waitPage('login.html'); const pw = mg ? (mgrChanged ? 'Mgr#Wa2026x' : '9630') : (cashChanged ? 'Wa#Cash2026x' : '2580'); await run(`document.getElementById('acct').value='${mg ? 'admin' : 'S3'}';document.getElementById('pw').value='${pw}';document.getElementById('go').click();1`); await wait(1700); if (mg && !mgrChanged) { await run(`n1.value='Mgr#Wa2026x';n2.value='Mgr#Wa2026x';document.getElementById('go').click();1`).catch(() => 0); mgrChanged = true; } if (!mg && !cashChanged) { await run(`n1.value='Wa#Cash2026x';n2.value='Wa#Cash2026x';document.getElementById('go').click();1`).catch(() => 0); cashChanged = true; } return waitPage('index.html'); };
    const logout = async () => { await run(`doLogout();1`).catch(() => 0); await wait(900); };
    const asManager = async (fn) => { await logout(); ck('manager logs in', await loginAs(true)); await fn(); await logout(); ck('cashier logs back in', await loginAs(false)); };
    ck('login screen', await waitPage('login.html'));
    ck('cashier in the app', await loginAs(false));
    await run(`tab='cash';render();co.value='20';cty.value='morning';act('openshift');1`); await wait(500);
    await run(`tab='sec';render();1`); await wait(300);
    ck('cashier: no WhatsApp link card on security tab', await run(`!document.getElementById('walink')`));
    await run(`tab='home';render();1`); await wait(300);
    ck('cashier: no WhatsApp link card on the home page', await run(`!document.getElementById('walink')`));
    ck('cashier cannot start the link from the console', await run(`window.xg.waLinkStart().then(()=>false,()=>true)`) && F.sockets.length === 0);
    ck('cashier cannot turn auto-send on from the console', await run(`window.xg.waLinkAuto(true).then(()=>false,()=>true)`));
    // sale while unlinked: no auto send
    await sale('عضو اول', '01011112222'); await wait(500);
    ck('unlinked: a sale sends nothing and shows no error', F.sent.length === 0 && F.sockets.length === 0);
    await asManager(async () => {
      await run(`tab='home';render();1`); await wait(300);
      ck('manager: home shows the WhatsApp link card, unlinked, with the link button and the ban warning', await run(`(()=>{const t=document.getElementById('walink').innerText;return /غير مربوط/.test(t)&&/ربط واتساب/.test(t)&&/يحظر/.test(t)})()`));
      await run(`document.querySelector('#walink .btn').click();1`); await wait(500);
      ck('link button opens one socket', F.sockets.length === 1);
      F.qr(F.sockets[0], 'FAKEQRTEXT'); await wait(300);
      ck('QR image shown on the home card with scan instructions', await run(`(()=>{const e=document.getElementById('walink');return !!e.querySelector('svg')&&/الأجهزة المرتبطة/.test(e.innerText)})()`));
      F.open(F.sockets[0]); await wait(400);
      ck('linked: number shown, auto checkbox UNTICKED by default, reminder checkbox present and unticked, unlink offered to the manager', await run(`(()=>{const t=document.getElementById('walink').innerText;const cb=document.querySelectorAll('#walink input[type=checkbox]');return /واتساب مربوط/.test(t)&&/201099998888/.test(t)&&cb.length===2&&!cb[0].checked&&!cb[1].checked&&/فصل واتساب/.test(t)})()`));
      F.sent.length = 0; await sale('مربوط بدون تلقائي', '01066668888'); await wait(900);
      ck('linked but auto OFF (default): a registration sends nothing', F.sent.length === 0);
      await run(`tab='home';render();document.querySelectorAll('#walink input[type=checkbox]')[0].click();1`); await wait(400);
      ck('manager ticks auto: setting is on', await run(`window.xg.waLinkState().then(s=>s.auto===true&&s.remind===false)`));
    });
    await run(`tab='sec';render();1`); await wait(300);
    // auto send
    F.sent.length = 0; await sale('منى السيد', '010 3333-4444'); await wait(1500);
    ck('new registration auto-sends the card image to the right number at once', F.sent.length === 1 && F.sent[0].jid === '201033334444@s.whatsapp.net' && F.sent[0].bytes > 5000 && /رقم العضوية/.test(F.sent[0].caption));
    ck('banner says it was sent', /تم إرسال كارت/.test(await run(`(document.getElementById('wanote')||{innerText:''}).innerText`)));
    // back to back
    F.sent.length = 0; F.delayMs = 150; const t0 = Date.now();
    await run(`(async()=>{try{for(const [n,p] of [['ب1','01050000001'],['ب2','01050000002'],['ب3','01050000003'],['ب4','01050000004']]){tab='members';render();mn.value=n;mp.value=p;act('addmem');await new Promise(r=>setTimeout(r,120));tab='sell';render();sm.value=String(S.mem[S.mem.length-1].id);sa.value='400';act('sell');await new Promise(r=>setTimeout(r,120))}}catch(e){window.__err=String(e)}})();1`); for (let i = 0; i < 40 && F.sent.length < 4; i++) await wait(300); await wait(500); F.delayMs = 0; out.push('INFO sent=' + F.sent.length + ' jids=' + F.sent.map((x) => x.jid).join() + ' elapsed=' + (Date.now() - t0) + ' members=' + (await run('S.mem.length')) + ' subs=' + (await run('S.subs.length')) + ' err=' + (await run('window.__err')) + ' msg=' + (await run("(document.getElementById('msg')||{innerText:''}).innerText")));
    ck('4 back-to-back registrations: all 4 sent, in order, no waiting between them', F.sent.length === 4 && F.sent.map((x) => x.jid).join() === ['01050000001', '01050000002', '01050000003', '01050000004'].map((x) => '2' + x + '@s.whatsapp.net').join() && (Date.now() - t0) < 9000);
    // no phone
    F.sent.length = 0; await sale('بدون رقم', ''); await wait(1500);
    ck('member without a phone: nothing sent, no crash', F.sent.length === 0 && await run(`tab==='sell'&&!document.querySelector('#msg.bad')`));
    // not on WhatsApp
    F.missing = new Set(['201077778888']); await sale('مش واتساب', '01077778888'); for (let i = 0; i < 20 && !/مش موجود على واتساب/.test(await run(`(document.getElementById('wanote')||{innerText:''}).innerText`)); i++) await wait(300);
    ck('number not on WhatsApp: clear note, nothing sent', F.sent.length === 0 && /مش موجود على واتساب/.test(await run(`document.getElementById('wanote').innerText`))); F.missing = new Set();
    // auto off
    await asManager(async () => { await run(`tab='home';render();document.querySelectorAll('#walink input[type=checkbox]')[0].click();1`); await wait(400); }); F.sent.length = 0; await sale('تلقائي مقفول', '01022223333'); await wait(700);
    ck('auto-send off: registration sends nothing', F.sent.length === 0);
    // explicit button
    await run(`document.querySelector('[data-a=wa]').click();1`); await wait(400);
    ck('send modal offers the direct button when linked', await run(`!!document.getElementById('wad')`));
    await run(`document.getElementById('wad').click();1`); await wait(1200);
    ck('explicit send button sends the card even with auto off', F.sent.length === 1 && F.sent[0].jid === '201022223333@s.whatsapp.net' && /تم إرسال الكارت/.test(await run(`document.getElementById('wast').innerText`)));
    await asManager(async () => { await run(`tab='home';render();document.querySelectorAll('#walink input[type=checkbox]')[0].click();1`); await wait(400); });
    // IPC refusals
    const bad = await run(`(async()=>{const o=[];const G='data:image/png;base64,'+'A'.repeat(200);o.push(await window.xg.waDirect('0101','x',G,'card-1'));o.push(await window.xg.waDirect('201011112222','',G,'card-1'));o.push(await window.xg.waDirect('201011112222','x','javascript:1','card-1'));o.push(await window.xg.waDirect('201011112222','x',G,'../evil'));o.push(await window.xg.waDirect('2010111122220','x',G,'card-1'));return o.map(x=>x.ok)})()`);
    ck('waDirect refuses bad number, empty text, non-PNG, path-like name', bad.every((x) => x === false));
    ck('cashier cannot unlink WhatsApp (manager only)', await run(`window.xg.waLinkUnlink().then(()=>false,()=>true)`) && F.sockets[0].loggedOut !== true);
    // offers as cashier
    ck('cashier sees the manager offers (only the valid one in the list)', await run(`(()=>{tab='sell';render();const o=[...document.querySelectorAll('#spr option')].map(x=>x.textContent);return o.length===2&&/عرض الافتتاح/.test(o[1])&&!/قديم/.test(o.join())})()`));
    F.sent.length = 0;
    await run(`tab='members';render();mn.value='صاحب عرض';mp.value='01066667777';act('addmem');1`); await wait(300);
    await run(`tab='sell';render();sm.value=String(S.mem[S.mem.length-1].id);sa.value='300';spr.selectedIndex=1;act('sell');1`); await wait(1200);
    const last = await run(`JSON.stringify(S.subs[S.subs.length-1])`); const ls = JSON.parse(last);
    ck('cashier sells with the 25% offer: discount 100 of 400, final 300, reason names the offer', ls.disc === 100 && ls.final === 300 && ls.discWhy === 'عرض: عرض الافتتاح' && ls.promoName === 'عرض الافتتاح');
    ck('the offer sale is saved to disk (merge accepted it)', await run(`(()=>{const r=window.xg.load();const D=JSON.parse(r);return D.subs.some(s=>s.promoName==='عرض الافتتاح'&&s.disc===100)})()`));
    // tampering
    const day = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10), end = new Date(Date.now() + 69 * 864e5).toISOString().slice(0, 10);
    const tam = (js) => run(`(()=>{const D=JSON.parse(window.xg.load());${js};return window.xg.save(JSON.stringify(D))})()`);
    const sub0 = `const m=D.mem[D.mem.length-1];const pl=D.plans[0];const mk=(o)=>Object.assign({id:(D.seq=D.seq+1),mem:m.id,plan:pl.name,planId:pl.id,price:pl.price,disc:0,final:pl.price,start:'2031-01-01',end:'2031-01-30',created:'x',at:'x',rno:99,cashier:'S3',qr:'XG'+m.no+'-'+String(D.seq).padStart(8,'A')},o);`;
    let r1 = await tam(sub0 + `D.settings.promos.push({id:999,name:'مزور',type:'pct',value:100,plans:[],active:true});D.subs.push(mk({disc:400,final:0,start:'${day}',end:'${end}',promo:999,promoName:'مزور',discWhy:'عرض: مزور'}))`);
    ck('TAMPER: cashier invents his own 100% offer in the data: rejected', r1.ok === false);
    
    const real = `D.settings.promos[0].id`;
    let r2 = await tam(sub0 + `const P=D.settings.promos[0];D.subs.push(mk({start:'${day}',end:'${end}',disc:300,final:100,promo:P.id,promoName:P.name,discWhy:'عرض: '+P.name}))`);
    ck('TAMPER: real offer id but a bigger discount than the offer gives: rejected', r2.ok === false);
    let r3 = await tam(sub0 + `const P=D.settings.promos.find(x=>x.to);D.subs.push(mk({start:'${day}',end:'${end}',disc:40,final:360,promo:P.id,promoName:P.name,discWhy:'عرض: '+P.name}))`);
    ck('TAMPER: expired offer: rejected', r3.ok === false);
    let r4 = await tam(sub0 + `D.subs.push(mk({start:'${day}',end:'${end}',disc:399,final:1,discWhy:'x'}))`);
    ck('TAMPER: manual discount 399 of 400 above the default 20% max: rejected', r4.ok === false);
    let r4b = await tam(sub0 + `D.subs.push(mk({start:'${day}',end:'${end}',disc:80,final:320,discWhy:'x'}))`);
    ck('manual discount 80 of 400 (exactly the default 20%): accepted', r4b.ok === true);
    let r5 = await tam(`D.settings.promos[0].value=100;D.settings.maxDiscPct=100`);
    const stored = await run(`JSON.parse(window.xg.load()).settings`);
    ck('TAMPER: cashier edits offer value / max discount in the data: ignored (stored settings unchanged)', stored.promos[0].value === 25);
    ck('log has no numbers or message text from WhatsApp sends', !/2010|201033334444|رقم العضوية/.test(fs.readFileSync(path.join(DIR, 'ud', 'logs', 'xgym.log'), 'utf8').split('\n').filter((l) => /wa /.test(l)).join('\n')));
    // phone logs out
    F.close(F.sockets[0], 401); await wait(600);
    await asManager(async () => { await run(`tab='home';render();1`); await wait(300);
    ck('phone unlinks: card shows unlinked + message, session wiped, sale sends nothing', await run(`(()=>{const t=document.getElementById('walink').innerText;return /غير مربوط/.test(t)&&/فصل الربط من الموبايل/.test(t)})()`) && !fs.existsSync(path.join(DIR, 'ud', 'wa-session', 'creds.json'))); });
    F.sent.length = 0; await sale('بعد الفصل', '01099990000'); await wait(500);
    ck('after unlink a sale still works and sends nothing', F.sent.length === 0 && await run(`S.subs.length>5`));
    ck('copy/paste fallback still available when unlinked', await run(`(()=>{document.querySelector('[data-a=wa]').click();return !document.getElementById('wad')&&!!document.getElementById('wab1')})()`));
  } catch (e) { out.push('FAIL script error: ' + e.message); W(); }
  out.push('DONE'); W(); app.exit(0);
}, 1500));

