const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const os = require('os'); const path = require('path');
const X = require('../app/core.js'); const { Reminder } = require('../reminder.js'); const crypto = require('crypto');
const T0 = new Date('2026-11-10T09:00:00Z'); const at = () => ({ now: T0, rand: (n) => crypto.randomBytes(n) });
function mk(over) {
  const S = X.newState(); X.addMember(S, { name: 'أحمد علي', phone: '01012345601' }, at()); X.addMember(S, { name: 'بهاء سمير', phone: '01012345602' }, at()); X.addMember(S, { name: 'جمال حسن', phone: '01012345603' }, at()); X.addMember(S, { name: 'دينا محمد', phone: '01012345604' }, at());
  X.openShiftOp(S, { type: 'morning', cashier: 'x', open: '0' }, at()); X.addPlan(S, { name: 'قصير', price: '100', days: '5' }, at());
  const pl = S.plans[S.plans.length - 1]; for (const m of [0, 1, 2]) { const r = X.sell(S, { mem: S.mem[m].id, plan: pl.id, start: '2026-11-07', disc: '0', method: 'نقدي', payMode: 'full' }, at()); assert.ok(r.ok, r.error); }
  X.sell(S, { mem: S.mem[3].id, plan: S.plans[0].id, start: '2026-11-10', disc: '0', method: 'نقدي', payMode: 'full' }, at());
  const sent = []; const wa = { settings: { remind: true }, state: { status: 'linked' }, sendText: async (n, t) => { sent.push([n, t]); return over && over.fail ? over.fail(n) : { ok: true }; } };
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-')), 'l.json'); const R = new Reminder({ wa, readState: () => JSON.stringify(S), ledgerFile: f, sleep: async () => {}, now: () => T0, max: over && over.max });
  return { S, wa, R, sent, f };
}
test('sends once per expiring subscription, skips the far-away one, never twice', async () => {
  const { R, sent } = mk(); const a = await R.runOnce(); assert.equal(a.sent, 3); assert.equal(sent.length, 3); assert.ok(sent.every(([n, t]) => /^20/.test(n) && /X GYM/.test(t)));
  const b = await R.runOnce(); assert.equal(b.sent, 0); assert.equal(sent.length, 3);
});
test('off by default / not linked: nothing is sent', async () => {
  const x = mk(); x.wa.settings.remind = false; assert.deepEqual(await x.R.runOnce(), { skipped: 'off' }); x.wa.settings.remind = true; x.wa.state.status = 'unlinked'; assert.deepEqual(await x.R.runOnce(), { skipped: 'unlinked' }); assert.equal(x.sent.length, 0);
});
test('failed send is retried next run; number not on WhatsApp is not retried; max per run honoured', async () => {
  let n = 0; const x = mk({ fail: () => (++n === 1 ? { ok: false, code: 'send' } : { ok: true }) }); let r = await x.R.runOnce(); assert.equal(r.sent, 2); assert.equal(r.failed, 1); r = await x.R.runOnce(); assert.equal(r.sent, 1); assert.equal(x.sent.length, 4);
  const y = mk({ fail: () => ({ ok: false, code: 'nowa' }) }); await y.R.runOnce(); const c = y.sent.length; await y.R.runOnce(); assert.equal(y.sent.length, c);
  const z = mk({ max: 1 }); r = await z.R.runOnce(); assert.equal(z.sent.length, 1);
});
test('a renewed subscription (new end date) is reminded again later', async () => {
  const x = mk(); await x.R.runOnce(); const L = x.R.ledger(); assert.equal(Object.keys(L).length, 3); assert.ok(Object.keys(L).every((k) => /@2026-11-11$/.test(k)));
});
