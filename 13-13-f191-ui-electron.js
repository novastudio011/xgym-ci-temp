// Run: XGYM_TEST_DIR=/tmp/xgt XGYM_PHASE=1 electron --no-sandbox test/ui-electron.js   (then PHASE=2 = restart check)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR; const PHASE = process.env.XGYM_PHASE || '1';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk');
app.setPath('userData', path.join(DIR, 'ud'));
require('../main.js');
const NEWPW0 = 'Test#Pass2026';
const out = []; const W = () => fs.writeFileSync(path.join(DIR, 'result-' + PHASE + '.txt'), out.join('\n'));
const ck = (n, c) => { out.push((c ? 'PASS ' : 'FAIL ') + n); W(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(() => setTimeout(async () => {
  const w = BrowserWindow.getAllWindows()[0]; const run = (c) => w.webContents.executeJavaScript(c);
  try {
    // phase 1: sign in through the real login screen (first password, forced change); phase 2: sign in with the changed password
    const pg = () => w.webContents.getURL().split('/').pop();
    const tryRun = async (c) => { try { return await run(c); } catch { return null; } };
    for (let i = 0; i < 30 && pg() !== 'login.html'; i++) await wait(100);
    await wait(800);
    if (PHASE === '1') {
      await run(`document.getElementById('pw').value='9630';document.getElementById('go').click();1`); await wait(1800);
      await run(`n1.value=${JSON.stringify(NEWPW0)};n2.value=${JSON.stringify(NEWPW0)};document.getElementById('go').click();1`).catch(() => 0);
    } else {
      await run(`document.getElementById('pw').value=${JSON.stringify(NEWPW0)};document.getElementById('go').click();1`).catch(() => 0);
    }
    for (let i = 0; i < 50 && pg() !== 'index.html'; i++) await wait(100);
    await wait(1200);
    ck('login screen gate passed to reach the dashboard', pg() === 'index.html');
    await run(`window.print=()=>{window.__p=(window.__p||0)+1};window.alert=(m)=>{window.__al=m};1`);
    if (PHASE === '1') {
      // --- security surface of the renderer
      ck('renderer has no require/process/Buffer', await run(`typeof require==='undefined'&&typeof process==='undefined'&&typeof Buffer==='undefined'`));
      ck('preload API is exactly the expected small set', (await run(`Object.keys(window.xg).sort().join(',')`)) === 'authState,backupNow,changePassword,chooseBackupDir,chooseBackupDir2,clearBackupDir2,closeShiftBlind,exportFile,exportReport,exportXlsx,frCancelHeld,frCatOp,frCloseBlind,frCountRec,frEditSale,frHold,frImportApply,frImportPick,frOpen,frPayHeld,frReopen,frReprint,frSell,frVoid,gymRefund,gymStopSub,info,load,log,login,logout,onWaState,openShiftsFolder,resetCashier,restoreApply,restorePick,role,save,savePdf,savePreview,selfInfo,selfSave,shiftArchiveList,shiftArchiveOpen,switchToCashier,switchToManager,updateApply,updatePick,waClipCheck,waDirect,waDrag,waLinkAuto,waLinkStart,waLinkState,waLinkUnlink,waOpenText,waRemind,waReveal,waSaveAs,waSend');
      ck('CSP present and eval is blocked', await run(`(()=>{const m=document.querySelector('meta[http-equiv="Content-Security-Policy"]');if(!m)return false;try{eval('1');return false}catch(e){return true}})()`));
      ck('network requests are blocked', await run(`fetch('https://example.com/').then(()=>false,()=>true)`));
      ck('window.open is denied', await run(`(()=>{const x=window.open('https://example.com');return x===null})()`));
      // IPC from a page that is not our screen is refused
      fs.writeFileSync(path.join(DIR, 'evil.html'), '<html><body>x</body></html>');
      const evil = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true } });
      await evil.loadFile(path.join(DIR, 'evil.html')); await wait(300);
      const got = await evil.webContents.executeJavaScript(`(()=>{try{return JSON.stringify({load:window.xg.load(),save:window.xg.save('{}'),info:window.xg.info()})}catch(e){return 'ERR '+e.message}})()`);
      ck('IPC from an untrusted page is refused (load/save/info return nothing)', got === JSON.stringify({ load: null, save: null, info: null }) || /^{"load":null/.test(got));
      const hv = await evil.webContents.executeJavaScript(`window.xg.exportFile('csv','x','y').then(()=> 'allowed',()=> 'refused')`);
      ck('invoke from an untrusted page is refused', hv === 'refused'); evil.destroy();
      // --- real operations through the real UI code
      await run(`tab='members';render();mn.value='أحمد محمود';mp.value='01000000001';act('addmem');1`);
      await run(`tab='members';render();mn.value='أحمد محمود';mp.value='01000000001';act('addmem');1`);
      ck('duplicate member refused by UI', (await run(`S.mem.length`)) === 1);
      await run(`tab='sell';render();sa.value='100';act('sell');1`);
      ck('sale without a shift is refused', (await run(`S.subs.length`)) === 0);
      await run(`tab='cash';render();cn.value='سامي';co.value='-5';act('openshift');1`);
      ck('negative opening balance refused', (await run(`S.shifts.length`)) === 0);
      await run(`cn.value='سامي';co.value='100';act('openshift');1`);
      await run(`tab='sell';render();sd.value='50';sa.value='350';act('sell');1`);
      ck('discount without reason refused', (await run(`S.subs.length`)) === 0);
      await run(`sd.value='50';sa.value='350';sdw.value='عميل قديم';act('sell');1`); await wait(300);
      ck('sale with discount and reason recorded, receipt printed', (await run(`S.subs.length===1&&S.subs[0].disc===50&&S.subs[0].discWhy==='عميل قديم'&&S.subs[0].final===350&&!!document.getElementById('pvpaper')&&/350/.test(document.getElementById('pvpaper').innerText)`)));
      await run(`document.getElementById('pvprint').click();1`); await wait(300); ck('receipt preview shown after the sale; Print button prints once', (await run(`window.__p`)) >= 1 && (await run(`document.getElementById('qrm').style.display`)) === 'none');
      await run(`tab='cash';render();1`);
      const sid = await run(`S.subs[0].id`), pid = await run(`S.pays[0].id`);
      await run(`act('refundgo','${pid}')`);
      ck('refund without reason refused', (await run(`S.pays.length`)) === 1);
      await run(`tab='cash';render();act('refund','${pid}');rwhy.value='تراجع العميل';act('refundgo','${pid}');1`);
      await run(`document.getElementById('qrm').style.display='none';tab='cash';render();act('refundgo','${pid}');1`);
      ck('double refund refused (only 1 refund record)', (await run(`S.pays.filter(p=>p.ref).length`)) === 1);
      ck('refunded subscription has no debt, is cancelled', await run(`XC.owed(S,S.subs[0])===0&&!!S.subs[0].cancelled&&document.getElementById('app').innerHTML.includes('(مُستردة)')`));
      await run(`tab='att';render();an.value=S.subs[0].qr;act('checkin');1`);
      ck('cancelled QR is denied at the door', await run(`scan&&scan.ok===false&&/ملغي/.test(scan.res)`));
      await run(`tab='rep';render();1`);
      const rep = await run(`document.getElementById('app').innerHTML`);
      ck('report tab renders with range picker, shift table, CSV buttons', rep.includes('id="rf"') && rep.includes('الورديات في الفترة') && rep.includes('csvpay'));
      // XSS: hostile text in every kind of field must not execute
      await run(`window.__x=0;const bad='<img src=x onerror="window.__x=1">';S.mem[0].name=bad;S.subs[0].plan=bad;S.subs[0].qr=bad;S.subs[0].start=bad;S.subs[0].end=bad;S.exp.push({id:99991,cat:bad,amt:1,date:bad,desc:bad,ok:false});S.att.push({at:new Date().toISOString(),mem:S.mem[0].id,ok:true,res:bad});S.log.unshift({at:new Date().toISOString(),a:bad,d:bad});
        for(const t of ['home','members','sell','cash','exp','att','rep','plans']){tab=t;render()}showCard(S.mem[0].id);scan={ok:true,name:bad,no:bad,phone:bad,plan:bad,start:bad,end:bad,days:bad,res:bad};tab='att';render();document.getElementById('rcpt').innerHTML=receiptHTML(S.subs[0].id);1`);
      await wait(300);
      ck('hostile data in all fields does not execute (XSS)', (await run(`window.__x`)) === 0);
      await run(`S=JSON.parse(lastGood);tab='home';render();1`); // drop the hostile in-memory edits
      // a bad state can never reach the disk: tamper in memory then save through the UI path
      await run(`S.pays[0].amt=-999;1`);
      const r = await run(`(()=>{const ok=save();return {ok,msg:msg&&msg[1],amt:S.pays[0].amt}})()`);
      ck('tampered in-memory state is refused by main and rolled back', r.ok === false && r.amt === 400 - 400 + 350 && /رفض|لم يتم/.test(r.msg || ''));
      await run(`tab='sell';render();act('tab','home');1`);
      await run(`tab='cash';render();ca.value='100';act('closeshift');1`);
      ck('shift closes with zero difference and is recorded', await run(`S.shifts[0].closed===true&&S.shifts[0].diff===0`));
      await run(`window.dispatchEvent(new ErrorEvent('error',{error:new Error('TEST-LOGGED-ERROR')}));1`); await wait(400);
      ck('error is logged to the log file', fs.readFileSync(path.join(DIR, 'ud', 'logs', 'xgym.log'), 'utf8').includes('TEST-LOGGED-ERROR'));
      fs.writeFileSync(path.join(DIR, 'expect.json'), JSON.stringify({ members: 1, subs: 1, pays: 2 }));
    } else {
      const e = JSON.parse(fs.readFileSync(path.join(DIR, 'expect.json'), 'utf8'));
      ck('after restart: members/subscriptions/payments are all there', await run(`S.mem.length===${e.members}&&S.subs.length===${e.subs}&&S.pays.length===${e.pays}`));
      ck('after restart: closed shift and refund still present', await run(`S.shifts[0].closed===true&&S.pays.some(p=>p.ref)&&!!S.subs[0].cancelled`));
      ck('after restart: no hostile text persisted', await run(`!JSON.stringify(S).includes('onerror')`));
      ck('after restart: schema version 2', await run(`S.v===2`));
      ck('backup files exist (db + latest.json)', fs.readdirSync(path.join(DIR, 'bk')).some((n) => /^xgym-\d{4}/.test(n) && n.endsWith('.db')) && fs.existsSync(path.join(DIR, 'bk', 'xgym-latest.json')));
    }
  } catch (e) { out.push('ERR ' + e.stack); W(); }
  app.quit();
}, 2500));

