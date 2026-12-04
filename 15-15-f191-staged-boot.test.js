// a staged update folder has NO node_modules; boot.js must still let it resolve libraries from the install root
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const cp = require('child_process');
test('staged copy without node_modules loads a library from the built-in node_modules; a start that fails twice falls back to built-in', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')); const base = path.join(d, 'app'); fs.mkdirSync(path.join(base, 'node_modules', 'libx'), { recursive: true });
  fs.writeFileSync(path.join(base, 'node_modules', 'libx', 'index.js'), "module.exports='LIBX_OK';"); fs.writeFileSync(path.join(base, 'main.js'), "global.__WHO='builtin';");
  fs.copyFileSync(path.join(__dirname, '..', 'boot.js'), path.join(base, 'boot.js')); fs.copyFileSync(path.join(__dirname, '..', 'update.js'), path.join(base, 'update.js'));
  const ud = path.join(d, 'ud'); fs.mkdirSync(path.join(ud, 'updates'), { recursive: true }); const dest = path.join(ud, 'updates', 'v9.9.9');
  require('../update.js').stage(base, dest, { files: { 'main.js': Buffer.from("global.__WHO='update:'+require('libx');") } });
  assert.ok(!fs.existsSync(path.join(dest, 'node_modules')), 'staged has no node_modules');
  fs.writeFileSync(path.join(ud, 'updates', 'current.json'), JSON.stringify({ ver: '9.9.9', dir: dest, tried: 0, healthy: false }));
  const run = () => cp.spawnSync(process.execPath, ['-e', `process.env.XGYM_NO_BOOT='1';const b=require(${JSON.stringify(path.join(base, 'boot.js'))});try{b.run(${JSON.stringify(ud)},${JSON.stringify(base)});console.log(global.__WHO)}catch(e){console.log('THROW '+e.message.split('\\n')[0])}`], { encoding: 'utf8' }).stdout.trim();
  assert.equal(run(), 'update:LIBX_OK');
  // break the staged main so it throws on start: after two unhealthy starts the built-in is used
  fs.writeFileSync(path.join(dest, 'main.js'), "throw new Error('boom');"); fs.writeFileSync(path.join(ud, 'updates', 'current.json'), JSON.stringify({ ver: '9.9.9', dir: dest, tried: 0, healthy: false }));
  const r1 = run(), r2 = run(), r3 = run(); assert.match(r1, /THROW boom/); assert.match(r2, /THROW boom/); assert.equal(r3, 'builtin');
});
