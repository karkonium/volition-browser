const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchEdgeContext, getExtensionWorker } = require('./chromium-helper.cjs');

const extensionDir = path.resolve(__dirname, '../extension');
const blockerDir = process.env.VOLITION_EDGE_COLD_TURKEY_DIR;
const previewDir = path.resolve(__dirname, '../preview');
fs.mkdirSync(previewDir, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'volition-edge-'));

(async () => {
  const context = await launchEdgeContext(profileDir, extensionDir, {
    additionalExtensions: blockerDir ? [path.resolve(blockerDir)] : [],
    viewport: { width: 1360, height: 860 },
  });

  let checks = 0;
  const pass = msg => { checks++; console.log('PASS (Edge): ' + msg); };

  try {
    if (blockerDir) {
      const manager = await context.newPage();
      try {
        await manager.goto('edge://extensions/');
        await manager.waitForFunction(async () => {
          const extensions = await chrome.developerPrivate.getExtensionsInfo();
          return ['Cold Turkey Blocker', 'Finite Scroll by Volition'].every(name =>
            extensions.some(extension => extension.name === name && extension.state === 'ENABLED'));
        }, undefined, { timeout: 10000 });
        assert.ok(context.serviceWorkers().some(worker => worker.url().endsWith('/ctBackground.js')));
        pass('Cold Turkey Blocker and Volition are both enabled');
      } finally {
        await manager.close();
      }
    }
    const worker = await getExtensionWorker(context);
    const extId = new URL(worker.url()).host;

    // 1. The gate may disappear after revealing the last available public profile batch.
    const igPage = await context.newPage();
    try {
      await igPage.goto('https://www.instagram.com/instagram/', { waitUntil: 'domcontentloaded', timeout: 25000 });
      await igPage.waitForTimeout(3000);
      await igPage.locator('[role="dialog"] [aria-label="Close"], [aria-label="Close"]').first().click({ timeout: 3000 }).catch(() => {});
      await igPage.waitForSelector('[data-finite-gate="instagram:grid"]', { timeout: 10000 });

      const gridGate = igPage.locator('[data-finite-gate="instagram:grid"]');
      const gridTiles = igPage.locator(':is(main, [role="main"]) a:is([href*="/p/"], [href*="/reel/"]):visible');
      const showPosts = gridGate.getByRole('button', { name: /^Show posts/ });
      await showPosts.waitFor();
      assert.equal(await gridTiles.count(), 0, 'The public profile should start with its posts hidden');
      await showPosts.click();
      await gridTiles.first().waitFor();
      const shown = await gridTiles.evaluateAll(links => new Set(links.map(link => link.pathname.split('/').filter(Boolean).at(-1))).size);
      assert.ok(shown >= 1 && shown <= 12, `Expected at most 12 revealed profile items, got ${shown}`);
      if (await gridGate.count()) await gridGate.getByRole('button', { name: /^View more/ }).waitFor();

      const nativeCheck = await igPage.evaluate(() => ({
        scrollGateMainInstalled: Boolean(window.__volitionScrollGateInstalled),
        fetchUntouchedByVolition: !Function.prototype.toString.call(window.fetch).toLowerCase().includes('volition'),
        xhrUntouchedByVolition: !Function.prototype.toString.call(XMLHttpRequest.prototype.send).toLowerCase().includes('volition'),
      }));
      assert.equal(nativeCheck.scrollGateMainInstalled, false);
      assert.equal(nativeCheck.fetchUntouchedByVolition, true);
      assert.equal(nativeCheck.xhrUntouchedByVolition, true);
      await igPage.screenshot({ path: path.join(previewDir, 'edge-instagram.png') });
      pass(`Public Instagram profile hides its grid and reveals ${shown} posts with native requests`);
    } finally {
      await igPage.close();
    }

    // 2. Live Facebook Page in Microsoft Edge: zero MAIN-world patching + View more card
    const fbPage = await context.newPage();
    try {
      await fbPage.goto('https://www.facebook.com/NASA', { waitUntil: 'domcontentloaded', timeout: 25000 });
      await fbPage.waitForTimeout(4000);
      await fbPage.locator('[role="dialog"] [aria-label="Close"], [aria-label="Close"]').first().click({ timeout: 3000 }).catch(() => {});
      await fbPage.waitForSelector('[data-finite-gate="facebook:feed"]', { timeout: 10000 });

      const fbMetrics = await fbPage.evaluate(async () => {
        const gate = document.querySelector('[data-finite-gate="facebook:feed"]');
        gate?.scrollIntoView({ block: 'center' });
        await new Promise(r => setTimeout(r, 400));
        return {
          scrollGateMainInstalled: Boolean(window.__volitionScrollGateInstalled),
          shown: Number(gate?.dataset?.finiteGateShown || 0),
          label: gate?.shadowRoot?.querySelector('.label')?.textContent?.trim() || '',
        };
      });
      assert.equal(fbMetrics.scrollGateMainInstalled, false);
      assert.ok(fbMetrics.shown >= 1 && fbMetrics.shown <= 12, `Expected 1..12 FB posts on /NASA, got ${fbMetrics.shown}`);
      assert.equal(fbMetrics.label, 'View more');
      await fbPage.screenshot({ path: path.join(previewDir, 'edge-facebook.png') });
      pass(`Facebook live (/NASA) renders ${fbMetrics.shown} posts cleanly with zero MAIN-world patching`);
    } finally {
      await fbPage.close();
    }

    // 3. Live YouTube Watch Page in Microsoft Edge: #related starts blank ("Show videos") -> unlocks 12, #comments caps at 12!
    const ytPage = await context.newPage();
    try {
      await ytPage.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded', timeout: 25000 });
      await ytPage.waitForTimeout(3500);
      await ytPage.waitForSelector('[data-finite-gate="youtube:recommendations"]', { timeout: 10000 });

      const relInitialLabel = await ytPage.locator('[data-finite-gate="youtube:recommendations"]').evaluate(
        el => el.shadowRoot.querySelector('.label').textContent.trim()
      );
      assert.equal(relInitialLabel, 'Show videos', 'Live YouTube #related must start blank with Show videos');
      await ytPage.locator('[data-finite-gate="youtube:recommendations"]').evaluate(
        el => el.shadowRoot.querySelector('[data-role="action"]').click()
      );

      for (const y of [700, 1400, 2000]) {
        await ytPage.evaluate(top => window.scrollTo(0, top), y);
        await ytPage.waitForTimeout(900);
      }
      await ytPage.waitForTimeout(1500);

      const ytMetrics = await ytPage.evaluate(() => {
        const relGate = document.querySelector('[data-finite-gate="youtube:recommendations"]');
        const comGate = document.querySelector('[data-finite-gate="youtube:comments"]');
        return {
          scrollGateMainInstalled: Boolean(window.__volitionScrollGateInstalled),
          relatedShown: Number(relGate?.dataset?.finiteGateShown || 0),
          relatedLabel: relGate?.shadowRoot?.querySelector('.label')?.textContent?.trim() || '',
          commentsShown: Number(comGate?.dataset?.finiteGateShown || 0),
          commentsLabel: comGate?.shadowRoot?.querySelector('.label')?.textContent?.trim() || '',
        };
      });
      assert.equal(ytMetrics.scrollGateMainInstalled, false);
      assert.equal(ytMetrics.relatedShown, 12, `Expected 12 unlocked #related videos, got ${ytMetrics.relatedShown}`);
      assert.equal(ytMetrics.relatedLabel, 'View more');
      assert.equal(ytMetrics.commentsShown, 12, `Expected 12 comments on Watch, got ${ytMetrics.commentsShown}`);
      assert.equal(ytMetrics.commentsLabel, 'View more');

      await ytPage.locator('[data-finite-gate="youtube:comments"]').scrollIntoViewIfNeeded();
      await ytPage.waitForTimeout(400);
      await ytPage.screenshot({ path: path.join(previewDir, 'edge-youtube-watch.png') });
      pass(`YouTube Watch live starts #related blank ("Show videos") and caps #related (${ytMetrics.relatedShown}) & #comments (${ytMetrics.commentsShown}) at 12`);
    } finally {
      await ytPage.close();
    }

    // 4. Live Volition Popup inside Microsoft Edge
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 600 });
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    const expectedVersion = 'v' + require('../extension/manifest.json').version;
    await popup.waitForFunction(ver => document.querySelector('#build-version')?.textContent === ver, expectedVersion);
    const popHeight = await popup.evaluate(() => document.body.scrollHeight);
    assert.ok(popHeight <= 600, `Popup height (${popHeight}) must fit <= 600px`);
    await popup.screenshot({ path: path.join(previewDir, 'edge-popup.png'), fullPage: true });
    pass(`Microsoft Edge popup renders ${expectedVersion} cleanly (${popHeight}px height <= 600px)`);

    console.log(`\n${checks} live Microsoft Edge verification checks passed!`);
  } finally {
    await context.close().catch(error => console.warn('Could not close the disposable Edge context:', error.message));
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (error) {
      console.warn('Could not remove the disposable Edge profile:', error.message);
    }
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
