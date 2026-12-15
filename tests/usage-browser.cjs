const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext, getExtensionWorker } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
fs.mkdirSync(path.resolve(__dirname, '../preview'), { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-scroll-usage-'));

const video = `<video muted autoplay playsinline style="display:block;width:600px;height:400px"></video><script>
const canvas=document.createElement('canvas');canvas.width=600;canvas.height=400;
const ctx=canvas.getContext('2d');setInterval(()=>{ctx.fillStyle='#234';ctx.fillRect(0,0,600,400)},100);
const video=document.querySelector('video');video.srcObject=canvas.captureStream(10);video.play();</script>`;

(async () => {
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1000, height: 760 } });
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.youtube.com/**', r => r.fulfill({ contentType: 'text/html', body: `<html><body><ytd-watch-flexy><div id="movie_player">${video}</div></ytd-watch-flexy></body></html>` }));
    await context.route('https://www.instagram.com/**', r => r.fulfill({
      contentType: 'text/html',
      body: `<html><body style="margin:0"><main>${Array.from({ length: 5 }, (_, i) => `<article style="height:600px"><a href="/p/POST${i}/">Post</a><img width="600" height="500" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='500'%3E%3Crect width='600' height='500' fill='%23dde5da'/%3E%3C/svg%3E"></article>`).join('')}</main></body></html>`,
    }));
    await context.route('https://www.facebook.com/**', r => r.fulfill({
      contentType: 'text/html',
      body: `<html><body style="margin:0"><div role="main"><div role="feed">${Array.from({ length: 5 }, (_, i) => `<div data-pagelet="FeedUnit_${i}" style="height:600px"><div role="article" aria-label="Post by Alice ${i}"><a href="/alice/posts/${i}/">FB Post ${i}</a></div></div>`).join('')}</div></div></body></html>`,
    }));
    await context.route('https://www.linkedin.com/**', r => r.fulfill({
      contentType: 'text/html',
      body: '<html><body><main><h1>LinkedIn</h1><p>Reading a page without posts.</p></main></body></html>',
    }));
    await context.route('https://www.reddit.com/**', r => r.fulfill({
      contentType: 'text/html',
      body: `<html><body style="margin:0"><main><shreddit-feed>${Array.from({ length: 5 }, (_, i) => `<article style="display:block;height:600px"><shreddit-post id="t3_u${i}" permalink="/r/test/comments/u${i}/post_${i}/"><a href="/r/test/comments/u${i}/post_${i}/">Reddit Post ${i}</a></shreddit-post></article>`).join('')}</shreddit-feed></main></body></html>`,
    }));

    const page = await context.newPage();
    await page.goto('https://www.youtube.com/watch?v=VIDEO1');
    await page.bringToFront();

    const worker = await getExtensionWorker(context);
    const key = new URL(worker.url()).host;
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 600 });
    async function focusUsagePage() {
      await page.bringToFront();
      if (process.env.VOLITION_EDGE_COLD_TURKEY_DIR) {
        // Usage recording also checks the browser window's focus, separate from tab selection.
        await worker.evaluate(async () => {
          const [tab] = await chrome.tabs.query({ active: true });
          if (tab) await chrome.windows.update(tab.windowId, { focused: true });
        });
      }
    }
    const stats = () => worker.evaluate(async () => {
      const { finiteUsage } = await chrome.storage.local.get('finiteUsage');
      return finiteUsage?.days[FiniteUsage.dayKey(Date.now())] || FiniteUsage.bucket();
    });
    async function until(predicate, label) {
      const end = Date.now() + 14000;
      while (Date.now() < end) {
        if (predicate(await stats())) return;
        await new Promise(r => setTimeout(r, 200));
      }
      throw new Error(`Timed out: ${label}: ${JSON.stringify(await stats())}`);
    }

    await focusUsagePage();
    await until(d => d.videos.length === 1 && d.youtubeMs >= 4000, 'usage on a fresh install');
    console.log('PASS: a fresh install records YouTube playback and active time automatically');

    await worker.evaluate(() => chrome.storage.local.set({ usageEnabled: false }));
    await page.goto('https://www.instagram.com/');
    await focusUsagePage();
    await page.waitForSelector('[data-finite-gate="instagram:feed"]');
    await page.locator('[data-finite-gate="instagram:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await until(d => d.posts.length === 1 && d.instagramMs >= 1000, 'first visible Instagram post and time');
    await page.evaluate(() => scrollTo(0, 600));
    await until(d => d.posts.length === 2, 'second visible IG post');
    console.log('PASS: Instagram records active time and visible posts with an old disabled preference in storage');

    await page.goto('https://www.facebook.com/');
    await focusUsagePage();
    await page.waitForSelector('[data-finite-gate="facebook:feed"]');
    await page.locator('[data-finite-gate="facebook:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await until(d => (d.facebookPosts?.length || 0) >= 1 && (d.facebookMs || 0) >= 1000, 'visible Facebook post');
    console.log('PASS: Facebook counts viewed posts and active time');

    await page.goto('https://www.linkedin.com/feed/');
    await focusUsagePage();
    await until(d => d.linkedinMs >= 1000 && d.linkedinPosts.length === 0, 'LinkedIn time on a page without posts');
    console.log('PASS: LinkedIn counts active time on a page without posts');

    await page.goto('https://www.reddit.com/r/test/');
    await focusUsagePage();
    await page.waitForSelector('[data-finite-gate="reddit:feed"]');
    await page.locator('[data-finite-gate="reddit:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await until(d => (d.redditPosts?.length || 0) >= 1 && (d.redditMs || 0) >= 1000, 'visible Reddit post');
    console.log('PASS: Reddit counts viewed posts and active time');

    await popup.goto(`chrome-extension://${key}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#instagram-posts').textContent === '2');
    assert.equal(await popup.locator('#youtube-videos').textContent(), '1');
    assert.ok(Number(await popup.locator('#facebook-posts').textContent()) >= 1);
    assert.ok(Number(await popup.locator('#reddit-posts').textContent()) >= 1);
    for (const site of ['instagram', 'facebook', 'youtube', 'linkedin', 'reddit']) {
      assert.notEqual(await popup.locator(`#${site}-time`).textContent(), '0m', `${site} displays recorded time`);
    }
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600), 'Popup fits 600px');
    await popup.screenshot({ path: path.resolve(__dirname, '../preview/dashboard.png'), fullPage: true });
    await popup.getByRole('button', { name: 'How it counts' }).click();
    assert.equal(await popup.getByRole('checkbox').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: Volition 5-site dashboard displays persisted totals cleanly within 600px');
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
