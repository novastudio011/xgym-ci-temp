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
  const DEFAULT_GYM_PHONE = '01055501234';
  const CARD_RE = /^XM\d{1,9}-[A-Z0-9]{12}$/; // member card code: random 12 chars (60 bits), unique per member, NOT the member number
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
  const owed = (S, s) => (s.cancelled ? 0 : Math.max(0, r2(s.final - paidOf(S, s.id))));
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
    const pd = parseMoney(i.paid, { allowZero: true, empty: 0 }); if (!pd.ok) return fail('المدفوع: ' + pd.error);
    if (!METHODS.includes(i.method)) return fail('اختر طريقة الدفع');
    if (d.val > pl.price) return fail('قيمة الخصم أكبر من السعر');
    const maxPct = S.settings.maxDiscPct == null ? 20 : S.settings.maxDiscPct;
    if (!promoUsed && d.val > r2((pl.price * maxPct) / 100)) return fail('الخصم أكبر من الحد المسموح (' + maxPct + '% من السعر)');
    const why = promoUsed ? 'عرض: ' + promoUsed.name : String(i.discWhy || '').trim();
    if (d.val > 0 && !why) return fail('اكتب سبب الخصم');
    const fin = r2(pl.price - d.val);
    if (pd.val > fin) return fail('المدفوع أكبر من المبلغ النهائي');
    const end = addDays(i.start, pl.days - 1), sh = openShift(S);
    if (overlaps(S, mem.id, i.start, end)) return fail('يوجد اشتراك نشط متداخل لهذا العضو في نفس الفترة');
    if (pd.val > 0 && !sh) return fail('افتح وردية أولًا قبل تسجيل أي دفعة');
    const at = ctx.now.toISOString();
    const s = { id: nid(S), mem: mem.id, plan: pl.name, planId: pl.id, price: pl.price, disc: d.val, final: fin, start: i.start, end, created: t, at, rno: (S.rno = (S.rno || 0) + 1), cashier: sh ? sh.cashier : '-', qr: genToken(S, mem.no, ctx.rand) };
    if (pl.sessions) s.sessions = pl.sessions;
    if (d.val > 0) s.discWhy = why;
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
    const raw = String(rawIn == null ? '' : rawIn).trim().toUpperCase().slice(0, 40);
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
    const dup = ok && S.att.some((a) => a.ok && a.mem === m.id && dayOf(a.at) === day);
    S.att.push({ at: ctx.now.toISOString(), mem: m ? m.id : undefined, ok, res }); if (ok && sub) S.att[S.att.length - 1].sub = sub.id;
    const scan = m ? { ok, name: m.name, no: m.no, phone: m.phone, photo: validPhoto(m.photo) ? m.photo : null, plan: sub ? sub.plan : '-', start: sub ? sub.start : '-', end: sub ? sub.end : '-', days: sub ? diffDays(sub.end, day) : null, res, dup, sessionsLeft: sub && sub.sessions ? sub.sessions - new Set(S.att.filter((a) => a.ok && a.sub === sub.id).map((a) => dayOf(a.at))).size : null }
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
    const att = S.att.filter((a) => inR(dayOf(a.at)));
    const withSub = new Set(S.subs.map((s) => s.mem));
    const activeM = new Set(S.subs.filter((s) => subActiveOn(s, t)).map((s) => s.mem));
    const shifts = S.shifts.filter((sh) => inR(dayOf(sh.opened))).map((sh) => Object.assign({ id: sh.id, cashier: sh.cashier, type: sh.type || null, opened: sh.opened, closedAt: sh.closedAt || null, closed: !!sh.closed, actual: sh.actual == null ? null : sh.actual, diff: sh.diff == null ? null : sh.diff, note: sh.note || '' }, shiftParts(S, sh)));
    return {
      from, to, gross, refunds, net, byMethod, expOk, expPending, netOperating: r2(net - expOk), dues,
      newSubs: S.subs.filter((s) => inR(s.created) && !s.cancelled).length,
      cancelledSubs: S.subs.filter((s) => s.cancelled && inR(dayOf(s.cancelled.at))).length,
      attOk: att.filter((a) => a.ok).length, attDenied: att.filter((a) => !a.ok).length,
      members: S.mem.length, activeMembers: activeM.size, expiredMembers: [...withSub].filter((m) => !activeM.has(m)).length, neverSubscribed: S.mem.filter((m) => !withSub.has(m.id)).length,
      shifts,
      byPlan: (() => { const o = {}; for (const s of S.subs) if (inR(s.created) && !s.cancelled) { const k = s.plan; o[k] = o[k] || { n: 0, sum: 0 }; o[k].n++; o[k].sum = r2(o[k].sum + s.final); } return o; })(),
    };
  }
  const csvCell = (x) => { let s = String(x == null ? '' : x); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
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
    return { v: SCHEMA, seq: 1000, nm: 1000, rno: 0, mem: [], plans: [{ id: 1, name: 'شهري 400', price: 400, days: 30 }, { id: 2, name: 'شهري 450', price: 450, days: 30 }], subs: [], pays: [], shifts: [], exp: [], att: [], log: [], expDays: 7, lastBackup: null, settings: { paper: '80', autoPrint: true, gymPhone: DEFAULT_GYM_PHONE, maxDiscPct: 20, promos: [] } };
  }
  function migrate(S, rand) {
    const notes = [];
    if (!S || typeof S !== 'object' || Array.isArray(S)) return { S, notes: ['not an object'], changed: false };
    const before = JSON.stringify(S);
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
    for (const s of subs.values()) { const g = grossPaid(S, s.id), n = paidOf(S, s.id); if (n < 0) err('اشتراك ' + s.id + ': صافي المدفوع سالب'); if (g > s.final) err('اشتراك ' + s.id + ': المدفوع أكبر من المبلغ النهائي'); }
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
    const t = ['أهلًا ' + m.name, 'أهلًا بك في X GYM - مجمع النموذج، جمصة.', 'رقم العضوية: ' + m.no, 'الباقة: ' + sub.plan, 'الاشتراك من ' + sub.start + ' إلى ' + sub.end, 'كارت العضوية (فيه كود QR) في الصورة المرفقة. اعرضه عند الدخول.'];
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
    const l = ['أهلًا ' + m.name, when + ' في X GYM - مجمع النموذج، جمصة.', 'الباقة: ' + sub.plan, 'تقدر تجدد من الجيم في أي وقت.']; if (ph) l.push('للاستفسار: ' + ph);
    return { ok: true, text: l.join('\n').slice(0, 1000) };
  }
  return { expiring, renewMessage, waPhone, waMessage, TZ, SCHEMA, METHODS, CATS, PAPERS, QR_RE, MAXAMT, r2, parseMoney, isMoney, dayOf, monthOf, timeOf, isDate, addDays, diffDays, today, validIso,
    grossPaid, refundedOf, paidOf, owed, subActiveOn, activeSub, lastSub, overlaps, openShift, shiftParts, shiftCash, genToken,
    reissueCard, CARD_RE, addMember, editMember, restoreMember, validPhoto, PHOTO_MAX, stopSub, freezeSub, resumeSub, deleteMember, sell, collect, refund, openShiftOp, shiftTx, closeShift, addExpense, approveExpense, checkin, setPlan, addPlan, editPlan, setPlanActive, deletePlan, planUsed, setPrint, setDays, promoDiscount, addPromo, setPromoActive, deletePromo,
    report, paymentsCsv, expensesCsv, newState, migrate, validate };
});


