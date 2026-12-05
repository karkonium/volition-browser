/* Make a store-upload ZIP with the extension files at the archive root. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const extDir = path.join(root, 'extension');
const outZip = path.join(root, 'finite-scroll-extension.zip');

if (process.platform === 'win32') {
  const entries = fs.readdirSync(extDir).filter(name => !name.startsWith('.'));
  execFileSync('tar.exe', ['-a', '-c', '-f', outZip, '-C', extDir, ...entries], { stdio: 'inherit' });
} else {
  execFileSync('python3', [path.join(__dirname, 'package.py')], { stdio: 'inherit' });
  return;
}

console.log(outZip);
