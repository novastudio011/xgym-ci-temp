// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
'use strict';
// Direct WhatsApp sending through an unofficial WhatsApp Web link (Baileys). The gym phone links once by scanning a QR.
// Design (user decision): no throttle, no per-send confirm; only an in-order queue so sends do not collide.
// Cards go out on a new registration or on the explicit send button. Never bulk.
const fs = require('fs');
const path = require('path');

class WaLink {
  // opts: dir (session folder), log(fn), loader(async -> baileys module), onState(fn(state)), autoFile (settings json)
  constructor(opts) {
    this.dir = opts.dir; this.log = opts.log || (() => {}); this.loader = opts.loader; this.onState = opts.onState || (() => {});
    this.settingsFile = opts.settingsFile;
    this.state = { status: 'unlinked', qr: null, me: null, error: null }; // unlinked | starting | qr | linked
    this.sock = null; this.queue = Promise.resolve(); this.pending = 0; this.stopping = false; this.retries = 0; this.timer = null; this.generation = 0;
    this.settings = { auto: false, remind: false, m191: true };
    try { const j = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')); if (j && typeof j.auto === 'boolean') this.settings.auto = j.auto; if (j && typeof j.remind === 'boolean') this.settings.remind = j.remind;
      // one-time upgrade migration (f191): auto-send and reminders go OFF once; the manager turns them on again if wanted
      if (j && j.m191 !== true) { this.settings.auto = false; this.settings.remind = false; try { fs.writeFileSync(this.settingsFile, JSON.stringify(this.settings)); } catch {} }
    } catch {}
  }
  setAuto(v) { this.settings.auto = !!v; try { fs.mkdirSync(path.dirname(this.settingsFile), { recursive: true }); fs.writeFileSync(this.settingsFile, JSON.stringify(this.settings)); } catch (e) { this.log('wa settings save failed ' + e.message); } this._set({}); return this.settings.auto; }
  setRemind(v) { this.settings.remind = !!v; try { fs.mkdirSync(path.dirname(this.settingsFile), { recursive: true }); fs.writeFileSync(this.settingsFile, JSON.stringify(this.settings)); } catch (e) { this.log('wa settings save failed ' + e.message); } this._set({}); }
  sendText(num, text) {
    this.pending++; this._set({});
    const run = async () => {
      try {
        if (this.state.status !== 'linked' || !this.sock) return { ok: false, error: 'واتساب غير مربوط', code: 'unlinked' };
        const jid = num + '@s.whatsapp.net';
        let ex; try { ex = await this.sock.onWhatsApp(jid); } catch (e) { return { ok: false, error: 'تعذر التحقق من الرقم', code: 'net' }; }
        if (!ex || !ex[0] || !ex[0].exists) return { ok: false, error: 'الرقم ده مش موجود على واتساب', code: 'nowa' };
        const r = await Promise.race([this.sock.sendMessage(ex[0].jid || jid, { text }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 60000))]);
        this.log('wa sent text'); return { ok: true, id: r && r.key && r.key.id };
      } catch (e) { this.log('wa send failed ' + e.message); return { ok: false, error: 'فشل الإرسال', code: 'send' }; }
      finally { this.pending--; this._set({}); }
    };
    const p = this.queue.then(run, run); this.queue = p.catch(() => {}); return p;
  }
  hasSession() { try { return fs.existsSync(path.join(this.dir, 'creds.json')); } catch { return false; } }
  _set(p) { this.state = Object.assign({}, this.state, p); try { this.onState(this.publicState()); } catch {} }
  publicState() { return { status: this.state.status, qr: this.state.qr, me: this.state.me, error: this.state.error, pending: this.pending, auto: this.settings.auto, remind: this.settings.remind }; }

  async start() {
    if (this.sock || this.state.status === 'starting') return this.publicState();
    this.stopping = false; this._set({ status: 'starting', error: null, qr: null });
    const gen = ++this.generation;
    try {
      const B = await this.loader(); const make = B.default || B.makeWASocket;
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const { state, saveCreds } = await B.useMultiFileAuthState(this.dir);
      const sock = make({ auth: state, printQRInTerminal: false, browser: ['X GYM', 'Desktop', '1.0'], markOnlineOnConnect: false, syncFullHistory: false, logger: this.silentLogger() });
      this.sock = sock;
      sock.ev.on('creds.update', () => { Promise.resolve(saveCreds()).catch((e) => this.log('wa creds save failed ' + e.message)); });
      sock.ev.on('connection.update', (u) => { if (gen === this.generation) this._conn(u, B); });
    } catch (e) { this.sock = null; this.log('wa start failed ' + e.message); this._set({ status: 'unlinked', error: 'تعذر بدء الربط' }); }
    return this.publicState();
  }
  silentLogger() { const n = () => {}; const l = { level: 'silent', trace: n, debug: n, info: n, warn: n, error: n, fatal: n }; l.child = () => l; return l; }
  _conn(u, B) {
    if (u.qr) this._set({ status: 'qr', qr: u.qr, error: null });
    if (u.connection === 'open') { this.retries = 0; const me = this.sock && this.sock.user && this.sock.user.id ? String(this.sock.user.id).split(/[:@]/)[0] : null; this._set({ status: 'linked', qr: null, me, error: null }); this.log('wa linked'); }
    if (u.connection === 'close') {
      const code = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
      this.sock = null;
      if (this.stopping) { this._set({ status: 'unlinked', qr: null }); return; }
      const R = (B && B.DisconnectReason) || { loggedOut: 401 };
      if (code === R.loggedOut || code === 403) { this._wipe(); this._set({ status: 'unlinked', qr: null, me: null, error: 'تم فصل الربط من الموبايل. اربط من جديد.' }); this.log('wa logged out by phone'); return; }
      this.retries++; const wait = Math.min(30000, 1000 * 2 ** Math.min(this.retries, 5));
      this._set({ status: 'starting', error: 'انقطع الاتصال، إعادة المحاولة' }); this.log('wa closed code=' + code + ' retry in ' + wait);
      clearTimeout(this.timer); this.timer = setTimeout(() => { if (!this.stopping) { this.state.status = 'unlinked'; this.start(); } }, wait);
    }
  }
  _wipe() { try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch (e) { this.log('wa wipe failed ' + e.message); } }
  async unlink() { // log out on the phone side too, then delete the local session
    this.stopping = true; clearTimeout(this.timer); this.generation++;
    const s = this.sock; this.sock = null;
    try { if (s && this.state.status === 'linked') await Promise.race([s.logout(), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    try { if (s && s.end) s.end(undefined); } catch {}
    this._wipe(); this._set({ status: 'unlinked', qr: null, me: null, error: null }); this.log('wa unlinked'); return this.publicState();
  }
  async stop() { this.stopping = true; clearTimeout(this.timer); this.generation++; const s = this.sock; this.sock = null; try { if (s && s.end) s.end(undefined); } catch {} }

  // in-order queue: each send waits for the one before it, no delay between them
  send(num, buf, caption) {
    this.pending++; this._set({});
    const run = async () => {
      try {
        if (this.state.status === 'starting' && this.hasSession()) { const t = Date.now(); while (this.state.status === 'starting' && Date.now() - t < 20000) await new Promise((r) => setTimeout(r, 200)); } // brief reconnect: wait instead of failing
        if (this.state.status !== 'linked' || !this.sock) return { ok: false, error: 'واتساب غير مربوط', code: 'unlinked' };
        const jid = num + '@s.whatsapp.net';
        let ex; try { ex = await this.sock.onWhatsApp(jid); } catch (e) { this.log('wa lookup failed ' + e.message); return { ok: false, error: 'تعذر التحقق من الرقم. تأكد من الاتصال بالإنترنت.', code: 'net' }; }
        if (!ex || !ex[0] || !ex[0].exists) return { ok: false, error: 'الرقم ده مش موجود على واتساب', code: 'nowa' };
        const r = await Promise.race([this.sock.sendMessage(ex[0].jid || jid, { image: buf, caption }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 60000))]);
        this.log('wa sent image'); // no number or text in the log
        return { ok: true, id: r && r.key && r.key.id };
      } catch (e) { this.log('wa send failed ' + e.message); return { ok: false, error: 'فشل الإرسال: ' + (e.message === 'timeout' ? 'انتهت المهلة' : 'خطأ في الاتصال'), code: 'send' }; }
      finally { this.pending--; this._set({}); }
    };
    const p = this.queue.then(run, run); this.queue = p.catch(() => {}); return p;
  }
}
module.exports = { WaLink };

