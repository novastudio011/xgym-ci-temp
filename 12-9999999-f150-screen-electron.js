// 1.5.0: real-screen fit check. Run under a 1366x768 virtual screen (Xvfb) WITHOUT resizing the window ourselves. XGYM_ROLE=manager|cashier
const { app, BrowserWindow, screen } = require('electron'); const fs = require('fs'); const path = require('path');
const DIR = process.env.XGYM_TEST_DIR; fs.mkdirSync(DIR, { recursive: true }); const ROLE = process.env.XGYM_ROLE || 'manager';
process.env.XGYM_DATA_DIR = path.join(DIR, 'data'); process.env.XGYM_BACKUP_DIR = path.join(DIR, 'bk'); app.setPath('userData', path.join(DIR, 'ud')); process.env.XGYM_NO_WA_AUTOSTART = '1'; process.env.XGYM_TEST_NOOPEN = '1';
app.whenReady().then(() => { require('../main.js'); setTimeout(main, 1500); });
const out = []; const R = path.join(DIR, 'screen-result.txt'); const W = () => fs.writeFileSync(R, out.join('\n'));
const ck = (n, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + '[' + ROLE + '] ' + n); W(); }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents; const run = (cd) => wc.executeJavaScript(cd, true); const page = () => wc.getURL().split('/').pop();
  const waitPage = async (p) => { for (let i = 0; i < 80; i++) { if (page() === p) { await wait(900); return true; } await wait(100); } return false; };
  try {
    const d = screen.getPrimaryDisplay(); const wa = d.workArea; out.push('SCREEN ' + d.size.width + 'x' + d.size.height + ' workArea ' + wa.width + 'x' + wa.height + ' scale ' + d.scaleFactor); W();
    await waitPage('login.html');
    const acct = ROLE === 'manager' ? ['admin', '9630'] : ['S3', '2580'];
    // login screen itself must fit
    const lg = await run(`(()=>{const b=document.getElementById('go').getBoundingClientRect();return {bottom:Math.round(b.bottom),right:Math.round(b.right),h:innerHeight,w:innerWidth}})()`);
    ck('login button visible without scrolling ' + JSON.stringify(lg), lg.bottom <= lg.h && lg.right <= lg.w);
    await run(`document.getElementById('acct').value='${acct[0]}';document.getElementById('pw').value='${acct[1]}';document.getElementById('go').click();1`); await wait(1800);
    const f = await run(`(()=>{const b=document.getElementById('go').getBoundingClientRect();return {first:getComputedStyle(document.getElementById('s2')).display,bottom:Math.round(b.bottom),h:innerHeight}})()`);
    ck('first login forces a password change step ' + JSON.stringify(f), f.first === 'block');
    ck('change-password button visible without scrolling', f.bottom <= f.h);
    await run(`n1.value='New#Pass2026x';n2.value='New#Pass2026x';document.getElementById('go').click();1`).catch(() => 0);
    ck('signed in', await waitPage('index.html'));
    const b = w.getBounds(); ck('window fits the work area ' + JSON.stringify(b) + ' vs ' + wa.width + 'x' + wa.height, b.x >= wa.x - 8 && b.y >= wa.y - 8 && b.x + b.width <= wa.x + wa.width + 8 && b.y + b.height <= wa.y + wa.height + 8);
    out.push('INFO maximized=' + w.isMaximized() + ' (a real Windows desktop maximizes on screens up to 1500x850; the virtual screen has no window manager)'); W();
    await run(`window.print=()=>{};window.confirm=()=>true;window.alert=()=>{};1`);
    const tabs = await run(`TABS.map(t=>t[0])`);
    for (const t of tabs) {
      await run(`tab='${t}';render();1`); await wait(450);
      const r = await run(`(()=>{
        const vw=innerWidth,vh=innerHeight;const bad=[];let n=0;
        const nav=[...document.querySelectorAll('[data-a="tab"]')];const tabsBox=document.querySelector('nav .navtabs');let navBad=0;
        for(const e of nav){ if(e.getBoundingClientRect().width<2){navBad++;continue;} e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); if(r.width<2||r.top<-1||r.bottom>vh+1||r.right>vw+1||r.left<-1)navBad++; }
        if(tabsBox)tabsBox.scrollTop=0;
        const actBad=[...document.querySelectorAll('nav button:not([data-a="tab"])')].filter(e=>{const r=e.getBoundingClientRect();return r.width<2||r.top<-1||r.bottom>vh+1||r.right>vw+1||r.left<-1}).length;
        const els=[...document.querySelectorAll('#app button,#app [data-a],#app input,#app select')].filter(e=>e.offsetParent!==null||getComputedStyle(e).position==='fixed');
        for(const e of els){n++;e.scrollIntoView({block:'center',inline:'center'});const r=e.getBoundingClientRect();if(r.width<2||r.height<2)continue;if(r.left<-1||r.right>innerWidth+1||r.top<-1||r.bottom>innerHeight+1)bad.push((e.getAttribute('data-a')||e.id||e.tagName)+':'+Math.round(r.left)+','+Math.round(r.top)+','+Math.round(r.right)+','+Math.round(r.bottom));}
        window.scrollTo(0,0);
        return {n,navBad,actBad,tabsScroll:(tabsBox?tabsBox.scrollHeight>tabsBox.clientHeight+1:false),scrollY:Math.round(window.scrollY),bad:bad.slice(0,6),hscroll:document.documentElement.scrollWidth>vw+2,vw,vh};})()`);
      ck('tab ' + t + ': ' + r.n + ' controls reachable, no horizontal overflow, every nav tab reachable in the tab list, sidebar actions in view ' + JSON.stringify(r), r.bad.length === 0 && r.navBad === 0 && r.actBad === 0 && !r.hscroll);
    }
    const sh = await run(`(async()=>{const c=await new Promise(r=>r(document.querySelectorAll('[data-a="tab"]').length));return c})()`); ck('nav buttons found: ' + sh, sh >= 4);
  } catch (e) { out.push('FAIL script error: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); W(); }
  out.push('DONE'); W(); app.exit(0);
}
