// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO. X GYM activation service (main process only). No private key lives here.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const A = require('./activation.js');
const DEFAULT_OWNER = 'هاني علي السلموني';
function machineId() {
  if (process.env.XGYM_TEST_MACHINE) return process.env.XGYM_TEST_MACHINE;
  try {
    if (process.platform === 'win32') { const o = cp.execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }); const m = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(o); if (m) return m[1]; }
    else if (fs.existsSync('/etc/machine-id')) return fs.readFileSync('/etc/machine-id', 'utf8').trim();
  } catch {}
  return os.hostname();
}
function create({ dataDir, altDir, pubKeyPem, log }) {
  const f1 = path.join(dataDir, 'activation.json'), f2 = altDir ? path.join(altDir, 'activation-state.json') : null;
  const device = A.deviceCodeFromId(machineId());
  const rd = (f) => { try { return f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; } catch { return {}; } };
  const wr = (f, o) => { if (!f) return; try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); } catch (e) { log && log('activation write failed ' + e.message); } };
  function load() {
    const a = rd(f1), b = rd(f2);
    const revoked = [...new Set([...(a.revoked || []), ...(b.revoked || [])])];
    const ls = [a.lastSeen, b.lastSeen].filter(Boolean).sort().pop() || null;
    return { token: a.token || '', owner: a.owner || DEFAULT_OWNER, state: { lastSeen: ls, revoked } };
  }
  function save(d) { wr(f1, { token: d.token, owner: d.owner, lastSeen: d.state.lastSeen, revoked: d.state.revoked }); wr(f2, { lastSeen: d.state.lastSeen, revoked: d.state.revoked }); }
  function check(now) {
    const d = load();
    if (!d.token) { return { ok: false, reason: 'none', d }; }
    const r = A.checkActivation(d.token, { publicKeyPem: pubKeyPem, deviceCode: device, now: now || new Date().toISOString(), state: d.state });
    d.state = r.state; save(d); return Object.assign({}, r, { d });
  }
  const MSG = { none: 'البرنامج غير مفعّل. أدخل كود التفعيل.', malformed: 'كود التفعيل غير صحيح.', 'bad-signature': 'كود التفعيل غير صحيح.', 'wrong-device': 'الكود ده مش لهذا الجهاز.', revoked: 'تم إلغاء كود التفعيل ده.', expired: 'انتهت مدة التفعيل. بياناتك محفوظة. أدخل كود جديد.', 'clock-back': 'تاريخ الجهاز غير صحيح. اضبط التاريخ والوقت.' };
  // what a screen may see. role: 'manager' gets expiry + owner; everyone else only ok/not ok.
  function view(role, now) {
    const r = check(now); const d = r.d;
    const out = { ok: !!r.ok, reason: r.reason, message: r.ok ? '' : (MSG[r.reason] || MSG.malformed), device };
    if (role === 'manager' || !r.ok) { out.owner = d.owner; out.licensee = (r.info && r.info.dn) || 'X GYM'; out.issuer = 'وكالة السعودي للبرمجيات'; }
    if (role === 'manager' && r.ok && r.info) { out.permanent = !!r.info.permanent; out.expiryHidden = !!r.info.expiryHidden; out.kid = r.info.kid;
      const rawExp = A.parseToken(d.token).payload.exp; out.exp = rawExp || null;
      if (rawExp) { out.daysLeft = Math.ceil((new Date(rawExp).getTime() - new Date(now || Date.now()).getTime()) / 86400000); out.warn = out.daysLeft <= 14; } }
    return out;
  }
  function apply(token, now) {
    const d = load(); const t = String(token || '').trim();
    const r = A.checkActivation(t, { publicKeyPem: pubKeyPem, deviceCode: device, now: now || new Date().toISOString(), state: d.state });
    d.state = r.state;
    if (r.ok) { d.token = t; save(d); return { ok: true }; }
    save(d); return { ok: false, error: MSG[r.reason] || MSG.malformed };
  }
  function revoke(code, now) {
    const d = load(); const r = A.applyRevocation(code, { publicKeyPem: pubKeyPem, state: d.state });
    if (!r.ok) return { ok: false, error: 'كود الإلغاء غير صحيح.' };
    d.state = r.state; save(d); return { ok: true };
  }
  function setOwner(name) { const d = load(); d.owner = String(name || '').trim().slice(0, 80) || DEFAULT_OWNER; save(d); return { ok: true, owner: d.owner }; }
  return { device, check, view, apply, revoke, setOwner, DEFAULT_OWNER };
}
module.exports = { create, machineId, DEFAULT_OWNER };
