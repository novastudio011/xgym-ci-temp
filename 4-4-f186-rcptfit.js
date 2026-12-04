// f187: the 80mm receipt must fit (no clip, no scrollbar, no dark total row) with the REAL stylesheet
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
const DIR = process.env.XGYM_TEST_DIR || '/tmp/rf'; fs.mkdirSync(DIR, { recursive: true });
const PAPER = process.env.PAPER || 'p80', WW = +(process.env.WW || 302);
const out = []; const rec = (ok, m, x) => out.push((ok ? 'PASS ' : 'FAIL ') + m + (x ? ' ' + JSON.stringify(x) : ''));
app.whenReady().then(async () => {
  try {
    const html = fs.readFileSync([path.join(__dirname,'app','index.html'),path.join(__dirname,'..','app','index.html')].find(p=>fs.existsSync(p)), 'utf8');
    const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    const rows = [['رقم الإيصال', '0000001'], ['التاريخ والوقت', '04/12/2026 20:43'], ['الكاشير', 'المدير العام'], ['العضو', 'هدى سد'], ['رقم العضوية', '1001'], ['الهاتف', '01099998888'], ['الباقة', 'شهري 30 يوم'], ['من', '04/12/2026'], ['إلى', '02/01/2027'], ['السعر', '400 ج.م'], ['الخصم (عرض الافتتاح)', '50 ج.م']];
    const body = '<div class="rlogo">X <b>GYM</b></div><div class="rc1">نظام الإدارة الداخلي · جاردينيا جمصة</div><div id="rcpt" class="'+PAPER+'" style="display:block"><table>' + rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('') + '<tr class="rtot"><td>الإجمالي</td><td>350 ج.م</td></tr><tr><td>دفعة (نقدي) 04/12/2026</td><td>350 ج.م</td></tr><tr><td>صافي المدفوع</td><td>350 ج.م</td></tr><tr><td>المتبقي</td><td>0 ج.م</td></tr></table><div class="rc1" style="margin:8px auto 2px;width:90px;height:90px;background:#000"></div><div class="rc1" style="font-size:.8em;direction:ltr">XG1001-QX7JTPEYCE</div><div class="rc1" style="font-size:.8em;margin-top:6px">كود QR ده لدخول الجيم خلال فترة الاشتراك<br>إيصال داخلي، ليس فاتورة ضريبية<br>شكرًا لزيارتكم</div></div>';
    fs.writeFileSync(path.join(DIR, 'r.html'), `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`);
    const w = new BrowserWindow({ show: false, width: WW, height: 700, webPreferences: { offscreen: false } });
    await w.loadFile(path.join(DIR, 'r.html')); await new Promise(r => setTimeout(r, 800));
    const m = await w.webContents.executeJavaScript(`(()=>{const e=document.getElementById('rcpt');const t=e.querySelector('table');const tot=e.querySelector('.rtot td');const cs=getComputedStyle(t);let over=0;e.querySelectorAll('td').forEach(td=>{if(td.scrollWidth>td.clientWidth+1)over++});return {box:e.clientWidth,sw:e.scrollWidth,tdisp:cs.display,tsw:t.scrollWidth,tcw:t.clientWidth,bg:getComputedStyle(tot).backgroundColor,over}})()`);
    fs.writeFileSync(path.join(DIR, 'shot-'+PAPER+'.png'), (await w.webContents.capturePage()).toPNG());
    rec(m.tdisp === 'table', 'receipt table is a real table (not display:block)', m);
    rec(m.sw <= m.box + 1, 'receipt content fits its box ('+PAPER+')', m);
    rec(m.over === 0, 'no cell overflows', m);
    if (PAPER === 'pa5' || PAPER === 'pa4') {
      const size = PAPER === 'pa5' ? 'A5' : 'A4';
      await w.webContents.executeJavaScript(`(()=>{const st=document.createElement('style');st.textContent='@page{size:${size};margin:2mm}';document.head.appendChild(st);return 1})()`);
      const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      rec(pages === 1, 'harness: one page (' + size + '; QA saw 2 pages in the real print preview, not reproduced here)', { pages });
    }
    rec(m.bg === 'rgb(255, 255, 255)', 'total row is white for print', m);
  } catch (e) { out.push('FAIL script error: ' + e.message); }
  fs.writeFileSync(path.join(DIR, 'rf-result-'+PAPER+'.txt'), out.join('\n') + '\nDONE'); console.log(out.join('\n')); app.exit(0);
});
