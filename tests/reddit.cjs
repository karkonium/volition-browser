const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
const preview = path.resolve(__dirname, '../preview');
fs.mkdirSync(preview, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-reddit-'));

function shredditFeed(count = 25) {
  const posts = Array.from({ length: count }, (_, i) => `
    <article data-test-post="${i}" style="display:block;height:220px;border:1px solid #ddd;margin:8px 0">
      <shreddit-post id="t3_post${i}" permalink="/r/programming/comments/post${i}/title_${i}/">
        <a href="/r/programming/comments/post${i}/title_${i}/">Reddit Post ${i + 1}</a>
        <p>Sample post body ${i + 1}</p>
      </shreddit-post>
    </article>
  `).join('');
  return `<!doctype html><html><body style="margin:0;background:#fff"><main><shreddit-feed>${posts}<faceplate-partial id="feed-loader" src="/svc/shreddit/feeds/home-feed" loading="lazy">Loading more…</faceplate-partial></shreddit-feed></main></body></html>`;
}

function shredditComments(count = 25) {
  const threads = Array.from({ length: count }, (_, i) => `
    <shreddit-comment data-test-comment="${i}" depth="0" thingid="t1_c${i}" style="display:block;min-height:60px;margin:6px 0">
      <p>Top comment ${i + 1}</p>
      <shreddit-comment depth="1" thingid="t1_reply_${i}" style="display:block;margin-left:20px">
        <p>Nested reply to ${i + 1}</p>
      </shreddit-comment>
    </shreddit-comment>
  `).join('');
  return `<!doctype html><html><body style="margin:0;background:#fff"><main><shreddit-post id="t3_main" permalink="/r/programming/comments/main/test/"><h1>Discussion Post</h1></shreddit-post><shreddit-comment-tree>${threads}<faceplate-partial id="comment-loader" src="/svc/shreddit/more-comments/main">More comments</faceplate-partial></shreddit-comment-tree></main></body></html>`;
}

function oldRedditFeed(count = 25) {
  const items = Array.from({ length: count }, (_, i) => `
    <div class="thing link" data-test-old-post="${i}" data-fullname="t3_old${i}" style="height:80px">
      <a href="/r/programming/comments/old${i}/old_post_${i}/">Old Reddit Post ${i + 1}</a>
    </div>
  `).join('');
  return `<!doctype html><html><body><div id="siteTable">${items}<div class="nav-buttons"><span class="next-button" id="old-next"><a href="?after=t3_old24">next ›</a></span></div></div></body></html>`;
}

function oldRedditComments(count = 25) {
  const items = Array.from({ length: count }, (_, i) => `
    <div class="thing comment" data-test-old-comment="${i}" data-fullname="t1_oc${i}" style="min-height:40px">
      <p>Old comment ${i + 1}</p>
    </div>
  `).join('');
  return `<!doctype html><html><body><div class="commentarea"><div class="sitetable">${items}<div class="morechildren" id="old-more">load more comments</div></div></div></body></html>`;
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
      const body = url.pathname.includes('/comments/') ? shredditComments(25) : shredditFeed(25);
      return route.fulfill({ contentType: 'text/html', body });
    });
    await context.route('https://old.reddit.com/**', route => {
      const url = new URL(route.request().url());
      const body = url.pathname.includes('/comments/') ? oldRedditComments(25) : oldRedditFeed(25);
      return route.fulfill({ contentType: 'text/html', body });
    });

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const extId = new URL(worker.url()).host;
    const page = await context.newPage();

    // 1. Modern Reddit feed stops at 10 with embedded gate card (10s -> 20s).
    await page.goto('https://www.reddit.com/r/programming/');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post][data-finite-reddit-overflow]').length === 15);
    assert.equal(await page.locator('[data-test-post]:visible').count(), 10);
    assert.equal(await page.locator('#feed-loader').isVisible(), false);
    const feedGate = page.locator('[data-finite-gate="reddit:feed"]');
    assert.equal(await feedGate.isVisible(), true);
    const initialBtnText = await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').textContent.trim());
    assert.match(initialBtnText, /Load 10 more.*10s/);
    pass('modern Reddit feed stops at 10 posts, hides loader, and embeds the in-page Natural Stop card');

    // 2. Click in-page button -> waits 10s with progress bar -> automatically reveals 20 posts and escalates to 20s!
    await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForTimeout(300);
    const waitingState = await feedGate.evaluate(el => ({
      waiting: el.dataset.finiteGateWaiting,
      disabled: el.shadowRoot.querySelector('[data-role="action"]').disabled,
      label: el.shadowRoot.querySelector('.label').textContent.trim(),
    }));
    assert.equal(waitingState.waiting, 'true');
    assert.equal(waitingState.disabled, true);
    assert.match(waitingState.label, /^Wait \d+s$/);

    await page.waitForFunction(() => document.querySelectorAll('[data-test-post]:not([data-finite-reddit-overflow])').length === 20, null, { timeout: 14000 });
    assert.equal(await page.locator('[data-test-post]:visible').count(), 20);
    const nextBtnText = await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(nextBtnText, /Load 10 more.*20s/);
    pass('clicking the in-page Reddit feed button waits 10s, unlocks 10 more posts, and doubles next wait to 20s');

    // 3. Modern Reddit comments stop at 10 top-level threads, keep replies visible, and embed comment gate.
    await page.goto('https://www.reddit.com/r/programming/comments/main/test/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-comment][data-finite-reddit-overflow]').length === 15);
    assert.equal(await page.locator('[data-test-comment]:visible').count(), 10);
    assert.equal(await page.locator('[thingid="t1_reply_0"]').isVisible(), true);
    assert.equal(await page.locator('#comment-loader').isVisible(), false);
    const commentGate = page.locator('[data-finite-gate="reddit:comments"]');
    assert.equal(await commentGate.isVisible(), true);
    const commentBtnText = await commentGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(commentBtnText, /Load 10 more.*10s/);
    pass('modern Reddit comments stop at 10 top-level threads, keep nested replies visible, and embed comment gate');

    // 4. Old Reddit feed & comments both stop at 10 with embedded gates.
    await page.goto('https://old.reddit.com/r/programming/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-old-post][data-finite-reddit-overflow]').length === 15);
    assert.equal(await page.locator('[data-test-old-post]:visible').count(), 10);
    assert.equal(await page.locator('#old-next').isVisible(), false);
    assert.equal(await page.locator('[data-finite-gate="reddit:feed"]').isVisible(), true);
    await page.goto('https://old.reddit.com/r/programming/comments/old0/test/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-old-comment][data-finite-reddit-overflow]').length === 15);
    assert.equal(await page.locator('[data-test-old-comment]:visible').count(), 10);
    assert.equal(await page.locator('#old-more').isVisible(), false);
    assert.equal(await page.locator('[data-finite-gate="reddit:comments"]').isVisible(), true);
    pass('old.reddit.com feeds and comments stop at 10 with embedded in-page gates');

    // 5. Popup auto-selects Reddit tab when a Reddit tab is active/open and shows escalated 20s feed wait.
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 408, height: 600 });
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#reddit-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#reddit-panel').isVisible(), true);
    await popup.waitForFunction(() => document.querySelector('#reddit-feed-wait').textContent.includes('20s'));
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.join(preview, 'reddit-popup.png'), fullPage: true });
    pass('popup auto-selects Reddit tab, reflects escalated 20s wait, and fits within 600px height');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} Reddit browser checks passed, no JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
