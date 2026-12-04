// © 2026 وكالة السعودي للبرمجيات - NOVA STUDIO. X GYM. Signed update packages (verify side only, contains NO private key).
'use strict';
// Package = one JSON file: { format:'xgupd1', version:'1.7.2', notes:'...', files:{ 'app/index.html': <base64>, ... }, sig:<base64 ed25519> }
// The signature covers the version and the sha256 of every file. A file that was changed after signing, a wrong key, an older version,
// a path outside the allowed list, or a path that tries to leave the folder: all refused BEFORE anything is written.
const crypto = require('crypto'); const fs = require('fs'); const path = require('path');
const ALLOWED = [/^app\/[A-Za-z0-9._-]+$/, /^(main|preload|store|auth|wa|reminder|frxlsx|fridge-ui|update|boot)\.js$/, /^package\.json$/];
const FORBIDDEN = /^(activation|actsvc)\.js$|^activation-pub\.pem$|^update-pub\.pem$/;
const MAX_TOTAL = 60 * 1024 * 1024;
const verParts = (v) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(v)); return m ? [+m[1], +m[2], +m[3]] : null; };
function cmpVer(a, b) { const x = verParts(a), y = verParts(b); if (!x || !y) return NaN; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; }
function digest(version, files) {
  const h = crypto.createHash('sha256'); h.update('xgupd1\nxgym\n' + version + '\n');
  for (const k of Object.keys(files).sort()) h.update(k + '\n' + crypto.createHash('sha256').update(files[k]).digest('hex') + '\n');
  return h.digest();
}
// pack/sign is used by the OFFLINE tool and by tests only
function pack(version, notes, fileMap, privateKeyPem) {
  const bufs = {}; for (const k of Object.keys(fileMap)) bufs[k] = Buffer.isBuffer(fileMap[k]) ? fileMap[k] : Buffer.from(fileMap[k]);
  const sig = crypto.sign(null, digest(version, bufs), privateKeyPem).toString('base64');
  const files = {}; for (const k of Object.keys(bufs)) files[k] = bufs[k].toString('base64');
  return JSON.stringify({ format: 'xgupd1', version, notes: String(notes || ''), files, sig });
}
function verify(text, pubKeyPem, currentVersion) {
  let j; try { j = JSON.parse(text); } catch { return { ok: false, error: 'الملف مش ملف تحديث صالح' }; }
  if (!j || j.format !== 'xgupd1' || typeof j.files !== 'object' || !j.files || Array.isArray(j.files) || typeof j.sig !== 'string' || !verParts(j.version)) return { ok: false, error: 'الملف مش ملف تحديث صالح' };
  const names = Object.keys(j.files); if (!names.length || names.length > 200) return { ok: false, error: 'محتوى التحديث غير صالح' };
  const bufs = {}; let total = 0;
  for (const k of names) {
    if (typeof j.files[k] !== 'string' || k.includes('..') || k.includes('\\') || path.isAbsolute(k) || FORBIDDEN.test(k) || !ALLOWED.some((r) => r.test(k))) return { ok: false, error: 'التحديث فيه ملف غير مسموح: ' + String(k).slice(0, 60) };
    if (j.files[k].length > Math.ceil(MAX_TOTAL * 4 / 3) + 8 || !/^[A-Za-z0-9+\/]*={0,2}$/.test(j.files[k])) return { ok: false, error: 'محتوى التحديث غير صالح' };
    bufs[k] = Buffer.from(j.files[k], 'base64'); total += bufs[k].length; if (total > MAX_TOTAL) return { ok: false, error: 'حجم التحديث كبير' };
  }
  let good = false; try { good = crypto.verify(null, digest(j.version, bufs), pubKeyPem, Buffer.from(j.sig, 'base64')); } catch { good = false; }
  if (!good) return { ok: false, error: 'توقيع التحديث غير صحيح. الملف اتعدّل أو مش من المطوّر.' };
  if (bufs['package.json']) { let pj = null; try { pj = JSON.parse(bufs['package.json'].toString('utf8')); } catch {} if (!pj || pj.version !== j.version) return { ok: false, error: 'رقم النسخة داخل التحديث مش مطابق' }; }
  const c = cmpVer(j.version, currentVersion); if (!(c > 0)) return { ok: false, error: 'نسخة التحديث (' + j.version + ') مش أحدث من النسخة الحالية (' + currentVersion + ')' };
  return { ok: true, version: j.version, notes: String(j.notes || '').slice(0, 500), files: bufs };
}
// copy the current code (baseDir) into destDir, then lay the verified files over it. Written to a temp folder and renamed, so a half-written update never exists.
function stage(baseDir, destDir, v) {
  const tmp = destDir + '.tmp', old = destDir + '.old';
  // never touch anything if the two folders are the same, or one contains the other (either way), compared case-insensitively on Windows
  const R = (p) => { let r = path.resolve(String(p)); if (process.platform === 'win32') r = r.toLowerCase(); return r; };
  const rb = R(baseDir), rd = R(destDir), within = (x, y) => x === y || x.startsWith(y.endsWith(path.sep) ? y : y + path.sep);
  if (!rb || !rd || within(rd, rb) || within(rb, rd) || within(R(tmp), rb) || within(R(old), rb) || within(rb, R(tmp)) || within(rb, R(old))) throw new Error('unsafe update folder');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(old, { recursive: true, force: true });
  const copy = (src, dst) => { fs.mkdirSync(dst, { recursive: true }); for (const e of fs.readdirSync(src, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === 'test' || e.name === 'build') continue; const s = path.join(src, e.name), d = path.join(dst, e.name); if (e.isDirectory()) copy(s, d); else fs.writeFileSync(d, fs.readFileSync(s)); } };
  copy(baseDir, tmp);
  for (const [k, b] of Object.entries(v.files)) { const d = path.join(tmp, k); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, b); }
  // atomic-ish swap: an older staged copy of the same version is renamed aside, never deleted before the new one is in place
  if (fs.existsSync(destDir)) fs.renameSync(destDir, old);
  try { fs.renameSync(tmp, destDir); } catch (e) { if (fs.existsSync(old) && !fs.existsSync(destDir)) fs.renameSync(old, destDir); throw e; }
  fs.rmSync(old, { recursive: true, force: true }); return { ok: true };
}
module.exports = { verify, pack, stage, cmpVer, digest, ALLOWED };
