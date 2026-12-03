// Sets the real version, name and icon on X GYM.exe (electron-builder skips this when signing tools are off).
const path = require('path');
exports.default = async function (ctx) {
  const rcedit = require('rcedit');
  const pkg = require('./package.json');
  const exe = path.join(ctx.appOutDir, 'X GYM.exe');
  await rcedit(exe, {
    icon: path.join(__dirname, 'build', 'icon.ico'),
    'file-version': pkg.version, 'product-version': pkg.version,
    'version-string': { ProductName: 'X GYM', FileDescription: 'X GYM', CompanyName: 'NOVA STUDIO', InternalName: 'X GYM', OriginalFilename: 'X GYM.exe', LegalCopyright: 'Copyright 2026 NOVA STUDIO. All rights reserved.' },
  });
  console.log('rcedit done: ' + exe + ' -> ' + pkg.version);
};
