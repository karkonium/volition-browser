const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
const preview = path.resolve(__dirname, '../preview');
fs.mkdirSync(preview, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-linkedin-'));
const tail = '<div id="spinner" class="artdeco-loader" role="progressbar" style="height:60px">Loading…</div><button class="scaffold-finite-scroll__load-button" id="tail" style="height:80px">Load more</button>';

function people(start, count) {
  return Array.from({ length: count }, (_, i) => {
    const kind = i % 3 === 0 ? `/company/org-${start + i}/` : `/in/person-${start + i}/`;
    return `<li data-test-person="${start + i}" class="discover-entity-type-card" style="height:100px;list-style:none"><a href="${kind}">Card ${start + i}</a><button onclick="this.dataset.clicked='true'">Connect</button></li>`;
  }).join('');
}

function fixture(url) {
  const nav = '<nav><a href="/feed/">Home</a><a href="/mynetwork/grow/">My Network</a><a href="/jobs/">Jobs</a></nav>';
  const style = '<style>body{margin:0}main{width:640px}nav{height:35px}article,section{display:block}ul{margin:0;padding:0}</style>';
  if (url.pathname === '/' && url.searchParams.has('loggedout')) {
    return `${style}<main><form action="/uas/login-submit" method="post"><input name="session_key"><button id="signin">Sign in</button></form></main>`;
  }
  if (url.pathname.startsWith('/mynetwork') && !url.pathname.includes('invite-connect')) {
    return `${style}${nav}<aside><a href="/in/me/">Me</a></aside><main><div><a href="/in/inviter/">Invitation</a><button id="accept" aria-label="Accept invitation" onclick="this.dataset.clicked='true'">Accept</button><button aria-label="Ignore invitation">Ignore</button></div><div data-view-name="cohorts-see-all-list"><ul id="people">${people(0, 16)}</ul></div>${tail}</main>`;
  }
  if (/^\/in\/[^/]+\/recent-activity/.test(url.pathname) || url.pathname.startsWith('/my-items/')) {
    const userPosts = Array.from({ length: 15 }, (_, i) =>
      `<div data-test-user-post="${i}" class="profile-creator-shared-feed-update__container" data-urn="urn:li:activity:${5000 + i}" style="height:140px">User Activity Post ${i}</div>`
    ).join('');
    return `${style}${nav}<main><div class="scaffold-finite-scroll__content">${userPosts}${tail}</div></main>`;
  }
  if (/^\/feed\/(?:foryou|following|network)\/?$/.test(url.pathname)) {
    const cards = Array.from({ length: 15 }, (_, i) =>
      `<div data-lazy-mount-id="slot-${i}" style="display:block"><div data-test-post="${i}" componentkey="expandedopaque_${i}FeedType_MAIN_FEED_RELEVANCE" style="height:140px;border:1px solid #ddd;margin-bottom:8px"><div role="listitem" componentkey="update-card-focusopaque_${i}FeedType_MAIN_FEED_RELEVANCE"><h2>Feed post ${i}</h2><button>Comment</button></div></div></div>`
    ).join('');
    return `${style}${nav}<main id="workspace" style="height:650px;overflow:auto"><aside id="sidebar">Profile</aside><section aria-label="Primary content"><div id="composer">Start a post</div><div data-sdui-screen="ForYou"><div role="list" data-testid="mainFeed">${cards}<div id="spacer" style="height:100000px"></div>${tail}</div></div></section><aside>News</aside></main>`;
  }
  if (url.pathname.startsWith('/feed/update/')) {
    const comments = Array.from({ length: 16 }, (_, i) =>
      `<article class="comments-comment-item" data-test-comment="${i}" data-id="urn:li:comment:${i}" style="min-height:40px">Comment ${i + 1}</article>`
    ).join('');
    return `${style}${nav}<main><div class="feed-shared-update-v2" data-urn="urn:li:activity:999">Main Post</div><section class="comments-comments-list"><div id="li-comments">${comments}</div><button class="comments-comments-list__load-more-comments-button" id="more-comments">Load more</button></section></main>`;
  }
  return `${style}${nav}<main><div id="composer">Start a post</div>${Array.from({ length: 15 }, (_, i) => `<div data-test-post="${i}" class="occludable-update" data-id="urn:li:activity:${i}" style="height:140px"><a href="/feed/update/urn:li:activity:${i}/">Post ${i}</a></div>`).join('')}${tail}</main>`;
}

(async () => {
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1100, height: 760 } });
  let checks = 0;
  const pass = text => { checks++; console.log('PASS: ' + text); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.linkedin.com/**', r => {
      const url = new URL(r.request().url());
      return r.fulfill({ contentType: 'text/html', body: fixture(url) });
    });

    const page = await context.newPage();

    // 1. LinkedIn Home starts IMMEDIATELY BLOCKED ("Show posts"), then unlocks 12 posts and sits View more strictly BELOW 12th post!
    await page.goto('https://www.linkedin.com/feed/foryou/');
    await page.bringToFront();
    await page.waitForSelector('[data-finite-gate="linkedin:feed"]');
    assert.equal(await page.evaluate(() => Boolean(window.__volitionScrollGateInstalled)), false);
    const feedGate = page.locator('[data-finite-gate="linkedin:feed"]');
    assert.equal(await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show posts');
    assert.equal(await page.locator('[data-test-post]:visible').count(), 0, 'LinkedIn Home must start immediately blocked until Show posts is clicked');
    assert.equal(await page.locator('#composer').isVisible(), true, 'Composer stays visible while feed is blocked');
    assert.equal(await page.locator('#sidebar').isVisible(), true, 'Sidebar stays visible while feed is blocked');

    // Click #1 (0s): Show posts -> reveals first 12 posts!
    await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post]:not([data-finite-linkedin-overflow])').length === 12);
    assert.equal(await page.locator('[data-test-post]:visible').count(), 12);
    assert.equal(await page.locator('#composer').isVisible(), true);
    assert.equal(await page.locator('#spinner').isVisible(), false);
    assert.equal(await page.locator('#spacer').isVisible(), false);

    assert.equal(await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'View more');
    const lastPostBox = await page.locator('[data-test-post="11"]').boundingBox();
    const gateBox = await feedGate.boundingBox();
    assert.ok(gateBox.y >= lastPostBox.y + lastPostBox.height - 1, `Gate (${gateBox.y}) must sit below 12th post (${lastPostBox.y + lastPostBox.height})`);
    pass('LinkedIn Home starts immediately blocked with Show posts, then caps at 12 posts below the 12th post');

    // 2. Late injected overflow spinner + post after lock hides cleanly with zero scrollHeight jump!
    const heightBefore = await page.locator('#workspace').evaluate(e => e.scrollHeight);
    const heightAfter = await page.evaluate(() => {
      const feed = document.querySelector('[data-testid="mainFeed"]');
      const injected = document.createElement('div');
      injected.id = 'injected-spinner';
      injected.style.height = '900px';
      feed.append(injected);
      return document.querySelector('#workspace').scrollHeight;
    });
    assert.equal(heightAfter, heightBefore);
    pass('CSS sibling cutoff prevents any scrollHeight jump or sidebar glitch on LinkedIn');

    // 3. Clicking View more 2 more times (completing 3 free 0s clicks total: Show posts + 2 View more) unlocks 24 & 36, then escalates 4th click to 5s!
    await page.evaluate(() => {
      const feed = document.querySelector('[data-testid="mainFeed"]');
      const tailEl = document.getElementById('spacer');
      for (let i = 15; i < 48; i++) {
        const slot = document.createElement('div');
        slot.dataset.lazyMountId = `slot-${i}`;
        slot.innerHTML = `<div data-test-post="${i}" componentkey="expandedopaque_${i}FeedType_MAIN_FEED_RELEVANCE" style="height:140px;border:1px solid #ddd;margin-bottom:8px"><h2>Feed post ${i}</h2></div>`;
        feed.insertBefore(slot, tailEl);
      }
    });
    for (let click = 1; click <= 2; click++) {
      const expected = 12 + click * 12;
      await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
      await page.waitForFunction(
        exp => document.querySelectorAll('[data-test-post]:not([data-finite-linkedin-overflow])').length === exp,
        expected
      );
      assert.equal(await page.locator('[data-test-post]:visible').count(), expected);
    }
    const fourthLabel = await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(fourthLabel, /^View more · 5s$/);
    pass('Clicking View more unlocks 12 LinkedIn posts per click and escalates after 3 free clicks to 5s');

    // 4. User profile activity & Saved Posts cap at 12 with View more!
    for (const p of ['/in/alice/recent-activity/all/', '/my-items/saved-posts/']) {
      await page.goto('https://www.linkedin.com' + p);
      await page.waitForSelector('[data-finite-gate="linkedin:feed"]');
      assert.equal(await page.locator('[data-test-user-post]:visible').count(), 12);
      assert.equal(await page.locator('#tail').isVisible(), false);
    }
    pass('LinkedIn user activity and saved posts feeds cap at 12 with embedded View more card');

    // 5. My Network keeps invitations usable and caps recommended people at 12!
    await page.goto('https://www.linkedin.com/mynetwork/grow/');
    await page.waitForSelector('[data-finite-gate="linkedin:network"]');
    assert.equal(await page.locator('#people [data-test-person]:visible').count(), 12);
    assert.equal(await page.locator('#accept').isVisible(), true);
    pass('My Network caps recommended people at 12 cleanly while keeping invitations usable');

    // 6. Post comments cap at 12 and logged-out homepage stays visible.
    await page.goto('https://www.linkedin.com/feed/update/urn:li:activity:999/');
    await page.waitForSelector('[data-finite-gate="linkedin:comments"]');
    assert.equal(await page.locator('[data-test-comment]:visible').count(), 12);
    await page.goto('https://www.linkedin.com/?loggedout=1');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#signin').isVisible(), true);
    pass('LinkedIn comments cap at 12 cleanly and logged-out homepage stays visible');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} LinkedIn browser checks passed.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
