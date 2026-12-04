// © 2026 وكالة السعودي للبرمجيات - NOVA STUDIO. X GYM. Start-up chooser: runs an installed update if it is healthy, otherwise the built-in version.
'use strict';
const fs = require('fs'); const path = require('path');
// pure decision (unit tested): state = { ver, dir, tried, healthy, disabled } or null
function decide(st, exists) {
  if (!st || st.disabled || !st.dir || !exists(path.join(st.dir, 'main.js'))) return { use: 'builtin', state: st && !st.disabled && st.dir ? Object.assign({}, st, { disabled: true, why: 'missing' }) : st };
  if (!st.healthy && (st.tried || 0) >= 2) return { use: 'builtin', state: Object.assign({}, st, { disabled: true, why: 'unhealthy-twice' }) };
  return { use: 'update', state: Object.assign({}, st, { tried: st.healthy ? 0 : (st.tried || 0) + 1 }) };
}
function run(userDataDir, builtinDir, log) {
  const f = path.join(userDataDir, 'updates', 'current.json'); let st = null;
  try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  const d = decide(st, fs.existsSync);
  if (d.state && JSON.stringify(d.state) !== JSON.stringify(st)) { try { fs.writeFileSync(f, JSON.stringify(d.state)); } catch {} }
  global.__XG_BOOT = { dir: d.use === 'update' ? d.state.dir : builtinDir, ver: d.use === 'update' ? d.state.ver : null, file: f, rolledBack: !!(d.state && d.state.disabled && st && !st.disabled) };
  if (global.__XG_BOOT.rolledBack && log) log('update ' + (st && st.ver) + ' was not healthy, using built-in version');
  if (d.use === 'update') { try { const M = require('module'), nm = path.join(builtinDir, 'node_modules'); process.env.NODE_PATH = nm + (process.env.NODE_PATH ? path.delimiter + process.env.NODE_PATH : ''); M._initPaths(); if (!M.globalPaths.includes(nm)) M.globalPaths.push(nm); } catch {} return require(path.join(d.state.dir, 'main.js')); }
  return require(path.join(builtinDir, 'main.js'));
}
module.exports = { decide, run };
if (require.main === module || (process.versions.electron && !process.env.XGYM_NO_BOOT)) {
  let ud; try { ud = require('electron').app.getPath('userData'); } catch { ud = null; }
  if (ud) run(ud, __dirname);
}
