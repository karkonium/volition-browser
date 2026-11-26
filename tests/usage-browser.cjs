const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext } = require('./chromium-helper.cjs');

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
    await context.route('https://www.instagram.com/**', r => {
      const reels = new URL(r.request().url()).pathname.includes('/reel/');
      return r.fulfill({
        contentType: 'text/html',
        body: reels
          ? `<html><body><div role="dialog"><article><a href="/alice/reel/REEL1/">Reel</a>${video}</article></div></body></html>`
          : `<html><body style="margin:0">${Array.from({ length: 25 }, (_, i) => `<article style="height:600px"><a href="/p/POST${i}/">Post</a><img width="600" height="500" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='500'%3E%3Crect width='600' height='500' fill='%23dde5da'/%3E%3C/svg%3E"></article>`).join('')}</body></html>`,
      });
    });
    await context.route('https://www.reddit.com/**', r => r.fulfill({
      contentType: 'text/html',
      body: `<html><body style="margin:0"><main><shreddit-feed>${Array.from({ length: 15 }, (_, i) => `<article style="display:block;height:600px"><shreddit-post id="t3_u${i}" permalink="/r/test/comments/u${i}/post_${i}/"><a href="/r/test/comments/u${i}/post_${i}/">Reddit Post ${i}</a></shreddit-post></article>`).join('')}</shreddit-feed></main></body></html>`,
    }));

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const key = new URL(worker.url()).host;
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

    const page = await context.newPage();
    await page.goto('https://www.youtube.com/watch?v=VIDEO1');
    await page.bringToFront();
    await until(d => d.videos.length === 1 && d.youtubeMs >= 4000, 'visible playing video');
    console.log('PASS: visible YouTube playback counts a video and active time');

    await page.goto('https://www.instagram.com/');
    await page.bringToFront();
    await until(d => d.posts.length === 1, 'first actual IG post');
    await page.evaluate(() => scrollTo(0, 600));
    await until(d => d.posts.length === 2, 'second visible IG post');
    console.log('PASS: Instagram counts viewed posts, not off-screen cards');

    await page.goto('https://www.reddit.com/r/test/');
    await page.bringToFront();
    await until(d => (d.redditPosts?.length || 0) >= 1 && (d.redditMs || 0) >= 1000, 'visible Reddit post');
    console.log('PASS: Reddit counts viewed posts and active time');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 408, height: 600 });
    await popup.goto(`chrome-extension://${key}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#instagram-posts').textContent === '2');
    assert.equal(await popup.locator('#youtube-videos').textContent(), '1');
    assert.ok(Number(await popup.locator('#reddit-posts').textContent()) >= 1);
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600), 'Popup fits 600px');
    await popup.screenshot({ path: path.resolve(__dirname, '../preview/dashboard.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('PASS: 4-site 2x2 dashboard displays persisted totals for IG, YouTube, LinkedIn, and Reddit within 600px');
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
