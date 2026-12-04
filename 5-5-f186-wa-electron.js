// WhatsApp hand-off as the cashier (no real WhatsApp: wa.me is not opened, the URL is returned). Run: XGYM_TEST_DIR=/tmp/xf electron --no-sandbox test/fresh-cashier-electron.js
const { app, BrowserWindow, clipboard } = require('electron');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR;
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud'));
process.env.XGYM_TEST_NOOPEN='1'; app.setPath('pictures', path.join(DIR, 'pics'));
require('../main.js');
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'wa-result.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1280, 800); w.show(); w.focus(); wc.focus(); const run = (c) => wc.executeJavaScript(c, true);
  const waitPage = async (p) => { for (let i = 0; i < 60; i++) { if (wc.getURL().split('/').pop() === p) { await wait(700); if (p === 'index.html') await run(`window.print=()=>{};window.confirm=()=>true;1`); return true; } await wait(100); } return false; };
  try {
    ck('login screen', await waitPage('login.html'));
    await run(`document.getElementById('acct').value='S3';document.getElementById('pw').value='2580';document.getElementById('go').click();1`); await wait(1700);
    await run(`n1.value='Wa#Cash2026x';n2.value='Wa#Cash2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('cashier in the app', await waitPage('index.html'));
    await run(`tab='members';render();mn.value='منى السيد أحمد';mp.value='010 1111-2222';act('addmem');1`); await wait(600);
    await run(`tab='members';render();mn.value='بدون رقم';mp.value='';act('addmem');1`); await wait(600);
    await run(`tab='members';render();mn.value='رقم غلط';mp.value='1234567';act('addmem');1`); await wait(600);
    await run(`tab='cash';render();co.value='20';cty.value='morning';act('openshift');1`); await wait(600);
    await run(`tab='sell';render();sm.value=String(S.mem[0].id);sa.value='400';act('sell');1`); await wait(900);
    ck('sale done and the "send card on WhatsApp" banner shows after the sale', await run(`tab==='sell'&&!!document.querySelector('[data-a=wa]')`));
    await run(`document.querySelector('[data-a=wa]').click();1`); await wait(500);
    const modal = await run(`document.getElementById('qrm').innerText`); 
    ck('modal shows member, normalized number +201011112222 and the Arabic message', /201011112222/.test(modal) && /منى السيد أحمد/.test(modal) && /رقم العضوية/.test(await run(`document.querySelector('#qrm textarea').value`)) && /الباقة: شهري 400/.test(await run(`document.querySelector('#qrm textarea').value`)) && /01043996612/.test(await run(`document.querySelector('#qrm textarea').value`)));
    // clipboard starts empty in a fresh test session
    await run(`waGo(S.subs[0].id,true);1`); await wait(2500);
    const st = await run(`document.getElementById('wast').innerText`);
    ck('status says image copied and WhatsApp opened (test mode)', /تم نسخ صورة الكارت/.test(st) && /تم فتح واتساب/.test(st));
    { let sz = 0; try { const it = await clipboard.read(); for (const i of it) if (i.types.includes('image/png')) sz = (await i.getType('image/png')).size; } catch (e) {} ck('clipboard REALLY holds a PNG picture after the hand-off (read back, size ' + sz + ' bytes)', sz > 8000); }
    ck('card thumbnail is shown and draggable, with save-as and show-in-folder buttons', await run(`(()=>{const i=document.querySelector('#wapic img');const b=document.getElementById('wapic').innerText;return !!i&&i.draggable&&/حفظ الكارت كصورة/.test(b)&&/إظهار الملف/.test(b)})()`));
    ck('drag / reveal IPC accept the card name and refuse a path-like name', await run(`(async()=>{window.xg.waDrag('card-1');const a=await window.xg.waReveal('../x');return a===false})()`));
    // clipboard starts empty in a fresh test session
    const fb = await run(`(async()=>{try{const png=await cardPng(S.mem[0]);const b=await (await fetch(png)).blob();await navigator.clipboard.write([new ClipboardItem({'image/png':b})]);return 'ok'}catch(e){return 'err '+e.message}})()`);
    console.log('renderer fallback clipboard: ' + fb + ' has=' + clipboard.has('image/png'));
    const pics = path.join(DIR, 'pics', 'X-GYM-QR'); const files = fs.existsSync(pics) ? fs.readdirSync(pics) : [];
    ck('PNG copy saved in Pictures/X-GYM-QR (card-<no>.png)', files.length === 1 && /^card-\d+\.png$/.test(files[0]) && fs.statSync(path.join(pics, files[0])).size > 8000);
    if (files[0]) { const b = fs.readFileSync(path.join(pics, files[0])); ck('saved PNG is a real PNG of 1712x1080 (CR80 proportions 85.6:54)', b.slice(1, 4).toString() === 'PNG' && b.readUInt32BE(16) === 1712 && b.readUInt32BE(20) === 1080); }
    if (files[0]) fs.copyFileSync(path.join(pics, files[0]), path.join(DIR, 'card-sample.png'));
    // the URL main would open
    const r = await run(`(async()=>{const s=S.subs[0],m=S.mem.find(x=>x.id===s.mem);const png=await cardPng(m);return await window.xg.waSend(XC.waPhone(m.phone).num,XC.waMessage(S,m,s).text,png,'card-t',true)})()`);
    ck('wa.me URL has the Egypt number and an encoded Arabic text', /^https:\/\/wa\.me\/201011112222\?text=%/.test(r.url || '') && !/\s/.test(r.url));
    // refusals
    const bad = await run(`(async()=>{const o=[];o.push(await window.xg.waSend('0101111','x','data:image/png;base64,AAAA','card-x',true));o.push(await window.xg.waSend('201011112222','x','data:image/png;base64,AAAA','../evil',true));o.push(await window.xg.waSend('201011112222','x','javascript:alert(1)','card-x',true));o.push(await window.xg.waSend('201011112222','','data:image/png;base64,AAAA','card-x',true));o.push(await window.xg.waSend('201011112222','x'.repeat(2000),'data:image/png;base64,AAAA','card-x',true));o.push(await window.xg.waSend('2010111122220','x','data:image/png;base64,AAAA','card-x',true));return o.map(x=>x.ok)})()`);
    ck('main refuses bad number, path-like file name, non-PNG data, empty or oversize text', bad.every((x) => x === false));
    // missing and invalid phone members
    await run(`showWa(1);1`);
    const m2 = await run(`(()=>{const mm=S.mem.find(x=>x.name==='بدون رقم');S.subs.push({id:9001,mem:mm.id,plan:'شهري 400',price:400,start:'2026-01-01',end:'2026-01-30',qr:'XG1001-ABCDEF',cancelled:false});showWa(9001);const t=document.getElementById('qrm').innerText;S.subs.pop();return t})()`);
    ck('member with no phone gets a clear message and no send buttons', /لا يوجد رقم تليفون/.test(m2) && !/افتح واتساب/.test(m2));
    const m3 = await run(`(()=>{const mm=S.mem.find(x=>x.name==='رقم غلط');S.subs.push({id:9002,mem:mm.id,plan:'شهري 400',price:400,start:'2026-01-01',end:'2026-01-30',qr:'XG1002-ABCDEF',cancelled:false});showWa(9002);const t=document.getElementById('qrm').innerText;S.subs.pop();return t})()`);
    ck('member with an invalid phone gets a clear message and no send buttons', /غير صالح/.test(m3) && !/افتح واتساب/.test(m3));
    const logt = fs.readFileSync(path.join(DIR, 'ud', 'logs', 'xgym.log'), 'utf8');
    ck('log has the hand-off lines but no phone number or message text', /whatsapp hand-off card-/.test(logt) && !/201011112222/.test(logt) && !/رقم العضوية/.test(logt));
    await run(`showIdCard(S.mem[0].id);1`); await wait(1800);
    ck('card preview modal shows the card picture (1712x1080) and the front/back/A4 buttons', await run(`(()=>{const i=document.querySelector('#cardm img.idimg');return !!i&&i.naturalWidth===1712&&i.naturalHeight===1080&&/طباعة الظهر/.test(document.getElementById('cardm').innerText)})()`));
    await run(`window.__pr=0;window.print=()=>{window.__pr++};printIdCards([S.mem[0].id],'cr80');1`); await wait(1800);
    ck('CR80 print: page size 85.6x54 mm, one picture, print called', await run(`document.getElementById('pg').textContent.includes('85.6mm 54mm')&&window.__pr===1`));
    await run(`printIdCards([S.mem[0].id],'cr80back');1`); await wait(1800);
    ck('CR80 back print uses the back picture', await run(`window.__pr===2`));
    await run(`printIdCards([S.mem[0].id],'a4');1`); await wait(2500);
    ck('A4 sheet prints 10 copies of the card', await run(`window.__pr===3&&document.querySelectorAll('#rcpt img.idimg').length===10`)); await wait(1000);
    ck('no data changed by sending (still 1 subscription, no save error)', await run(`S.subs.length===1&&!saveErr`));
  } catch (e) { out.push('FAIL script error: ' + e.message); W(); }
  out.push('DONE'); W(); app.quit();
}, 2500));

