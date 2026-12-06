const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext, getExtensionWorker } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
const preview = path.resolve(__dirname, '../preview');
fs.mkdirSync(preview, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-facebook-'));

function obfuscatedFeedPost(i) {
  const pageletAttr = i === 0 ? ' data-pagelet="FeedUnit_0"' : '';
  return `<div data-test-fb-post="${i}"${pageletAttr} aria-posinset="${i + 1}" style="height:120px;margin:8px 0;padding:12px;border:1px solid #ddd;background:#fff"><a href="/alice/posts/${i}/">Obfuscated Post ${i + 1}</a><div><span aria-label="Like" role="button">Like</span></div></div>`;
}

function fixture(url) {
  const nav = '<div role="navigation"><a href="/">Home</a><a href="/saved/">Saved</a><a href="/marketplace/">Marketplace</a></div>';
  const loader = '<div class="fb-shimmer-slot" style="height:420px;margin:20px 0;background:#f0f2f5"><div data-visualcompletion="loading-state" role="progressbar" style="height:50px">Loading…</div></div>';
  if (url.pathname === '/saved/') {
    return `<!doctype html><html><body style="margin:0">${nav}<div role="main"><div id="saved-list">${Array.from({ length: 16 }, (_, i) => `<div data-test-fb-saved="${i}" style="height:70px"><a href="https://example.com/article-${i}"><img width="60" height="60" alt="">Saved Link ${i + 1}</a></div>`).join('')}</div>${loader}</div></body></html>`;
  }
  if (url.pathname === '/marketplace/' || url.pathname === '/alice.smith/photos') {
    return `<!doctype html><html><body style="margin:0">${nav}<div role="main"><div id="mp-grid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${Array.from({ length: 16 }, (_, i) => `<div class="mp-card"><a data-test-fb-grid="${i}" href="/marketplace/item/${i}/" style="display:block;height:120px">Item ${i + 1}</a></div>`).join('')}</div>${loader}</div></body></html>`;
  }
  if (url.pathname.startsWith('/reel/')) {
    return `<!doctype html><html><body style="margin:0">${nav}<div role="main">${Array.from({ length: 15 }, (_, i) => `<div data-testid="reel-item" data-test-fb-reel="${i}" style="height:260px"><video></video>Reel ${i + 1}</div>`).join('')}${loader}</div></body></html>`;
  }
  if (url.pathname === '/permalink.php') {
    const comments = Array.from({ length: 15 }, (_, i) =>
      `<div role="article" aria-label="Comment by User ${i}" data-test-fb-comment="${i}" style="min-height:48px">Top Comment ${i + 1}<div role="article" aria-label="Reply by ReplyUser ${i}" style="margin-left:20px">Reply ${i + 1}</div></div>`
    ).join('');
    return `<!doctype html><html><body style="margin:0">${nav}<div role="main" id="fb-comment-main"><div role="article" aria-label="Main Post">Main story</div>${comments}<div id="more-comments-btn" role="button">View more comments</div></div></body></html>`;
  }
  if (url.pathname === '/smallfriend') {
    return `<!doctype html><html><body style="margin:0">${nav}<div role="main"><div role="feed">${Array.from({ length: 3 }, (_, i) => obfuscatedFeedPost(i)).join('')}</div></div></body></html>`;
  }
  // 16 initial obfuscated posts inside nested [role="feed"] > div wrapper -> must cap at 12 and sit tightly under #11!
  return `<!doctype html><html><body style="margin:0">${nav}<div role="main"><div role="feed" data-pagelet="MainFeed"><div id="fb-slot-wrap">${Array.from({ length: 16 }, (_, i) => obfuscatedFeedPost(i)).join('')}</div>${loader}</div></div></body></html>`;
}

(async () => {
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1200, height: 800 } });
  let checks = 0;
  const pass = msg => { checks++; console.log('PASS: ' + msg); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.facebook.com/**', route => {
      const url = new URL(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: fixture(url) });
    });

    const page = await context.newPage();

    // 1. Facebook Home starts BLANK ("Show posts"), unlocks 12 posts (even with lone FeedUnit_0 + aria-posinset), never auto-loads on scroll, and unlocks +12 on View more!
    await page.goto('https://www.facebook.com/');
    await page.bringToFront();
    await page.waitForSelector('[data-finite-gate="facebook:feed"]');
    assert.equal(await page.evaluate(() => Boolean(window.__volitionScrollGateInstalled)), false);
    const fbGate = page.locator('[data-finite-gate="facebook:feed"]');
    assert.equal(await fbGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show posts');
    assert.equal(await page.locator('[data-test-fb-post]:visible').count(), 0, 'Facebook Home must start immediately blocked until Show posts is clicked');
    assert.equal(await page.locator('[role="navigation"]').isVisible(), true, 'Facebook left navigation stays visible & independent');

    await fbGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-fb-post]:not([data-finite-fb-overflow])').length === 12);
    assert.equal(await page.locator('[data-test-fb-post]:visible').count(), 12);
    assert.equal(await fbGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'View more');
    const p12 = await page.locator('[data-test-fb-post="11"]').boundingBox();
    const card = await fbGate.boundingBox();
    const gapUnderPost = card.y - (p12.y + p12.height);
    assert.ok(gapUnderPost >= -1 && gapUnderPost <= 24, `Volition card must sit tightly right under the 12th post (<=24px), got ${gapUnderPost}px`);

    // Scroll down & inject extra posts #16..#22 into #fb-slot-wrap — CSS sibling cutoff MUST keep visible posts at 12 and prevent scrollHeight growth!
    const scrollGrowth = await page.evaluate(() => {
      const before = document.documentElement.scrollHeight;
      window.scrollTo(0, document.documentElement.scrollHeight);
      const wrap = document.getElementById('fb-slot-wrap');
      for (let i = 16; i < 22; i++) {
        const div = document.createElement('div');
        div.setAttribute('data-test-fb-post', String(i));
        div.setAttribute('aria-posinset', String(i + 1));
        div.style.height = '180px';
        div.textContent = `Injected on scroll ${i}`;
        wrap.append(div);
      }
      return Math.abs(document.documentElement.scrollHeight - before);
    });
    assert.equal(scrollGrowth, 0, 'Scrolling down on Facebook must NEVER grow scrollHeight or auto-reveal new posts');
    assert.equal(await page.locator('[data-test-fb-post]:visible').count(), 12);

    await fbGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-fb-post]:not([data-finite-fb-overflow])').length === 22);
    assert.equal(await page.locator('[data-test-fb-post]:visible').count(), 22);
    pass('Facebook Home starts immediately blocked with Show posts, caps at 12 with zero auto-load on scroll, and expands on View more');

    // 2. Saved Items (/saved/) & Marketplace (/marketplace/) cap at 12 items; small profile (<6) stays card-free!
    await page.goto('https://www.facebook.com/saved/');
    await page.waitForSelector('[data-finite-gate="facebook:feed"]');
    assert.equal(await page.locator('[data-test-fb-saved]:visible').count(), 12);
    await page.locator('[data-finite-gate="facebook:feed"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-fb-saved]:not([data-finite-fb-overflow])').length === 16);
    assert.equal(await page.locator('[data-test-fb-saved]:visible').count(), 16);

    await page.goto('https://www.facebook.com/marketplace/');
    await page.waitForSelector('[data-finite-gate="facebook:grid"]');
    assert.equal(await page.locator('[data-test-fb-grid]:visible').count(), 12);

    await page.goto('https://www.facebook.com/smallfriend');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('[data-test-fb-post]:visible').count(), 3);
    assert.equal(await page.locator('[data-finite-gate]').count(), 0);
    pass('Facebook Saved items, Marketplace grid (12 items), and small profile (<6) work cleanly');

    // 3. Reels (12) and Comments (12, preserving Reply by) gate cleanly with View more!
    await page.goto('https://www.facebook.com/reel/R1');
    await page.waitForSelector('[data-finite-gate="facebook:reels"]');
    assert.equal(await page.locator('[data-test-fb-reel]:visible').count(), 12);

    await page.goto('https://www.facebook.com/permalink.php?story_fbid=1');
    await page.waitForSelector('[data-finite-gate="facebook:comments"]');
    assert.equal(await page.locator('[data-test-fb-comment]:visible').count(), 12);
    assert.equal(await page.locator('[aria-label="Reply by ReplyUser 0"]').isVisible(), true);
    await page.locator('[data-finite-gate="facebook:comments"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-fb-comment]:not([data-finite-fb-comment-overflow])').length === 15);
    assert.equal(await page.locator('[data-test-fb-comment]:visible').count(), 15);
    pass('Facebook Reels (12) and Comments (12) render View more cleanly while keeping nested replies visible');

    // 4. Popup auto-selects Facebook tab within 600px height.
    const worker = await getExtensionWorker(context);
    const extId = new URL(worker.url()).host;
    await page.goto('https://www.facebook.com/');
    await page.bringToFront();
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 600 });
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#facebook-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#facebook-panel button').count(), 0);
    assert.match(await popup.locator('#fb-feed-wait').textContent(), /^View more · Next/);
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600), 'Facebook popup <= 600px');
    await popup.screenshot({ path: path.join(preview, 'volition-facebook-popup.png'), fullPage: true });
    pass('Volition popup auto-selects Facebook tab cleanly within 600px height');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} Facebook browser checks passed, no JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
