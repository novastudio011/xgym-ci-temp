// f167: Arabic keyboard layout (KBDA1) turns scanned English codes into Arabic characters.
// checkin must map both shift layers back to the physical English keys before validating,
// flag the auto-fix visibly, and hint the layout cause on failures that carried non-ASCII.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const XC = require('../app/core.js');

const ctx = () => ({ now: new Date('2026-12-01T18:30:00+02:00'), rand: (n) => crypto.randomBytes(n) });
function seeded() {
  const c = ctx();
  const S = XC.newState();
  assert.equal(XC.addPlan(S, { name: 'شهري', price: '400', days: '30', sessions: '' }, c).ok, true, 'plan');
  assert.equal(XC.addMember(S, { name: 'عضو 1005', phone: '01000000001' }, c).ok, true, 'member');
  S.mem[0].card = 'XM1005-7DMWX48EKJ3L';
  assert.equal(XC.openShiftOp(S, { type: 'morning', cashier: 'SEED', open: '0' }, c).ok, true, 'shift');
  assert.equal(XC.sell(S, { mem: S.mem[0].id, plan: S.plans[0].id, start: XC.today(c.now), disc: '0', paid: '400', method: 'نقدي' }, c).ok, true, 'sell');
  return S;
}

test('unshifted Arabic-layout version of a valid card code resolves the member', () => {
  const S = seeded();
  // X->ء M->ة D->ي W->ص E->ث K->ن J->ت L->م (digits and dash unchanged on KBDA1)
  const r = XC.checkin(S, 'ءة1005-7يةصء48ثنت3م', ctx());
  assert.equal(r.scan.ok, true, r.scan.res);
  assert.equal(r.scan.name, 'عضو 1005');
  assert.equal(r.scan.layoutFixed, true);
  assert.match(r.scan.res, /اتصحّح تلقائيًا/);
  assert.equal(S.att.length, 1);
});

test('shifted Arabic-layout version (scanner sends uppercase as Shift+key) also resolves', () => {
  const S = seeded();
  // shift layer: X->ْ M->’ D->] W->ً E->ُ K->، J->ـ L->/
  const r = XC.checkin(S, 'ْ’1005-7]’ًْ48ُ،ـ3/', ctx());
  assert.equal(r.scan.ok, true, r.scan.res);
  assert.equal(r.scan.name, 'عضو 1005');
  assert.equal(r.scan.layoutFixed, true);
});

test('Arabic-Indic digits in the code resolve too', () => {
  const S = seeded();
  const r = XC.checkin(S, 'XM١٠٠٥-7DMWX48EKJ3L', ctx());
  assert.equal(r.scan.ok, true, r.scan.res);
  assert.equal(r.scan.layoutFixed, true);
});

test('the b-key ligature لا collapses to one letter (covers XG sub QRs and B in cards)', () => {
  const out = XC.fixScanLayout('ءل12-شلاؤيثب'); // XG12-ABCDEF typed on Arabic layout
  assert.equal(out.text, 'xg12-abcdef');
});

test('an English code passes through untouched (no flag, same books text)', () => {
  const S = seeded();
  const r = XC.checkin(S, 'XM1005-7DMWX48EKJ3L', ctx());
  assert.equal(r.scan.ok, true);
  assert.notEqual(r.scan.layoutFixed, true);
  assert.doesNotMatch(r.scan.res, /اتصحّح/);
});

test('manual member-number entry is unaffected', () => {
  const S = seeded();
  const r = XC.checkin(S, String(S.mem[0].no), ctx());
  assert.equal(r.scan.ok, true, r.scan.res);
  assert.equal(r.scan.name, 'عضو 1005');
});

test('a rejection that carried non-ASCII gets the visible layout hint', () => {
  const S = seeded();
  const r = XC.checkin(S, 'ءة9999-AAAAAAAAAAAA', ctx()); // valid shape, unknown member, Arabic layout
  assert.equal(r.scan.ok, false);
  assert.match(r.scan.res, /لوحة المفاتيح عربية/);
  assert.equal(S.att.length, 1); // the rejection itself is still recorded once
});

test('fixScanLayout maps every KBDA1 letter key on both layers', () => {
  const unshifted = 'ضصثقفغعهخحشسيبلاتنمئءؤرىة';
  const expected = 'qwertyuiopasdfghjklzxcvnm';
  const got = [...unshifted].map((ch) => XC.fixScanLayout(ch).text).join('');
  assert.equal(got, expected);
  const shifted = 'ًٌَُإ‘÷×؛ٍِ][أـ،/~ْ}{آ’';
  const gotS = [...shifted].map((ch) => XC.fixScanLayout(ch).text).join('');
  assert.equal(gotS, 'qwer' + 'yuiop' + 'asdf' + 'hjkl' + 'zxcv' + 'nm');
});
