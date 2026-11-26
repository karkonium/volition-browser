const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext } = require('./chromium-helper.cjs');

const extension = path.resolve(__dirname, '../extension');
const preview = path.resolve(__dirname, '../preview');
fs.mkdirSync(preview, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-linkedin-'));
const tail = '<button class="scaffold-finite-scroll__load-button" id="tail" style="height:800px">Load more</button>';

function posts(modern = false) {
  return Array.from({ length: 25 }, (_, i) => modern
    ? `<section data-test-post="${i}" componentkey="expandedurn:li:activity:${1000 + i}" style="height:220px;border:1px solid #ccc"><div data-view-name="feed-full-update"><div class="feed-shared-update-v2"><a href="/feed/update/urn:li:activity:${1000 + i}/">Post ${i}</a><button onclick="window.comments=(window.comments||0)+1">Comment</button></div></div></section>`
    : `<div data-test-post="${i}" class="occludable-update" data-id="urn:li:activity:${1000 + i}" style="height:220px;border:1px solid #ccc"><div class="feed-shared-update-v2" data-urn="urn:li:activity:${1000 + i}"><a href="/feed/update/urn:li:activity:${1000 + i}/">Post ${i}</a><button onclick="window.comments=(window.comments||0)+1">Comment</button></div></div>`
  ).join('');
}

function people(start, count, modern = false) {
  return Array.from({ length: count }, (_, i) =>
    `<li data-test-person="${start + i}" ${modern ? '' : 'class="discover-entity-type-card"'} style="height:150px;list-style:none"><a href="/in/person-${start + i}/">Person ${start + i}</a><a href="/in/person-${start + i}/">Avatar</a><button onclick="this.dataset.clicked='true'">Connect</button></li>`
  ).join('');
}

function fixture(url) {
  const nav = '<nav><a href="/feed/">Home</a><a href="/mynetwork/grow/">My Network</a><a href="/jobs/">Jobs</a><a href="/messaging/">Messages</a></nav>';
  const style = '<style>body{margin:0}main{width:600px}nav{height:35px}article,section{display:block}ul{margin:0;padding:0}</style>';
  if (url.pathname === '/' && url.searchParams.has('loggedout')) {
    return `${style}<main><form action="/uas/login-submit" method="post"><input name="session_key"><button id="signin">Sign in</button></form></main>`;
  }
  if (url.pathname.startsWith('/mynetwork') && !url.pathname.includes('invite-connect')) {
    return `${style}${nav}<aside><a href="/in/me/">My profile</a></aside><main><div><a href="/in/inviter/">Invitation</a><button id="accept" aria-label="Accept invitation" onclick="this.dataset.clicked='true'">Accept</button><button aria-label="Ignore invitation">Ignore</button></div><div data-view-name="cohorts-see-all-list"><ul id="people"></ul></div>${tail}</main><script>setTimeout(()=>document.querySelector('#people').innerHTML=${JSON.stringify(people(0, 8, url.searchParams.has('modern')))},250)</script>`;
  }
  if (/^\/feed\/(?:foryou|following|network)\/?$/.test(url.pathname)) {
    const cards = Array.from({ length: 25 }, (_, i) =>
      `<div data-lazy-mount-id="slot-${i}" style="display:contents"><div data-test-post="${i}" componentkey="expandedopaque_${i}FeedType_MAIN_FEED_RELEVANCE" style="height:220px"><div role="listitem" componentkey="update-card-focusopaque_${i}FeedType_MAIN_FEED_RELEVANCE"><h2>Feed post</h2><p componentkey="text-${i}">Post ${i}</p><button>Comment</button></div></div></div>`
    ).join('');
    return `${style}${nav}<main id="workspace" style="height:650px;overflow:auto"><aside id="sidebar">Profile</aside><section aria-label="Primary content"><div id="composer">Start a post</div><div data-sdui-screen="com.linkedin.sdui.flagshipnav.feed.ForYouFeed"><div role="list" data-testid="mainFeed" componentkey="container-update-list_mainFeed-lazy-container">${cards}<div id="spacer" style="height:100000px"></div>${tail}</div></div></section><aside>News</aside></main>`;
  }
  if (url.pathname.startsWith('/feed/update/')) {
    const comments = Array.from({ length: 18 }, (_, i) =>
      `<article class="comments-comment-item" data-test-comment="${i}" data-id="urn:li:comment:${i}" style="min-height:40px">Comment ${i + 1}</article>`
    ).join('');
    return `${style}${nav}<main><div class="feed-shared-update-v2" data-urn="urn:li:activity:999">Main Post</div><section class="comments-comments-list"><div id="li-comments">${comments}</div><button class="comments-comments-list__load-more-comments-button" id="more-comments">Load more comments</button></section></main>`;
  }
  if ((url.pathname.startsWith('/feed') && !url.pathname.startsWith('/feed/update/')) || url.pathname === '/') {
    return `${style}${nav}<main><div id="composer">Start a post</div>${posts(url.searchParams.has('modern'))}${tail}</main><footer>LinkedIn footer</footer>`;
  }
  return `${style}${nav}<main><input placeholder="Search connections"><div class="discover-entity-type-card"><a href="/in/friend/">Friend</a></div>${posts()}${tail}</main>`;
}

(async () => {
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1100, height: 760 } });
  let checks = 0;
  const pass = text => { checks++; console.log('PASS: ' + text); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.linkedin.com/**', r => r.fulfill({ contentType: 'text/html', body: fixture(new URL(r.request().url())) }));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const page = await context.newPage();
    const visiblePosts = () => page.locator('[data-test-post]:visible').count();
    const visiblePeople = () => page.locator('#people [data-test-person]:visible').count();

    // 1. LinkedIn Home (/feed/foryou/) shows 10 posts by default (not blank!), keeps composer & sidebar, hides spacer, embeds in-page gate.
    await page.goto('https://www.linkedin.com/feed/foryou/');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post][data-finite-linkedin-overflow]').length === 15);
    assert.equal(await visiblePosts(), 10);
    assert.equal(await page.locator('#composer').isVisible(), true);
    assert.equal(await page.locator('#sidebar').isVisible(), true);
    assert.equal(await page.locator('#spacer').isVisible(), false);
    assert.equal(await page.locator('#tail').isVisible(), false);
    assert.ok(await page.locator('#workspace').evaluate(e => e.scrollHeight < 3500));
    const feedGate = page.locator('[data-finite-gate="linkedin:feed"]');
    assert.equal(await feedGate.isVisible(), true);
    pass('LinkedIn For You home shows 10 posts by default with composer/sidebars intact and embedded Natural Stop card');

    // 2. Clicking the in-page button waits 10s and unlocks 10 more posts, escalating to 20s.
    await feedGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post]:not([data-finite-linkedin-overflow])').length === 20, null, { timeout: 14000 });
    assert.equal(await visiblePosts(), 20);
    const nextLabel = await feedGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(nextLabel, /Load 10 more.*20s/);
    pass('LinkedIn in-page gate waits 10s, reveals 10 more posts, and doubles next wait to 20s');

    // 3. Inner DOM attribute mutations do not flicker or hide admitted cards.
    await page.goto('https://www.linkedin.com/feed/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post][data-finite-linkedin-overflow]').length === 15);
    assert.equal(await visiblePosts(), 10);
    const stable = await page.evaluate(() => new Promise(resolve => {
      const start = performance.now();
      let ok = true;
      const firstLink = document.querySelector('[data-test-post="0"] a');
      firstLink.setAttribute('href', '/feed/update/urn:li:activity:1000/?trk=test');
      function frame() {
        const count = [...document.querySelectorAll('[data-test-post]')].filter(e => e.getClientRects().length).length;
        if (count !== 10) ok = false;
        if (performance.now() - start > 500) resolve(ok);
        else requestAnimationFrame(frame);
      }
      frame();
    }));
    assert.equal(stable, true);
    pass('inner DOM attribute mutations do not flicker or hide admitted LinkedIn cards');

    // 4. LinkedIn post comments stop at 10 with embedded comment gate.
    await page.goto('https://www.linkedin.com/feed/update/urn:li:activity:999/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-comment][data-finite-linkedin-overflow]').length === 8);
    assert.equal(await page.locator('[data-test-comment]:visible').count(), 10);
    assert.equal(await page.locator('#more-comments').isVisible(), false);
    assert.equal(await page.locator('[data-finite-gate="linkedin:comments"]').isVisible(), true);
    pass('LinkedIn post comments stop at 10 with embedded Natural Stop card');

    // 5. Logged-out homepage stays visible.
    await page.goto('https://www.linkedin.com/?loggedout=1');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#signin').isVisible(), true);
    pass('logged-out LinkedIn homepage stays visible');

    // 6. My Network shows 3 cards + invitations + embedded gate.
    await page.goto('https://www.linkedin.com/mynetwork/grow/');
    await page.waitForFunction(() => document.querySelectorAll('#people [data-test-person][data-finite-linkedin-overflow]').length === 5);
    assert.equal(await visiblePeople(), 3);
    assert.equal(await page.locator('#accept').isVisible(), true);
    await page.locator('#accept').click();
    assert.equal(await page.locator('#accept').getAttribute('data-clicked'), 'true');
    assert.equal(await page.locator('[data-finite-gate="linkedin:network"]').isVisible(), true);
    pass('My Network shows 3 recommendations, keeps invitations usable, and embeds Natural Stop card');

    // 7. Excluded routes stay native.
    for (const url of ['/in/friend/', '/messaging/', '/mynetwork/invite-connect/connections/']) {
      await page.goto('https://www.linkedin.com' + url);
      await page.waitForTimeout(200);
      assert.equal(await visiblePosts(), 25);
    }
    pass('profiles, messages, and connections directory remain native');

    // 8. Popup auto-selects LinkedIn tab and supports manual Hide/Show toggle.
    await page.goto('https://www.linkedin.com/feed/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-post]:not([data-finite-linkedin-overflow])').length === 10);
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 408, height: 600 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#linkedin-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#linkedin-home').textContent(), 'Hide feed');
    await popup.locator('#linkedin-home').click();
    await popup.waitForFunction(() => document.querySelector('#linkedin-home').textContent === 'Show feed');
    await page.waitForFunction(() => document.documentElement.dataset.finiteLinkedinHome === 'hidden');
    assert.equal(await visiblePosts(), 0);
    await popup.locator('#linkedin-home').click();
    await popup.waitForFunction(() => document.querySelector('#linkedin-home').textContent === 'Hide feed');
    await page.waitForFunction(() => document.documentElement.dataset.finiteLinkedinHome === 'open');
    assert.equal(await visiblePosts(), 10);
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.join(preview, 'linkedin-popup.png'), fullPage: true });
    pass('popup auto-selects LinkedIn tab, supports manual Hide/Show toggle, and fits 600px');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} LinkedIn browser checks passed.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
