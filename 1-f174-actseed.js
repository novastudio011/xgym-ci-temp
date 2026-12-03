// Test-only: gives every existing test run a valid permanent activation, so those tests exercise the app (not the lock screen).
// Not shipped (the build file list has no test/). main.js only loads it when XGYM_TEST_NOOPEN is set. The activation test itself sets XGYM_ACT_NOSEED.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
module.exports = function seed(dataDir) {
  if (process.env.XGYM_ACT_NOSEED) return;
  const A = require('../activation.js');
  const kp = crypto.generateKeyPairSync('ed25519');
  const pub = path.join(os.tmpdir(), 'xg-seed-pub-' + process.pid + '.pem'); fs.writeFileSync(pub, kp.publicKey.export({ type: 'spki', format: 'pem' }));
  process.env.XGYM_ACT_PUBKEY = pub; process.env.XGYM_TEST_MACHINE = 'seed-machine';
  const f = path.join(dataDir, 'activation.json'); // rewritten on every start: each process makes its own throwaway key pair
  const b = A.b64u(Buffer.from(JSON.stringify({ t: 'act', v: 1, kid: 'KSEED', dev: A.deviceCodeFromId('seed-machine'), dn: 'X GYM', ed: 'X GYM', iat: new Date().toISOString(), exp: null, tm: 'permanent', sx: true })));
  fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ token: 'XG1-' + b + '.' + A.b64u(crypto.sign(null, Buffer.from(b, 'ascii'), kp.privateKey)), owner: 'هاني علي السلموني' }));
};
