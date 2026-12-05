// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// X GYM desktop app: data in a real SQLite file, scheduled backups to one or two folders. The window itself is offline; only the optional WhatsApp link (main process) uses the network.
const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard, nativeImage, shell, ClipboardItem } = require('electron');
const path = require('path');
const fs = require('fs');

const curVer = () => (global.__XG_BOOT && global.__XG_BOOT.ver) || require('electron').app.getVersion();
const UPDKEY = () => { try { const p = process.env.XGYM_UPD_PUBKEY && fs.existsSync(path.join(__dirname, 'test', 'actseed.js')) ? process.env.XGYM_UPD_PUBKEY : path.join(__dirname, 'update-pub.pem'); return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const markHealthy = () => { try { const b = global.__XG_BOOT; if (!b || !b.ver) return; const st = JSON.parse(fs.readFileSync(b.file, 'utf8')); if (!st.healthy) { st.healthy = true; st.tried = 0; fs.writeFileSync(b.file, JSON.stringify(st)); } } catch {} };
const DOCS = () => app.getPath('documents');
const DATA_DIR = () => process.env.XGYM_DATA_DIR || path.join(DOCS(), 'XGYM-Data');
const DB_FILE = () => path.join(DATA_DIR(), 'xgym.db');
const CFG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const DEFAULT_BK = () => process.env.XGYM_BACKUP_DIR || path.join(DOCS(), 'X GYM Backups');

const os = require('os');
const crypto = require('crypto');
const LOG_FILE = () => path.join(app.getPath('userData'), 'logs', 'xgym.log');
function log(msg) {
  try {
    const f = LOG_FILE(); fs.mkdirSync(path.dirname(f), { recursive: true });
    try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, `${new Date().toISOString()} ${msg}\n`);
  } catch {}
}
process.on('uncaughtException', (e) => log('uncaughtException ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => log('unhandledRejection ' + (e && e.stack || e)));
let store, cfg = {}, win;
const XC = require('./app/core.js');
const { Store } = require('./store.js');
const { Reminder } = require('./reminder.js');
const { Auth } = require('./auth.js');
let auth, wa;
const localDay = (d = new Date()) => XC.today(d); // Egypt day, same rule as the screen

function loadCfg() { try { cfg = JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')); } catch { cfg = {}; } }
function saveCfg() { fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true }); const f = CFG_FILE(); fs.writeFileSync(f + '.tmp', JSON.stringify(cfg)); fs.renameSync(f + '.tmp', f); }
const bkDir2 = () => (typeof cfg.backupDir2 === 'string' && cfg.backupDir2) || '';
const bkDir = () => (typeof cfg.backupDir === 'string' && cfg.backupDir) || DEFAULT_BK();
// builds the folder name + info record for the for-life shift archive from the newest closed shift (f169)
const shiftMetaFrom = (json) => {
  try {
    const S = JSON.parse(json); const cl = (S.shifts || []).filter((x) => x.closed); const sh = cl[cl.length - 1]; if (!sh || !sh.closedAt) return null;
    const d = new Date(sh.closedAt); if (isNaN(d)) return null;
    // f191: the shift archive folder uses the Cairo day and time, the same clock the rest of the app uses
    // (TZ Africa/Cairo) and the same day the shift Excel is filed under. Machine-local time split the folder
    // and its Excel into two different day folders on a PC whose timezone is not Cairo.
    const day = XC.dayOf(d);
    const hm = (String(XC.timeOf(d)).split(' ')[1] || '00:00').replace(':', '-');
    const ty = sh.type === 'evening' ? 'مسائية' : sh.type === 'morning' ? 'صباحية' : '';
    const name = ('وردية ' + (ty ? ty + ' ' : '') + hm + ' - ' + String(sh.cashier || '')).replace(/\s+/g, ' ').trim().slice(0, 80);
    const info = { id: sh.id, cashier: String(sh.cashier || ''), type: ty, opened: sh.opened || null, closedAt: sh.closedAt, expected: sh.expected == null ? null : sh.expected, actual: sh.actual == null ? null : sh.actual, diff: sh.diff == null ? null : sh.diff, note: String(sh.note || ''), summary: sh.summary || null };
    return { day, name, info };
  } catch { return null; }
};

function doBackup() {
  const r = store.doBackup();
  if (r.ok) { cfg.lastBackupAt = store.lastBackupAt; if (store.lastBackup2At) cfg.lastBackup2At = store.lastBackup2At; try { saveCfg(); } catch {} }
}

const info = () => ({ dataFile: DB_FILE(), backupDir: bkDir(), lastBackupAt: store.lastBackupAt || cfg.lastBackupAt || null, lastBackupErr: store.lastBackupErr, backupDir2: bkDir2(), lastBackup2At: store.lastBackup2At || cfg.lastBackup2At || null, lastBackup2Err: store.lastBackup2Err || '', version: curVer() });

// Only our own screen may talk to the main process.
const APP_PAGE = () => path.join(__dirname, 'app', 'index.html');
const LOGIN_PAGE = () => path.join(__dirname, 'app', 'login.html');
function fromPage(e, page) {
  try {
    const u = new URL(e.senderFrame.url);
    return u.protocol === 'file:' && path.resolve(decodeURIComponent(u.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) === path.resolve(page);
  } catch { return false; }
}
// data channels: only the dashboard page, and only after a successful login
const trusted = (e) => !!(auth && auth.authed && !auth.mustChange()) && fromPage(e, APP_PAGE());
const trustedLogin = (e) => fromPage(e, LOGIN_PAGE());
const isMgr = (e) => trusted(e) && auth.role === 'manager';
const isStaff = (e) => trusted(e) && (auth.role === 'manager' || auth.role === 'cashier'); // the fridge account never reaches a generic channel
const isFridge = (e) => trusted(e) && (auth.role === 'fridge' || auth.role === 'manager');
const isFridgePOS = (e) => trusted(e) && (auth.role === 'manager' || auth.role === 'fridge' || auth.role === 'cashier'); // 1.7.0: the cashier sells from the fridge too (sell / hold / pay held / reprint only)
const trustedAny = (e) => fromPage(e, LOGIN_PAGE()) || trusted(e);
const guardOn = (ch, fn, mgr) => ipcMain.on(ch, (e, ...a) => { if (!(mgr ? isMgr(e) : isStaff(e))) { e.returnValue = null; log('blocked IPC from untrusted sender on ' + ch); return; } fn(e, ...a); });
const guardHandle = (ch, fn, mgr) => ipcMain.handle(ch, (e, ...a) => { if (!(mgr ? isMgr(e) : isStaff(e))) { log('blocked IPC from untrusted sender on ' + ch); throw new Error('untrusted sender'); } return fn(e, ...a); });


// ---- cashier view: no expenses, audit log, closed shifts, shift cash; only what selling and collecting need
function redactForCashier(json) {
  if (!json) return json;
  const S = JSON.parse(json);
  S.exp = []; S.log = [];
  const open = (S.shifts || []).find((s) => !s.closed);
  S.shifts = open ? [{ id: open.id, cashier: open.cashier, type: open.type, open: 0, opened: open.opened, tx: [], closed: false }] : [];
  // the cashier runs the whole fridge (sell, shifts, catalog, import, stocktake) but never sees its money figures:
  // shift float/expected/actual/diff and stocktake prices are stripped before his screen gets the data
  if (S.fr && typeof S.fr === 'object') {
    S.fr.shifts = (S.fr.shifts || []).map((sh) => sh.closed
      ? { id: sh.id, cashier: sh.cashier, open: 0, opened: sh.opened, closed: true, closedAt: sh.closedAt }
      : { id: sh.id, cashier: sh.cashier, open: 0, opened: sh.opened, closed: false });
    S.fr.counts = (S.fr.counts || []).map((cn) => ({ id: cn.id, at: cn.at, applied: !!cn.applied, by: cn.by || '', rows: (cn.rows || []).map((r) => ({ item: r.item, name: r.name, expected: r.expected, counted: r.counted, diff: r.diff })) }));
  }
  S.pays = (S.pays || []).map((p) => { const q = { ...p }; delete q.shift; delete q.why; delete q.by; return q; });
  return JSON.stringify(S);
}
// ---- fridge view: only the fridge module, the receipt settings and a flag that a gym shift is open. No members, money, logs or shift figures.
function redactForFridge(json) {
  if (!json) return json;
  const S = JSON.parse(json);
  S.mem = []; S.subs = []; S.pays = []; S.att = []; S.exp = []; S.log = [];
  const open = (S.shifts || []).find((s) => !s.closed);
  S.shifts = open ? [{ id: open.id, cashier: open.cashier, type: open.type, open: 0, opened: open.opened, tx: [], closed: false }] : [];
  if (S.fr && typeof S.fr === 'object') {
    delete S.fr.lastImport; // the undo snapshot stays with the manager
    S.fr.shifts = (S.fr.shifts || []).map((sh) => sh.closed
      ? { id: sh.id, cashier: sh.cashier, open: 0, opened: sh.opened, closed: true, closedAt: sh.closedAt }
      : { id: sh.id, cashier: sh.cashier, open: 0, opened: sh.opened, closed: false });
    S.fr.counts = (S.fr.counts || []).map((cn) => ({ id: cn.id, at: cn.at, applied: !!cn.applied, by: cn.by || '', rows: (cn.rows || []).map((r) => ({ item: r.item, name: r.name, expected: r.expected, counted: r.counted, diff: r.diff })) })); // stocktake prices stay with the manager (Dec 3 decision: no fridge money figures)
  }
  return JSON.stringify(S);
}
// the cashier's screen may only ADD members, subscriptions, payments, attendance and open a shift. Everything else is kept from the stored data.
function mergeCashier(storedJson, submittedJson) {
  if (typeof submittedJson !== 'string' || submittedJson.length > 200 * 1024 * 1024) throw new Error('بيانات غير صحيحة');
  const cur = JSON.parse(storedJson), sub = JSON.parse(submittedJson), out = JSON.parse(storedJson);
  const ids = (a) => new Set((a || []).map((x) => x.id));
  const openStored = (cur.shifts || []).find((s) => !s.closed);
  // members: the cashier may add, edit name/phone, set or remove a photo, archive/delete a member (same rules as the manager: no active subscription, no financial history lost) and restore an archived one
  const subMem = Array.isArray(sub.mem) ? sub.mem : [], curIds = ids(cur.mem);
  const dayNow = XC.today(new Date()), nowIso0 = new Date().toISOString(), deny = () => { throw new Error('عملية غير مسموحة للكاشير'); };
  const hasActive = (id) => (cur.subs || []).some((x) => x.mem === id && !x.cancelled && !x.frozen && x.end >= dayNow);
  const hasHist = (id) => (cur.subs || []).some((x) => x.mem === id) || (cur.att || []).some((a) => a.mem === id);
  const keptMem = [];
  for (const x of cur.mem) {
    const y = subMem.find((z) => z.id === x.id);
    if (!y) { if (x.archived || hasHist(x.id) || hasActive(x.id)) deny(); continue; } // removed: only a member with no history at all can disappear; others must be archived
    const q = { ...x, name: y.name, phone: y.phone };
    if ((y.photo || null) !== (x.photo || null)) { if (y.photo == null) delete q.photo; else if (XC.validPhoto(y.photo)) q.photo = y.photo; else deny(); }
    if (y.archived && !x.archived) { const why = String((y.archived && y.archived.why) || '').trim().slice(0, 200); if (!why || hasActive(x.id)) deny(); q.archived = { at: nowIso0, why }; }
    else if (!y.archived && x.archived) { if (cur.mem.some((o) => o.id !== x.id && !o.archived && String(o.name).toLowerCase() === String(x.name).toLowerCase() && o.phone === x.phone)) deny(); delete q.archived; }
    keptMem.push(q);
  }
  out.mem = [...keptMem, ...subMem.filter((z) => !curIds.has(z.id)).map((z) => { const q = { ...z }; delete q.archived; if (q.photo != null && !XC.validPhoto(q.photo)) delete q.photo; return q; })];
  const oldSubs = ids(cur.subs); const inSub = [];
  out.subs = [...cur.subs, ...(sub.subs || []).filter((s) => !oldSubs.has(s.id)).map((s) => {
    const q = { ...s }; delete q.cancelled; delete q.frozen; delete q.waived;
    // a new subscription must match an ACTIVE plan exactly (name, price, duration); the cashier cannot invent or change a plan
    const pl = (cur.plans || []).find((p) => p.id === q.planId);
    if (!pl || pl.active === false || pl.name !== q.plan || pl.price !== q.price || (pl.sessions || 0) !== (q.sessions || 0) || !XC.isDate(q.start) || q.end !== XC.addDays(q.start, pl.days - 1)) throw new Error('عملية غير مسموحة للكاشير');
    // server-side rules a modified screen must not be able to skip
    const nowIso = new Date().toISOString(), day = XC.today(new Date());
    const maxPct = cur.settings && cur.settings.maxDiscPct != null ? cur.settings.maxDiscPct : 20;
    if (q.promo !== undefined && q.promo !== null) {
      // an offer: must be a real, active, in-date offer from the manager that fits this plan, and the discount must be exactly what it gives
      const pdx = XC.promoDiscount(cur, q.promo, pl, day);
      if (!pdx.ok || q.disc !== pdx.val || q.promoName !== pdx.name || q.discWhy !== 'عرض: ' + pdx.name) throw new Error('عملية غير مسموحة للكاشير');
    } else if (!(typeof q.disc === 'number') || q.disc < 0 || q.disc > Math.round(pl.price * maxPct) / 100) throw new Error('عملية غير مسموحة للكاشير');
    if (q.promo === undefined && q.promoName !== undefined) throw new Error('عملية غير مسموحة للكاشير');
    if (q.disc > 0 && !(typeof q.discWhy === 'string' && q.discWhy.trim())) throw new Error('عملية غير مسموحة للكاشير');
    if (Math.abs(XC.diffDays(q.start, day)) > 366) throw new Error('عملية غير مسموحة للكاشير');
    if (XC.overlaps({ subs: cur.subs.concat(inSub) }, q.mem, q.start, q.end)) throw new Error('عملية غير مسموحة للكاشير');
    inSub.push(q);
    q.at = nowIso; q.created = day; q.cashier = openStored ? openStored.cashier : 'S3';
    return q; })];
  const oldPays = ids(cur.pays), openNow = openStored || (sub.shifts || []).find((s) => !s.closed);
  const newPays = (sub.pays || []).filter((p) => !oldPays.has(p.id));
  for (const p of newPays) if (!(typeof p.amt === 'number' && p.amt > 0) || p.ref) throw new Error('عملية غير مسموحة للكاشير');
  out.pays = [...cur.pays, ...newPays.map((p) => ({ ...p, at: new Date().toISOString(), shift: openNow ? openNow.id : p.shift }))];
  const oldAtt = ids(cur.att); out.att = [...cur.att, ...(Array.isArray(sub.att) ? sub.att.slice(cur.att.length).slice(0, 200) : []).map((x) => ({ at: new Date().toISOString(), mem: x && x.mem, ok: !!(x && x.ok), res: String((x && x.res) || '').slice(0, 200), ...(x && Number.isInteger(x.sub) ? { sub: x.sub } : {}) }))];
  if (!openStored) { const ns = (sub.shifts || []).find((s) => !s.closed && !ids(cur.shifts).has(s.id)); if (ns) { if (ns.cashier !== 'S3') throw new Error('عملية غير مسموحة للكاشير'); if (ns.type !== 'morning' && ns.type !== 'evening') throw new Error('عملية غير مسموحة للكاشير'); out.shifts = [...cur.shifts, { id: ns.id, cashier: 'S3', type: ns.type, open: ns.open, opened: ns.opened, tx: [], closed: false }]; } }
  for (const k of ['seq', 'nm', 'rno']) out[k] = Math.max(cur[k] || 0, sub[k] || 0);
  const oldLog = cur.log || []; const added = (sub.log || []).filter((l) => l && typeof l.a === 'string').slice(0, 50).map((l) => ({ at: String(l.at || ''), a: String(l.a).slice(0, 60), d: String(l.d || '').slice(0, 200) + ' [S3]' }));
  out.log = [...added, ...oldLog].slice(0, 5000);
  return JSON.stringify(out);
}

const showLoginDirect = () => { if (win && !win.isDestroyed()) win.loadFile(LOGIN_PAGE()); };
function createWindow() {
  const wa_ = require('electron').screen.getPrimaryDisplay().workArea; const ww = Math.min(1280, wa_.width), hh = Math.min(800, wa_.height);
  win = new BrowserWindow({
    x: wa_.x + Math.max(0, Math.round((wa_.width - ww) / 2)), y: wa_.y + Math.max(0, Math.round((wa_.height - hh) / 2)), width: ww, height: hh, minWidth: Math.min(900, wa_.width), minHeight: Math.min(560, wa_.height), show: false, autoHideMenuBar: true, backgroundColor: '#0B0B0C', title: 'X GYM',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, devTools: false },
  });
  win.once('ready-to-show', () => { try { const a = require('electron').screen.getPrimaryDisplay().workArea; if (a.width <= 1500 || a.height <= 850) win.maximize(); } catch {} win.show(); });
  win.webContents.on('render-process-gone', (_e, d) => { log('render-process-gone ' + d.reason); if (!win.isDestroyed()) win.reload(); });
  win.webContents.on('unresponsive', () => {
    log('window unresponsive');
    const c = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['انتظار', 'إعادة تحميل'], message: 'البرنامج لا يستجيب. بياناتك محفوظة. تريد إعادة تحميل الشاشة؟' });
    if (c === 1) win.reload();
  });
  win.webContents.on('did-finish-load', () => { markHealthy(); try { const u = win.webContents.getURL(); if ((!auth.authed || auth.mustChange()) && u.endsWith('index.html')) showLoginDirect(); } catch {} });
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load ' + code + ' ' + desc));
  win.loadFile(LOGIN_PAGE());
  // never navigate away or open outside pages
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { if (auth) auth.authed = false; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    loadCfg();
    if (fs.existsSync(path.join(__dirname, 'test', 'actseed.js'))) { try { require('./test/actseed.js')(DATA_DIR()); } catch {} } // test tree only: the shipped app has no test/ folder
    const ses = require('electron').session.defaultSession;
    ses.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write')); // only: lets the app put the card PICTURE on the clipboard
    ses.setPermissionCheckHandler((_w, p) => p === 'clipboard-sanitized-write');
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] }, (_d, cb) => cb({ cancel: true }));
    app.on('web-contents-created', (_e, c) => { c.on('will-attach-webview', (ev) => ev.preventDefault()); c.on('will-navigate', (ev) => ev.preventDefault()); c.setWindowOpenHandler(() => ({ action: 'deny' })); });
    auth = new Auth({ file: path.join(app.getPath('userData'), 'auth.json'), log }); auth.load();
    store = new Store({ dataDir: DATA_DIR(), backupDir: bkDir, backupDir2: bkDir2, log, appVersion: curVer() });
    let initial = null;
    try { initial = store.open(); } catch (e) {
      dialog.showErrorBox('X GYM', 'تعذر فتح ملف البيانات:\n' + DB_FILE() + '\n' + e.message);
      app.quit(); return;
    }
    if (store.damaged) dialog.showMessageBox({ type: 'warning', message: 'ملف البيانات فيه مشكلة في الفحص الداخلي. اتحفظت نسخة منه جنب الملف الأصلي. خد نسخة احتياطية وكلم الدعم.' });
    // f190: Excel file for every closed shift (gym and fridge). Runs after a successful save; a failure only logs, it never blocks or undoes the close.
    const shiftKeys = (S) => { const o = []; for (const x of (S.shifts || [])) if (x.closed) o.push(['gym', x.id, x.closedAt]); for (const x of ((S.fr && S.fr.shifts) || [])) if (x.closed) o.push(['fr', x.id, x.closedAt]); return o; };
    const xlDone = new Set(); try { for (const k of shiftKeys(JSON.parse(store.readState() || '{}'))) xlDone.add(k.join('|')); } catch {}
    const shiftExcel = (json) => {
      try {
        const S = JSON.parse(json);
        for (const k of shiftKeys(S)) {
          const key = k.join('|'); if (xlDone.has(key)) continue; xlDone.add(key);
          try {
            const x = XC.shiftXlsx(S, k[0], k[1]); if (!x) continue;
            const buf = require('./frxlsx.js').writeXlsx(x.sheets);
            const r = store.shiftExcelWrite(x.day, (x.kind === 'fridge' ? 'fridge-shift-' : 'gym-shift-') + x.id + (x.type ? '-' + x.type : '') + '-' + x.day, buf);
            if (!r.ok) log('shift excel not saved: ' + r.error);
          } catch (e) { log('shift excel error: ' + (e.message || e)); }
        }
      } catch (e) { log('shift excel error: ' + (e.message || e)); }
    };
    let closedN = null; try { closedN = (JSON.parse(store.readState() || '{}').shifts || []).filter((s) => s.closed).length; } catch {}
    // direct WhatsApp link (unofficial WhatsApp Web protocol); main process only, the app window stays offline
    const { WaLink } = require('./wa');
    wa = new WaLink({ dir: path.join(app.getPath('userData'), 'wa-session'), settingsFile: path.join(app.getPath('userData'), 'wa-settings.json'), log,
      loader: global.__XG_WA_LOADER || (() => import('@whiskeysockets/baileys')), onState: (st) => { try { if (win && !win.isDestroyed()) win.webContents.send('xg:waState', st); } catch {} } });
    if (wa.hasSession() && !process.env.XGYM_NO_WA_AUTOSTART) wa.start();
    const reminder = new Reminder({ wa, readState: () => store.readState(), ledgerFile: path.join(app.getPath('userData'), 'wa-reminded.json'), log, gap: global.__XG_REMIND_GAP });
    global.__XG_REMINDER = reminder; reminder.start(); setTimeout(() => reminder.runOnce().catch(() => {}), 120000).unref();
    let pending = null; // a restore file that passed validation, waiting for the user's confirmation
    // auth channels (the password never goes anywhere except into these handlers)
    const showApp = () => { if (win && !win.isDestroyed()) win.loadFile(APP_PAGE()); };
    const showLogin = () => { if (win && !win.isDestroyed()) win.loadFile(LOGIN_PAGE()); };
    ipcMain.handle('xg:login', (e, u, p) => { if (!trustedLogin(e)) { log('blocked IPC from untrusted sender on xg:login'); throw new Error('untrusted sender'); } const r = auth.login(u, p); if (r.ok && !r.mustChange) setTimeout(showApp, 50); return r; });
    ipcMain.handle('xg:switchToCashier', (e) => { if (!trusted(e) || auth.role !== 'manager') { log('blocked IPC on xg:switchToCashier'); throw new Error('untrusted sender'); } const r = auth.switchToCashier(); if (r.ok) setTimeout(showApp, 50); return { ok: r.ok }; });
    ipcMain.handle('xg:switchToManager', (e, pw) => { if (!trusted(e) || auth.role !== 'cashier') { log('blocked IPC on xg:switchToManager'); throw new Error('untrusted sender'); } const r = auth.login('admin', pw); if (r.ok && !r.mustChange) setTimeout(showApp, 50); else if (r.ok) { auth.logout(); setTimeout(showLogin, 50); } return { ok: r.ok, error: r.error }; });
    ipcMain.handle('xg:authState', (e) => { if (!trustedAny(e)) throw new Error('untrusted sender'); return auth.state(); });
    ipcMain.handle('xg:logout', (e) => { if (!trusted(e) && !trustedLogin(e)) throw new Error('untrusted sender'); const r = auth.logout(); setTimeout(showLogin, 50); return r; });
    ipcMain.handle('xg:changePassword', (e, a, b, c) => { if (!(auth.authed && (trustedLogin(e) || trusted(e)))) { log('blocked IPC from untrusted sender on xg:changePassword'); throw new Error('untrusted sender'); } const wasForced = auth.mustChange(); const r = auth.changePassword(a, b, c); if (r.ok && wasForced && trustedLogin(e)) setTimeout(showApp, 50); return r; });
    ipcMain.on('xg:load', (e) => { if (!trusted(e)) { e.returnValue = null; log('blocked IPC from untrusted sender on xg:load'); return; } let r = null; try { r = store.readState(); } catch {} r = r || initial; e.returnValue = auth.role === 'manager' ? r : auth.role === 'fridge' ? redactForFridge(r) : redactForCashier(r); }); // always the current stored state
    ipcMain.on('xg:save', (e, json) => {
      if (!isStaff(e)) { e.returnValue = null; log('blocked IPC from untrusted sender on xg:save'); return; } // the fridge account can never write through the generic channel
      try {
        const next = auth.role === 'manager' ? json : mergeCashier(store.readState() || JSON.stringify(XC.newState()), json);
        const res = store.save(next); e.returnValue = res;
        if (res && res.ok === false) log('save failed: ' + String(res.error || '').slice(0, 300)); // every save failure lands in xgym.log with a timestamp
        if (res.ok) { try { const n = (JSON.parse(next).shifts || []).filter((s) => s.closed).length; if (closedN !== null && n > closedN) { store.shiftBackup(); const m = shiftMetaFrom(next); if (m) store.shiftFolderBackup(m); } closedN = n; } catch {} shiftExcel(next); }
      } catch (err) { e.returnValue = { ok: false, error: String(err.message || err) }; }
    });
    // cashier closes his own shift without seeing expected cash or the difference
    guardHandle('xg:closeShiftBlind', (e, actual, note) => {
      if (auth.role !== 'cashier') throw new Error('not allowed');
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); const sh = S.shifts.find((s) => !s.closed);
      if (!sh) return { ok: false, error: 'لا توجد وردية مفتوحة' };
      if (sh.cashier !== 'S3') return { ok: false, error: 'هذه الوردية ليست وردية الكاشير. اطلب من المدير إغلاقها.' };
      const ctx = { now: new Date(), rand: (n) => crypto.randomBytes(n) };
      let r = XC.closeShift(S, { actual: String(actual == null ? '' : actual), note: String(note || '') }, ctx);
      if (!r.ok && /فرق/.test(r.error || '')) r = XC.closeShift(S, { actual: String(actual), note: 'إغلاق بواسطة الكاشير (فرق يراجعه المدير)' }, ctx);
      if (!r.ok) return { ok: false, error: r.error };
      const sv = store.save(JSON.stringify(S)); if (sv.ok) { store.shiftBackup(); const m = shiftMetaFrom(JSON.stringify(S)); if (m) store.shiftFolderBackup(m); closedN = S.shifts.filter((s) => s.closed).length; shiftExcel(JSON.stringify(S)); } return sv.ok ? { ok: true } : { ok: false, error: sv.error };
    });
    // gym cashier corrections while the manager is absent: refund or stop a subscription. Each re-checks the rules in the main process
    // on the stored state, needs a reason, and is stamped [S3] in the audit log so the manager sees who did it.
    const gymCtx = () => ({ now: new Date(), rand: (n) => crypto.randomBytes(n) });
    const gymRun = (fn) => {
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState()));
      const r = fn(S); if (!r.ok) return { ok: false, error: r.error };
      if (auth.role !== 'manager' && S.log[0]) S.log[0].d += ' [S3]';
      const sv = store.save(JSON.stringify(S)); return sv.ok ? r : { ok: false, error: sv.error };
    };
    // manager-controlled cashier permissions: checked on the stored state, so a tampered screen cannot skip them
    const permGate = (key, amount) => {
      if (auth.role === 'manager') return null;
      let S; try { S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); } catch { return null; }
      if (!XC.cashPerm(S, key)) return { ok: false, error: 'المدير قفل الصلاحية دي. اطلب منه.' };
      const mx = XC.cashVoidMax(S); if (amount != null && mx > 0 && Number(amount) > mx && /^(frVoid|frEdit|gymRefund)$/.test(key)) return { ok: false, error: 'المبلغ أكبر من الحد المسموح للكاشير (' + mx + ' ج). اطلب المدير.' };
      return null;
    };
    const frSaleAmt = (id) => { try { const S = JSON.parse(store.readState()); const x = ((S.fr && S.fr.sales) || []).find((q) => q.id === Number(id)); return x ? Number(x.total) : null; } catch { return null; } };
    const gymPayAmt = (id) => { try { const S = JSON.parse(store.readState()); const x = (S.pays || []).find((q) => q.id === Number(id)); return x ? Number(x.amt) : null; } catch { return null; } };
    const gymStaff = (e) => trusted(e) && (auth.role === 'cashier' || auth.role === 'manager');
    ipcMain.handle('xg:gymRefund', (e, pay, why) => { if (!gymStaff(e)) { log('blocked IPC on xg:gymRefund'); throw new Error('untrusted sender'); } { const pg = permGate('gymRefund', gymPayAmt(pay)); if (pg) return pg; }
      return gymRun((S) => XC.refund(S, { pay: Number(pay), why: String(why == null ? '' : why) }, gymCtx())); });
    ipcMain.handle('xg:gymStopSub', (e, sub, why) => { if (!gymStaff(e)) { log('blocked IPC on xg:gymStopSub'); throw new Error('untrusted sender'); } { const pg = permGate('gymStop', null); if (pg) return pg; }
      return gymRun((S) => XC.stopSub(S, { sub: Number(sub), why: String(why == null ? '' : why) }, gymCtx())); });
    // ---- fridge cashier endpoints: each one re-checks the rules in the main process on the stored state, then saves. The fridge account never writes through xg:save.
    const frCtx = () => ({ now: new Date(), rand: (n) => crypto.randomBytes(n) });
    const frRun = (fn) => { // run a core op on the stored state and persist it
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState()));
      const r = fn(S); if (!r.ok) return { ok: false, error: r.error };
      const sv = store.save(JSON.stringify(S)); return sv.ok ? r : { ok: false, error: sv.error };
    };
    ipcMain.handle('xg:frOpen', (e, open) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frOpen'); throw new Error('untrusted sender'); }
      return frRun((S) => XC.frOpenShiftOp(S, { cashier: auth.user, open: String(open == null ? '' : open) }, frCtx())); });
    ipcMain.handle('xg:frSell', (e, lines) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frSell'); throw new Error('untrusted sender'); }
      const clean = (Array.isArray(lines) ? lines : []).slice(0, 60).map((l) => ({ id: Number(l && l.id), qty: Number(l && l.qty) }));
      return frRun((S) => XC.frSell(S, { lines: clean }, frCtx())); });
    ipcMain.handle('xg:frReprint', (e, id) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frReprint'); throw new Error('untrusted sender'); }
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); const F = XC.frEnsure(S);
      const sale = F.sales.find((x) => x.id === Number(id)); if (!sale) return { ok: false, error: 'الفاتورة غير موجودة' };
      if (auth.role === 'fridge') { const sh = F.shifts.find((x) => x.id === sale.shift); if (!sh || sh.closed) return { ok: false, error: 'إعادة الطباعة من وردية مقفولة للمدير فقط' }; } // the gym cashier can reprint too; the fridge account keeps the closed-shift restriction
      log('fridge reprint #' + sale.no + ' by ' + auth.user); S.log.unshift({ at: new Date().toISOString(), a: 'ثلاجة: إعادة طباعة فاتورة', d: '#' + sale.no + ' ' + sale.total + ' [' + auth.user + ']' });
      const sv = store.save(JSON.stringify(S)); return sv.ok ? { ok: true, sale } : { ok: false, error: sv.error }; });
    ipcMain.handle('xg:frHold', (e, lines) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frHold'); throw new Error('untrusted sender'); }
      const clean = (Array.isArray(lines) ? lines : []).slice(0, 60).map((l) => ({ id: Number(l && l.id), qty: Number(l && l.qty) }));
      return frRun((S) => XC.frHold(S, { lines: clean, by: auth.user }, frCtx())); });
    ipcMain.handle('xg:frPayHeld', (e, id) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frPayHeld'); throw new Error('untrusted sender'); }
      return frRun((S) => XC.frPayHeld(S, { id: Number(id) }, frCtx())); });
    // corrections the cashier may also make (manager absent): every one needs a reason and is stamped with the account name
    ipcMain.handle('xg:frVoid', (e, id, why) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frVoid'); throw new Error('untrusted sender'); } { const pg = permGate('frVoid', frSaleAmt(id)); if (pg) return pg; }
      return frRun((S) => XC.frVoid(S, { id: Number(id), why: String(why || ''), by: auth.user }, frCtx())); });
    ipcMain.handle('xg:frEditSale', (e, id, lines, why) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frEditSale'); throw new Error('untrusted sender'); } { const pg = permGate('frEdit', frSaleAmt(id)); if (pg) return pg; }
      const clean = (Array.isArray(lines) ? lines : []).slice(0, 60).map((l) => ({ id: Number(l && l.id), qty: Number(l && l.qty) }));
      return frRun((S) => XC.frEditSale(S, { id: Number(id), lines: clean, why: String(why || ''), by: auth.user }, frCtx())); });
    ipcMain.handle('xg:frCancelHeld', (e, id, why) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frCancelHeld'); throw new Error('untrusted sender'); } { const pg = permGate('frCancelHeld', null); if (pg) return pg; }
      return frRun((S) => XC.frCancelHeld(S, { id: Number(id), why: String(why || ''), by: auth.user }, frCtx())); });
    ipcMain.handle('xg:frReopen', (e, id, reason) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frReopen'); throw new Error('untrusted sender'); }
      return frRun((S) => XC.frReopenShift(S, { id: Number(id), reason: String(reason || ''), by: auth.user }, frCtx())); });
    // the fridge cashier closes his own shift without seeing expected cash or the difference (same rule as the gym cashier)
    ipcMain.handle('xg:frCloseBlind', (e, actual, note, allowHeld) => { if (!trusted(e) || (auth.role !== 'fridge' && auth.role !== 'cashier')) { log('blocked IPC on xg:frCloseBlind'); throw new Error('untrusted sender'); }
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); const sh = XC.frOpenShift(S);
      if (!sh) return { ok: false, error: 'لا توجد وردية ثلاجة مفتوحة' };
      let r = XC.frCloseShift(S, { actual: String(actual == null ? '' : actual), note: String(note || ''), allowHeld: !!allowHeld }, frCtx());
      if (!r.ok && r.held) return { ok: false, held: r.held, error: r.error }; // unpaid held invoices: the screen asks, then retries with allowHeld
      if (!r.ok && /فرق/.test(r.error || '')) r = XC.frCloseShift(S, { actual: String(actual), note: 'إغلاق بواسطة الكاشير (فرق يراجعه المدير)', allowHeld: !!allowHeld }, frCtx());
      if (!r.ok) return { ok: false, error: r.error };
      const sv = store.save(JSON.stringify(S)); return sv.ok ? { ok: true } : { ok: false, error: sv.error }; });
    // the fridge POS roles pick the products file (xlsx or csv); parsing happens here, the screen never touches the file system
    ipcMain.handle('xg:frImportPick', async (e) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frImportPick'); throw new Error('untrusted sender'); } // 1.7.0 (Dec 3 decision): the fridge cashier imports too
      const r = process.env.XGYM_TEST_PICKFILE ? { canceled: false, filePaths: [process.env.XGYM_TEST_PICKFILE] } : await dialog.showOpenDialog(win, { title: 'اختر ملف منتجات الثلاجة (Excel أو CSV)', properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      let buf; try { buf = fs.readFileSync(r.filePaths[0]); } catch (e2) { return { ok: false, errors: ['تعذر قراءة الملف: ' + e2.message] }; }
      return require('./frxlsx').parseProductFile(r.filePaths[0], buf); });
    // catalog, import and stocktake for every fridge POS role: the same core rules run on the stored state; new audit entries are stamped with the account name
    const frRunBy = (fn) => {
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); const n0 = S.log.length;
      const r = fn(S); if (!r.ok) return { ok: false, error: r.error };
      for (let i = 0; i < S.log.length - n0; i++) S.log[i].d += ' [' + auth.user + ']';
      const sv = store.save(JSON.stringify(S)); return sv.ok ? r : { ok: false, error: sv.error };
    };
    ipcMain.handle('xg:frCatOp', (e, op, i) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frCatOp'); throw new Error('untrusted sender'); } { const pg = permGate('frAddProduct', null); if (pg) return pg; }
      const p = i && typeof i === 'object' ? i : {};
      const clean = { id: Number(p.id), name: String(p.name == null ? '' : p.name).slice(0, 80), price: String(p.price == null ? '' : p.price).slice(0, 20), barcode: String(p.barcode == null ? '' : p.barcode).slice(0, 60), qty: String(p.qty == null ? '' : p.qty).slice(0, 10), why: String(p.why == null ? '' : p.why).slice(0, 120), active: !!p.active };
      if (op === 'add') return frRunBy((S) => XC.frAddItem(S, clean, frCtx()));
      if (op === 'edit') return frRunBy((S) => XC.frEditItem(S, clean, frCtx()));
      if (op === 'stock') return frRunBy((S) => XC.frStock(S, { id: clean.id, qty: clean.qty, mode: p.mode === 'add' ? 'add' : 'set', why: clean.why }, frCtx()));
      if (op === 'toggle') return frRunBy((S) => XC.frSetActive(S, clean, frCtx()));
      if (op === 'undo') return frRunBy((S) => XC.frUndoImport(S, frCtx()));
      return { ok: false, error: 'عملية غير معروفة' }; });
    ipcMain.handle('xg:frImportApply', (e, rows, stockMode, dry) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frImportApply'); throw new Error('untrusted sender'); } { const pg = permGate('frImport', null); if (pg) return pg; } // 1.7.0 (Dec 3 decision): the fridge cashier imports too
      const clean = (Array.isArray(rows) ? rows : []).slice(0, 3001).map((r) => ({ name: String(r && r.name != null ? r.name : '').slice(0, 80), price: String(r && r.price != null ? r.price : '').slice(0, 20), barcode: String(r && r.barcode != null ? r.barcode : '').slice(0, 60), qty: String(r && r.qty != null ? r.qty : '').slice(0, 10) }));
      if (dry) { const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); return XC.frImport(S, clean, frCtx(), { stockMode: stockMode === 'set' ? 'set' : 'add', dry: true }); }
      return frRunBy((S) => XC.frImport(S, clean, frCtx(), { stockMode: stockMode === 'set' ? 'set' : 'add' })); });
    // stocktake: the stored record keeps the manager's price values, but a non-manager gets the result back without any money figures
    ipcMain.handle('xg:frCountRec', (e, counts, apply) => { if (!isFridgePOS(e)) { log('blocked IPC on xg:frCountRec'); throw new Error('untrusted sender'); } { const pg = permGate('frStocktake', null); if (pg) return pg; }
      const clean = (Array.isArray(counts) ? counts : []).slice(0, 3001).map((r) => ({ id: Number(r && r.id), qty: String(r && r.qty != null ? r.qty : '').slice(0, 10) }));
      const r = frRunBy((S) => XC.frCount(S, { counts: clean, apply: !!apply, by: auth.user }, frCtx()));
      if (r.ok && auth.role !== 'manager') return { ok: true, rec: { id: r.rec.id, at: r.rec.at, applied: r.rec.applied, rows: r.rec.rows.map((x) => ({ item: x.item, name: x.name, expected: x.expected, counted: x.counted, diff: x.diff })) } };
      return r; });
    // WhatsApp hand-off: copy the QR picture to the clipboard, save a PNG copy, open wa.me with the ready text. The cashier presses Send himself.
    guardHandle('xg:waSend', async (_e, num, text, png, name, open) => {
      const ph = XC.waPhone(num);
      if (!ph.ok || ph.num !== String(num)) return { ok: false, error: 'رقم غير صالح' };
      if (typeof text !== 'string' || !text || text.length > 1000) return { ok: false, error: 'نص غير صالح' };
      if (typeof png !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length > 3e6) return { ok: false, error: 'صورة غير صالحة' };
      if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return { ok: false, error: 'اسم ملف غير صالح' };
      const out = { ok: true, copied: false, saved: null, opened: false };
      try { const img = nativeImage.createFromDataURL(png); if (img.isEmpty()) return { ok: false, error: 'الصورة فارغة' };
        try { const dir = path.join(app.getPath('pictures'), 'X-GYM-QR'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name + '.png'); fs.writeFileSync(f, img.toPNG()); out.saved = f; } catch (e) { log('wa png save failed ' + e.message); }
      } catch (e) { log('wa image failed ' + e.message); }
      try { await clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(png.split(',')[1], 'base64')], { type: 'image/png' }) })]); out.copied = true; } catch (e) { log('wa clipboard write failed ' + e.message); }
      if (open) {
        const url = 'https://wa.me/' + ph.num + '?text=' + encodeURIComponent(text); out.url = url;
        if (process.env.XGYM_TEST_NOOPEN) out.opened = true; else { try { await shell.openExternal(url); out.opened = true; } catch (e) { log('wa open failed ' + e.message); } }
      }
      log('whatsapp hand-off ' + name + ' saved=' + !!out.saved + ' opened=' + out.opened); // no phone number or message text in the log
      return out;
    });
    // card picture: save-as dialog, show in folder, drag into the chat (real file drag)
    const waFile = (name) => path.join(app.getPath('pictures'), 'X-GYM-QR', name + '.png');
    // save a picture of a preview (receipt / report) exactly as shown on screen
    guardHandle('xg:savePreview', async (e, kind, name, r) => {
      if (!['receipt', 'report'].includes(kind) || !/^[A-Za-z0-9-]{1,40}$/.test(name)) return null;
      const rect = { x: Math.max(0, r.x | 0), y: Math.max(0, r.y | 0), width: Math.min(4000, Math.max(1, r.width | 0)), height: Math.min(8000, Math.max(1, r.height | 0)) };
      const img = await e.sender.capturePage(rect); if (img.isEmpty()) return null;
      const dir = path.join(app.getPath('pictures'), 'X-GYM-' + (kind === 'receipt' ? 'Receipts' : 'Reports')); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, name + '.png'); fs.writeFileSync(f, img.toPNG()); shell.showItemInFolder && !process.env.XGYM_TEST_NOOPEN && shell.showItemInFolder(f); return f;
    });
    // report as a real PDF file, no printer needed: the print layout of the page (#rcpt) rendered by Chromium
    guardHandle('xg:savePdf', async (e, name) => {
      if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return null;
      const buf = await e.sender.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true }); if (!buf || buf.length < 500) return null;
      const dir = path.join(app.getPath('documents'), 'X-GYM-Reports'); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, name + '.pdf'); fs.writeFileSync(f, buf); shell.showItemInFolder && !process.env.XGYM_TEST_NOOPEN && shell.showItemInFolder(f); return f;
    }, true);
    guardHandle('xg:waReveal', (_e, name) => { if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return false; const f = waFile(name); if (!fs.existsSync(f)) return false; shell.showItemInFolder(f); return true; });
    guardHandle('xg:waSaveAs', async (_e, name) => {
      if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return null; const f = waFile(name); if (!fs.existsSync(f)) return null;
      const r = await dialog.showSaveDialog(win, { title: 'حفظ كارت العضو كصورة', defaultPath: path.join(app.getPath('desktop'), name + '.png'), filters: [{ name: 'PNG', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return null; fs.copyFileSync(f, r.filePath); return r.filePath;
    });
    guardOn('xg:waDrag', (e, name) => { try { if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return; const f = waFile(name); if (!fs.existsSync(f)) return; e.sender.startDrag({ file: f, icon: nativeImage.createFromPath(f).resize({ width: 128 }) }); } catch (x) { log('wa drag failed ' + x.message); } });
    // real check that a PICTURE is on the clipboard (Electron 45: the clipboard API is async, clipboard.write({image}) no longer exists)
    guardHandle('xg:waClipCheck', async () => { try { const it = await clipboard.read(); for (const i of it) if (i.types.includes('image/png')) { const b = await i.getType('image/png'); return b.size > 1000; } } catch (e) { log('clip check failed ' + e.message); } return false; });
    guardHandle('xg:waLinkState', () => wa.publicState());
    guardHandle('xg:waLinkStart', () => wa.start(), true);
    guardHandle('xg:waLinkUnlink', () => wa.unlink(), true);
    guardHandle('xg:waRemind', (_e, v) => { wa.setRemind(!!v); if (v) setTimeout(() => reminder.runOnce().catch(() => {}), 5000); return wa.publicState(); }, true);
    guardHandle('xg:waLinkAuto', (_e, v) => { wa.setAuto(!!v); return wa.publicState(); }, true);
    // direct send of the card picture to the member's WhatsApp (queued in order, no delay)
    guardHandle('xg:waDirect', async (_e, num, text, png, name) => {
      const ph = XC.waPhone(num);
      if (!ph.ok || ph.num !== String(num)) return { ok: false, error: 'رقم غير صالح' };
      if (typeof text !== 'string' || !text || text.length > 1000) return { ok: false, error: 'نص غير صالح' };
      if (typeof png !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length > 3e6) return { ok: false, error: 'صورة غير صالحة' };
      if (!/^[A-Za-z0-9-]{1,40}$/.test(name)) return { ok: false, error: 'اسم ملف غير صالح' };
      if (wa.state.status !== 'linked') return { ok: false, error: 'واتساب غير مربوط', code: 'unlinked' };
      const buf = Buffer.from(png.split(',')[1], 'base64'); if (buf.length < 100) return { ok: false, error: 'صورة فارغة' };
      return wa.send(ph.num, buf, text);
    });
    guardHandle('xg:resetCashier', (e, a, b, c) => auth.resetCashier(String(a), String(b), String(c)), true);
    guardOn('xg:log', (e, msg) => { if (typeof msg === 'string') log('renderer ' + msg.slice(0, 4000)); e.returnValue = null; });
    ipcMain.on('xg:info', (e) => { if (!trusted(e)) { e.returnValue = null; log('blocked IPC from untrusted sender on xg:info'); return; } e.returnValue = auth.role === 'manager' ? info() : { version: curVer(), noTour: !process.env.XGYM_FORCE_TOUR && !!(process.env.XGYM_NO_TOUR || process.env.XGYM_TEST_NOOPEN || process.env.XGYM_NO_WA_AUTOSTART), lastBackupAt: store.lastBackupAt || cfg.lastBackupAt || null, lastBackupErr: store.lastBackupErr ? 'تعذر أخذ النسخة الاحتياطية' : '', lastBackup2Err: store.lastBackup2Err ? 'تعذر النسخ الاحتياطي الثاني' : '' }; });
    ipcMain.on('xg:role', (e) => { if (!trusted(e)) { e.returnValue = null; return; } e.returnValue = auth.role; });
    guardHandle('xg:report', async () => {
      let tail = '(no log)';
      try { tail = fs.readFileSync(LOG_FILE(), 'utf8').split('\n').slice(-500).join('\n'); } catch {}
      let dbSize = '?'; try { dbSize = fs.statSync(DB_FILE()).size + ' bytes'; } catch {}
      const txt = ['X GYM error report (no member data included)', 'created: ' + new Date().toISOString(), 'app: ' + curVer(), 'electron: ' + process.versions.electron + ' node: ' + process.versions.node,
        'os: ' + os.type() + ' ' + os.release() + ' ' + os.arch(), 'data file: ' + DB_FILE() + ' (' + dbSize + ')', 'backup dir: ' + bkDir(), 'last backup ok: ' + (store.lastBackupAt || 'never'), 'last backup error: ' + (store.lastBackupErr || 'none'), '', '--- last 500 log lines ---', tail].join('\n');
      const r = await dialog.showSaveDialog(win, { title: 'حفظ تقرير الأخطاء', defaultPath: path.join(app.getPath('desktop'), 'xgym-report-' + localDay() + '.txt') });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, txt); return r.filePath;
    }, true);
    // manager self-test: facts only the main process knows, and a plain text result file (no member data)
    guardHandle('xg:selfInfo', async (e) => {
      const { screen } = require('electron'); const d = screen.getPrimaryDisplay(); let printers = []; try { printers = (await e.sender.getPrintersAsync()).map((p) => p.name); } catch {}
      let dbSize = null; try { dbSize = fs.statSync(DB_FILE()).size; } catch {}
      doBackup(); const b = { ok: !store.lastBackupErr && !!store.lastBackupAt }; let files = []; try { files = fs.readdirSync(bkDir()); } catch {}
      return { dataDir: DATA_DIR(), oneDrive: /onedrive/i.test(DATA_DIR()), app: curVer(), electron: process.versions.electron, os: os.type() + ' ' + os.release() + ' ' + os.arch(), locale: app.getLocale(), screen: { w: d.size.width, h: d.size.height, workW: d.workArea.width, workH: d.workArea.height, scale: d.scaleFactor }, win: win ? win.getBounds() : null, maximized: win ? win.isMaximized() : null, printers, dbSize, backupOk: !!(b && b.ok), backupErr: store.lastBackupErr || '', backupAt: store.lastBackupAt || null, backupFiles: files.length, backupHasDb: files.some((f) => /^xgym-\d{4}-\d{2}-\d{2}\.db$/.test(f)), backupHasLatest: files.includes('xgym-latest.json'), backup2: bkDir2() || null, backup2Ok: bkDir2() ? !store.lastBackup2Err : null, backup2Err: store.lastBackup2Err || '' };
    }, true);
    guardHandle('xg:selfSave', (_e, txt) => {
      if (typeof txt !== 'string' || txt.length > 200000) return null;
      const dir = path.join(app.getPath('documents'), 'X-GYM-SelfTest'); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'selftest-' + localDay() + '-' + Date.now() + '.txt'); fs.writeFileSync(f, txt, 'utf8'); !process.env.XGYM_TEST_NOOPEN && shell.showItemInFolder(f); return f;
    }, true);
    guardHandle('xg:chooseBackupDir', async () => {
      const r = await dialog.showOpenDialog(win, { title: 'اختر فولدر النسخ الاحتياطي', properties: ['openDirectory', 'createDirectory'] });
      if (!r.canceled && r.filePaths[0]) { cfg.backupDir = r.filePaths[0]; saveCfg(); doBackup(); }
      return info();
    }, true);
    // opens WhatsApp with the message ready (the cashier presses Send): used for renewal reminders
    guardHandle('xg:waOpenText', async (_e, num, text) => {
      const ph = XC.waPhone(num); if (!ph.ok || ph.num !== String(num)) return { ok: false, error: 'رقم غير صالح' };
      if (typeof text !== 'string' || !text || text.length > 1000) return { ok: false, error: 'نص غير صالح' };
      const url = 'https://wa.me/' + ph.num + '?text=' + encodeURIComponent(text);
      if (process.env.XGYM_TEST_NOOPEN) return { ok: true, url, opened: true };
      try { await shell.openExternal(url); return { ok: true, opened: true }; } catch (e) { log('wa text open failed ' + e.message); return { ok: false, error: 'تعذر فتح واتساب' }; }
    });
    guardHandle('xg:chooseBackupDir2', async () => {
      const r = process.env.XGYM_TEST_PICKDIR ? { canceled: false, filePaths: [process.env.XGYM_TEST_PICKDIR] } : await dialog.showOpenDialog(win, { title: 'اختر فولدر النسخة الاحتياطية الثانية (فلاشة أو هارد تاني)', properties: ['openDirectory', 'createDirectory'] });
      if (!r.canceled && r.filePaths[0]) { if (path.resolve(r.filePaths[0]) === path.resolve(bkDir())) return { ...info(), error: 'اختر فولدر مختلف عن فولدر النسخ الأول' }; cfg.backupDir2 = r.filePaths[0]; saveCfg(); doBackup(); }
      return info();
    }, true);
    guardHandle('xg:clearBackupDir2', async () => { cfg.backupDir2 = ''; cfg.lastBackup2At = ''; store.lastBackup2At = null; saveCfg(); store.lastBackup2Err = ''; return info(); }, true);
    // shift archive (f169): staff can list folder names (cashiers close blind, so numbers stay manager-only); opening a snapshot is manager-only
    guardHandle('xg:shiftArchiveList', async () => { const l = store.shiftArchiveList(); return auth.role === 'manager' ? l : l.map((e) => ({ day: e.day, name: e.name })); });
    guardHandle('xg:openShiftsFolder', async () => { try { const root = store._shiftArchiveRoots()[0]; if (!root) return { ok: false, error: 'no folder' }; fs.mkdirSync(root, { recursive: true }); if (process.env.XGYM_TEST_NOOPEN) return { ok: true, path: root }; const er = await shell.openPath(root); return er ? { ok: false, error: String(er) } : { ok: true, path: root }; } catch (e) { return { ok: false, error: String(e.message || e) }; } }, true);
    guardHandle('xg:shiftArchiveOpen', async (e, day, name) => store.shiftArchiveOpen(day, name), true);
    guardHandle('xg:backupNow', async () => { doBackup(); return info(); }, true);
    // export a JSON backup or a CSV report through a save dialog (the screen never gets file access)
    // signed update from a file (USB stick): verify -> back up the data -> lay the new code beside the old -> restart. A new version that cannot start twice is dropped by boot.js and the built-in version runs again.
    let pendingUpd = null;
    guardHandle('xg:updatePick', async () => {
      const r = process.env.XGYM_TEST_UPDATEFILE ? { canceled: false, filePaths: [process.env.XGYM_TEST_UPDATEFILE] } : await dialog.showOpenDialog(win, { title: 'اختر ملف التحديث', properties: ['openFile'], filters: [{ name: 'X GYM update', extensions: ['xgupd', 'json'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      let txt; try { const st = fs.statSync(r.filePaths[0]); if (st.size > 90 * 1024 * 1024) return { ok: false, error: 'حجم الملف كبير' }; txt = fs.readFileSync(r.filePaths[0], 'utf8'); } catch (e2) { return { ok: false, error: 'تعذر قراءة الملف' }; }
      const v = require('./update.js').verify(txt, UPDKEY(), curVer()); if (!v.ok) { pendingUpd = null; log('update refused: ' + v.error); return { ok: false, error: v.error }; }
      pendingUpd = v; return { ok: true, version: v.version, notes: v.notes, current: curVer(), files: Object.keys(v.files).length };
    }, true);
    const dirBytes = (d) => { let n = 0; const w = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === 'test' || e.name === 'build') continue; const q = path.join(x, e.name); if (e.isDirectory()) w(q); else { try { n += fs.statSync(q).size; } catch {} } } }; try { w(d); } catch {} return n; };
    guardHandle('xg:updateApply', async () => {
      if (!pendingUpd) return { ok: false, error: 'اختار ملف التحديث الأول' };
      // never apply an update while a shift is open: finish the shift first
      try { const S0 = JSON.parse(store.readState() || '{}'); if ((S0.shifts || []).some((x) => !x.closed) || ((S0.fr && S0.fr.shifts) || []).some((x) => !x.closed)) return { ok: false, error: 'فيه وردية مفتوحة. اقفل الوردية الأول وبعدين طبّق التحديث.' }; } catch {}
      const b = store.doBackup(); if (!b.ok) return { ok: false, error: 'تعذر أخذ نسخة احتياطية قبل التحديث، التحديث اتلغى. ' + (b.error || '') };
      const pb = store.preUpdateBackup(pendingUpd.version); if (!pb.ok) return { ok: false, error: 'تعذر أخذ نسخة أمان موثّقة قبل التحديث، التحديث اتلغى. ' + (pb.error || '') };
      try {
        const base = (global.__XG_BOOT && global.__XG_BOOT.dir) || __dirname; const ud = path.join(app.getPath('userData'), 'updates'); const dir = path.join(ud, 'v' + pendingUpd.version);
        fs.mkdirSync(ud, { recursive: true }); try { const sf = fs.statfsSync(ud); if (sf.bavail * sf.bsize < Math.max(250 * 1024 * 1024, Math.ceil((dirBytes(base) + Object.values(pendingUpd.files).reduce((n, x) => n + x.length, 0)) * 1.2))) return { ok: false, error: 'مساحة القرص قليلة لتجهيز التحديث. حرّر مساحة وجرب تاني. البرنامج الحالي لسه شغال وبياناتك سليمة.' }; } catch {}
        { // the staged folder must live under <userData>/updates and never inside the data, backup or install folders
          const Rn = (x) => { let r = path.resolve(String(x)); if (process.platform === 'win32') r = r.toLowerCase(); return r; }, inside = (x, y) => Rn(x) === Rn(y) || Rn(x).startsWith(Rn(y) + path.sep);
          const bad = !inside(dir, ud) || [DATA_DIR(), bkDir(), cfg.backupDir2 || '', base].some((z) => z && (inside(dir, z) || inside(z, dir)));
          if (bad) { log('update refused: unsafe destination'); return { ok: false, error: 'مكان تجهيز التحديث غير آمن. التحديث اتلغى.' }; }
        }
        require('./update.js').stage(base, dir, pendingUpd);
        fs.writeFileSync(path.join(ud, 'current.json'), JSON.stringify({ ver: pendingUpd.version, dir, tried: 0, healthy: false, from: curVer(), at: new Date().toISOString() }));
        log('update staged ' + pendingUpd.version); const v = pendingUpd.version; pendingUpd = null;
        if (!process.env.XGYM_TEST_NOEXIT) setTimeout(() => { try { app.relaunch(); } catch {} app.exit(0); }, 800);
        return { ok: true, version: v };
      } catch (e2) { log('update stage failed ' + e2.message); return { ok: false, error: 'فشل تجهيز التحديث. البرنامج الحالي لسه شغال وبياناتك سليمة.' }; }
    }, true);
    guardHandle('xg:exportXlsx', async (_e, from, to) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to))) return { ok: false, error: 'bad request' };
      const S = JSON.parse(store.readState() || JSON.stringify(XC.newState())); const buf = require('./frxlsx.js').writeXlsx(XC.xlsxSheets(S, String(from), String(to)));
      const r = process.env.XGYM_TEST_SAVEFILE ? { canceled: false, filePath: process.env.XGYM_TEST_SAVEFILE } : await dialog.showSaveDialog(win, { title: 'حفظ ملف Excel', defaultPath: path.join(app.getPath('documents'), 'xgym-' + from + '_' + to + '.xlsx'), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, buf); return { ok: true, path: r.filePath };
    }, true);
    guardHandle('xg:exportFile', async (_e, kind, name, text) => {
      if (!['json', 'csv'].includes(kind) || typeof text !== 'string' || text.length > 200 * 1024 * 1024) return { ok: false, error: 'bad request' };
      const safe = String(name || 'xgym').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60);
      const r = process.env.XGYM_TEST_SAVEFILE ? { canceled: false, filePath: process.env.XGYM_TEST_SAVEFILE } : await dialog.showSaveDialog(win, { title: 'حفظ الملف', defaultPath: path.join(app.getPath('documents'), safe + '.' + kind), filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, text); return { ok: true, path: r.filePath };
    }, true);
    // restore: pick -> validate (nothing changes) -> user confirms -> safety copy -> atomic swap -> verify
    guardHandle('xg:restorePick', async () => {
      const r = process.env.XGYM_TEST_RESTOREFILE ? { canceled: false, filePaths: [process.env.XGYM_TEST_RESTOREFILE] } : await dialog.showOpenDialog(win, { title: 'اختر ملف النسخة الاحتياطية', defaultPath: bkDir(), properties: ['openFile'], filters: [{ name: 'نسخة احتياطية (db أو json)', extensions: ['db', 'json'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      let text; try { if (fs.statSync(r.filePaths[0]).size > 200 * 1024 * 1024) return { ok: false, errors: ['الملف كبير جدًا'] }; text = /\.db$/i.test(r.filePaths[0]) ? store.stateFromDbFile(r.filePaths[0]) : fs.readFileSync(r.filePaths[0], 'utf8'); } catch (e) { return { ok: false, errors: ['تعذر قراءة الملف: ' + e.message] }; }
      const p = store.restorePrepare(text);
      if (!p.ok) { pending = null; return { ok: false, errors: p.errors.slice(0, 8) }; }
      pending = p.state; return { ok: true, summary: p.summary };
    }, true);
    guardHandle('xg:restoreApply', async () => {
      if (!pending) return { ok: false, error: 'لا يوجد ملف جاهز للاسترجاع' };
      const r = store.restoreApply(pending); pending = null; return r;
    }, true);
    log('start v' + curVer()); log('data folder: ' + DATA_DIR() + ' | backups: ' + bkDir() + (/onedrive/i.test(DATA_DIR()) ? ' | WARNING: data folder is inside OneDrive' : ''));
    createWindow();
    doBackup();
    setInterval(doBackup, 30 * 60 * 1000);
  });
  app.on('before-quit', () => { try { if (wa) wa.stop(); } catch {} try { if (store && store.db) { doBackup(); store.close(); } } catch {} });
  app.on('window-all-closed', () => app.quit());
}

