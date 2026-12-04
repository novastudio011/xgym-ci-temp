// © 2026 وكالة السعودي للبرمجيات - NOVA STUDIO. X GYM. Automatic WhatsApp expiry reminders.
'use strict';
// OFF by default. Runs only when WhatsApp is linked. Each subscription (id + end date) is reminded ONCE, tracked in a ledger file.
// Slow on purpose (one message every 20-40 seconds, at most 30 per run) so the number looks like a person, not a bot.
const fs = require('fs');
const XC = require('./app/core.js');
class Reminder {
  // opts: wa, readState() -> json string, ledgerFile, log, days (default 3), sleep(ms), max (default 30), now()
  constructor(o) {
    this.wa = o.wa; this.readState = o.readState; this.ledgerFile = o.ledgerFile; this.log = o.log || (() => {}); this.days = o.days || 3; this.max = o.max || 30;
    this.sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))); this.now = o.now || (() => new Date()); this.running = false; this.timer = null; this.last = { sent: 0, failed: 0, at: null };
    this.gap = o.gap || (() => 20000 + Math.floor(Math.random() * 20000));
  }
  ledger() { try { const j = JSON.parse(fs.readFileSync(this.ledgerFile, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
  saveLedger(L) { try { fs.writeFileSync(this.ledgerFile, JSON.stringify(L)); } catch (e) { this.log('reminder ledger save failed ' + e.message); } }
  async runOnce() {
    if (this.running) return { skipped: 'busy' }; if (!this.wa.settings.remind) return { skipped: 'off' }; if (this.wa.state.status !== 'linked') return { skipped: 'unlinked' };
    this.running = true; let sent = 0, failed = 0;
    try {
      let S; try { S = JSON.parse(this.readState()); } catch { return { skipped: 'nostate' }; }
      const L = this.ledger(), now = this.now();
      for (const e of XC.expiring(S, this.days, now)) {
        if (sent + failed >= this.max) break; if (!this.wa.settings.remind || this.wa.state.status !== 'linked') break;
        const key = e.sub.id + '@' + e.sub.end; if (L[key]) continue;
        const ph = XC.waPhone(e.mem.phone); if (!ph.ok) { L[key] = { at: now.toISOString(), skip: 'badphone' }; continue; }
        const m = XC.renewMessage(S, e.mem, e.sub, now); if (!m.ok) continue;
        const r = await this.wa.sendText(ph.num, m.text);
        if (r.ok) { L[key] = { at: now.toISOString(), ok: true }; sent++; } else if (r.code === 'nowa') { L[key] = { at: now.toISOString(), skip: 'nowa' }; failed++; } else { failed++; if (r.code === 'unlinked') break; }
        this.saveLedger(L); await this.sleep(this.gap());
      }
      this.saveLedger(L);
    } finally { this.running = false; this.last = { sent, failed, at: this.now().toISOString() }; }
    return { sent, failed };
  }
  start(everyMs) { this.stop(); this.timer = setInterval(() => { this.runOnce().catch((e) => this.log('reminder run failed ' + e.message)); }, everyMs || 3600000); if (this.timer.unref) this.timer.unref(); }
  stop() { clearInterval(this.timer); this.timer = null; }
}
module.exports = { Reminder };
