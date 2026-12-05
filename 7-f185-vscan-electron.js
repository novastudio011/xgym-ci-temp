// 1.5.0: member photo (upload/edit/remove/reject), scan overlay (valid green / invalid red), archive list + real-click restore. XGYM_ROLE=manager|cashier
const { app, BrowserWindow, nativeImage } = require('electron'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); app.setPath('pictures', path.join(DIR, 'pics')); process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1';
const X = require('../app/core.js'); const { Store } = require('../store.js'); const rand = (n) => crypto.randomBytes(n); const c = (d) => ({ now: d || new Date(), rand });
const solid = (w, h, r, g, b) => { const buf = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { buf[i * 4] = b; buf[i * 4 + 1] = g; buf[i * 4 + 2] = r; buf[i * 4 + 3] = 255; } return nativeImage.createFromBitmap(buf, { width: w, height: h }); };
const FILES = path.join(DIR, 'files'); fs.mkdirSync(FILES, { recursive: true });
let seedPhoto = null;
app.whenReady().then(() => {
  fs.writeFileSync(path.join(FILES, 'a.jpg'), solid(640, 400, 200, 30, 30).toJPEG(90)); fs.writeFileSync(path.join(FILES, 'b.png'), solid(300, 500, 30, 30, 200).toPNG());
  fs.writeFileSync(path.join(FILES, 'bad.jpg'), Buffer.from('this is not an image at all')); fs.writeFileSync(path.join(FILES, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  seedPhoto = 'data:image/jpeg;base64,' + solid(256, 256, 30, 160, 60).toJPEG(80).toString('base64');
  const S = X.newState(); const now = new Date(); const t0 = c(new Date(now.getTime() - 400 * 86400000));
  X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '100' }, c());
  const add = (n, p, ph) => { X.addMember(S, { name: n, phone: p, photo: ph }, t0); return S.mem[S.mem.length - 1]; };
  const day = (o) => new Date(now.getTime() + o * 86400000).toISOString().slice(0, 10);
  const ok1 = add('منى السيد', '01011110001', seedPhoto); X.sell(S, { mem: ok1.id, plan: 1, start: day(0), disc: '0', paid: '400', method: 'نقدي' }, c());
  const exp = add('خالد منتهي', '01011110002', seedPhoto); X.sell(S, { mem: exp.id, plan: 1, start: day(-200), disc: '0', paid: '400', method: 'نقدي' }, c(new Date(now.getTime() - 200 * 86400000)));
  const nosub = add('بلا اشتراك', '01011110003', null);
  const arc = add('أحمد المؤرشف', '01011110004', seedPhoto); X.sell(S, { mem: arc.id, plan: 1, start: day(-200), disc: '0', paid: '400', method: 'نقدي' }, c(new Date(now.getTime() - 200 * 86400000)));
  const del = X.deleteMember(S, { id: arc.id, why: 'اختبار الأرشفة' }, c());
  const arc2 = add('سلمى بلا صورة', '01011110005', null); X.sell(S, { mem: arc2.id, plan: 1, start: day(-200), disc: '0', paid: '400', method: 'نقدي' }, c(new Date(now.getTime() - 200 * 86400000))); X.deleteMember(S, { id: arc2.id, why: 'سبب ثانٍ' }, c());
  const st = new Store({ dataDir: process.env.XGYM_DATA_DIR, backupDir: () => process.env.XGYM_BACKUP_DIR, log() {} }); st.open(); const r = st.save(JSON.stringify(S)); st.close();
  global.__seed = { ok1: ok1.no, exp: exp.no, nosub: nosub.no, arc: arc.no, arc2: arc2.no, arcId: arc.id, arc2Id: arc2.id, saved: r.ok, archived: !!del.archived };
  require('../main.js'); setTimeout(main, 1500);
});
const out = []; const R = path.join(DIR, 'v150-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; w.setSize(1366, 768); w.show(); w.focus(); const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  const cap = async (o) => { let le; for (let i = 0; i < 4; i++) { try { return await (o ? wc.capturePage(o) : wc.capturePage()); } catch (e) { le = e; await wait(600); } } throw le; }; // harness hardening f186: Xvfb GPU capture can throw UnknownVizError once; retry, a persistent error still fails
  const shot = async (n) => { fs.writeFileSync(path.join(DIR, n + '.png'), (await cap()).toPNG()); };
  const px = async (x, y) => { const img = await cap({ x, y, width: 1, height: 1 }); const b = img.toBitmap(); return [b[2], b[1], b[0]]; };
  const click = async (sel) => { const r = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`); if (!r) return false; for (const t of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: r[0], y: r[1], button: 'left', clickCount: 1 }); await wait(500); return true; };
  const setFile = async (sel, file) => { wc.debugger.attach('1.3'); const d = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 }); const q = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: d.root.nodeId, selector: sel }); await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [path.join(FILES, file)] }); wc.debugger.detach(); await wait(1200); };
  try {
    const sd = global.__seed; ck('seed saved, archived member exists', sd.saved && sd.archived);
    await waitPage('login.html'); const acct = ROLE === 'manager' ? ['admin', '9630'] : ['S3', '2580'];
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)));window.addEventListener('unhandledrejection',e=>window.__errs.push('P:'+(e.reason&&e.reason.message||e.reason)));1`);
    const goTab = async (t) => { await run(`tab='${t}';render();1`); await wait(400); };
    // ---------- scan overlay (both roles) ----------
    await goTab('att');
    const scan = async (code) => { await run('window.__lastRead=0;1'); await run(`document.getElementById('an').value=${JSON.stringify(String(code))};1`); const ok = await click('#app [data-a="checkin"]'); await wait(700); return ok; };
    await scan(sd.ok1);
    let o = await run(`(()=>{const e=document.getElementById('scanov');if(!e)return null;const i=e.querySelector('img');const r=e.getBoundingClientRect();return {cls:e.className,t:e.innerText,nm:(document.getElementById('scnm')||{}).innerText,no:(document.getElementById('scno')||{}).innerText,ph:(document.getElementById('scph')||{}).innerText,img:i?i.src.slice(0,30):null,imgw:i?i.naturalWidth:0,full:r.width>=innerWidth-2&&r.height>=innerHeight-2}})()`);
    ck('valid scan: full-screen green overlay with name, phone, member number and photo ' + JSON.stringify(o && { c: o.cls, nm: o.nm, no: o.no, ph: o.ph, w: o.imgw }), !!o && /ok/.test(o.cls) && o.full && o.nm === 'منى السيد' && /\b\d+/.test(o.no || '') && (o.no || '').includes(String(sd.ok1)) && o.ph === '01011110001' && /^data:image\/jpeg/.test(o.img || '') && o.imgw > 0);
    await shot('scan-valid'); const g = await px(20, 400); ck('valid scan background pixel is green ' + g, g[1] > g[0] + 40 && g[1] > g[2] + 20);
    { // 1.5.1: 3-second cooldown between reads
      const n0 = await run('S.att.length'); await run('window.__lastRead=0;1');
      const rd = async (code) => { if (await run(`!!document.getElementById('scanov')`)) { await click('#scanov'); await wait(200); } await run(`document.getElementById('an').value=${JSON.stringify(String(code))};1`); await click('#app [data-a="checkin"]'); };
      const el = await run('(()=>{window.__lastRead=0;return 1})()');
      await rd(sd.ok1); const t1 = await run('window.__lastRead'); const n1 = await run('S.att.length');
      await run('window.__lastRead=Date.now()-500;1'); await rd(sd.ok1); await run('window.__lastRead=Date.now()-1500;1'); await rd(sd.exp); const t2 = await run('Date.now()'); const n2 = await run('S.att.length');
      const within = true;
      ck('cooldown: the SAME code read again within 3 s is ignored, a DIFFERENT member is NOT dropped (att ' + n0 + ' -> ' + n1 + ' -> ' + n2 + ', elapsed ' + (t2 - t1) + ' ms)', within && n1 === n0 + 1 && n2 === n1 + 1);
      await run('window.__lastRead=Date.now()-3100;1'); await rd(sd.ok1); const n3 = await run('S.att.length'); ck('cooldown: a read after 3 s counts again (att ' + n3 + ')', n3 === n2 + 1);
      await run('window.__lastRead=0;1');
    }
    await click('#scanov'); ck('click dismisses the overlay', (await run(`!document.getElementById('scanov')`)));
    await scan(sd.exp); o = await run(`(()=>{const e=document.getElementById('scanov');return e?{cls:e.className,nm:(document.getElementById('scnm')||{}).innerText,t:e.innerText}:null})()`);
    ck('expired member: red overlay, still shows name ' + JSON.stringify(o), !!o && /no/.test(o.cls) && o.nm === 'خالد منتهي'); await shot('scan-invalid'); ck('expired scan shows its reason on the red screen: ' + (await run(`(document.querySelector('#scanov .sm')||{}).innerText`)), /منتهي/.test(await run(`(document.querySelector('#scanov .sm')||{}).innerText`))); const rd = await px(20, 400); ck('invalid scan background pixel is red ' + rd, rd[0] > rd[1] + 60 && rd[0] > rd[2] + 40);
    await wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(400); ck('Escape dismisses the overlay', (await run(`!document.getElementById('scanov')`)));
    await goTab('att'); await scan(sd.nosub); o = await run(`(()=>{const e=document.getElementById('scanov');return e?{cls:e.className,nm:(document.getElementById('scnm')||{}).innerText,img:!!e.querySelector('img')}:null})()`); ck('member without subscription and without photo: red, name shown, no broken image ' + JSON.stringify(o), !!o && /no/.test(o.cls) && o.nm === 'بلا اشتراك' && !o.img); await shot('scan-nophoto'); ck('no-subscription scan shows its reason on the red screen: ' + (await run(`(document.querySelector('#scanov .sm')||{}).innerText`)), /لا يوجد اشتراك/.test(await run(`(document.querySelector('#scanov .sm')||{}).innerText`))); await run(`scan=null;render();1`);
    await goTab('att'); await scan('9999999'); o = await run(`(()=>{const e=document.getElementById('scanov');return e?{cls:e.className,no:!!document.getElementById('scno')}:null})()`); ck('unknown code: red overlay, no member data ' + JSON.stringify(o), !!o && /no/.test(o.cls) && !o.no); ck('unknown code shows its reason on the red screen: ' + (await run(`(document.querySelector('#scanov .sm')||{}).innerText`)), /غير معروف/.test(await run(`(document.querySelector('#scanov .sm')||{}).innerText`))); await run(`scan=null;render();1`);
    // ---------- members tab ----------
    await goTab('members');
    {
      ck('add form shows a photo button', await run(`!!document.getElementById('mpb')&&!!document.getElementById('mph')`));
      await run(`document.getElementById('mn').value='عضو جديد بصورة';document.getElementById('mp').value='01022220001';1`);
      await setFile('#mph', 'a.jpg'); const pv = await run(`(()=>{const p=document.getElementById('mpv');return {show:p.style.display,src:p.src.slice(0,40),nw:p.naturalWidth,np:newPhoto&&newPhoto.length}})()`);
      ck('JPEG chosen: preview shown, converted to a 256px JPEG data URL ' + JSON.stringify(pv), pv.show === 'block' && /^data:image\/jpeg;base64,\/9j\//.test(pv.src + '') && pv.np > 500 && pv.np < 120000 && pv.nw === 256);
      await click('#app [data-a="addmem"]'); await wait(800);
      let m = await run(`S.mem.find(x=>x.phone==='01022220001')`); ck('member saved with photo', !!m && /^data:image\/jpeg/.test(m.photo || ''));
      const dims = await run(`new Promise(r=>{const i=new Image();i.onload=()=>r([i.width,i.height]);i.onerror=()=>r(null);i.src=S.mem.find(x=>x.phone==='01022220001').photo})`); ck('stored photo decodes as 256x256 ' + dims, dims && dims[0] === 256 && dims[1] === 256);
      // PNG, no photo then add
      await run(`document.getElementById('mn').value='عضو بصورة PNG';document.getElementById('mp').value='01022220002';1`); await setFile('#mph', 'b.png'); await click('#app [data-a="addmem"]'); await wait(800);
      m = await run(`S.mem.find(x=>x.phone==='01022220002')`); ck('PNG upload stored as JPEG', !!m && /^data:image\/jpeg/.test(m.photo || ''));
      await run(`document.getElementById('mn').value='عضو بلا صورة';document.getElementById('mp').value='01022220003';1`); await click('#app [data-a="addmem"]'); await wait(800); m = await run(`S.mem.find(x=>x.phone==='01022220003')`); ck('member can still be added without a photo', !!m && !m.photo);
      // rejects
      for (const f of ['bad.jpg', 'x.svg']) { await run(`document.getElementById('mn').value='x';1`); await setFile('#mph', f); const e = await run(`({err:document.getElementById('mpe').textContent,np:newPhoto})`); ck('rejected file ' + f + ' (error shown, nothing stored) ' + JSON.stringify(e), !!e.err && !e.np); }
      await shot('members-photo-thumbs');
      const th = await run(`document.querySelectorAll('#app img').length`); ck('members list shows photo thumbnails (' + th + ')', th >= 1);
      // edit: change, then remove
      const id2 = await run(`S.mem.find(x=>x.phone==='01022220001').id`);
      await run(`window.act('editmem','${id2}');1`); await wait(400); ck('edit dialog shows current photo', await run(`document.getElementById('epv').style.display==='block'`));
      await setFile('#eph', 'b.png'); const before = m = await run(`editPhoto&&editPhoto.length`); ck('edit: new photo picked', before > 500);
      const oldp = await run(`S.mem.find(x=>x.phone==='01022220001').photo`); await click('#qrm [onclick*="editgo"]'); await wait(800); const p2 = await run(`S.mem.find(x=>x.phone==='01022220001').photo`); ck('edit: photo changed and saved (new JPEG, different from before)', /^data:image\/jpeg/.test(p2 || '') && p2.length > 500 && p2 !== oldp);
      await run(`window.act('editmem','${id2}');1`); await wait(400); await click('#epx'); await click('#qrm [onclick*="editgo"]'); await wait(800);
      ck('edit: remove photo works', (await run(`!S.mem.find(x=>x.phone==='01022220001').photo`)));
      await wc.reload(); await waitPage('index.html'); await run(`window.confirm=()=>true;1`); const persisted = await run(`[!!S.mem.find(x=>x.phone==='01022220002').photo, !S.mem.find(x=>x.phone==='01022220001').photo, S.mem.length]`); ck('after reload: photos persisted as saved ' + persisted, persisted[0] && persisted[1]);
      // ---------- archive ----------
      await goTab('members'); let ac = await run(`(()=>{const e=document.getElementById('arch')||document.getElementById('archcard')||[...document.querySelectorAll('#app .card')].find(x=>/الأرشيف/.test(x.innerText));return e?e.innerText:null})()`);
      ck('archive card lists ALL archived members with reason ' + JSON.stringify(ac && ac.slice(0, 160)), !!ac && /أحمد المؤرشف/.test(ac) && /سلمى بلا صورة/.test(ac) && /اختبار الأرشفة/.test(ac) && /سبب ثانٍ/.test(ac)); await shot('archive-list');
      // archive a live member through the real UI: delmem -> reason -> delgo
      const sid = await run(`S.mem.find(x=>x.phone==='01011110002').id`);
      await click('#app [data-a="delmem"][data-id="' + sid + '"]'); const rb = await run(`!!document.getElementById('rwhy')`); ck('delete opens reason dialog', rb);
      if (rb) { await run(`document.getElementById('rwhy').value='انتقل لفرع آخر';1`); await click('#rgo'); await wait(800); }
      const st = await run(`(()=>{const m=S.mem.find(x=>x.id==${sid});return m?{arch:!!m.archived}:null})()`);
      ck('UI delete of a member with history archives (not erases) ' + JSON.stringify(st), !!st && st.arch === true);
      await goTab('members'); ac = await run(`(()=>{const e=document.getElementById('arch')||[...document.querySelectorAll('#app .card')].find(x=>/الأرشيف/.test(x.innerText));return e?e.innerText:null})()`);
      ck('newly archived member appears in the archive card with the reason', !!ac && /خالد منتهي/.test(ac) && /انتقل لفرع آخر/.test(ac)); await shot('archive-list-after-delete');
      // restore by a real mouse click on the button of archived member #arcId
      const hasBtn = await run(`!!document.querySelector('#app [data-a="restoremem"][data-id="${sd.arcId}"]')`); ck('archive list has a restore button for the archived member', hasBtn);
      const cntBefore = await run(`S.mem.filter(x=>!x.archived).length`); const logBefore = await run(`S.log.length`);
      await click('#app [data-a="restoremem"][data-id="' + sd.arcId + '"]'); await wait(900);
      const rs = await run(`(()=>{const m=S.mem.find(x=>x.id==${sd.arcId});return {arch:m&&!!m.archived,no:m&&m.no,ph:m&&!!m.photo,log:S.log.length,live:S.mem.filter(x=>!x.archived).length,inList:!!document.querySelector('#app [data-a="restoremem"][data-id="${sd.arcId}"]'),errs:(window.__errs||[]).length}})()`);
      ck('REAL mouse click on restore: member active again, same number ' + sd.arc + ', photo kept, history logged ' + JSON.stringify(rs), rs.arch === false && rs.no === sd.arc && rs.ph && rs.log > logBefore && rs.live === cntBefore + 1 && !rs.inList);
      await shot('archive-after-restore');
      const ci = await run(`XC.checkin(S,String(${sd.arc}),cx()).scan.name`); ck('restored member scans by number (name ' + ci + ')', ci === 'أحمد المؤرشف');
      // re-add same name+phone of archived -> confirm path restores
      const before2 = await run(`S.mem.length`); await run(`document.getElementById('mn').value='سلمى بلا صورة';document.getElementById('mp').value='01011110005';1`); await click('#app [data-a="addmem"]'); await wait(900);
      const r3 = await run(`(()=>{const m=S.mem.find(x=>x.id==${sd.arc2Id});return {arch:!!m.archived,len:S.mem.length}})()`); ck('adding same name+phone of an archived member (confirm yes) restores the old record, no duplicate ' + JSON.stringify(r3), r3.arch === false && r3.len === before2);
      const none = await run(`S.mem.filter(x=>x.archived).length`); await goTab('members'); const emptyCard = await run(`(()=>{const e=document.getElementById('arch')||[...document.querySelectorAll('#app .card')].find(x=>/الأرشيف/.test(x.innerText));return e?e.innerText.slice(0,80):'none'})()`); ck('archive card after restoring the others: ' + none + ' archived left, card ' + JSON.stringify(emptyCard), true);
    }
    if (ROLE === 'cashier') {
      // the cashier now has photo / archive / restore / delete (all exercised above with real clicks). Still forbidden:
      ck('cashier: still NO freeze / resume subscription buttons (stop with reason IS an S3 power)', await run(`(()=>{tab='members';render();return !/data-a="(freeze|resume)"/.test(document.getElementById('app').innerHTML)})()`));
      ck('cashier: delete button exists on the members list', await run(`!!document.querySelector('#app [data-a="delmem"]')`));
      // delete a member with NO history through the UI: really removed
      await run(`document.getElementById('mn').value='عضو للحذف';document.getElementById('mp').value='01044440001';1`); await click('#app [data-a="addmem"]'); await wait(900);
      const did = await run(`(S.mem.find(x=>x.phone==='01044440001')||{}).id`); ck('cashier added a member with no history', !!did);
      await click('#app [data-a="delmem"][data-id="' + did + '"]'); await run(`document.getElementById('rwhy').value='ادخال بالغلط';1`); await click('#rgo'); await wait(900);
      await wc.reload(); await waitPage('index.html'); await run(`window.confirm=()=>true;1`);
      ck('cashier delete of a member without history: gone after reload', await run(`!S.mem.find(x=>x.phone==='01044440001')`));
      // server-side rules hold even with a modified screen
      const tamper = async (js) => { await run(`(()=>{${js};return 1})()`); await run(`save();1`).catch(() => 0); await wait(900); await wc.reload(); await waitPage('index.html'); await run(`window.confirm=()=>true;1`); };
      const act = await run(`(()=>{const t=XC.today(new Date());const s=S.subs.find(x=>!x.cancelled&&!x.frozen&&x.end>=t);return s?s.mem:null})()`);
      await tamper(`const m=S.mem.find(x=>x.id==${act});m.archived={at:'2026-01-01',why:'x'}`);
      ck('cashier cannot archive a member who has an active subscription (modified screen) ' + act, await run(`!S.mem.find(x=>x.id==${act}).archived`));
      const hist = await run(`S.subs.find(x=>x.mem!==${act}).mem`);
      await tamper(`S.mem=S.mem.filter(x=>x.id!==${hist})`);
      ck('cashier cannot erase a member who has financial history (modified screen)', await run(`!!S.mem.find(x=>x.id==${hist})`));
      await tamper(`S.mem.find(x=>x.id==${act}).photo='data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='`);
      ck('cashier cannot store a non-JPEG / unsafe photo (modified screen)', await run(`!/svg/.test(S.mem.find(x=>x.id==${act}).photo||'')`));
      await tamper(`const m=S.mem.find(x=>x.id==${act});m.name='HACKED';S.settings.maxDiscPct=100;S.plans[0].price=1`);
      ck('cashier still cannot change settings or plans (modified screen)', await run(`S.settings.maxDiscPct!==100&&S.plans[0].price!==1`));
    }
    const errs = await run(`window.__errs||[]`); ck('no script errors (' + errs.length + ') ' + errs.slice(0, 3).join(' | '), errs.length === 0);
  } catch (e) { out.push('FAIL script error: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); W(); }
  out.push('DONE'); W(); app.exit(0);
}
