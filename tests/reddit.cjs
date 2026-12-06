const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext, getExtensionWorker } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
const preview = path.resolve(__dirname, '../preview');
fs.mkdirSync(preview, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-reddit-'));

function subredditFeed(count = 16) {
  const sidebarRecent = Array.from({ length: 10 }, (_, i) => `
    <article data-sidebar-post="${i}">
      <shreddit-post id="t3_recent${i}" permalink="/r/other/comments/recent${i}/recent_${i}/">
        <a href="/r/other/comments/recent${i}/recent_${i}/">Recent ${i}</a>
      </shreddit-post>
    </article>
  `).join('');

  const posts = Array.from({ length: count }, (_, i) => `
    <article data-test-post="${i}" style="display:block;height:140px;border:1px solid #ddd;margin:8px 0">
      <shreddit-post id="t3_post${i}" permalink="/r/programming/comments/post${i}/title_${i}/">
        <a href="/r/programming/comments/post${i}/title_${i}/">Reddit Post ${i + 1}</a>
      </shreddit-post>
    </article>
  `).join('');

  return `<!doctype html><html><body style="margin:0;background:#fff">
    <aside><recent-posts>${sidebarRecent}</recent-posts></aside>
    <main><shreddit-feed id="rd-feed">${posts}<shreddit-ad-post id="ad-after-batch" style="display:block;height:200px">Sponsored Ad</shreddit-ad-post><faceplate-partial id="feed-loader" src="/svc/shreddit/community-more-posts/programming?after=t3_post15" loading="lazy">Loading…</faceplate-partial></shreddit-feed></main>
  </body></html>`;
}

function shredditComments(count = 16) {
  const threads = Array.from({ length: count }, (_, i) => `
    <shreddit-comment data-test-comment="${i}" depth="0" thingid="t1_c${i}" style="display:block;min-height:50px;margin:6px 0">
      <p>Top comment ${i + 1}</p>
      <shreddit-comment depth="1" thingid="t1_reply_${i}" style="display:block;margin-left:20px"><p>Nested reply ${i + 1}</p></shreddit-comment>
    </shreddit-comment>
  `).join('');
  return `<!doctype html><html><body style="margin:0;background:#fff"><main><shreddit-post id="t3_main" permalink="/r/programming/comments/main/test/"><h1>Discussion</h1></shreddit-post><shreddit-comment-tree>${threads}<faceplate-partial id="comment-loader" src="/svc/shreddit/more-comments/main">More comments</faceplate-partial></shreddit-comment-tree></main></body></html>`;
}

function oldRedditFeed(start, count, nextCursor) {
  const items = Array.from({ length: count }, (_, i) => {
    const idx = start + i;
    return `
      <div class="thing link" data-test-old-post="${idx}" data-fullname="t3_old${idx}" style="height:80px">
        <a href="/r/programming/comments/old${idx}/old_post_${idx}/">Old Reddit Post ${idx + 1}</a>
      </div>
    `;
  }).join('');
  const nav = nextCursor ? `<div class="nav-buttons"><span class="next-button" id="old-next"><a href="?after=${nextCursor}">next ›</a></span></div>` : '';
  return `<!doctype html><html><body><div id="siteTable">${items}${nav}</div></body></html>`;
}

(async () => {
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1100, height: 760 } });
  let checks = 0;
  const pass = msg => { checks++; console.log('PASS: ' + msg); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.reddit.com/**', route => {
      const url = new URL(route.request().url());
      const body = url.pathname.includes('/comments/') ? shredditComments(16) : subredditFeed(52);
      return route.fulfill({ contentType: 'text/html', body });
    });
    let classicAttempts = 0;
    await context.route('https://old.reddit.com/**', route => {
      const url = new URL(route.request().url());
      const after = url.searchParams.get('after');
      if (after === 't3_old11' && ++classicAttempts === 1) {
        return route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Try again</h1>' });
      }
      const body = after === 't3_old11' ? oldRedditFeed(12, 8, '') : oldRedditFeed(0, 12, 't3_old11');
      return route.fulfill({ contentType: 'text/html', body });
    });

    const page = await context.newPage();

    // 1. Subreddit starts IMMEDIATELY BLOCKED ("Show posts"), unlocks 12 posts per click, and follows 0s x 3 -> 5s curve!
    await page.goto('https://www.reddit.com/r/programming/');
    await page.bringToFront();
    await page.waitForSelector('[data-finite-gate="reddit:feed"]');
    assert.equal(await page.evaluate(() => Boolean(window.__volitionScrollGateInstalled)), false);
    const feedGate = page.locator('[data-finite-gate="reddit:feed"]');
    assert.equal(await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show posts');
    assert.equal(await page.locator('[data-test-post]:visible').count(), 0, 'Reddit feed must start immediately blocked until Show posts is clicked');
    assert.equal(await page.locator('body > aside').isVisible(), true, 'Reddit sidebar stays visible & independent');

    // Clicks 1..3 (0s x 3: Show posts -> 12, View more -> 24, View more -> 36)
    for (let i = 1; i <= 3; i++) {
      const expected = i * 12;
      await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
      await page.waitForFunction(
        exp => document.querySelectorAll('[data-test-post]:not([data-finite-reddit-overflow])').length === exp,
        expected
      );
      assert.equal(await page.locator('[data-test-post]:visible').count(), expected);
      assert.equal(await page.locator('#feed-loader').isVisible(), false);
      if (i === 1) {
        const reusedPost = page.locator('[data-test-post="11"]');
        await reusedPost.locator('shreddit-post').evaluate(post => { post.id = 't3_replacement'; });
        await reusedPost.waitFor({ state: 'hidden' });
        assert.equal(await feedGate.getAttribute('data-finite-gate-shown'), '12');
        await reusedPost.locator('shreddit-post').evaluate(post => { post.id = 't3_post11'; });
        await reusedPost.waitFor({ state: 'visible' });
      }
    }

    const fourthLabel = await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(fourthLabel, /^View more · 5s$/);
    await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForTimeout(200);
    assert.equal(await feedGate.evaluate(el => el.dataset.finiteGateWaiting), 'true');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post]:not([data-finite-reddit-overflow])').length === 48, null, { timeout: 9000 });
    assert.equal(await page.locator('[data-test-post]:visible').count(), 48);
    pass('Reddit feed starts immediately blocked with Show posts, caps at 12 posts per batch, and follows 0s x 3 -> 5s curve');

    // 2. Comments cap at 12 top-level comments with nested replies intact!
    await page.goto('https://www.reddit.com/r/programming/comments/main/test/');
    await page.waitForSelector('[data-finite-gate="reddit:comments"]');
    assert.equal(await page.locator('[data-test-comment]:visible').count(), 12);
    assert.equal(await page.locator('[thingid="t1_reply_0"]').isVisible(), true);
    pass('Reddit comments cap at 12 while keeping nested replies intact');

    // 3. old.reddit.com also starts blocked ("Show posts") and loads next page inline when View more is clicked!
    await page.goto('https://old.reddit.com/r/programming/');
    await page.waitForSelector('[data-finite-gate="reddit:feed"]');
    assert.equal(await page.locator('[data-test-old-post]:visible').count(), 0);
    await page.locator('[data-finite-gate="reddit:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-old-post]:not([data-finite-reddit-overflow])').length === 12, null, { timeout: 9000 });
    assert.equal(await page.locator('[data-test-old-post]:visible').count(), 12);
    const worker = await getExtensionWorker(context);
    const feedRequests = () => worker.evaluate(async () => {
      const { finiteGate } = await chrome.storage.local.get('finiteGate');
      return finiteGate.buckets['reddit:feed'].requests;
    });
    const before = await feedRequests();
    await page.locator('[data-finite-gate="reddit:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    const retry = feedGate.getByRole('button', { name: 'Retry', exact: true });
    await retry.waitFor({ timeout: 9000 });
    assert.equal(await page.locator('#old-next a').getAttribute('href'), '?after=t3_old11');
    assert.equal(await page.locator('[data-test-old-post]:visible').count(), 12);
    await retry.click();
    await page.waitForFunction(() => document.querySelectorAll('[data-test-old-post]:not([data-finite-reddit-overflow])').length === 20, null, { timeout: 9000 });
    assert.equal(await page.locator('[data-test-old-post]:visible').count(), 20);
    await feedGate.waitFor({ state: 'detached' });
    assert.equal(await feedRequests(), before + 1);
    assert.equal(classicAttempts, 2);
    pass('Old Reddit retries a failed batch without another wait and removes View more at the end');

    // 4. Read-only Volition popup auto-selects Reddit tab with escalated wait.
    const extId = new URL(worker.url()).host;
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 600 });
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#reddit-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#reddit-panel button').count(), 0);
    await popup.waitForFunction(() => /View more · Next (?:5s|10s)/.test(document.querySelector('#rd-feed-wait').textContent));
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.join(preview, 'volition-reddit-popup.png'), fullPage: true });
    pass('Volition popup auto-selects Reddit tab cleanly within 600px');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} Reddit browser checks passed, no JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
