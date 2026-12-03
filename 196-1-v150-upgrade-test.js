// Upgrade-in-place helper. node test/upgrade-test.js seed <repoDir> | snap <repoDir> <out.json> | cmp <old.json> <new.json> | backup-restore <repoDir> <file.db>
// Data lives in Documents\XGYM-Data (outside the install folder) exactly like the real app.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const [, , cmd, a1, a2] = process.argv; const rand = (n) => crypto.randomBytes(n);
const DOCS = process.env.XGYM_DOCS || path.join(os.homedir(), 'Documents'); const DATA = path.join(DOCS, 'XGYM-Data'), BK = path.join(DOCS, 'X GYM Backups');
const mod = (dir) => ({ X: require(path.resolve(dir, 'app', 'core.js')), Store: require(path.resolve(dir, 'store.js')).Store });
const mk = (Store) => new Store({ dataDir: DATA, backupDir: () => BK, log() {} });
const c = (d) => ({ now: d, rand });
if (cmd === 'seed') {
  const { X, Store } = mod(a1); const S = X.newState(); const now = new Date(); const dd = (o) => new Date(now.getTime() + o * 86400000); const day = (o) => dd(o).toISOString().slice(0, 10);
  const log = []; const T = (n, r) => { log.push((r && r.ok !== false ? 'ok ' : 'NOTOK ') + n + (r && r.ok === false ? ' ' + r.error : '')); return r; };
  T('shift', X.openShiftOp(S, { type: 'morning', cashier: 'S3', open: '200' }, c(dd(-40))));
  T('plan', X.addPlan(S, { name: 'باقة اختبار 10 حصص', price: '300', days: '60', sessions: '10' }, c(dd(-40))));
  for (let i = 0; i < 40; i++) T('mem' + i, X.addMember(S, { name: 'عضو ترقية ' + i, phone: '0101' + String(2000000 + i) }, c(dd(-39 + (i % 5)))));
  S.mem.slice(0, 30).forEach((m, i) => { const r = X.sell(S, { mem: m.id, plan: 1 + (i % 2), start: day(-30 + i), disc: '0', paid: i % 3 === 0 ? '100' : '400', method: i % 2 ? 'نقدي' : 'فودافون كاش' }, c(dd(-30 + i))); if (!r.ok) log.push('sellfail ' + i + ' ' + r.error); });
  const p0 = S.pays.find((p) => p.amt > 0); if (p0) T('refund', X.refund(S, { pay: p0.id, why: 'اختبار استرداد', method: p0.method }, c(dd(-5))));
  T('expense', X.addExpense(S, { cat: X.CATS[0], amt: '150', note: 'مصروف اختبار' }, c(dd(-3))));
  for (let i = 0; i < 12; i++) X.checkin(S, String(S.mem[i].no), c(dd(-2)));
  const fz = S.subs.find((s) => s.end >= day(0) && s.start <= day(0) && !s.cancelled); if (fz) T('freeze', X.freezeSub(S, { sub: fz.id, why: 'اختبار' }, c(now)));
  const arch = S.mem[35]; X.sell(S, { mem: arch.id, plan: 1, start: day(-60), disc: '0', paid: '400', method: 'نقدي' }, c(dd(-60)));
  T('archive', X.deleteMember(S, { id: arch.id, why: 'اختبار الأرشفة قبل الترقية' }, c(now)));
  const st = mk(Store); st.open(); const r = st.save(JSON.stringify(S)); const b = st.doBackup(); st.close();
  console.log(log.join('\n')); console.log('SEEDED members=' + S.mem.length + ' subs=' + S.subs.length + ' pays=' + S.pays.length + ' att=' + S.att.length + ' shifts=' + S.shifts.length + ' exp=' + S.exp.length + ' archived=' + S.mem.filter((m) => m.archived).length + ' plans=' + S.plans.length + ' save=' + r.ok + ' backup=' + JSON.stringify(b)); process.exit(r.ok && b.ok ? 0 : 1);
} else if (cmd === 'snap') {
  const { Store } = mod(a1); const st = mk(Store); const j = st.open(); st.close(); fs.writeFileSync(a2, j || ''); const S = JSON.parse(j); console.log('SNAP ' + a2 + ' bytes=' + j.length + ' members=' + S.mem.length + ' subs=' + S.subs.length + ' pays=' + S.pays.length);
} else if (cmd === 'cmp') {
  const A = JSON.parse(fs.readFileSync(a1, 'utf8')), B = JSON.parse(fs.readFileSync(a2, 'utf8')); let bad = 0, pass = 0;
  const ck = (n, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + n); ok ? pass++ : bad++; };
  const sub = (x, y) => { if (x && typeof x === 'object') { if (!y || typeof y !== 'object') return false; return Object.keys(x).every((k) => sub(x[k], y[k])); } return x === y; }; // every old field kept identical (new fields allowed)
  for (const k of Object.keys(A)) {
    if (Array.isArray(A[k])) { const ids = A[k].every((it) => it && typeof it === 'object' && 'id' in it); const ok = Array.isArray(B[k]) && B[k].length >= A[k].length && A[k].every((it, i) => ids ? sub(it, B[k].find((z) => z.id === it.id)) : sub(it, B[k][i])); ck(k + ': ' + A[k].length + ' records all kept unchanged (now ' + (B[k] || []).length + ')', ok); }
    else ck('setting/field ' + k + ' unchanged', sub(A[k], B[k]));
  }
  const arch = (S) => S.mem.filter((m) => m.archived).map((m) => m.no).sort().join(','); ck('archived members still archived: [' + arch(A) + ']', arch(A) === arch(B));
  const sum = (S) => Math.round(S.pays.reduce((t, p) => t + (+p.amt || 0), 0) * 100); ck('sum of all payments identical (' + sum(A) / 100 + ')', sum(A) === sum(B));
  console.log('UPGRADE-CMP pass=' + pass + ' fail=' + bad); process.exit(bad ? 1 : 0);
} else if (cmd === 'backup-restore') {
  const { X, Store } = mod(a1); const st = mk(Store); const txt = st.stateFromDbFile(a2); const p = st.restorePrepare(txt); console.log((p.ok ? 'PASS' : 'FAIL') + ' old backup file read and validated by the NEW version: ' + JSON.stringify(p.summary || p.errors)); process.exit(p.ok ? 0 : 1);
}
