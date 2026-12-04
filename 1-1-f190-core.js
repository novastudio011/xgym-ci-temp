// © 2026 وكالة السعودي للبرمجيات، إحدى علامات NOVA STUDIO، متخصصة في تصميم الأنظمة. X GYM. See LICENSE-X-GYM.txt and THIRD-PARTY-LICENSES.txt.
// X GYM core rules. One file used by BOTH the screen (renderer) and the main process.
// Every money, date, refund, shift, QR and report rule lives here so it can be tested without a UI.
// All dates and times use Africa/Cairo (Egypt), whatever the PC clock zone says.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.XC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TZ = 'Africa/Cairo';
  const SCHEMA = 2;
  const METHODS = ['نقدي', 'تحويل بنكي', 'InstaPay', 'بطاقة بنكية'];
  const CATS = ['كهرباء ومياه', 'إيجار', 'صيانة', 'رواتب ومكافآت', 'نظافة', 'مشتريات الجيم', 'أخرى'];
  const PAPERS = ['80', 'a5', 'a4'];
  const MAXAMT = 1000000;
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const DEFAULT_GYM_PHONE = '01043996612';
  const CARD_RE = /^XM\d{1,9}-[A-Z0-9]{12}$/; // member card code: random 12 chars (60 bits), unique per member, NOT the member number
  // An Arabic keyboard layout (KBDA1) turns a scanned English code into Arabic characters: Windows
  // translates the scanner's physical key presses through the active layout, so "XM1005-..." arrives
  // as e.g. "ءة1005-...". Map every Arabic-layout character (BOTH shift layers, since scanners send
  // uppercase as Shift+key) back to the English letter on the same physical key, and Arabic-Indic
  // digits to ASCII. Applied ONLY to scan/code input, where valid codes are ASCII (X[GM]digits-hex).
  const SCAN_LAYOUT_PAIRS = [
    ['ض','q'],['ص','w'],['ث','e'],['ق','r'],['ف','t'],['غ','y'],['ع','u'],['ه','i'],['خ','o'],['ح','p'],
    ['ش','a'],['س','s'],['ي','d'],['ب','f'],['ل','g'],['ا','h'],['ت','j'],['ن','k'],['م','l'],
    ['ئ','z'],['ء','x'],['ؤ','c'],['ر','v'],['لا','b'],['ى','n'],['ة','m'],
    ['َ','q'],['ً','w'],['ُ','e'],['ٌ','r'],['لإ','t'],['إ','y'],['‘','u'],['÷','i'],['×','o'],['؛','p'],
    ['ِ','a'],['ٍ','s'],[']','d'],['[','f'],['لأ','g'],['أ','h'],['ـ','j'],['،','k'],['/','l'],
    ['~','z'],['ْ','x'],['}','c'],['{','v'],['لآ','b'],['آ','n'],['’','m'],
  ];
  const SCAN_LAYOUT_MAP = new Map(SCAN_LAYOUT_PAIRS);
  const SCAN_AR_DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };
  function fixScanLayout(v) {
    const s = String(v == null ? '' : v);
    let out = '', i = 0, fixed = false;
    while (i < s.length) {
      const two = s.slice(i, i + 2); // ligature keys produce two chars (لا, لإ, لأ, لآ)
      if (SCAN_LAYOUT_MAP.has(two)) { out += SCAN_LAYOUT_MAP.get(two); i += 2; fixed = true; continue; }
      const ch = s[i];
      if (SCAN_LAYOUT_MAP.has(ch)) { out += SCAN_LAYOUT_MAP.get(ch); fixed = true; }
      else if (SCAN_AR_DIGITS[ch]) { out += SCAN_AR_DIGITS[ch]; fixed = true; }
      else out += ch;
      i += 1;
    }
    return { text: out, fixed };
  }
  const QR_RE = /^XG\d{1,9}-[A-Z0-9]{6,16}$/;

  const fail = (error) => ({ ok: false, error });
  const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;

  // ---------- money ----------
  function parseMoney(raw, o = {}) {
    let s = typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : String(raw == null ? '' : raw).trim();
    s = s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.').replace(/,/g, '');
    if (s === '') return o.empty !== undefined ? { ok: true, val: o.empty } : fail('أدخل المبلغ');
    if (s[0] === '-') return fail('المبلغ لا يمكن أن يكون سالبًا');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return fail('المبلغ غير صحيح (أرقام فقط وحتى رقمين بعد العلامة العشرية)');
    const val = Number(s);
    if (!Number.isFinite(val) || val > MAXAMT) return fail('المبلغ كبير جدًا');
    if (val === 0 && !o.allowZero) return fail('المبلغ يجب أن يكون أكبر من صفر');
    return { ok: true, val: r2(val) };
  }
  const isMoney = (n, allowZero) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAXAMT && r2(n) === n && (allowZero || n > 0);

  // ---------- Egypt dates ----------
  let _fmt;
  function parts(d) {
    if (!_fmt) _fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const o = {}; for (const p of _fmt.formatToParts(d)) o[p.type] = p.value; return o;
  }
  const toDate = (x) => (x instanceof Date ? x : new Date(x));
  const validIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(s) && !isNaN(Date.parse(s));
  function dayOf(x) { const p = parts(toDate(x)); return `${p.year}-${p.month}-${p.day}`; }
  const monthOf = (x) => dayOf(x).slice(0, 7);
  function timeOf(x) { const p = parts(toDate(x)); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); }
  function diffDays(a, b) { const f = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((f(a) - f(b)) / 864e5); }
  const today = (now = new Date()) => dayOf(now);

  // ---------- derived values ----------
  const subById = (S, id) => S.subs.find((s) => s.id === id);
  const grossPaid = (S, sid) => r2(S.pays.filter((p) => p.sub === sid && p.amt > 0).reduce((a, p) => a + p.amt, 0));
  const refundedOf = (S, sid) => r2(S.pays.filter((p) => p.sub === sid && p.amt < 0).reduce((a, p) => a - p.amt, 0));
  const paidOf = (S, sid) => r2(grossPaid(S, sid) - refundedOf(S, sid)); // net cash kept
  // A cancelled (refunded) subscription owes nothing. Otherwise owed = final - gross paid not refunded.
  const waivedOf = (s) => (s.waived && typeof s.waived.amt === 'number' ? s.waived.amt : 0);
  const owed = (S, s) => (s.cancelled ? 0 : Math.max(0, r2(s.final - paidOf(S, s.id) - waivedOf(s))));
  const subActiveOn = (s, day) => !s.cancelled && !s.frozen && s.start <= day && s.end >= day;
  const activeSub = (S, mid, day) => S.subs.find((s) => s.mem === mid && subActiveOn(s, day));
  const lastSub = (S, mid) => S.subs.filter((s) => s.mem === mid && !s.cancelled).sort((a, b) => (a.end < b.end ? 1 : -1))[0] || S.subs.filter((s) => s.mem === mid).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  const overlaps = (S, mid, st, en) => S.subs.some((s) => s.mem === mid && !s.cancelled && s.start <= en && s.end >= st);
  const openShift = (S) => S.shifts.find((s) => !s.closed);
  function shiftParts(S, sh) {
    let cashIn = 0, cashOut = 0, nonCash = 0;
    for (const p of S.pays) if (p.shift === sh.id) { if (p.method === 'نقدي') { if (p.amt > 0) cashIn += p.amt; else cashOut -= p.amt; } else nonCash += p.amt; }
    let txIn = 0, txOut = 0;
    for (const t of sh.tx || []) { if (t.t === 'in') txIn += t.amt; else txOut += t.amt; }
    return { open: sh.open, cashSales: r2(cashIn), cashRefunds: r2(cashOut), txIn: r2(txIn), txOut: r2(txOut), nonCash: r2(nonCash), expected: r2(sh.open + cashIn - cashOut + txIn - txOut) };
  }
  const shiftCash = (S, sh) => shiftParts(S, sh).expected;

  function log(S, a, d, ctx) { S.log.unshift({ at: ctx.now.toISOString(), a, d: String(d) }); }
  function genToken(S, no, rand) {
    for (let k = 0; k < 50; k++) {
      const b = rand(10); let t = ''; for (let i = 0; i < 10; i++) t += ALPHA[b[i] & 31];
      const q = 'XG' + no + '-' + t; if (!S.subs.some((s) => s.qr === q)) return q;
    }
    throw new Error('cannot create unique token');
  }
  const nid = (S) => ++S.seq;
  const recentSame = (arr, ctx, ms, fn) => arr.slice(-8).some((x) => x.at && ctx.now - new Date(x.at) < ms && ctx.now - new Date(x.at) > -1000 && fn(x));

  // ---------- members ----------
  function normPhone(raw) { return String(raw || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-()]/g, ''); }
  // member photo: a small JPEG stored as a data URL inside the member record (so every backup carries it)
  const PHOTO_MAX = 120000;
  const validPhoto = (p) => typeof p === 'string' && p.length > 30 && p.length <= PHOTO_MAX && (p.length - 23) % 4 === 0 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(p);
  // input: undefined = no photo given, null or '' = none, string = must be a valid JPEG data URL
  function checkPhoto(p) { if (p === undefined || p === null || p === '') return { ok: true, photo: null }; return validPhoto(p) ? { ok: true, photo: p } : { ok: false, error: 'الصورة غير صحيحة أو كبيرة (JPEG صغيرة فقط)' }; }
  function checkMember(S, i, selfId) {
    const name = String(i.name || '').replace(/\s+/g, ' ').trim();
    if (!name) return fail('أدخل اسم العضو');
    if (name.length < 2 || name.length > 80) return fail('اسم العضو غير صحيح');
    const phone = normPhone(i.phone);
    if (phone && !/^\+?\d{7,15}$/.test(phone)) return fail('رقم الهاتف غير صحيح');
    const dup = S.mem.find((m) => m.id !== selfId && !m.archived && m.name.toLowerCase() === name.toLowerCase() && m.phone === phone);
    if (dup) return fail('العضو مسجل بالفعل بنفس الاسم ونفس الهاتف (رقم ' + dup.no + ')');
    const samePhone = phone && S.mem.some((m) => m.id !== selfId && !m.archived && m.phone === phone);
    const ph = checkPhoto(i.photo); if (!ph.ok) return ph;
    return { ok: true, name, phone, samePhone, photo: ph.photo };
  }
  function genCard(S, no, rand) {
    for (let k = 0; k < 50; k++) {
      const b = rand(12); let t = ''; for (let i = 0; i < 12; i++) t += ALPHA[b[i] & 31];
      const q = 'XM' + no + '-' + t; if (!S.mem.some((x) => x.card === q)) return q;
    }
    throw new Error('cannot create unique card code');
  }
  function reissueCard(S, i, ctx) {
    const m = S.mem.find((x) => x.id === i.mem); if (!m) return fail('العضو غير موجود');
    if (!ctx || typeof ctx.rand !== 'function') return fail('تعذر توليد كود');
    m.card = genCard(S, m.no, ctx.rand); log(S, 'إعادة إصدار كارت', m.no + ' (الكارت القديم لم يعد يعمل)', ctx); return { ok: true, member: m };
  }
  function addMember(S, i, ctx) {
    const c = checkMember(S, i); if (!c.ok) return c;
    const arch = S.mem.find((m) => m.archived && m.phone === c.phone && m.name.toLowerCase() === c.name.toLowerCase());
    if (arch) return { ok: false, error: 'هذا العضو مؤرشف (رقم ' + arch.no + '). المدير يفتح المؤرشفون في صفحة الأعضاء ويضغط استعادة', archivedId: arch.id, archivedNo: arch.no };
    const m = { id: nid(S), no: ++S.nm, name: c.name, phone: c.phone };
    if (c.photo) m.photo = c.photo;
    if (ctx && typeof ctx.rand === 'function') m.card = genCard(S, m.no, ctx.rand);
    S.mem.push(m); log(S, 'إضافة عضو', m.no + ' ' + m.name, ctx);
    return { ok: true, member: m, warn: c.samePhone ? 'تنبيه: رقم الهاتف مسجل لعضو آخر' : '' };
  }
  function editMember(S, i, ctx) {
    const m = S.mem.find((x) => x.id === i.id); if (!m) return fail('العضو غير موجود');
    const c = checkMember(S, i, m.id); if (!c.ok) return c;
    const old = m.name + ' ' + m.phone; m.name = c.name; m.phone = c.phone;
    let pnote = ''; if (i.photo !== undefined) { const had = !!m.photo; if (c.photo) m.photo = c.photo; else delete m.photo; pnote = c.photo ? (had ? ' (تغيير الصورة)' : ' (إضافة صورة)') : (had ? ' (حذف الصورة)' : ''); }
    log(S, 'تعديل عضو', m.no + ': ' + old + ' -> ' + m.name + ' ' + m.phone + pnote, ctx);
    return { ok: true, member: m, warn: c.samePhone ? 'تنبيه: رقم الهاتف مسجل لعضو آخر' : '' };
  }

  // ---------- offers (manager creates them; the cashier can only pick an active one) ----------
  function promoDiscount(S, promoId, pl, day) {
    const pr = ((S.settings && S.settings.promos) || []).find((p) => p.id === promoId);
    if (!pr) return fail('العرض غير موجود');
    if (pr.active === false) return fail('العرض موقوف');
    if (pr.from && day < pr.from) return fail('العرض لم يبدأ بعد');
    if (pr.to && day > pr.to) return fail('العرض انتهى');
    if (Array.isArray(pr.plans) && pr.plans.length && !pr.plans.includes(pl.id)) return fail('العرض لا ينطبق على هذه الباقة');
    const val = pr.type === 'pct' ? r2((pl.price * pr.value) / 100) : Math.min(pl.price, r2(pr.value));
    return { ok: true, val, name: pr.name, promo: pr };
  }
  function addPromo(S, i, ctx) {
    if (!Array.isArray(S.settings.promos)) S.settings.promos = [];
    if (S.settings.promos.length >= 50) return fail('الحد الأقصى 50 عرض');
    const name = String(i.name || '').trim(); if (!name || name.length > 40) return fail('اسم العرض مطلوب (حتى 40 حرف)');
    if (S.settings.promos.some((p) => p.name === name && p.active !== false)) return fail('يوجد عرض نشط بنفس الاسم');
    if (i.type !== 'pct' && i.type !== 'amt') return fail('نوع العرض غير صحيح');
    let value;
    if (i.type === 'pct') { const n = Number(i.value); if (String(i.value).trim() === '' || !Number.isInteger(n) || n < 1 || n > 100) return fail('نسبة العرض رقم صحيح من 1 إلى 100'); value = n; }
    else { const m = parseMoney(i.value, { allowZero: false }); if (!m.ok) return fail('قيمة العرض: ' + m.error); value = m.val; }
    const from = String(i.from || '').trim(), to = String(i.to || '').trim();
    if (from && !isDate(from)) return fail('تاريخ بداية العرض غير صحيح'); if (to && !isDate(to)) return fail('تاريخ نهاية العرض غير صحيح');
    if (from && to && to < from) return fail('نهاية العرض قبل بدايته');
    const plans = Array.isArray(i.plans) ? i.plans.map(Number).filter((n) => Number.isInteger(n)) : [];
    if (plans.some((id) => !S.plans.find((p) => p.id === id))) return fail('باقة غير موجودة');
    const pr = { id: nid(S), name, type: i.type, value, from, to, plans, active: true };
    S.settings.promos.push(pr); log(S, 'إضافة عرض', name + ' (' + (i.type === 'pct' ? value + '%' : value + ' ج') + ')', ctx); return { ok: true, promo: pr };
  }
  function setPromoActive(S, i, ctx) {
    const pr = (S.settings.promos || []).find((p) => p.id === i.id); if (!pr) return fail('العرض غير موجود');
    pr.active = !!i.active; log(S, pr.active ? 'تفعيل عرض' : 'إيقاف عرض', pr.name, ctx); return { ok: true };
  }
  function deletePromo(S, i, ctx) {
    const pr = (S.settings.promos || []).find((p) => p.id === i.id); if (!pr) return fail('العرض غير موجود');
    S.settings.promos = S.settings.promos.filter((p) => p.id !== i.id); log(S, 'حذف عرض', pr.name, ctx); return { ok: true };
  }

  // ---------- sales and payments ----------
  function sell(S, i, ctx) {
    const mem = S.mem.find((m) => m.id === i.mem); if (!mem) return fail('اختر العضو');
    if (mem.archived) return fail('العضو مؤرشف ولا يمكن البيع له');
    const pl = S.plans.find((p) => p.id === i.plan); if (!pl) return fail('اختر الباقة');
    if (pl.active === false) return fail('هذه الباقة معطّلة ولا يمكن البيع بها');
    if (!isDate(i.start)) return fail('حدد تاريخ البداية');
    const t = today(ctx.now);
    if (diffDays(i.start, t) > 366 || diffDays(t, i.start) > 366) return fail('تاريخ البداية بعيد جدًا');
    let d = parseMoney(i.disc, { allowZero: true, empty: 0 }); if (!d.ok) return fail('الخصم: ' + d.error);
    let promoUsed = null;
    if (i.promo !== undefined && i.promo !== null && String(i.promo) !== '') {
      if (d.val > 0) return fail('لا يمكن الجمع بين عرض وخصم يدوي');
      const pdx = promoDiscount(S, Number(i.promo), pl, t); if (!pdx.ok) return fail(pdx.error);
      d = { ok: true, val: pdx.val }; promoUsed = pdx;
    }
    // payMode: 'full' = the member pays the whole final price now, so the payment is exactly the final price and no balance can be left.
    // 'later' = installments: whatever is not paid now stays as a remaining balance. Missing = old behaviour ('later').
    if (i.payMode !== undefined && i.payMode !== 'full' && i.payMode !== 'later') return fail('اختر: دفع كامل الآن أو دفع لاحق');
    let pd = parseMoney(i.paid, { allowZero: true, empty: 0 }); if (!pd.ok) return fail('المدفوع: ' + pd.error);
    if (!METHODS.includes(i.method)) return fail('اختر طريقة الدفع');
    if (d.val > pl.price) return fail('قيمة الخصم أكبر من السعر');
    const maxPct = S.settings.maxDiscPct == null ? 20 : S.settings.maxDiscPct;
    if (!promoUsed && d.val > r2((pl.price * maxPct) / 100)) return fail('الخصم أكبر من الحد المسموح (' + maxPct + '% من السعر)');
    const why = promoUsed ? 'عرض: ' + promoUsed.name : String(i.discWhy || '').trim();
    if (d.val > 0 && !why) return fail('اكتب سبب الخصم');
    const fin = r2(pl.price - d.val);
    if (i.payMode === 'full') { const given = String(i.paid == null ? '' : i.paid).trim(); if (given !== '' && Number(given) !== 0 && r2(Number(given)) !== fin) return fail('دفع كامل: المبلغ لازم يساوي ' + fin + '. لو الاتفاق على سعر أقل استخدم الخصم مع السبب'); pd = { ok: true, val: fin }; }
    if (pd.val > fin) return fail('المدفوع أكبر من المبلغ النهائي');
    const end = addDays(i.start, pl.days - 1), sh = openShift(S);
    if (overlaps(S, mem.id, i.start, end)) return fail('يوجد اشتراك نشط متداخل لهذا العضو في نفس الفترة');
    if (pd.val > 0 && !sh) return fail('افتح وردية أولًا قبل تسجيل أي دفعة');
    const at = ctx.now.toISOString();
    const s = { id: nid(S), mem: mem.id, plan: pl.name, planId: pl.id, price: pl.price, disc: d.val, final: fin, start: i.start, end, created: t, at, rno: (S.rno = (S.rno || 0) + 1), cashier: sh ? sh.cashier : '-', qr: genToken(S, mem.no, ctx.rand) };
    if (pl.sessions) s.sessions = pl.sessions;
    if (d.val > 0) s.discWhy = why;
    if (i.payMode) s.payMode = i.payMode;
    if (promoUsed) { s.promo = promoUsed.promo.id; s.promoName = promoUsed.name; }
    S.subs.push(s);
    if (pd.val > 0) S.pays.push({ id: nid(S), sub: s.id, amt: pd.val, method: i.method, shift: sh.id, at });
    log(S, 'بيع اشتراك', mem.name + ' - ' + pl.name + ' - ' + fin + (d.val > 0 ? ' (خصم ' + d.val + ': ' + why + ')' : ''), ctx);
    return { ok: true, sub: s, remaining: r2(fin - pd.val) };
  }
  function collect(S, i, ctx) {
    const s = subById(S, i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (s.cancelled) return fail('الاشتراك ملغي');
    const sh = openShift(S); if (!sh) return fail('افتح وردية أولًا');
    const rem = owed(S, s);
    const a = parseMoney(i.amt); if (!a.ok) return a;
    if (a.val > rem) return fail('المبلغ أكبر من المتبقي (' + rem + ')');
    if (!METHODS.includes(i.method)) return fail('اختر طريقة الدفع');
    if (recentSame(S.pays, ctx, 3000, (p) => p.sub === s.id && p.amt === a.val && p.method === i.method)) return fail('تم تسجيل نفس الدفعة قبل لحظات');
    const p = { id: nid(S), sub: s.id, amt: a.val, method: i.method, shift: sh.id, at: ctx.now.toISOString() };
    S.pays.push(p); log(S, 'تحصيل', (S.mem.find((m) => m.id === s.mem) || {}).name + ' ' + a.val, ctx);
    return { ok: true, pay: p };
  }
  // Manager only (the cashier save path drops s.waived). Clears the REMAINING balance of one subscription when the owner agreed a lower price.
  // Nothing is deleted: the price, discount, payments stay as they were; the waived amount, reason and time are kept on the subscription and in the log.
  function waiveBalance(S, i, ctx) {
    const s = subById(S, i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (s.cancelled) return fail('الاشتراك ملغي');
    const rem = owed(S, s); if (rem <= 0) return fail('لا يوجد مبلغ متبقي على هذا الاشتراك');
    const why = String(i.why || '').replace(/\s+/g, ' ').trim(); if (!why) return fail('اكتب سبب إعفاء المتبقي'); if (why.length > 200) return fail('السبب طويل');
    s.waived = { amt: rem, why, at: ctx.now.toISOString() };
    log(S, 'إعفاء متبقي', (S.mem.find((m) => m.id === s.mem) || {}).name + ' - ' + s.plan + ' - ' + rem + ' - ' + why, ctx);
    return { ok: true, waived: rem };
  }
  function refund(S, i, ctx) {
    const p = S.pays.find((x) => x.id === i.pay);
    if (!p) return fail('الدفعة الأصلية غير موجودة');
    if (p.amt <= 0 || p.ref) return fail('لا يمكن استرداد حركة استرداد');
    if (S.pays.some((x) => x.ref === p.id)) return fail('هذه الدفعة تم استردادها من قبل');
    const why = String(i.why || '').trim(); if (!why) return fail('الاسترداد يحتاج سببًا');
    const sh = openShift(S); if (!sh) return fail('افتح وردية أولًا');
    const s = subById(S, p.sub); if (!s) return fail('الاشتراك غير موجود');
    if (p.method === 'نقدي' && shiftCash(S, sh) < p.amt) return fail('النقدية في الوردية أقل من مبلغ الاسترداد. أضف للخزنة أولًا');
    const r = { id: nid(S), sub: p.sub, amt: -p.amt, method: p.method, shift: sh.id, at: ctx.now.toISOString(), ref: p.id, why, by: sh.cashier };
    S.pays.push(r);
    if (!s.cancelled) s.cancelled = { at: r.at, why, pay: p.id };
    log(S, 'استرداد', p.amt + ' - ' + why + ' (الاشتراك أُلغي وكود QR أُوقف)', ctx);
    return { ok: true, pay: r };
  }


  // ---------- member / subscription management (manager only, enforced in main by the save rules) ----------
  const clean = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
  function stopSub(S, i, ctx) {
    const s = S.subs.find((x) => x.id === i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (s.cancelled) return fail('الاشتراك ملغي أو متوقف بالفعل');
    const why = clean(i.why); if (!why) return fail('إيقاف الاشتراك يحتاج سببًا'); if (why.length > 200) return fail('السبب طويل');
    s.cancelled = { at: ctx.now.toISOString(), why, stopped: true }; delete s.frozen;
    log(S, 'إيقاف اشتراك', s.id + ' - ' + why + ' (QR أُوقف، لا استرداد تلقائي)', ctx); return { ok: true };
  }
  function freezeSub(S, i, ctx) {
    const s = S.subs.find((x) => x.id === i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (s.cancelled) return fail('الاشتراك ملغي أو متوقف'); if (s.frozen) return fail('الاشتراك مجمّد بالفعل');
    const day = today(ctx.now); if (s.end < day) return fail('الاشتراك منتهي ولا يمكن تجميده'); if (s.start > day) return fail('الاشتراك لم يبدأ بعد');
    const why = clean(i.why); if (!why) return fail('التجميد يحتاج سببًا'); if (why.length > 200) return fail('السبب طويل');
    s.frozen = { at: ctx.now.toISOString(), day, why };
    log(S, 'تجميد اشتراك', s.id + ' - ' + why, ctx); return { ok: true };
  }
  // transfer a running subscription to another member (manager). Money stays exactly as it is: no payment is created or moved.
  function transferSub(S, i, ctx) {
    const s = S.subs.find((x) => x.id === i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (s.cancelled) return fail('الاشتراك ملغي أو متوقف'); if (s.end < today(ctx.now)) return fail('الاشتراك منتهي');
    const to = S.mem.find((x) => x.id === i.to); if (!to) return fail('العضو الجديد غير موجود'); if (to.archived) return fail('العضو الجديد مؤرشف');
    if (to.id === s.mem) return fail('نفس العضو'); const why = clean(i.why); if (!why) return fail('النقل يحتاج سببًا'); if (why.length > 200) return fail('السبب طويل');
    const clash = overlaps(S, to.id, s.start, s.end); if (clash) return fail('عند العضو الجديد اشتراك فعال في نفس الفترة');
    const from = S.mem.find((x) => x.id === s.mem) || {};
    (s.transfers = s.transfers || []).push({ from: s.mem, to: to.id, at: ctx.now.toISOString(), why }); s.mem = to.id;
    log(S, 'نقل اشتراك', s.id + ' من ' + (from.name || '?') + ' إلى ' + to.name + ' - ' + why + ' (لا تغيير في أي مبلغ)', ctx); return { ok: true };
  }
  function resumeSub(S, i, ctx) {
    const s = S.subs.find((x) => x.id === i.sub); if (!s) return fail('الاشتراك غير موجود');
    if (!s.frozen) return fail('الاشتراك غير مجمّد');
    const day = today(ctx.now); const days = Math.max(0, diffDays(day, s.frozen.day));
    s.end = addDays(s.end, days); (s.freezes = s.freezes || []).push({ from: s.frozen.day, to: day, days }); delete s.frozen;
    log(S, 'استئناف اشتراك', s.id + ' - تمديد ' + days + ' يوم، ينتهي ' + s.end, ctx); return { ok: true, days, end: s.end };
  }
  // restore an archived member: same member number, same history
  function restoreMember(S, i, ctx) {
    const m = S.mem.find((x) => x.id === i.id); if (!m) return fail('العضو غير موجود');
    if (!m.archived) return fail('العضو غير مؤرشف');
    const dup = S.mem.find((x) => x.id !== m.id && !x.archived && x.name.toLowerCase() === m.name.toLowerCase() && x.phone === m.phone);
    if (dup) return fail('يوجد عضو آخر بنفس الاسم والهاتف (رقم ' + dup.no + '). عدّل أحدهما أولًا');
    delete m.archived; log(S, 'استعادة عضو', m.no + ' ' + m.name, ctx); return { ok: true, member: m };
  }
  // delete: a member with no history is removed; a member with subscriptions/payments/attendance is archived so the books never lose a record
  function deleteMember(S, i, ctx) {
    const idx = S.mem.findIndex((x) => x.id === i.id); if (idx < 0) return fail('العضو غير موجود');
    const m = S.mem[idx]; if (m.archived) return fail('العضو مؤرشف بالفعل');
    const why = clean(i.why); if (!why) return fail('الحذف يحتاج سببًا'); if (why.length > 200) return fail('السبب طويل');
    if (S.subs.some((x) => x.mem === m.id && !x.cancelled && !x.frozen && x.end >= today(ctx.now))) return fail('للعضو اشتراك فعال. أوقف الاشتراك أولًا');
    const hist = S.subs.some((x) => x.mem === m.id) || S.att.some((a) => a.mem === m.id);
    if (hist) { m.archived = { at: ctx.now.toISOString(), why }; log(S, 'أرشفة عضو', m.no + ' ' + m.name + ' - ' + why + ' (له سجل مالي فلم يُمسح)', ctx); return { ok: true, archived: true }; }
    S.mem.splice(idx, 1); log(S, 'حذف عضو', m.no + ' ' + m.name + ' - ' + why, ctx); return { ok: true, archived: false };
  }

  // ---------- shifts and cashbox ----------
  function openShiftOp(S, i, ctx) {
    const cn = String(i.cashier || '').replace(/\s+/g, ' ').trim();
    if (!cn) return fail('أدخل اسم الكاشير'); if (cn.length > 60) return fail('اسم الكاشير طويل');
    if (openShift(S)) return fail('توجد وردية مفتوحة بالفعل');
    const type = i.type; if (type !== 'morning' && type !== 'evening') return fail('اختر نوع الوردية: صباحية أو مسائية');
    const o = parseMoney(i.open, { allowZero: true, empty: 0 }); if (!o.ok) return fail('الرصيد الافتتاحي: ' + o.error);
    const sh = { id: nid(S), cashier: cn, type, open: o.val, opened: ctx.now.toISOString(), tx: [], closed: false };
    S.shifts.push(sh); log(S, 'فتح وردية', cn + ' - ' + (type === 'morning' ? 'صباحية' : 'مسائية') + ' - افتتاحي ' + o.val, ctx); return { ok: true, shift: sh };
  }
  function shiftTx(S, i, ctx) {
    const sh = openShift(S); if (!sh) return fail('لا توجد وردية مفتوحة');
    if (i.type !== 'in' && i.type !== 'out') return fail('نوع الحركة غير صحيح');
    const a = parseMoney(i.amt); if (!a.ok) return a;
    const why = String(i.why || '').trim(); if (!why) return fail('أدخل المبلغ والسبب');
    if (i.type === 'out' && a.val > shiftCash(S, sh)) return fail('المبلغ أكبر من النقدية الموجودة في الوردية');
    if ((sh.tx || []).slice(-3).some((t) => t.at && ctx.now - new Date(t.at) < 3000 && t.t === i.type && t.amt === a.val && t.why === why)) return fail('تم تسجيل نفس الحركة قبل لحظات');
    (sh.tx = sh.tx || []).push({ t: i.type, amt: a.val, why, at: ctx.now.toISOString() });
    log(S, 'حركة خزنة', (i.type === 'in' ? 'إضافة ' : 'سحب ') + a.val + ' - ' + why, ctx); return { ok: true };
  }
  function closeShift(S, i, ctx) {
    const sh = openShift(S); if (!sh) return fail('لا توجد وردية مفتوحة');
    if (String(i.actual == null ? '' : i.actual).trim() === '') return fail('أدخل الرصيد الفعلي');
    const a = parseMoney(i.actual, { allowZero: true }); if (!a.ok) return fail('الرصيد الفعلي: ' + a.error);
    const exp = shiftCash(S, sh), diff = r2(a.val - exp), note = String(i.note || '').trim();
    if (diff !== 0 && !note) return fail('يوجد فرق ' + diff + ' ج.م. اكتب سببه قبل الإغلاق');
    const mine = S.pays.filter((p) => p.shift === sh.id), byMethod = {}; for (const p of mine) byMethod[p.method] = r2((byMethod[p.method] || 0) + p.amt);
    Object.assign(sh, { closed: true, closedAt: ctx.now.toISOString(), expected: exp, actual: a.val, diff, note, summary: { payments: mine.length, byMethod } });
    log(S, 'إغلاق وردية', sh.cashier + ' فرق ' + diff, ctx); return { ok: true, diff };
  }

  // ================= 1.6.0: FRIDGE cashier (own catalog, stock, shifts and drawer). Stored in S.fr, created on first use so old data is untouched. =================
  const FR_MAXQTY = 999, FR_MAXSTOCK = 100000;
  function frEnsure(S) { if (!S.fr || typeof S.fr !== 'object') S.fr = { seq: 0, no: 0, items: [], shifts: [], sales: [] }; if (!Array.isArray(S.fr.held)) S.fr.held = []; return S.fr; }
  const frId = (F) => (F.seq = (F.seq || 0) + 1);
  const frOpenShift = (S) => ((S.fr && S.fr.shifts) || []).find((s) => !s.closed);
  const frBarcode = (b) => String(b == null ? '' : b).trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).slice(0, 40);
  function frCheckItem(F, i, selfId) {
    const name = String(i.name || '').trim(); if (name.length < 1 || name.length > 60) return fail('اسم المنتج من 1 إلى 60 حرفًا');
    const pr = parseMoney(i.price); if (!pr.ok) return fail('السعر: ' + pr.error);
    const bc = frBarcode(i.barcode); if (bc && !/^[\w\-\.]{1,40}$/.test(bc)) return fail('الباركود يقبل حروف وأرقام فقط');
    if (bc && F.items.some((x) => x.id !== selfId && x.barcode === bc)) return fail('الباركود مستخدم لمنتج آخر');
    if (F.items.some((x) => x.id !== selfId && x.name === name && x.active !== false)) return fail('اسم المنتج مستخدم');
    let qty = null; const rq = String(i.qty == null ? '' : i.qty).trim();
    if (rq !== '') { if (!/^\d{1,6}$/.test(rq) || Number(rq) > FR_MAXSTOCK) return fail('الكمية غير صحيحة'); qty = Number(rq); }
    return { ok: true, name, price: pr.val, barcode: bc, qty };
  }
  function frAddItem(S, i, ctx) {
    const F = frEnsure(S), c = frCheckItem(F, i, 0); if (!c.ok) return c;
    const it = { id: frId(F), name: c.name, price: c.price, barcode: c.barcode, qty: c.qty, active: true };
    F.items.push(it); log(S, 'ثلاجة: إضافة منتج', c.name + ' ' + c.price, ctx); return { ok: true, id: it.id };
  }
  function frEditItem(S, i, ctx) {
    const F = frEnsure(S), it = F.items.find((x) => x.id === i.id); if (!it) return fail('المنتج غير موجود');
    const c = frCheckItem(F, i, it.id); if (!c.ok) return c;
    const old = it.name + ' ' + it.price + ' مخزون ' + it.qty; Object.assign(it, { name: c.name, price: c.price, barcode: c.barcode, qty: c.qty });
    log(S, 'ثلاجة: تعديل منتج', old + ' => ' + c.name + ' ' + c.price + ' مخزون ' + c.qty, ctx); return { ok: true };
  }
  function frSetActive(S, i, ctx) {
    const F = frEnsure(S), it = F.items.find((x) => x.id === i.id); if (!it) return fail('المنتج غير موجود');
    it.active = !!i.active; log(S, 'ثلاجة: ' + (it.active ? 'تفعيل' : 'إيقاف') + ' منتج', it.name, ctx); return { ok: true };
  }
  // add stock (received goods) or set a counted stock; reason logged
  function frStock(S, i, ctx) {
    const F = frEnsure(S), it = F.items.find((x) => x.id === i.id); if (!it) return fail('المنتج غير موجود');
    const rq = String(i.qty == null ? '' : i.qty).trim(); if (!/^\d{1,6}$/.test(rq) || Number(rq) > FR_MAXSTOCK) return fail('الكمية غير صحيحة');
    const q = Number(rq), why = String(i.why || '').trim().slice(0, 100); const before = it.qty;
    if (i.mode === 'add') it.qty = (it.qty || 0) + q; else it.qty = q;
    if (it.qty > FR_MAXSTOCK) { it.qty = before; return fail('الكمية كبيرة جدًا'); }
    log(S, 'ثلاجة: مخزون', it.name + ' ' + (before == null ? '-' : before) + ' => ' + it.qty + (why ? ' (' + why + ')' : ''), ctx); return { ok: true };
  }
  // rows: [{name, price, barcode, qty}] from the manager's Excel file. A new barcode adds a product; an existing barcode (or name) updates the
  // price and either ADDS the quantity to the stock (stockMode 'add', the usual restock) or SETS it (stockMode 'set', a recount) - the manager
  // picks at import. dry:true only previews: nothing changes and each row comes back with its planned action. Bad rows are reported, never silent.
  function frImport(S, rows, ctx, opts) {
    const F = frEnsure(S); if (!Array.isArray(rows) || !rows.length) return fail('الملف فاضي'); if (rows.length > 3000) return fail('عدد الأصناف كبير جدًا (الحد 3000)');
    const o = opts || {}; const mode = o.stockMode === 'set' ? 'set' : 'add';
    const bad = []; let added = 0, updated = 0; const plan = []; const work = JSON.parse(JSON.stringify(F));
    rows.forEach((r, n) => {
      const bc = frBarcode(r.barcode), ex = work.items.find((x) => (bc && x.barcode === bc) || (!bc && x.name === String(r.name || '').trim()));
      const c = frCheckItem(work, { name: r.name, price: r.price, barcode: bc, qty: r.qty }, ex ? ex.id : 0);
      if (!c.ok) { const m = 'سطر ' + (n + 2) + ': ' + c.error; bad.push(m); plan.push({ row: n + 2, action: 'error', error: m }); return; }
      if (ex) {
        const before = ex.qty; let after = before;
        if (c.qty != null) after = mode === 'add' ? (before || 0) + c.qty : c.qty;
        if (after != null && after > FR_MAXSTOCK) { const m = 'سطر ' + (n + 2) + ': الكمية كبيرة جدًا'; bad.push(m); plan.push({ row: n + 2, action: 'error', error: m }); return; }
        Object.assign(ex, { name: c.name, price: c.price, barcode: c.barcode }); if (c.qty != null) ex.qty = after; ex.active = true; updated++;
        plan.push({ row: n + 2, action: 'update', name: c.name, barcode: c.barcode, price: c.price, qtyBefore: before == null ? null : before, qtyAfter: after == null ? null : after, stockMode: c.qty != null ? mode : null });
      } else {
        work.items.push({ id: frId(work), name: c.name, price: c.price, barcode: c.barcode, qty: c.qty, active: true }); added++;
        plan.push({ row: n + 2, action: 'add', name: c.name, barcode: c.barcode, price: c.price, qtyBefore: null, qtyAfter: c.qty });
      }
    });
    if (o.dry) return { ok: true, dry: true, added, updated, bad, plan };
    work.lastImport = { at: ctx.now.toISOString(), items: F.items, added, updated }; // undo of the last import restores exactly this product list
    S.fr = work; log(S, 'ثلاجة: استيراد منتجات', 'جديد ' + added + ' تحديث ' + updated + ' مرفوض ' + bad.length + (mode === 'set' ? ' (تصفير الكميات)' : ''), ctx);
    return { ok: true, added, updated, bad, plan };
  }
  // undo the last Excel import: the product list goes back to exactly what it was before it (stock counts included). Sales stay recorded.
  function frUndoImport(S, ctx) {
    const F = frEnsure(S); const li = F.lastImport; if (!li || !Array.isArray(li.items)) return fail('لا يوجد استيراد للتراجع عنه');
    F.items = li.items; const n = li.added, u = li.updated; delete F.lastImport;
    log(S, 'ثلاجة: تراجع عن استيراد', 'استيراد ' + li.at + ' (جديد ' + n + ' تحديث ' + u + ')', ctx); return { ok: true };
  }
  // stocktake (جرد): compare the counted quantity with the system stock for tracked items; keep the result; optionally set stock to the count
  function frCount(S, i, ctx) {
    const F = frEnsure(S); const rows = Array.isArray(i.counts) ? i.counts : []; if (!rows.length) return fail('أدخل كميات الجرد');
    const out = []; for (const r of rows) {
      const it = F.items.find((x) => x.id === r.id); if (!it) return fail('منتج غير موجود في الجرد');
      const rq = String(r.qty == null ? '' : r.qty).trim(); if (rq === '') continue; if (!/^\d{1,6}$/.test(rq)) return fail('كمية الجرد غير صحيحة: ' + it.name);
      const counted = Number(rq), expected = it.qty == null ? 0 : it.qty; out.push({ item: it.id, name: it.name, expected, counted, diff: counted - expected, price: it.price });
    }
    if (!out.length) return fail('لم تُدخل أي كمية');
    const rec = { id: frId(F), at: ctx.now.toISOString(), rows: out, applied: !!i.apply, by: String(i.by || '').slice(0, 60) };
    (F.counts = F.counts || []).push(rec);
    if (i.apply) for (const r of out) F.items.find((x) => x.id === r.item).qty = r.counted;
    const short = out.filter((r) => r.diff < 0).reduce((a, r) => a + -r.diff * r.price, 0), over = out.filter((r) => r.diff > 0).reduce((a, r) => a + r.diff * r.price, 0);
    log(S, 'ثلاجة: جرد', out.length + ' صنف | عجز ' + r2(short) + ' زيادة ' + r2(over) + (i.apply ? ' (تم تعديل المخزون)' : ''), ctx); return { ok: true, rec, shortValue: r2(short), overValue: r2(over) };
  }
  function frShiftExpected(S, sh) { const F = frEnsure(S); let t = sh.open; for (const s of F.sales) if (s.shift === sh.id && !s.void) t += s.total; return r2(t); }
  function frOpenShiftOp(S, i, ctx) {
    const F = frEnsure(S); if (frOpenShift(S)) return fail('فيه وردية ثلاجة مفتوحة');
    const cn = String(i.cashier || '').trim(); if (!cn || cn.length > 60) return fail('اسم كاشير الثلاجة غير صحيح');
    const o = parseMoney(i.open, { allowZero: true, empty: 0 }); if (!o.ok) return fail('الرصيد الافتتاحي: ' + o.error);
    F.shifts.push({ id: frId(F), cashier: cn, open: o.val, opened: ctx.now.toISOString(), closed: false });
    log(S, 'ثلاجة: فتح وردية', cn + ' رصيد ' + o.val, ctx); return { ok: true };
  }
  // one checked cart -> priced lines + total; stock must cover it. Used by the sale and by holding an invoice.
  function frCart(F, lines) {
    const want = new Map(); for (const l of lines) { const q = Number(l && l.qty); if (!l || !Number.isInteger(q) || q < 1 || q > FR_MAXQTY) return fail('الكمية غير صحيحة'); want.set(l.id, (want.get(l.id) || 0) + q); }
    if (!want.size) return fail('السلة فاضية'); if (want.size > 60) return fail('عدد الأصناف كبير');
    const out = []; let total = 0;
    for (const [id, q] of want) {
      const it = F.items.find((x) => x.id === id); if (!it || it.active === false) return fail('منتج غير موجود أو موقوف');
      if (it.qty != null && q > it.qty) return fail('المخزون غير كافٍ: ' + it.name + ' (المتاح ' + it.qty + ')');
      out.push({ item: it.id, name: it.name, price: it.price, qty: q }); total = r2(total + r2(it.price * q));
    }
    if (total <= 0 || total > MAXAMT) return fail('إجمالي الفاتورة غير صحيح');
    return { ok: true, lines: out, total };
  }
  const frDeduct = (F, lines, sign) => { for (const l of lines) { const it = F.items.find((x) => x.id === l.item); if (it && it.qty != null) it.qty += sign > 0 ? l.qty : -l.qty; } };
  const frDup = (F, sig, ctx) => F.sales.slice(-3).some((x) => !x.void && ctx.now - new Date(x.at) < 1200 && JSON.stringify(x.lines) === sig) || F.held.slice(-3).some((x) => x.status === 'held' && ctx.now - new Date(x.at) < 1200 && JSON.stringify(x.lines) === sig);
  function frSell(S, i, ctx) {
    const F = frEnsure(S), sh = frOpenShift(S); if (!sh) return fail('افتح وردية الثلاجة الأول');
    if (!openShift(S)) return fail('وردية الجيم لازم تكون مفتوحة عشان تبيع من الثلاجة');
    const c = frCart(F, Array.isArray(i.lines) ? i.lines : []); if (!c.ok) return c;
    if (frDup(F, JSON.stringify(c.lines), ctx)) return fail('نفس الفاتورة اتسجلت من لحظات');
    frDeduct(F, c.lines, -1);
    const sale = { id: frId(F), no: (F.no = (F.no || 0) + 1), at: ctx.now.toISOString(), shift: sh.id, lines: c.lines, total: c.total };
    F.sales.push(sale); log(S, 'ثلاجة: بيع', '#' + sale.no + ' ' + c.total, ctx); return { ok: true, sale };
  }
  // held invoice (فاتورة معلقة): the customer took the items and pays later. Stock is deducted NOW so it stays true;
  // paying creates the final sale with NO second deduction; cancelling (manager, with a reason) returns the stock.
  function frHold(S, i, ctx) {
    const F = frEnsure(S), sh = frOpenShift(S); if (!sh) return fail('افتح وردية الثلاجة الأول');
    if (!openShift(S)) return fail('وردية الجيم لازم تكون مفتوحة عشان تبيع من الثلاجة');
    const c = frCart(F, Array.isArray(i.lines) ? i.lines : []); if (!c.ok) return c;
    if (frDup(F, JSON.stringify(c.lines), ctx)) return fail('نفس الفاتورة اتعلقت من لحظات');
    frDeduct(F, c.lines, -1);
    const h = { id: frId(F), at: ctx.now.toISOString(), by: String(i.by || '').slice(0, 60), holdShift: sh.id, lines: c.lines, total: c.total, status: 'held' };
    F.held.push(h); log(S, 'ثلاجة: تعليق فاتورة', '#' + h.id + ' ' + c.total, ctx); return { ok: true, held: h };
  }
  function frPayHeld(S, i, ctx) {
    const F = frEnsure(S), h = F.held.find((x) => x.id === i.id); if (!h) return fail('الفاتورة المعلقة غير موجودة');
    if (h.status !== 'held') return fail(h.status === 'paid' ? 'الفاتورة اتدفعت بالفعل' : 'الفاتورة ملغاة');
    const sh = frOpenShift(S); if (!sh) return fail('افتح وردية الثلاجة الأول');
    if (!openShift(S)) return fail('وردية الجيم لازم تكون مفتوحة عشان تبيع من الثلاجة');
    const sale = { id: frId(F), no: (F.no = (F.no || 0) + 1), at: ctx.now.toISOString(), shift: sh.id, lines: h.lines, total: h.total, held: h.id };
    F.sales.push(sale); Object.assign(h, { status: 'paid', paidAt: ctx.now.toISOString(), saleId: sale.id, shift: sh.id });
    log(S, 'ثلاجة: دفع فاتورة معلقة', '#' + sale.no + ' ' + h.total, ctx); return { ok: true, sale };
  }
  function frCancelHeld(S, i, ctx) {
    const F = frEnsure(S), h = F.held.find((x) => x.id === i.id); if (!h) return fail('الفاتورة المعلقة غير موجودة');
    if (h.status !== 'held') return fail(h.status === 'paid' ? 'الفاتورة اتدفعت بالفعل' : 'الفاتورة ملغاة بالفعل');
    const why = String(i.why || '').trim(); if (!why) return fail('اكتب سبب الإلغاء'); if (why.length > 200) return fail('السبب طويل');
    h.status = 'cancelled'; h.cancel = { at: ctx.now.toISOString(), why, by: String(i.by || '').slice(0, 60) };
    frDeduct(F, h.lines, +1);
    log(S, 'ثلاجة: إلغاء فاتورة معلقة', '#' + h.id + ' ' + h.total + ' السبب: ' + why + (i.by ? ' [' + i.by + ']' : ''), ctx); return { ok: true };
  }
  function frVoid(S, i, ctx) {
    const F = frEnsure(S), sale = F.sales.find((x) => x.id === i.id); if (!sale) return fail('الفاتورة غير موجودة'); if (sale.void) return fail('الفاتورة ملغاة بالفعل');
    const sh = F.shifts.find((x) => x.id === sale.shift); if (!sh || sh.closed) return fail('الوردية مقفولة. أعد فتحها الأول');
    const why = String(i.why || '').trim(); if (!why) return fail('اكتب سبب الإلغاء'); if (why.length > 200) return fail('السبب طويل');
    sale.void = { at: ctx.now.toISOString(), why, by: String(i.by || '').slice(0, 60) };
    frDeduct(F, sale.lines, +1);
    log(S, 'ثلاجة: إلغاء فاتورة', '#' + sale.no + ' ' + sale.total + ' السبب: ' + why + (i.by ? ' [' + i.by + ']' : ''), ctx); return { ok: true };
  }
  // edit a sold invoice (quantities/lines) with a mandatory reason: old stock returns, the new cart is checked and deducted,
  // the invoice keeps its number, and every edit keeps a before snapshot. Only while its shift is open.
  function frEditSale(S, i, ctx) {
    const F = frEnsure(S), sale = F.sales.find((x) => x.id === i.id); if (!sale) return fail('الفاتورة غير موجودة');
    if (sale.void) return fail('الفاتورة ملغاة. أعد البيع من جديد');
    const sh = F.shifts.find((x) => x.id === sale.shift); if (!sh || sh.closed) return fail('الوردية مقفولة. أعد فتحها الأول');
    const why = String(i.why || '').trim(); if (!why) return fail('اكتب سبب التعديل'); if (why.length > 200) return fail('السبب طويل');
    frDeduct(F, sale.lines, +1); // return the old quantities first so the new cart is checked against true stock
    const c = frCart(F, Array.isArray(i.lines) ? i.lines : []);
    if (!c.ok) { frDeduct(F, sale.lines, -1); return c; } // put the old sale back exactly as it was
    frDeduct(F, c.lines, -1);
    (sale.edits = sale.edits || []).push({ at: ctx.now.toISOString(), by: String(i.by || '').slice(0, 60), why, was: { lines: sale.lines, total: sale.total }, after: c.total });
    if (sale.edits.length > 50) return fail('الفاتورة اتعدلت مرات كتير');
    sale.lines = c.lines; sale.total = c.total;
    log(S, 'ثلاجة: تعديل فاتورة', '#' + sale.no + ' => ' + c.total + ' السبب: ' + why + (i.by ? ' [' + i.by + ']' : ''), ctx); return { ok: true, sale };
  }
  function frCloseShift(S, i, ctx) {
    const sh = frOpenShift(S); if (!sh) return fail('لا توجد وردية ثلاجة مفتوحة');
    const held = (F0 => F0.held.filter((h) => h.status === 'held'))(frEnsure(S));
    if (held.length && !i.allowHeld) return { ok: false, held: held.length, error: 'فيه ' + held.length + ' فاتورة معلقة لم تُدفع. راجعها أو أكّد الإغلاق مع وجودها' };
    if (String(i.actual == null ? '' : i.actual).trim() === '') return fail('أدخل الرصيد الفعلي');
    const a = parseMoney(i.actual, { allowZero: true }); if (!a.ok) return fail('الرصيد الفعلي: ' + a.error);
    const exp = frShiftExpected(S, sh), diff = r2(a.val - exp), note = String(i.note || '').trim().slice(0, 200);
    if (diff !== 0 && !note) return fail('يوجد فرق ' + diff + ' ج.م. اكتب سببه قبل الإغلاق');
    Object.assign(sh, { closed: true, closedAt: ctx.now.toISOString(), expected: exp, actual: a.val, diff, note });
    log(S, 'ثلاجة: إغلاق وردية', sh.cashier + ' فرق ' + diff, ctx); return { ok: true, diff };
  }
  function frReopenShift(S, i, ctx) {
    const F = frEnsure(S); if (frOpenShift(S)) return fail('فيه وردية ثلاجة مفتوحة. اقفلها الأول');
    const sh = F.shifts.find((x) => x.id === i.id && x.closed); if (!sh) return fail('الوردية غير موجودة أو غير مقفولة');
    const why = String(i.reason || '').trim(); if (!why) return fail('اكتب سبب إعادة الفتح'); if (why.length > 200) return fail('السبب طويل');
    if ((sh.reopens || []).length >= 20) return fail('الوردية اتفتحت مرات كتير');
    (sh.reopens = sh.reopens || []).push({ at: ctx.now.toISOString(), reason: why, by: String(i.by || '').slice(0, 60), was: { closedAt: sh.closedAt, expected: sh.expected, actual: sh.actual, diff: sh.diff, note: sh.note || '' } });
    for (const k of ['closedAt', 'expected', 'actual', 'diff']) delete sh[k]; sh.note = ''; sh.closed = false;
    log(S, 'ثلاجة: إعادة فتح وردية', sh.cashier + ' السبب: ' + why + ' | الإغلاق السابق: فعلي ' + sh.reopens[sh.reopens.length - 1].was.actual + ' فرق ' + sh.reopens[sh.reopens.length - 1].was.diff, ctx); return { ok: true };
  }
  // totals for a day (or a shift): what was sold, what is left
  const frShiftSales = (S, sh) => { const F = frEnsure(S); return r2(F.sales.filter((x) => sh && x.shift === sh.id && !x.void).reduce((a, x) => a + x.total, 0)); };
  function frReport(S, from, to) {
    const F = frEnsure(S), inR = (d) => d >= from && d <= to; const by = {}; let total = 0, items = 0, count = 0, voided = 0;
    for (const s of F.sales) { if (!inR(dayOf(s.at))) continue; if (s.void) { voided++; continue; } count++; total = r2(total + s.total); for (const l of s.lines) { items += l.qty; const o = by[l.item] = by[l.item] || { name: l.name, qty: 0, sum: 0 }; o.qty += l.qty; o.sum = r2(o.sum + r2(l.price * l.qty)); } }
    const shifts = F.shifts.filter((sh) => inR(dayOf(sh.opened)) || !sh.closed || (sh.closedAt && inR(dayOf(sh.closedAt)))).map((sh) => ({ id: sh.id, cashier: sh.cashier, opened: sh.opened, open: sh.open, closed: !!sh.closed, expected: sh.closed ? sh.expected : frShiftExpected(S, sh), actual: sh.closed ? sh.actual : null, diff: sh.closed ? sh.diff : null, note: sh.note || '', reopens: (sh.reopens || []).length }));
    const held = F.held.filter((h) => h.status === 'held').map((h) => ({ id: h.id, at: h.at, by: h.by, total: h.total, lines: h.lines.length, items: h.lines.reduce((a, l) => a + l.qty, 0) }));
    // every correction with a name on it, so the manager sees who changed what (the "cashier edits" section)
    const changes = [];
    for (const x of F.sales) {
      if (x.void && inR(dayOf(x.void.at))) changes.push({ at: x.void.at, kind: 'void', by: x.void.by || '', detail: 'إلغاء فاتورة #' + x.no + ' (' + x.total + ' ج.م): ' + x.void.why });
      for (const e of x.edits || []) if (inR(dayOf(e.at))) changes.push({ at: e.at, kind: 'edit', by: e.by || '', detail: 'تعديل فاتورة #' + x.no + ' من ' + e.was.total + ' إلى ' + (e.after != null ? e.after : x.total) + ' ج.م: ' + e.why });
    }
    for (const h of F.held) if (h.status === 'cancelled' && h.cancel && inR(dayOf(h.cancel.at))) changes.push({ at: h.cancel.at, kind: 'cancel-held', by: h.cancel.by || '', detail: 'إلغاء فاتورة معلقة #' + h.id + ' (' + h.total + ' ج.م): ' + h.cancel.why });
    for (const sh of F.shifts) for (const rp of sh.reopens || []) if (inR(dayOf(rp.at))) changes.push({ at: rp.at, kind: 'reopen', by: rp.by || '', detail: 'إعادة فتح وردية ' + sh.cashier + ': ' + rp.reason });
    changes.sort((a, b) => (a.at < b.at ? 1 : -1));
    return { total, items, count, voided, byItem: Object.values(by).sort((a, b) => b.qty - a.qty), shifts, held, changes, stock: F.items.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name, qty: x.qty })) };
  }
  function frValidate(S, err, validIso) {
    const F = S.fr; if (F === undefined) return; const isId = (x) => Number.isInteger(x) && x > 0;
    if (!F || typeof F !== 'object' || Array.isArray(F) || !Array.isArray(F.items) || !Array.isArray(F.shifts) || !Array.isArray(F.sales)) { err('بيانات الثلاجة غير صحيحة'); return; }
    const ids = new Set(); const uid = (t, o) => { if (!o || typeof o !== 'object' || !isId(o.id) || ids.has(o.id)) { err('ثلاجة ' + t + ': رقم داخلي غير صحيح'); return false; } ids.add(o.id); return true; };
    const bcs = new Set();
    for (const x of F.items) { if (!uid('منتج', x)) continue; if (typeof x.name !== 'string' || !x.name.trim() || !isMoney(x.price)) err('ثلاجة منتج ' + x.id + ': بيانات غير صحيحة'); if (x.qty !== null && !(Number.isInteger(x.qty) && x.qty >= 0)) err('ثلاجة منتج ' + x.id + ': المخزون غير صحيح'); if (typeof x.barcode !== 'string') err('ثلاجة منتج ' + x.id + ': الباركود'); else if (x.barcode) { if (bcs.has(x.barcode)) err('ثلاجة: باركود مكرر ' + x.barcode); bcs.add(x.barcode); } }
    const sh = new Map(); for (const s of F.shifts) { if (!uid('وردية', s)) continue; sh.set(s.id, s); if (typeof s.cashier !== 'string' || !isMoney(s.open, true) || !validIso(s.opened) || typeof s.closed !== 'boolean') err('ثلاجة وردية ' + s.id + ': بيانات غير صحيحة'); if (s.reopens !== undefined && (!Array.isArray(s.reopens) || s.reopens.length > 20)) err('ثلاجة وردية ' + s.id + ': سجل الفتح'); }
    if (F.shifts.filter((s) => s && s.closed === false).length > 1) err('أكثر من وردية ثلاجة مفتوحة');
    if (F.counts !== undefined && (!Array.isArray(F.counts) || F.counts.some((c) => !c || !isId(c.id) || !validIso(c.at) || !Array.isArray(c.rows)))) err('ثلاجة: سجل الجرد غير صحيح');
    if (F.lastImport !== undefined && (!F.lastImport || !validIso(F.lastImport.at) || !Array.isArray(F.lastImport.items))) err('ثلاجة: سجل التراجع عن الاستيراد غير صحيح');
    if (!Array.isArray(F.held)) { err('ثلاجة: سجل الفواتير المعلقة غير صحيح'); F.held = []; }
    const heldIds = new Set();
    for (const h of F.held) {
      if (!h || typeof h !== 'object' || !isId(h.id) || heldIds.has(h.id) || !validIso(h.at) || !['held', 'paid', 'cancelled'].includes(h.status) || !Array.isArray(h.lines) || !h.lines.length || !isMoney(h.total)) { err('ثلاجة فاتورة معلقة: بيانات غير صحيحة'); continue; }
      heldIds.add(h.id); let t = 0; for (const l of h.lines) { if (!l || !Number.isInteger(l.qty) || l.qty < 1 || !isMoney(l.price)) { err('ثلاجة فاتورة معلقة ' + h.id + ': سطر غير صحيح'); break; } t = r2(t + r2(l.price * l.qty)); }
      if (t !== h.total) err('ثلاجة فاتورة معلقة ' + h.id + ': الإجمالي لا يطابق الأصناف');
      if (h.status === 'paid' && (!validIso(h.paidAt) || !isId(h.saleId))) err('ثلاجة فاتورة معلقة ' + h.id + ': بيانات الدفع ناقصة');
      if (h.status === 'cancelled' && (!h.cancel || !validIso(h.cancel.at) || typeof h.cancel.why !== 'string' || !h.cancel.why)) err('ثلاجة فاتورة معلقة ' + h.id + ': سبب الإلغاء ناقص');
    }
    const nos = new Set();
    for (const s of F.sales) { if (!uid('فاتورة', s)) continue; if (!validIso(s.at) || !sh.has(s.shift) || !Number.isInteger(s.no) || nos.has(s.no) || !Array.isArray(s.lines) || !s.lines.length) { err('ثلاجة فاتورة ' + s.id + ': بيانات غير صحيحة'); continue; } nos.add(s.no);
      let t = 0; for (const l of s.lines) { if (!l || !Number.isInteger(l.qty) || l.qty < 1 || !isMoney(l.price) || typeof l.name !== 'string') { err('ثلاجة فاتورة ' + s.id + ': سطر غير صحيح'); break; } t = r2(t + r2(l.price * l.qty)); }
      if (t !== s.total) err('ثلاجة فاتورة ' + s.id + ': الإجمالي لا يطابق الأصناف'); if (s.void !== undefined && (!s.void || !validIso(s.void.at) || typeof s.void.why !== 'string' || !s.void.why)) err('ثلاجة فاتورة ' + s.id + ': الإلغاء');
      if (s.edits !== undefined && (!Array.isArray(s.edits) || s.edits.length > 50 || s.edits.some((e) => !e || !validIso(e.at) || typeof e.why !== 'string' || !e.why || !e.was || !Array.isArray(e.was.lines) || !isMoney(e.was.total)))) err('ثلاجة فاتورة ' + s.id + ': سجل التعديل'); }
    for (const s of F.shifts) { if (!s || !s.closed) continue; if (!validIso(s.closedAt) || !isMoney(s.actual, true) || typeof s.expected !== 'number' || typeof s.diff !== 'number') { err('ثلاجة وردية ' + s.id + ': بيانات الإغلاق ناقصة'); continue; } if (r2(s.actual - s.expected) !== s.diff) err('ثلاجة وردية ' + s.id + ': الفرق غير صحيح'); if (frShiftExpected(S, s) !== s.expected) err('ثلاجة وردية ' + s.id + ': المتوقع لا يطابق الفواتير'); }
  }

  // 1.5.2: the manager reopens a closed shift by mistake-closure, fixes cash entries, closes it again. Every step is logged and the old closing figures are kept in sh.reopens.
  function reopenShift(S, i, ctx) {
    if (openShift(S)) return fail('فيه وردية مفتوحة دلوقتي. اقفلها الأول');
    const sh = S.shifts.find((x) => x && x.id === i.id && x.closed); if (!sh) return fail('الوردية غير موجودة أو غير مقفولة');
    const why = String(i.reason || '').trim(); if (!why) return fail('اكتب سبب إعادة فتح الوردية');
    if (why.length > 200) return fail('السبب طويل');
    if ((sh.reopens || []).length >= 20) return fail('الوردية اتفتحت مرات كتير');
    (sh.reopens = sh.reopens || []).push({ at: ctx.now.toISOString(), reason: why, by: String(i.by || '').slice(0, 60), was: { closedAt: sh.closedAt, expected: sh.expected, actual: sh.actual, diff: sh.diff, note: sh.note || '' } });
    for (const k of ['closedAt', 'expected', 'actual', 'diff', 'summary']) delete sh[k]; sh.note = '';
    sh.closed = false;
    log(S, 'إعادة فتح وردية', sh.cashier + ' (' + sh.opened + ') السبب: ' + why + ' | الإغلاق السابق: فعلي ' + sh.reopens[sh.reopens.length - 1].was.actual + ' فرق ' + sh.reopens[sh.reopens.length - 1].was.diff, ctx);
    return { ok: true };
  }
  // only inside a reopened shift: remove a wrong cash movement (reason required, logged)
  function deleteShiftTx(S, i, ctx) {
    const sh = openShift(S); if (!sh || !(sh.reopens || []).length) return fail('الحذف متاح فقط داخل وردية معاد فتحها');
    const k = Number(i.idx); if (!Number.isInteger(k) || k < 0 || k >= (sh.tx || []).length) return fail('الحركة غير موجودة');
    const why = String(i.reason || '').trim(); if (!why) return fail('اكتب سبب الحذف'); if (why.length > 200) return fail('السبب طويل');
    const t = sh.tx[k]; sh.tx.splice(k, 1);
    log(S, 'حذف حركة خزنة', (t.t === 'in' ? 'إضافة ' : 'سحب ') + t.amt + ' (' + t.why + ') السبب: ' + why, ctx); return { ok: true };
  }

  // ---------- expenses ----------
  function addExpense(S, i, ctx) {
    if (!CATS.includes(i.cat)) return fail('اختر التصنيف');
    const a = parseMoney(i.amt); if (!a.ok) return a;
    const date = i.date || today(ctx.now);
    if (!isDate(date)) return fail('تاريخ المصروف غير صحيح');
    if (date > today(ctx.now)) return fail('تاريخ المصروف في المستقبل');
    if (diffDays(today(ctx.now), date) > 3650) return fail('تاريخ المصروف قديم جدًا');
    const desc = String(i.desc || '').trim().slice(0, 200);
    if (recentSame(S.exp, ctx, 5000, (e) => e.cat === i.cat && e.amt === a.val && e.date === date && e.desc === desc)) return fail('تم تسجيل نفس المصروف قبل لحظات');
    const e = { id: nid(S), cat: i.cat, amt: a.val, date, desc, ok: false, at: ctx.now.toISOString() };
    if (i.fromCash) {
      const sh = openShift(S); if (!sh) return fail('افتح وردية أولًا للدفع من الخزنة');
      if (a.val > shiftCash(S, sh)) return fail('المبلغ أكبر من النقدية الموجودة في الوردية');
      e.fromCash = true; e.shift = sh.id;
      (sh.tx = sh.tx || []).push({ t: 'out', amt: a.val, why: 'مصروف: ' + i.cat + (desc ? ' - ' + desc : ''), at: e.at, exp: e.id });
    }
    S.exp.push(e); log(S, 'مصروف', i.cat + ' ' + a.val + (e.fromCash ? ' (من الخزنة)' : ''), ctx);
    return { ok: true, exp: e };
  }
  function approveExpense(S, i, ctx) {
    const e = S.exp.find((x) => x.id === i.id); if (!e) return fail('المصروف غير موجود');
    if (e.ok) return fail('المصروف معتمد بالفعل');
    const sh = openShift(S); e.ok = true; e.okAt = ctx.now.toISOString(); e.okBy = sh ? sh.cashier : '-';
    log(S, 'اعتماد مصروف', e.cat + ' ' + e.amt, ctx); return { ok: true };
  }

  // ---------- attendance / QR ----------
  function checkin(S, rawIn, ctx) {
    const hadNonAscii = /[^\x00-\x7F]/.test(String(rawIn == null ? '' : rawIn));
    let raw = String(rawIn == null ? '' : rawIn).trim().slice(0, 80);
    const fx = fixScanLayout(raw); // undo an Arabic keyboard layout before anything is checked
    const layoutFixed = fx.fixed && fx.text !== raw;
    if (layoutFixed) raw = fx.text;
    raw = raw.toUpperCase().slice(0, 40);
    if (!raw) return fail('اكتب رقم العضوية أو امسح الكود');
    const day = today(ctx.now); let m = null, ok = false, res, sub = null;
    if (/^XG/.test(raw)) {
      if (!QR_RE.test(raw)) res = 'كود QR غير صالح - رفض الدخول';
      else {
        sub = S.subs.find((x) => x.qr === raw);
        if (!sub) res = 'QR غير معروف أو قديم - رفض الدخول';
        else {
          m = S.mem.find((x) => x.id === sub.mem);
          if (sub.cancelled) res = 'الاشتراك ملغي أو متوقف أو مسترد - رفض الدخول';
          else if (sub.frozen) res = 'الاشتراك مجمّد - رفض الدخول';
          else if (m && m.archived) res = 'العضو مؤرشف - رفض الدخول';
          else if (subActiveOn(sub, day)) { ok = true; res = 'QR صالح حتى ' + sub.end + ' - السماح بالدخول'; }
          else {
            const cur = m && activeSub(S, m.id, day);
            if (cur) { ok = true; sub = cur; res = 'QR قديم لكن عند العضو اشتراك فعال حتى ' + cur.end + ' - السماح بالدخول'; }
            else res = 'QR خارج فترة الاشتراك (' + sub.start + ' إلى ' + sub.end + ') - رفض الدخول';
          }
        }
      }
    } else if (/^XM/.test(raw)) {
      // member card QR: a random per-member code. Unknown, forged, edited or near-miss codes never match any member.
      if (!CARD_RE.test(raw)) res = 'كود الكارت غير صالح - رفض الدخول';
      else {
        m = S.mem.find((x) => typeof x.card === 'string' && x.card === raw);
        if (!m) res = 'كارت غير معروف أو غير صحيح أو قديم - رفض الدخول';
        else if (m.archived) res = 'العضو مؤرشف - رفض الدخول';
        else {
          sub = activeSub(S, m.id, day);
          if (sub) { ok = true; res = 'كارت صالح حتى ' + sub.end + ' - السماح بالدخول'; }
          else {
            sub = lastSub(S, m.id) || null;
            res = !sub ? 'لا يوجد اشتراك لهذا العضو - رفض الدخول' : sub.cancelled ? 'الاشتراك ملغي أو متوقف أو مسترد - رفض الدخول' : sub.frozen ? 'الاشتراك مجمّد - رفض الدخول' : 'الاشتراك منتهي أو لم يبدأ (' + sub.start + ' إلى ' + sub.end + ') - رفض الدخول';
          }
        }
      }
    } else if (/^\d{1,9}$/.test(raw)) {
      m = S.mem.find((x) => x.no === Number(raw));
      if (!m) res = 'رقم غير معروف';
      else { sub = activeSub(S, m.id, day); if (sub) { ok = true; res = 'عضوية فعالة (إدخال يدوي) - السماح بالدخول'; } else { sub = lastSub(S, m.id) || null; res = !sub ? 'لا يوجد اشتراك لهذا العضو - رفض الدخول' : sub.cancelled ? 'الاشتراك ملغي أو متوقف أو مسترد - رفض الدخول' : sub.frozen ? 'الاشتراك مجمّد - رفض الدخول' : 'الاشتراك منتهي أو لم يبدأ (' + sub.start + ' إلى ' + sub.end + ') - رفض الدخول'; } }
    } else res = 'كود غير مفهوم - رفض الدخول';
    if (ok && sub && sub.sessions) {
      const used = new Set(S.att.filter((a) => a.ok && a.sub === sub.id && dayOf(a.at) !== day).map((a) => dayOf(a.at)));
      if (used.size >= sub.sessions) { ok = false; res = 'انتهت حصص الاشتراك (' + sub.sessions + ' حصة) - رفض الدخول'; }
    }
    if (ok && layoutFixed) res += ' (اتصحّح تلقائيًا من لوحة مفاتيح عربية)'; // visible in the overlay AND kept in the books
    if (!ok && hadNonAscii) res += ' - لوحة المفاتيح عربية؟ حوّلها لإنجليزي وحاول تاني';
    const dup = ok && S.att.some((a) => a.ok && a.mem === m.id && dayOf(a.at) === day);
    // scanner bursts: a card left in front of a repeating scanner fires the same rejection many times a
    // minute; identical rejections of an UNKNOWN code within 60s are recorded once (denials of a known
    // member are part of the books and always recorded)
    const lastAtt = S.att[S.att.length - 1];
    const repeatRej = !ok && !m && lastAtt && !lastAtt.ok && lastAtt.mem === undefined && lastAtt.res === res && (ctx.now.getTime() - Date.parse(lastAtt.at)) < 60000;
    if (!repeatRej) { S.att.push({ at: ctx.now.toISOString(), mem: m ? m.id : undefined, ok, res }); if (ok && sub) S.att[S.att.length - 1].sub = sub.id; }
    const scan = m ? { ok, name: m.name, no: m.no, phone: m.phone, photo: validPhoto(m.photo) ? m.photo : null, plan: sub ? sub.plan : '-', start: sub ? sub.start : '-', end: sub ? sub.end : '-', days: sub ? diffDays(sub.end, day) : null, res, dup, layoutFixed, sessionsLeft: sub && sub.sessions ? sub.sessions - new Set(S.att.filter((a) => a.ok && a.sub === sub.id).map((a) => dayOf(a.at))).size : null }
      : { ok: false, name: 'غير معروف', res, raw: raw.slice(0, 30) };
    return { ok: true, scan };
  }

  // ---------- settings and plans ----------
  function setPlan(S, i, ctx) {
    const p = S.plans.find((x) => x.id === i.id); if (!p) return fail('الباقة غير موجودة');
    if (i.key === 'price') { const a = parseMoney(i.val); if (!a.ok) return a; p.price = a.val; }
    else if (i.key === 'days') { const n = Number(String(i.val).trim()); if (!Number.isInteger(n) || n < 1 || n > 3650) return fail('عدد الأيام يجب أن يكون رقمًا صحيحًا بين 1 و3650'); p.days = n; }
    else return fail('حقل غير معروف');
    log(S, 'تعديل باقة', p.name + ' ' + i.key + '=' + p[i.key], ctx); return { ok: true };
  }
  const planUsed = (S, p) => S.subs.some((x) => x.planId === p.id || (x.planId === undefined && x.plan === p.name));
  function checkPlan(S, i, selfId) {
    const name = String(i.name == null ? '' : i.name).trim().replace(/\s+/g, ' ');
    if (!name) return fail('اكتب اسم الباقة');
    if (name.length > 60) return fail('اسم الباقة أطول من 60 حرفًا');
    if (S.plans.some((x) => x.id !== selfId && x.name.trim().toLowerCase() === name.toLowerCase())) return fail('يوجد باقة بنفس الاسم');
    const pr = parseMoney(i.price); if (!pr.ok) return fail('السعر: ' + pr.error);
    const n = Number(String(i.days == null ? '' : i.days).trim());
    if (!Number.isInteger(n) || n < 1 || n > 3650) return fail('مدة الباقة بالأيام: رقم صحيح من 1 إلى 3650');
    let sessions = 0; const sr = String(i.sessions == null ? '' : i.sessions).trim();
    if (sr !== '' && sr !== '0') { sessions = Number(sr); if (!Number.isInteger(sessions) || sessions < 1 || sessions > 1000) return fail('عدد الحصص: رقم صحيح من 1 إلى 1000 (أو اتركه فارغًا لدخول مفتوح)'); }
    return { ok: true, name, price: pr.val, days: n, sessions };
  }
  function addPlan(S, i, ctx) {
    if (S.plans.length >= 200) return fail('عدد الباقات وصل للحد الأقصى');
    const c = checkPlan(S, i); if (!c.ok) return c;
    const p = { id: nid(S), name: c.name, price: c.price, days: c.days, active: true };
    if (c.sessions) p.sessions = c.sessions;
    S.plans.push(p);
    log(S, 'إضافة باقة', p.name + ' - ' + p.price + ' - ' + p.days + ' يوم' + (p.sessions ? ' - ' + p.sessions + ' حصة' : ''), ctx);
    return { ok: true, plan: p };
  }
  function editPlan(S, i, ctx) {
    const p = S.plans.find((x) => x.id === i.id); if (!p) return fail('الباقة غير موجودة');
    const c = checkPlan(S, i, p.id); if (!c.ok) return c;
    const old = p.name + ' / ' + p.price + ' / ' + p.days + ' يوم' + (p.sessions ? ' / ' + p.sessions + ' حصة' : '');
    p.name = c.name; p.price = c.price; p.days = c.days; if (c.sessions) p.sessions = c.sessions; else delete p.sessions;
    log(S, 'تعديل باقة', old + ' -> ' + p.name + ' / ' + p.price + ' / ' + p.days + ' يوم' + (p.sessions ? ' / ' + p.sessions + ' حصة' : '') + ' (للاشتراكات الجديدة فقط)', ctx);
    return { ok: true, plan: p };
  }
  function setPlanActive(S, i, ctx) {
    const p = S.plans.find((x) => x.id === i.id); if (!p) return fail('الباقة غير موجودة');
    const on = !!i.active;
    if (!on && S.plans.filter((x) => x.active !== false && x.id !== p.id).length === 0) return fail('لازم تبقى باقة واحدة على الأقل مفعّلة');
    p.active = on; log(S, on ? 'تفعيل باقة' : 'تعطيل باقة', p.name, ctx); return { ok: true };
  }
  function deletePlan(S, i, ctx) {
    const p = S.plans.find((x) => x.id === i.id); if (!p) return fail('الباقة غير موجودة');
    if (planUsed(S, p)) return fail('الباقة مستخدمة في اشتراكات. لا تُحذف، عطّلها بدل ذلك');
    if (S.plans.filter((x) => x.active !== false && x.id !== p.id).length === 0) return fail('لازم تبقى باقة واحدة على الأقل مفعّلة');
    S.plans = S.plans.filter((x) => x.id !== p.id); log(S, 'حذف باقة', p.name, ctx); return { ok: true };
  }
  // ---------- cashier permissions (manager-controlled; every key can be turned on or off) ----------
  const CASHPERM = [
    ['frVoid', 'إلغاء فاتورة الثلاجة (وردية مفتوحة)'], ['frEdit', 'تعديل فاتورة الثلاجة (وردية مفتوحة)'], ['frCancelHeld', 'إلغاء فاتورة معلّقة'],
    ['gymRefund', 'استرداد دفعة اشتراك الجيم'], ['gymStop', 'إيقاف اشتراك الجيم'],
    ['frImport', 'استيراد منتجات الثلاجة'], ['frAddProduct', 'إضافة وتعديل منتجات الثلاجة'], ['frStocktake', 'جرد الثلاجة']];
  const CASHPERM_KEYS = CASHPERM.map((x) => x[0]);
  function cashPerm(S, key) { // everything the manager already granted stays on until he turns it off
    const cp = (S && S.settings && S.settings.cashPerm) || {}; return cp[key] !== false;
  }
  function cashVoidMax(S) { const n = Number(S && S.settings && S.settings.cashPerm && S.settings.cashPerm.voidMax); return Number.isFinite(n) && n > 0 ? n : 0; }
  function setCashPerm(S, i, ctx) {
    const cp = Object.assign({}, S.settings.cashPerm || {});
    for (const k of CASHPERM_KEYS) if (i[k] !== undefined) cp[k] = !!i[k];
    if (i.voidMax !== undefined) { const raw = String(i.voidMax == null ? '' : i.voidMax).trim(); if (raw === '') cp.voidMax = 0; else { const m = parseMoney(raw, { allowZero: true }); if (!m.ok) return m; cp.voidMax = m.val; } }
    S.settings.cashPerm = cp;
    log(S, 'صلاحيات الكاشير', CASHPERM_KEYS.filter((k) => cp[k] === false).map((k) => k + ':off').join(' ') + (cp.voidMax ? ' حد الإلغاء ' + cp.voidMax : ''), ctx); return { ok: true };
  }
  function setPrint(S, i, ctx) {
    if (!PAPERS.includes(i.paper)) return fail('مقاس الإيصال غير صحيح');
    const ph = String(i.gymPhone || '').trim();
    if (ph.length > 30 || !/^[0-9٠-٩+\-\s()]*$/.test(ph)) return fail('رقم تليفون الجيم غير صحيح');
    let mp = S.settings.maxDiscPct == null ? 20 : S.settings.maxDiscPct;
    if (i.maxDiscPct !== undefined && String(i.maxDiscPct).trim() !== '') { const n = Number(i.maxDiscPct); if (!Number.isInteger(n) || n < 0 || n > 100) return fail('أقصى خصم يجب أن يكون رقمًا من 0 إلى 100'); mp = n; }
    S.settings.paper = i.paper; S.settings.autoPrint = !!i.autoPrint; S.settings.gymPhone = ph; S.settings.maxDiscPct = mp;
    log(S, 'إعدادات الطباعة', i.paper, ctx); return { ok: true };
  }
  function setDays(S, val) {
    const n = Number(String(val).trim()); if (!Number.isInteger(n) || n < 1 || n > 90) return fail('عدد الأيام من 1 إلى 90');
    S.expDays = n; return { ok: true };
  }

  // ---------- reports (one set of rules for every screen) ----------

  // ---------- trainers, PT sessions and classes ----------
  // PT package = a normal plan with sessions + a trainer on the sale. A PT session is recorded by staff and uses one of the package sessions.
  // Commission = trainer percent of (package final price / sessions) for each session that was really given. It is a report only; it moves no money.
  function ensureGroups(S) { if (!Array.isArray(S.trainers)) S.trainers = []; if (!Array.isArray(S.pt)) S.pt = []; if (!Array.isArray(S.classes)) S.classes = []; if (!Array.isArray(S.bookings)) S.bookings = []; }
  function addTrainer(S, i, ctx) {
    ensureGroups(S); const name = String(i.name || '').trim(); if (!name || name.length > 60) return fail('اكتب اسم المدرب');
    const pct = Number(i.pct == null || i.pct === '' ? 0 : i.pct); if (!Number.isFinite(pct) || pct < 0 || pct > 100) return fail('نسبة المدرب من 0 إلى 100');
    if (S.trainers.some((t) => t.name === name && t.active !== false)) return fail('المدرب موجود بالفعل');
    const t = { id: nid(S), name, pct, active: true }; S.trainers.push(t); log(S, 'إضافة مدرب', name + ' - ' + pct + '%', ctx); return { ok: true, trainer: t };
  }
  function editTrainer(S, i, ctx) {
    ensureGroups(S); const t = S.trainers.find((x) => x.id === i.id); if (!t) return fail('المدرب غير موجود');
    if (i.pct !== undefined) { const pct = Number(i.pct); if (!Number.isFinite(pct) || pct < 0 || pct > 100) return fail('نسبة المدرب من 0 إلى 100'); t.pct = pct; }
    if (i.active !== undefined) t.active = !!i.active; log(S, 'تعديل مدرب', t.name + ' - ' + t.pct + '%' + (t.active === false ? ' (موقوف)' : ''), ctx); return { ok: true };
  }
  function setSubTrainer(S, i, ctx) {
    ensureGroups(S); const sub = subById(S, i.sub); if (!sub) return fail('الاشتراك غير موجود'); if (!sub.sessions) return fail('هذا الاشتراك ليس باقة حصص');
    const t = S.trainers.find((x) => x.id === i.trainer && x.active !== false); if (!t) return fail('اختر المدرب');
    sub.trainer = t.id; log(S, 'تحديد مدرب للباقة', t.name + ' - اشتراك ' + sub.id, ctx); return { ok: true };
  }
  const ptDone = (S, sub) => (S.pt || []).filter((x) => x.sub === sub.id && !x.void).length;
  function ptSession(S, i, ctx) {
    ensureGroups(S); const sub = subById(S, i.sub); if (!sub) return fail('الاشتراك غير موجود'); if (!sub.sessions) return fail('هذا الاشتراك ليس باقة حصص');
    if (sub.cancelled) return fail('الاشتراك موقوف'); if (sub.frozen) return fail('الاشتراك مجمّد');
    const day = today(ctx.now); if (sub.end < day) return fail('انتهت مدة الباقة'); if (sub.start > day) return fail('الباقة لم تبدأ بعد');
    const t = S.trainers.find((x) => x.id === (i.trainer || sub.trainer)); if (!t) return fail('اختر المدرب');
    if (ptDone(S, sub) >= sub.sessions) return fail('انتهت حصص الباقة (' + sub.sessions + ')');
    const e = { id: nid(S), sub: sub.id, mem: sub.mem, trainer: t.id, at: ctx.now.toISOString(), by: ctx.user || '' }; S.pt.push(e);
    const m = S.mem.find((x) => x.id === sub.mem); log(S, 'حصة تدريب', (m ? m.name : '') + ' - ' + t.name + ' - ' + ptDone(S, sub) + '/' + sub.sessions, ctx);
    return { ok: true, used: ptDone(S, sub), left: sub.sessions - ptDone(S, sub) };
  }
  function voidPtSession(S, i, ctx) {
    ensureGroups(S); const e = S.pt.find((x) => x.id === i.id); if (!e || e.void) return fail('الحصة غير موجودة'); const why = String(i.why || '').trim(); if (!why) return fail('اكتب السبب');
    e.void = { at: ctx.now.toISOString(), why }; log(S, 'إلغاء حصة تدريب', 'حصة ' + e.id + ' - ' + why, ctx); return { ok: true };
  }
  function trainerReport(S, from, to) {
    ensureGroups(S); const out = {};
    for (const t of S.trainers) out[t.id] = { id: t.id, name: t.name, pct: t.pct, sessions: 0, value: 0, commission: 0 };
    for (const e of S.pt) { if (e.void || dayOf(e.at) < from || dayOf(e.at) > to) continue; const sub = subById(S, e.sub), r = out[e.trainer]; if (!sub || !r) continue; const v = sub.final / sub.sessions; r.sessions++; r.value = r2(r.value + v); r.commission = r2(r.commission + (v * r.pct) / 100); }
    return Object.values(out);
  }
  const clsOn = (c, day) => !c.dow.length || c.dow.includes(new Date(day + 'T12:00:00Z').getUTCDay());
  function addClass(S, i, ctx) {
    ensureGroups(S); const name = String(i.name || '').trim(); if (!name || name.length > 60) return fail('اكتب اسم الحصة');
    const cap = Number(i.cap); if (!Number.isInteger(cap) || cap < 1 || cap > 500) return fail('السعة: رقم من 1 إلى 500');
    const time = String(i.time || ''); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail('الوقت بصيغة 18:30');
    const dow = (Array.isArray(i.dow) ? i.dow : []).map(Number); if (dow.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return fail('الأيام غير صحيحة');
    const c = { id: nid(S), name, cap, time, dow, trainer: i.trainer || null, active: true }; S.classes.push(c); log(S, 'إضافة حصة جماعية', name + ' - ' + time + ' - سعة ' + cap, ctx); return { ok: true, cls: c };
  }
  function stopClass(S, i, ctx) { ensureGroups(S); const c = S.classes.find((x) => x.id === i.id); if (!c) return fail('الحصة غير موجودة'); c.active = false; log(S, 'إيقاف حصة جماعية', c.name, ctx); return { ok: true }; }
  const booked = (S, cid, date) => S.bookings.filter((b) => b.cls === cid && b.date === date && !b.cancelled);
  function bookClass(S, i, ctx) {
    ensureGroups(S); const c = S.classes.find((x) => x.id === i.cls && x.active); if (!c) return fail('الحصة غير موجودة');
    const m = S.mem.find((x) => x.id === i.mem); if (!m || m.archived) return fail('اختر العضو'); if (!isDate(i.date)) return fail('اختر التاريخ');
    const day = today(ctx.now); if (i.date < day) return fail('التاريخ فات'); if (diffDays(day, i.date) > 60) return fail('الحجز بعيد جدًا'); if (!clsOn(c, i.date)) return fail('الحصة لا تعمل في هذا اليوم');
    if (!S.subs.some((s) => s.mem === m.id && subActiveOn(s, i.date))) return fail('لا يوجد اشتراك ساري في هذا التاريخ');
    const list = booked(S, c.id, i.date); if (list.some((b) => b.mem === m.id)) return fail('العضو محجوز بالفعل');
    if (list.length >= c.cap) return fail('الحصة مكتملة (' + c.cap + ')');
    const b = { id: nid(S), cls: c.id, mem: m.id, date: i.date, at: ctx.now.toISOString() }; S.bookings.push(b); log(S, 'حجز حصة', m.name + ' - ' + c.name + ' - ' + i.date, ctx); return { ok: true, booking: b, left: c.cap - list.length - 1 };
  }
  function cancelBooking(S, i, ctx) { ensureGroups(S); const b = S.bookings.find((x) => x.id === i.id); if (!b || b.cancelled) return fail('الحجز غير موجود'); if (b.attended) return fail('تم تسجيل الحضور'); b.cancelled = true; log(S, 'إلغاء حجز', 'حجز ' + b.id, ctx); return { ok: true }; }
  function markAttended(S, i, ctx) { ensureGroups(S); const b = S.bookings.find((x) => x.id === i.id); if (!b || b.cancelled) return fail('الحجز غير موجود'); b.attended = i.attended !== false; log(S, b.attended ? 'حضور حصة' : 'تراجع عن الحضور', 'حجز ' + b.id, ctx); return { ok: true }; }
  function classDay(S, date) { ensureGroups(S); return S.classes.filter((c) => c.active && clsOn(c, date)).sort((a, b) => (a.time < b.time ? -1 : 1)).map((c) => { const l = booked(S, c.id, date); return { id: c.id, name: c.name, time: c.time, cap: c.cap, booked: l.length, left: c.cap - l.length, list: l }; }); }
  // net money (payments minus refunds, all methods) taken in ONE shift, whatever the calendar date is. A shift that crosses midnight keeps all its money here.
  const shiftNet = (S, sh) => r2(S.pays.filter((p) => sh && p.shift === sh.id).reduce((a, p) => a + p.amt, 0));
  function report(S, from, to, now) {
    const t = today(now || new Date());
    const inR = (d) => d >= from && d <= to;
    let gross = 0, refunds = 0; const byMethod = {}; METHODS.forEach((m) => (byMethod[m] = 0));
    for (const p of S.pays) if (inR(dayOf(p.at))) { if (p.amt > 0) gross += p.amt; else refunds -= p.amt; byMethod[p.method] = r2((byMethod[p.method] || 0) + p.amt); }
    gross = r2(gross); refunds = r2(refunds);
    const net = r2(gross - refunds);
    const exps = S.exp.filter((e) => inR(e.date));
    const expOk = r2(exps.filter((e) => e.ok).reduce((a, e) => a + e.amt, 0));
    const expPending = r2(exps.filter((e) => !e.ok).reduce((a, e) => a + e.amt, 0));
    const dues = r2(S.subs.reduce((a, s) => a + owed(S, s), 0));
    const waived = r2(S.subs.filter((s) => s.waived && inR(dayOf(s.waived.at))).reduce((a, s) => a + s.waived.amt, 0));
    const att = S.att.filter((a) => inR(dayOf(a.at)));
    const withSub = new Set(S.subs.map((s) => s.mem));
    const activeM = new Set(S.subs.filter((s) => subActiveOn(s, t)).map((s) => s.mem));
    const shifts = S.shifts.filter((sh) => inR(dayOf(sh.opened)) || !sh.closed || (sh.closedAt && inR(dayOf(sh.closedAt)))).map((sh) => Object.assign({ id: sh.id, cashier: sh.cashier, type: sh.type || null, opened: sh.opened, closedAt: sh.closedAt || null, closed: !!sh.closed, actual: sh.actual == null ? null : sh.actual, diff: sh.diff == null ? null : sh.diff, note: sh.note || '' }, shiftParts(S, sh)));
    return {
      from, to, gross, refunds, net, byMethod, expOk, expPending, netOperating: r2(net - expOk), dues, waived,
      newSubs: S.subs.filter((s) => inR(s.created) && !s.cancelled).length,
      cancelledSubs: S.subs.filter((s) => s.cancelled && s.cancelled.pay && !s.cancelled.switchedTo && inR(dayOf(s.cancelled.at))).length,
      stoppedSubs: S.subs.filter((s) => s.cancelled && !s.cancelled.pay && !s.cancelled.switchedTo && inR(dayOf(s.cancelled.at))).length,
      switchedSubs: S.subs.filter((s) => s.cancelled && s.cancelled.switchedTo && inR(dayOf(s.cancelled.at))).length,
      attOk: new Set(att.filter((a) => a.ok).map((a) => a.mem != null ? 'm' + a.mem : 'x' + a.at)).size, attDenied: att.filter((a) => !a.ok).length,
      members: S.mem.length, activeMembers: activeM.size, expiredMembers: [...withSub].filter((m) => !activeM.has(m)).length, neverSubscribed: S.mem.filter((m) => !withSub.has(m.id)).length,
      shifts,
      byPlan: (() => { const o = {}; for (const s of S.subs) if (inR(s.created) && !s.cancelled) { const k = s.plan; o[k] = o[k] || { n: 0, sum: 0 }; o[k].n++; o[k].sum = r2(o[k].sum + s.final); } return o; })(),
    };
  }
  const csvCell = (x) => { let s = String(x == null ? '' : x); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  // all the sheets of the Excel export (rows only; the main process writes the file)
  function xlsxSheets(S, from, to) {
    const pays = [['رقم', 'التاريخ والوقت', 'رقم العضو', 'العضو', 'الباقة', 'المبلغ', 'الطريقة', 'الوردية', 'النوع', 'السبب']];
    for (const p of S.pays) { if (!(dayOf(p.at) >= from && dayOf(p.at) <= to)) continue; const s = subById(S, p.sub) || {}, m = S.mem.find((x) => x.id === s.mem) || {}; pays.push([p.id, timeOf(p.at), m.no, m.name, s.plan, p.amt, p.method, p.shift, p.amt < 0 ? 'استرداد' : 'دفعة', p.why || '']); }
    const exp = [['التاريخ', 'البند', 'المبلغ', 'معتمد', 'ملاحظة']]; for (const e of S.exp) if (e.date >= from && e.date <= to) exp.push([e.date, e.cat || e.name || '', e.amt, e.ok ? 'نعم' : 'لا', e.note || e.why || '']);
    const mem = [['رقم العضو', 'الاسم', 'التليفون']]; for (const m of S.mem) mem.push([m.no, m.name, m.phone || '']);
    const owe = [['العضو', 'الباقة', 'السعر النهائي', 'المدفوع', 'المعفى', 'المتبقي']]; for (const s of S.subs) { const o = owed(S, s); if (o > 0) { const m = S.mem.find((x) => x.id === s.mem) || {}; owe.push([m.name, s.plan, s.final, paidOf(S, s.id), waivedOf(s), o]); } }
    const r = report(S, from, to, new Date());
    const sum = [['البند', 'القيمة'], ['من', from], ['إلى', to], ['إجمالي المقبوض', r.gross], ['المسترد', r.refunds], ['الصافي', r.net], ['المصروفات المعتمدة', r.expOk], ['صافي بعد المصروفات', r.netOperating], ['المتبقي على الأعضاء', r.dues], ['المعفى', r.waived]];
    return [{ name: 'ملخص', rows: sum }, { name: 'المدفوعات', rows: pays }, { name: 'المصروفات', rows: exp }, { name: 'المتبقي', rows: owe }, { name: 'الأعضاء', rows: mem }];
  }
  // f190: one closed shift as Excel sheets (gym or fridge). Read only, changes nothing in S.
  function shiftXlsx(S, kind, id) {
    const fr = kind === 'fr', list = fr ? ((S.fr && S.fr.shifts) || []) : (S.shifts || []);
    const sh = list.find((x) => x.id === id && x.closed); if (!sh) return null;
    const TY = { morning: 'صباحية', evening: 'مسائية' };
    const day = dayOf(sh.closedAt);
    const sum = [['البند', 'القيمة'], ['النوع', fr ? 'وردية ثلاجة' : 'وردية جيم'], ['اليوم', day], ['الكاشير', sh.cashier || ''], ['الفترة', TY[sh.type] || ''], ['فتحت', sh.opened ? timeOf(sh.opened) : ''], ['اتقفلت', timeOf(sh.closedAt)], ['رصيد الافتتاح', sh.open]];
    const rows = [];
    if (fr) {
      const sales = ((S.fr && S.fr.sales) || []).filter((x) => x.shift === sh.id);
      const ok = sales.filter((x) => !x.void);
      sum.push(['عدد الفواتير', ok.length], ['إجمالي الفواتير', r2(ok.reduce((a, x) => a + x.total, 0))]);
      rows.push(['رقم الفاتورة', 'الوقت', 'الإجمالي', 'ملغاة', 'الأصناف']);
      for (const x of sales) rows.push([x.no, timeOf(x.at), x.total, x.void ? 'نعم' : 'لا', (x.lines || []).map((l) => (l.name || l.n || '') + ' x' + (l.qty || l.q || 1)).join(' ، ')]);
    } else {
      const pp = shiftParts(S, sh);
      sum.push(['مبيعات نقدية', pp.cashSales], ['مسترد نقدي', pp.cashRefunds], ['إضافة للخزنة', pp.txIn], ['سحب من الخزنة', pp.txOut], ['غير نقدي (صافي)', pp.nonCash]);
      rows.push(['رقم', 'الوقت', 'رقم العضو', 'العضو', 'الباقة', 'المبلغ', 'الطريقة', 'النوع', 'السبب']);
      for (const p of S.pays) { if (p.shift !== sh.id) continue; const s2 = subById(S, p.sub) || {}, m = S.mem.find((x) => x.id === s2.mem) || {}; rows.push([p.id, timeOf(p.at), m.no, m.name, s2.plan, p.amt, p.method, p.amt < 0 ? 'استرداد' : 'دفع', p.why || '']); }
    }
    sum.push(['الرصيد المتوقع', sh.expected], ['الرصيد الفعلي', sh.actual], ['الفرق', sh.diff], ['ملاحظة الإغلاق', sh.note || '']);
    const sheets = [{ name: 'ملخص الوردية', rows: sum }, { name: fr ? 'فواتير الثلاجة' : 'المدفوعات', rows }];
    if (!fr) { const tx = [['النوع', 'المبلغ', 'السبب']]; for (const t of sh.tx || []) tx.push([t.t === 'in' ? 'إضافة' : 'سحب', t.amt, t.why || t.note || '']); sheets.push({ name: 'حركة الخزنة', rows: tx });
      sheets.push({ name: 'مصروفات اليوم', rows: [['التاريخ', 'البند', 'المبلغ', 'معتمد', 'وصف']].concat(S.exp.filter((e) => e.date === day).map((e) => [e.date, e.cat, e.amt, e.ok ? 'نعم' : 'لا', e.desc || ''])) }); }
    return { day, kind: fr ? 'fridge' : 'gym', id: sh.id, type: sh.type || '', sheets };
  }
  function paymentsCsv(S, from, to) {
    const rows = [['id', 'date_time_cairo', 'member_no', 'member', 'plan', 'amount', 'method', 'shift', 'type', 'reason']];
    for (const p of S.pays) {
      if (!(dayOf(p.at) >= from && dayOf(p.at) <= to)) continue;
      const s = subById(S, p.sub) || {}, m = S.mem.find((x) => x.id === s.mem) || {};
      rows.push([p.id, timeOf(p.at), m.no, m.name, s.plan, p.amt, p.method, p.shift, p.amt < 0 ? 'refund' : 'payment', p.why || '']);
    }
    return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  }
  function expensesCsv(S, from, to) {
    const rows = [['id', 'date', 'category', 'amount', 'description', 'approved', 'from_cashbox']];
    for (const e of S.exp) if (e.date >= from && e.date <= to) rows.push([e.id, e.date, e.cat, e.amt, e.desc, e.ok ? 'yes' : 'no', e.fromCash ? 'yes' : 'no']);
    return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  }

  // ---------- migration (safe to run again and again) ----------
  function newState() {
    return { v: SCHEMA, seq: 1000, nm: 1000, rno: 0, mem: [], plans: [{ id: 1, name: 'شهري 400', price: 400, days: 30 }, { id: 2, name: 'شهري 450', price: 450, days: 30 }], subs: [], pays: [], trainers: [], pt: [], classes: [], bookings: [], shifts: [], exp: [], att: [], log: [], expDays: 7, lastBackup: null, settings: { paper: '80', autoPrint: true, gymPhone: DEFAULT_GYM_PHONE, maxDiscPct: 20, promos: [] } };
  }
  function migrate(S, rand) {
    const notes = [];
    if (!S || typeof S !== 'object' || Array.isArray(S)) return { S, notes: ['not an object'], changed: false };
    const before = JSON.stringify(S);
    for (const k of ['trainers', 'pt', 'classes', 'bookings']) if (!Array.isArray(S[k])) S[k] = [];
    for (const k of ['mem', 'plans', 'subs', 'pays', 'shifts', 'exp', 'att', 'log']) if (!Array.isArray(S[k])) { if (S[k] === undefined) { S[k] = []; notes.push('added ' + k); } }
    if (typeof S.settings !== 'object' || !S.settings || Array.isArray(S.settings)) S.settings = {};
    S.settings = Object.assign({ paper: '80', autoPrint: true, gymPhone: DEFAULT_GYM_PHONE, maxDiscPct: 20, promos: [] }, S.settings);
    if (!Array.isArray(S.settings.promos)) S.settings.promos = [];
    if (!Number.isFinite(S.expDays)) S.expDays = 7;
    if (!Number.isFinite(S.rno)) S.rno = 0;
    if (!Number.isFinite(S.nm)) S.nm = Math.max(1000, ...(Array.isArray(S.mem) ? S.mem.map((m) => m.no || 0) : [0]));
    if (!Number.isFinite(S.seq)) S.seq = 1000;
    if (Array.isArray(S.mem) && Array.isArray(S.subs) && Array.isArray(S.pays) && Array.isArray(S.shifts) && Array.isArray(S.exp) && Array.isArray(S.plans)) {
      const all = [].concat(S.mem, S.plans, S.subs, S.pays, S.shifts, S.exp).map((x) => (x && Number.isFinite(x.id) ? x.id : 0));
      const mx = Math.max(0, ...all); if (S.seq < mx) { S.seq = mx; notes.push('seq raised to max id'); }
      const mn = Math.max(0, ...S.mem.map((m) => (m && Number.isFinite(m.no) ? m.no : 0))); if (S.nm < mn) { S.nm = mn; notes.push('member counter raised'); }
      for (const p of S.pays) if (p && typeof p.amt === 'number' && r2(p.amt) !== p.amt && Number.isFinite(p.amt)) { p.amt = r2(p.amt); notes.push('rounded payment ' + p.id); }
      for (const s of S.subs) if (s) for (const k of ['price', 'disc', 'final']) if (typeof s[k] === 'number' && Number.isFinite(s[k]) && r2(s[k]) !== s[k]) { s[k] = r2(s[k]); notes.push('rounded subscription ' + s.id); }
      for (const e of S.exp) if (e && typeof e.amt === 'number' && Number.isFinite(e.amt) && r2(e.amt) !== e.amt) { e.amt = r2(e.amt); notes.push('rounded expense ' + e.id); }
      for (const sh of S.shifts) if (sh) for (const k of ['open', 'expected', 'actual', 'diff']) if (typeof sh[k] === 'number' && Number.isFinite(sh[k]) && r2(sh[k]) !== sh[k]) sh[k] = r2(sh[k]);
      // old builds left a refunded subscription looking active and in debt: mark it cancelled
      for (const p of S.pays) if (p && p.ref && p.amt < 0) { const s = S.subs.find((x) => x.id === p.sub); if (s && !s.cancelled) { s.cancelled = { at: p.at, why: p.why || '', pay: p.ref, legacy: true }; notes.push('subscription ' + s.id + ' marked cancelled (refund)'); } }
      if (rand) { const seenC = new Set(); for (const m of S.mem) if (m && Number.isFinite(m.no)) { if (typeof m.card !== 'string' || !CARD_RE.test(m.card) || seenC.has(m.card)) { m.card = genCard(S, m.no, rand); notes.push('card code created for member ' + m.no); } seenC.add(m.card); } }
      // duplicate QR tokens (old random tokens): keep the first, re-issue the others
      if (rand) { const seen = new Set(); for (const s of S.subs) { if (!s) continue; if (!s.qr || seen.has(s.qr)) { const m = S.mem.find((x) => x.id === s.mem); s.qr = genToken({ subs: S.subs.filter((y) => y !== s) }, m ? m.no : 0, rand); notes.push('QR re-issued for subscription ' + s.id); } seen.add(s.qr); } }
    }
    delete S.pendingMem;
    S.v = SCHEMA;
    return { S, notes, changed: JSON.stringify(S) !== before };
  }

  // ---------- full validation of a state (used by main on every save and every restore) ----------
  function validate(S) {
    const E = []; const err = (m) => { if (E.length < 60) E.push(m); };
    if (!S || typeof S !== 'object' || Array.isArray(S)) return ['البيانات ليست كائنًا صحيحًا'];
    for (const k of ['mem', 'plans', 'subs', 'pays', 'shifts', 'exp', 'att', 'log']) if (!Array.isArray(S[k])) err('الجدول ' + k + ' غير موجود أو ليس قائمة');
    if (E.length) return E;
    for (const k of ['seq', 'nm', 'rno', 'expDays']) if (!Number.isInteger(S[k]) || S[k] < 0) err('الحقل ' + k + ' غير صحيح');
    if (!S.settings || typeof S.settings !== 'object' || !PAPERS.includes(S.settings.paper) || typeof S.settings.gymPhone !== 'string') err('الإعدادات غير صحيحة');
    const ids = new Set(); const isId = (x) => Number.isInteger(x) && x > 0;
    const chkId = (t, o) => { if (!o || typeof o !== 'object') { err(t + ': سجل غير صحيح'); return false; } if (!isId(o.id)) { err(t + ': رقم داخلي غير صحيح'); return false; } if (ids.has(o.id)) err(t + ' ' + o.id + ': رقم داخلي مكرر'); ids.add(o.id); if (o.id > S.seq) err(t + ' ' + o.id + ': أكبر من العداد'); return true; };
    const mems = new Map(), subs = new Map(), pays = new Map(), shifts = new Map(), plansM = new Map();
    const nos = new Set();
    for (const m of S.mem) { if (!chkId('عضو', m)) continue; mems.set(m.id, m); if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 100) err('عضو ' + m.id + ': الاسم غير صحيح'); if (typeof m.phone !== 'string' || m.phone.length > 30) err('عضو ' + m.id + ': الهاتف غير صحيح'); if (!Number.isInteger(m.no) || m.no < 1 || m.no > S.nm) err('عضو ' + m.id + ': رقم العضوية غير صحيح'); else if (nos.has(m.no)) err('رقم عضوية مكرر ' + m.no); else nos.add(m.no); }
    { const cards = new Set(); for (const m of S.mem) { if (!m || m.card === undefined) continue; if (typeof m.card !== 'string' || !CARD_RE.test(m.card)) err('عضو ' + m.id + ': كود الكارت غير صحيح'); else if (cards.has(m.card)) err('كود كارت مكرر للعضو ' + m.id); else cards.add(m.card); } }
    for (const m of S.mem) { if (m && m.photo !== undefined && !validPhoto(m.photo)) err('عضو ' + m.id + ': الصورة غير صحيحة'); }
    for (const p of S.plans) { if (!chkId('باقة', p)) continue; plansM.set(p.id, p); if (typeof p.name !== 'string' || !p.name) err('باقة ' + p.id + ': الاسم غير صحيح'); if (!isMoney(p.price)) err('باقة ' + p.id + ': السعر غير صحيح'); if (!Number.isInteger(p.days) || p.days < 1 || p.days > 3650) err('باقة ' + p.id + ': عدد الأيام غير صحيح'); if (p.active !== undefined && typeof p.active !== 'boolean') err('باقة ' + p.id + ': حالة التفعيل غير صحيحة'); if (p.sessions !== undefined && (!Number.isInteger(p.sessions) || p.sessions < 1 || p.sessions > 1000)) err('باقة ' + p.id + ': عدد الحصص غير صحيح'); }
    const qrs = new Set();
    for (const s of S.subs) {
      if (!chkId('اشتراك', s)) continue; subs.set(s.id, s);
      if (!mems.has(s.mem)) err('اشتراك ' + s.id + ': العضو غير موجود');
      if (!isDate(s.start) || !isDate(s.end) || s.end < s.start) err('اشتراك ' + s.id + ': التواريخ غير صحيحة');
      if (!isMoney(s.price) || !isMoney(s.disc, true) || !isMoney(s.final, true)) err('اشتراك ' + s.id + ': مبالغ غير صحيحة');
      else { if (s.disc > s.price) err('اشتراك ' + s.id + ': الخصم أكبر من السعر'); if (r2(s.price - s.disc) !== s.final) err('اشتراك ' + s.id + ': النهائي لا يساوي السعر - الخصم'); }
      if (s.payMode !== undefined && s.payMode !== 'full' && s.payMode !== 'later') err('اشتراك ' + s.id + ': طريقة الدفع غير صحيحة');
      if (s.waived !== undefined && (!s.waived || !isMoney(s.waived.amt) || s.waived.amt <= 0 || typeof s.waived.why !== 'string' || !s.waived.why || !validIso(s.waived.at))) err('اشتراك ' + s.id + ': إعفاء غير صحيح');
      if (s.sessions !== undefined && (!Number.isInteger(s.sessions) || s.sessions < 1 || s.sessions > 1000)) err('اشتراك ' + s.id + ': عدد الحصص غير صحيح');
      if (typeof s.qr !== 'string' || !QR_RE.test(s.qr)) err('اشتراك ' + s.id + ': كود QR غير صحيح'); else if (qrs.has(s.qr)) err('كود QR مكرر في اشتراك ' + s.id); else qrs.add(s.qr);
      if (!validIso(s.at)) err('اشتراك ' + s.id + ': وقت غير صحيح'); if (!isDate(s.created)) err('اشتراك ' + s.id + ': تاريخ الإنشاء غير صحيح');
      if (s.cancelled !== undefined && (typeof s.cancelled !== 'object' || !s.cancelled || !validIso(s.cancelled.at))) err('اشتراك ' + s.id + ': بيانات الإلغاء غير صحيحة');
    }
    for (const sh of S.shifts) {
      if (!chkId('وردية', sh)) continue; shifts.set(sh.id, sh);
      if (typeof sh.cashier !== 'string' || !sh.cashier.trim()) err('وردية ' + sh.id + ': اسم الكاشير غير صحيح');
      if (!isMoney(sh.open, true)) err('وردية ' + sh.id + ': الرصيد الافتتاحي غير صحيح'); if (!validIso(sh.opened)) err('وردية ' + sh.id + ': وقت الفتح غير صحيح');
      if (typeof sh.closed !== 'boolean') err('وردية ' + sh.id + ': الحالة غير صحيحة');
      if (!Array.isArray(sh.tx || [])) err('وردية ' + sh.id + ': الحركات غير صحيحة'); else for (const t of sh.tx || []) if (!t || (t.t !== 'in' && t.t !== 'out') || !isMoney(t.amt) || typeof t.why !== 'string' || !t.why.trim()) err('وردية ' + sh.id + ': حركة خزنة غير صحيحة');
    }
    if (S.shifts.filter((x) => x && x.closed === false).length > 1) err('أكثر من وردية مفتوحة');
    for (const sh of S.shifts) if (sh && sh.reopens !== undefined) { if (!Array.isArray(sh.reopens) || sh.reopens.length > 20 || sh.reopens.some((r) => !r || !validIso(r.at) || typeof r.reason !== 'string' || !r.was || typeof r.was !== 'object')) err('وردية ' + sh.id + ': سجل إعادة الفتح غير صحيح'); }
    frValidate(S, err, validIso);
    for (const p of S.pays) {
      if (!chkId('دفعة', p)) continue; pays.set(p.id, p);
      if (!subs.has(p.sub)) err('دفعة ' + p.id + ': الاشتراك غير موجود');
      if (typeof p.amt !== 'number' || !Number.isFinite(p.amt) || p.amt === 0 || r2(p.amt) !== p.amt || Math.abs(p.amt) > MAXAMT) err('دفعة ' + p.id + ': المبلغ غير صحيح');
      if (!METHODS.includes(p.method)) err('دفعة ' + p.id + ': طريقة الدفع غير صحيحة');
      if (!shifts.has(p.shift)) err('دفعة ' + p.id + ': الوردية غير موجودة');
      if (!validIso(p.at)) err('دفعة ' + p.id + ': الوقت غير صحيح');
    }
    const refd = new Set();
    for (const p of S.pays) {
      if (!p || typeof p.amt !== 'number') continue;
      if (p.amt < 0) {
        const o = pays.get(p.ref);
        if (!o) err('استرداد ' + p.id + ': الدفعة الأصلية غير موجودة');
        else { if (o.amt <= 0 || o.ref) err('استرداد ' + p.id + ': الأصل ليس دفعة'); if (o.amt !== -p.amt) err('استرداد ' + p.id + ': المبلغ لا يساوي الدفعة الأصلية'); if (o.sub !== p.sub || o.method !== p.method) err('استرداد ' + p.id + ': لا يطابق الدفعة الأصلية'); if (o.at > p.at) err('استرداد ' + p.id + ': قبل الدفعة الأصلية'); }
        if (refd.has(p.ref)) err('الدفعة ' + p.ref + ' مستردة أكثر من مرة'); refd.add(p.ref);
        if (typeof p.why !== 'string' || !p.why.trim()) err('استرداد ' + p.id + ': بدون سبب');
      } else if (p.ref !== undefined) err('دفعة ' + p.id + ': مرجع غير متوقع');
    }
    for (const s of subs.values()) { const g = grossPaid(S, s.id), n = paidOf(S, s.id); if (n < 0) err('اشتراك ' + s.id + ': صافي المدفوع سالب'); if (g > s.final) err('اشتراك ' + s.id + ': المدفوع أكبر من المبلغ النهائي'); if (s.payMode === 'full' && !s.cancelled && g !== s.final) err('اشتراك ' + s.id + ': دفع كامل لكن المدفوع لا يساوي المبلغ النهائي'); if (s.waived && r2(n + s.waived.amt) > s.final) err('اشتراك ' + s.id + ': المدفوع مع المعفى أكبر من المبلغ النهائي'); }
    for (const e of S.exp) {
      if (!chkId('مصروف', e)) continue;
      if (!isMoney(e.amt)) err('مصروف ' + e.id + ': القيمة غير صحيحة'); if (!isDate(e.date)) err('مصروف ' + e.id + ': التاريخ غير صحيح');
      if (typeof e.cat !== 'string' || !e.cat) err('مصروف ' + e.id + ': التصنيف غير صحيح'); if (typeof e.ok !== 'boolean') err('مصروف ' + e.id + ': الحالة غير صحيحة');
    }
    for (const sh of S.shifts) { // closed shifts must match the transactions behind them
      if (!sh || !sh.closed) continue;
      if (!validIso(sh.closedAt) || !isMoney(sh.actual, true) || typeof sh.expected !== 'number' || typeof sh.diff !== 'number') { err('وردية ' + sh.id + ': بيانات الإغلاق ناقصة'); continue; }
      if (r2(sh.actual - sh.expected) !== sh.diff) err('وردية ' + sh.id + ': الفرق غير صحيح');
      if (shiftCash(S, sh) !== sh.expected) err('وردية ' + sh.id + ': الرصيد المتوقع لا يطابق حركاتها');
    }
    const byMem = new Map(); for (const s of S.subs) { if (!s) continue; if (!byMem.has(s.mem)) byMem.set(s.mem, []); byMem.get(s.mem).push(s); }
    for (const a of S.att) {
      if (!a || typeof a !== 'object') { err('سجل حضور غير صحيح'); continue; }
      if (!validIso(a.at)) { err('حضور: وقت غير صحيح'); continue; } if (typeof a.ok !== 'boolean') err('حضور: نتيجة غير صحيحة'); if (typeof a.res !== 'string') err('حضور: نص النتيجة غير صحيح');
      if (a.mem !== undefined && !mems.has(a.mem)) err('حضور: العضو غير موجود');
      if (a.ok) { const d = dayOf(a.at); if (!(byMem.get(a.mem) || []).some((s) => s.start <= d && s.end >= d && (!s.cancelled || s.cancelled.at > a.at))) err('حضور مسموح بدون اشتراك فعال في ' + d); }
    }
    for (const l of S.log) if (!l || typeof l.a !== 'string' || typeof l.d !== 'string' || !validIso(l.at)) { err('سجل التدقيق غير صحيح'); break; }
    return E;
  }

  // ---------- WhatsApp hand-off (the cashier always presses Send himself; nothing is sent by the app) ----------
  // Egypt numbers: 01X XXXXXXXX, 1X XXXXXXXX, +20 1X..., 0020 1X..., 20 1X..., also +200 1X... (extra 0). Other countries only with + or 00 and 8-15 digits.
  function waPhone(raw) {
    const p = normPhone(raw);
    if (!p) return { ok: false, error: 'لا يوجد رقم تليفون لهذا العضو. عدّل بيانات العضو وأضف الرقم أولًا.' };
    const bad = { ok: false, error: 'رقم التليفون غير صالح لواتساب (' + p.slice(0, 20) + '). اكتبه بالشكل 01XXXXXXXXX أو +20 1XXXXXXXXX من تعديل العضو.' };
    let d = null;
    if (/^\+\d+$/.test(p)) d = p.slice(1); else if (/^00\d+$/.test(p)) d = p.slice(2);
    if (d === null) { if (/^01[0125]\d{8}$/.test(p)) return { ok: true, num: '20' + p.slice(1) }; if (/^1[0125]\d{8}$/.test(p)) return { ok: true, num: '20' + p }; if (/^201[0125]\d{8}$/.test(p)) return { ok: true, num: p }; return bad; }
    if (/^2001[0125]\d{8}$/.test(d)) d = '20' + d.slice(3);
    if (!/^\d{8,15}$/.test(d) || /^0/.test(d)) return bad;
    if (/^20/.test(d) && !/^201[0125]\d{8}$/.test(d)) return bad;
    return { ok: true, num: d };
  }
  function waMessage(S, m, sub) {
    if (!m || !sub) return { ok: false, error: 'لا يوجد اشتراك لإرسال كوده.' };
    if (sub.cancelled) return { ok: false, error: 'هذا الاشتراك ملغي (مسترد). لا يُرسل له كود.' };
    const ph = String((S.settings && S.settings.gymPhone) || '').trim();
    const t = ['أهلًا ' + m.name, 'أهلًا بك في X GYM - جاردينيا، جمصة.', 'رقم العضوية: ' + m.no, 'الباقة: ' + sub.plan, 'الاشتراك من ' + sub.start + ' إلى ' + sub.end, 'كارت العضوية (فيه كود QR) في الصورة المرفقة. اعرضه عند الدخول.'];
    if (ph) t.push('للاستفسار: ' + ph);
    return { ok: true, text: t.join('\n').slice(0, 1000) };
  }

  // members whose LAST live subscription ends within `days` days (today included) and who have not renewed; most urgent first
  function expiring(S, days, now) {
    const t = today(now || new Date()), lim = addDays(t, days), out = [];
    const by = {}; for (const s of S.subs) { if (s.cancelled) continue; if (!by[s.mem] || s.end > by[s.mem].end) by[s.mem] = s; }
    for (const m of S.mem) { if (m.archived) continue; const s = by[m.id]; if (!s) continue; if (s.end >= t && s.end <= lim) out.push({ mem: m, sub: s, left: diffDays(s.end, t) }); }
    return out.sort((a, b) => a.left - b.left || a.mem.no - b.mem.no);
  }
  function renewMessage(S, m, sub, now) {
    if (!m || !sub) return { ok: false, error: 'لا يوجد اشتراك' };
    const t = today(now || new Date()), left = diffDays(sub.end, t); if (sub.cancelled) return { ok: false, error: 'الاشتراك ملغي' };
    const ph = String((S.settings && S.settings.gymPhone) || '').trim();
    const when = left < 0 ? 'انتهى اشتراكك بتاريخ ' + sub.end : left === 0 ? 'اشتراكك بينتهي النهاردة' : left === 1 ? 'اشتراكك بينتهي بكرة (' + sub.end + ')' : 'اشتراكك بينتهي بعد ' + left + ' أيام (' + sub.end + ')';
    const l = ['أهلًا ' + m.name, when + ' في X GYM - جاردينيا، جمصة.', 'الباقة: ' + sub.plan, 'تقدر تجدد من الجيم في أي وقت.']; if (ph) l.push('للاستفسار: ' + ph);
    return { ok: true, text: l.join('\n').slice(0, 1000) };
  }
  return { expiring, renewMessage, waPhone, waMessage, TZ, SCHEMA, METHODS, CATS, PAPERS, QR_RE, MAXAMT, r2, parseMoney, isMoney, dayOf, monthOf, timeOf, isDate, addDays, diffDays, today, validIso,
    grossPaid, refundedOf, paidOf, owed, waivedOf, waiveBalance, transferSub, xlsxSheets, shiftXlsx, CASHPERM, cashPerm, cashVoidMax, setCashPerm, subActiveOn, activeSub, lastSub, overlaps, openShift, shiftParts, shiftCash, genToken,
    reissueCard, CARD_RE, fixScanLayout, addMember, editMember, restoreMember, validPhoto, PHOTO_MAX, stopSub, freezeSub, resumeSub, deleteMember, sell, collect, refund, openShiftOp, shiftTx, closeShift, reopenShift, deleteShiftTx, frEnsure, frAddItem, frEditItem, frSetActive, frStock, frImport, frUndoImport, frOpenShiftOp, frHold, frPayHeld, frCancelHeld, frEditSale, frOpenShift, frSell, frVoid, frCloseShift, frReopenShift, frReport, frShiftExpected, frCount, addExpense, approveExpense, checkin, setPlan, addPlan, editPlan, setPlanActive, deletePlan, planUsed, setPrint, setDays, promoDiscount, addPromo, setPromoActive, deletePromo,
    DEFAULT_GYM_PHONE, shiftNet, frShiftSales, frOpenShift, addTrainer, editTrainer, setSubTrainer, ptSession, voidPtSession, ptDone, trainerReport, addClass, stopClass, bookClass, cancelBooking, markAttended, classDay, ensureGroups,
    report, paymentsCsv, expensesCsv, newState, migrate, validate };
});


