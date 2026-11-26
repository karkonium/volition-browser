const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findChromiumExecutable() {
  try {
    const def = chromium.executablePath();
    if (def && fs.existsSync(def)) return def;
  } catch {}
  const cacheBase = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright')
    : path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheBase)) {
    const dirs = fs.readdirSync(cacheBase).filter(name => /^chromium-\d+$/.test(name)).sort().reverse();
    for (const dir of dirs) {
      const candidates = [
        path.join(cacheBase, dir, 'chrome-win64', 'chrome.exe'),
        path.join(cacheBase, dir, 'chrome-win', 'chrome.exe'),
        path.join(cacheBase, dir, 'chrome-linux', 'chrome'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

function launchExtensionContext(profileDir, extensionDir, extra = {}) {
  const executablePath = findChromiumExecutable();
  const baseArgs = [
    `--disable-extensions-except=${extensionDir}`,
    `--load-extension=${extensionDir}`,
    ...(extra.args || []),
  ];
  const opts = {
    headless: true,
    ...extra,
    args: baseArgs,
  };
  if (executablePath) {
    opts.executablePath = executablePath;
  } else {
    opts.channel = 'chromium';
  }
  return chromium.launchPersistentContext(profileDir, opts);
}

module.exports = { launchExtensionContext, findChromiumExecutable };
