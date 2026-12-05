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

function findEdgeExecutable() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]
    : ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'];
  return candidates.find(p => fs.existsSync(p));
}

function launchEdgeContext(profileDir, extensionDir, { additionalExtensions = [], args = [], ...options } = {}) {
  const executablePath = findEdgeExecutable();
  if (!executablePath) throw new Error('Microsoft Edge executable not found on this machine.');
  const extensions = [...additionalExtensions, extensionDir].join(',');
  const baseArgs = [
    '--disable-features=DisableLoadExtensionCommandLineSwitch',
    `--disable-extensions-except=${extensions}`,
    `--load-extension=${extensions}`,
    ...args,
  ];
  return chromium.launchPersistentContext(profileDir, {
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    ...options,
    executablePath,
    args: baseArgs,
  });
}

function launchExtensionContext(profileDir, extensionDir, extra = {}) {
  const blockerDir = process.env.VOLITION_EDGE_COLD_TURKEY_DIR;
  if (blockerDir) {
    return launchEdgeContext(profileDir, extensionDir, {
      ...extra,
      headless: true,
      additionalExtensions: [path.resolve(blockerDir)],
    });
  }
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

async function getExtensionWorker(context, timeoutMs = 25000) {
  const isVolitionWorker = worker => /^chrome-extension:\/\/[^/]+\/background\.js$/.test(worker.url());
  const existing = context.serviceWorkers().find(isVolitionWorker);
  if (existing) return existing;
  const deadline = Date.now() + timeoutMs;
  let sw = null;
  const onSw = w => { if (isVolitionWorker(w)) sw = w; };
  context.on('serviceworker', onSw);
  try {
    let nudged = false;
    while (!sw && Date.now() < deadline) {
      const found = context.serviceWorkers().find(isVolitionWorker);
      if (found) return found;
      if (!nudged && Date.now() > deadline - timeoutMs + 3000) {
        nudged = true;
        // Wake idle MV3 service worker cleanly via chrome://extensions developerPrivate or extension popup.
        const helperPage = await context.newPage().catch(() => null);
        if (helperPage) {
          try {
            await helperPage.goto('chrome://extensions/', { waitUntil: 'domcontentloaded', timeout: 5000 });
            await new Promise(r => setTimeout(r, 350));
            const extId = await helperPage.evaluate(async () => {
              if (chrome?.developerPrivate?.getExtensionsInfo) {
                const list = await chrome.developerPrivate.getExtensionsInfo();
                const hit = list.find(e => e.name?.includes('Finite Scroll')) || list[0];
                if (hit?.id) return hit.id;
              }
              const mgr = document.querySelector('extensions-manager');
              const list = mgr?.shadowRoot?.querySelector('extensions-item-list');
              const item = list?.shadowRoot?.querySelector('extensions-item');
              return item?.getAttribute('id') || '';
            });
            if (extId) {
              await helperPage.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: 'domcontentloaded', timeout: 5000 });
              await new Promise(r => setTimeout(r, 400));
            }
          } catch {} finally {
            await helperPage.close().catch(() => {});
          }
        }
      }
      await new Promise(r => setTimeout(r, 100));
    }
    if (sw) return sw;
    throw new Error('Timed out waiting for extension service worker');
  } finally {
    context.off('serviceworker', onSw);
  }
}

module.exports = { launchExtensionContext, launchEdgeContext, findChromiumExecutable, findEdgeExecutable, getExtensionWorker };
