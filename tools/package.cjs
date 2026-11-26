/* Cross-platform zip packager for the extension directory (works on Windows/macOS/Linux without Python). */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const extDir = path.join(root, 'extension');
const outZip = path.join(root, 'finite-scroll-extension.zip');

if (fs.existsSync(outZip)) fs.rmSync(outZip, { force: true });

if (process.platform === 'win32') {
  const staging = path.join(root, '.package-stage');
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(path.join(staging, 'finite-scroll-extension'), { recursive: true });
  fs.cpSync(extDir, path.join(staging, 'finite-scroll-extension'), { recursive: true });
  fs.copyFileSync(path.join(root, 'README.md'), path.join(staging, 'INSTALL.md'));
  try {
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${staging}\\*' -DestinationPath '${outZip}' -Force`,
    ], { stdio: 'inherit' });
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
} else {
  execFileSync('python3', [path.join(__dirname, 'package.py')], { stdio: 'inherit' });
}

console.log(outZip);
