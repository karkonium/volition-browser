const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Core = require('../extension/core.js');
const { launchExtensionContext } = require('./chromium-helper.cjs');

fs.mkdirSync(path.resolve(__dirname, '../preview'), { recursive: true });
const nav = '<nav><a href="/">Home</a><a href="/reels/">Reels</a><a href="/explore/">Search</a><a href="/person/followers/">Followers</a><a href="/person/following/">Following</a></nav>';

function fixture(url) {
  const base = '<style>body{margin:0}nav{height:40px}article{display:block}</style>' + nav;
  if (url.pathname.startsWith('/reels/') || /^\/[^/]+\/reel\/[^/]+/.test(url.pathname)) {
    return base + '<main id="viewer" style="height:600px;width:400px;overflow:auto">' +
      Array.from({ length: 15 }, (_, i) => `<section style="height:600px"><a href="/reel/R${i}/">Reel</a><video style="display:block;width:400px;height:560px"></video></section>`).join('') +
      '</main><button id="up" aria-label="Navigate to previous Reel">Up</button><button id="down" aria-label="Navigate to next Reel">Down</button><script>let n=0;function move(d){n=Math.max(0,n+d);history.pushState({},"","/reels/R"+n+"/");document.querySelector("#viewer").scrollTop=n*600}document.getElementById("down").onclick=()=>move(1);document.getElementById("up").onclick=()=>move(-1);</script>';
  }
  if (url.pathname === '/explore/') {
    return base + '<main>' + Array.from({ length: 12 }, (_, i) => `<a style="display:block;height:150px" href="/p/E${i}/">Result ${i}</a>`).join('') + '<div role="progressbar">Loading</div></main>';
  }
  if (/followers|following/.test(url.pathname)) {
    return base + '<main>Profile</main><div role="dialog" style="position:fixed;inset:100px"><h1>Followers</h1><input placeholder="Search"><div id="people" style="height:350px;overflow:auto">' + Array.from({ length: 50 }, (_, i) => `<a style="display:block;height:50px" href="/friend${i}/">Person ${i}</a>`).join('') + '</div><button id="person">Open profile</button></div>';
  }
  if (url.pathname.startsWith('/p/')) {
    const comments = Array.from({ length: 15 }, (_, i) => `<li data-testid="post-comment-root" data-test-ig-comment="${i}"><a href="/p/PHOTO/c/${i}/">User ${i}</a> Comment text ${i}<time>1h</time><button aria-label="Like">Like</button></li>`).join('');
    return base + '<div role="dialog"><article><a href="' + url.pathname + '">Photo</a><div style="position:relative;width:400px;height:400px;overflow:hidden"><ul style="display:flex;list-style:none;padding:0;margin:0">' +
      Array.from({ length: 10 }, () => `<li style="flex:0 0 400px"><img style="width:400px;height:400px" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></li>`).join('') +
      '</ul><button id="inner" style="position:absolute;right:10px;top:150px" aria-label="Next">Next photo</button><button id="previous" style="position:absolute;left:10px;top:150px" aria-label="Go back">Previous photo</button><span id="slide">1</span></div><button id="outer" aria-label="Next"><svg aria-label="Next"></svg></button><a id="outer-previous" role="button" aria-label="Previous">Previous</a><ul id="ig-comments">' + comments + '</ul></article></div><script>let n=1;document.querySelector("#inner").onclick=()=>document.querySelector("#slide").textContent=++n;document.querySelector("#previous").onclick=()=>document.querySelector("#slide").textContent=--n;document.querySelector("#outer").onclick=()=>window.outerAdvanced=true;</script>';
  }
  return base + '<main>' + Array.from({ length: 25 }, (_, i) => `<article data-test-home="${i}" style="height:250px"><a href="/p/H${i}/">Home post ${i}</a></article>`).join('') + '<div id="ce-box" contenteditable="true" role="textbox"><p id="ce-inner">hello</p></div></main>';
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'still-instagram-'));
  const context = await launchExtensionContext(profile, path.resolve(__dirname, '../extension'), { viewport: { width: 1280, height: 820 } });
  let checks = 0;
  const pass = x => { checks++; console.log('PASS: ' + x); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.instagram.com/**', r => r.fulfill({ contentType: 'text/html', body: fixture(new URL(r.request().url())) }));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const get = () => worker.evaluate(async () => (await chrome.storage.local.get('still')).still);
    const set = s => worker.evaluate(async s => chrome.storage.local.set({ still: s }), s);
    const page = await context.newPage();
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 408, height: 600 });
    const openPopup = () => popup.goto(`chrome-extension://${id}/popup.html`);

    await openPopup();
    await popup.waitForFunction(() => document.querySelector('#more-detail').textContent.includes('Finish'));
    assert.equal(await popup.locator('#instagram-panel button').count(), 4);
    assert.equal(await popup.locator('#more-reels').isEnabled(), false);
    pass('Instagram popup has three feed controls plus the login toggle and no direct reset bypass');

    // Home stops at 10 without scroll clamping bugs, allows typing spaces in nested contenteditable, and embeds in-page gate.
    await page.goto('https://www.instagram.com/');
    await page.waitForFunction(() => document.querySelectorAll('article[data-still-over-limit]').length === 15);
    assert.equal(await page.locator('article[data-test-home]:visible').count(), 10);
    assert.equal(await page.locator('html[data-still-limit]').count(), 0);
    assert.equal(await page.locator('nav a[href="/reels/"]').isVisible(), false);
    assert.equal(await page.locator('nav a[href="/explore/"]').isVisible(), false);
    const homeGate = page.locator('[data-finite-gate="instagram:feed"]');
    assert.equal(await homeGate.isVisible(), true);
    const spaceAllowed = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      document.querySelector('#ce-inner').dispatchEvent(e);
      return !e.defaultPrevented;
    });
    assert.equal(spaceAllowed, true);
    pass('Instagram Home stops at 10 without scroll-trap bugs, embeds in-page Natural Stop card, and keeps nested comment editing working');

    // Click in-page Home gate -> waits 10s -> reveals 20 posts -> doubles next wait to 20s.
    await homeGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('article[data-test-home]:not([data-still-over-limit])').length === 20, null, { timeout: 14000 });
    assert.equal(await page.locator('article[data-test-home]:visible').count(), 20);
    const nextHomeLabel = await homeGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(nextHomeLabel, /Load 10 more.*20s/);
    pass('Instagram Home embedded gate waits 10s, reveals 10 more posts, and doubles next wait to 20s');

    // Reels & Search popup waits.
    await popup.locator('#show-reels').click();
    await popup.locator('#show-search').click();
    await popup.waitForFunction(() => document.querySelector('#show-search .button-label').textContent.startsWith('Wait'));
    assert.equal(await popup.locator('#show-reels').isEnabled(), false);
    assert.equal(await popup.locator('#show-search').isEnabled(), false);
    await popup.waitForTimeout(4500);
    for (const btnId of ['show-reels', 'show-search']) {
      assert.ok(await popup.locator('#' + btnId).evaluate(button => {
        const p = parseFloat(button.style.getPropertyValue('--wait-progress'));
        return p > 20 && p < 90;
      }));
    }
    await popup.goto('about:blank');
    await page.waitForTimeout(6500);
    assert.equal(await page.locator('nav a[href="/reels/"]').isVisible(), false);
    assert.equal(await page.locator('nav a[href="/explore/"]').isVisible(), false);
    await openPopup();
    await popup.waitForFunction(() => document.querySelector('#show-reels .button-label').textContent === 'Show Reels' && !document.querySelector('#show-reels').disabled && !document.querySelector('#show-search').disabled);
    assert.equal((await get()).navigation.reels.ready, true);
    assert.equal((await get()).navigation.explore.ready, true);
    await popup.locator('#show-reels').click();
    await popup.locator('#show-search').click();
    await page.waitForFunction(() => document.documentElement.dataset.stillReels === 'open' && document.documentElement.dataset.stillExplore === 'open');
    assert.equal(await page.locator('nav a[href="/reels/"]').isVisible(), true);
    assert.equal(await page.locator('nav a[href="/explore/"]').isVisible(), true);
    pass('Reels and Search show filling waits, stay ready after popup closure, then reveal only on explicit clicks');

    let s = await get();
    s.reveals = { reels: Date.now() - 1, explore: Date.now() - 1 };
    await set(s);
    await page.waitForFunction(() => document.documentElement.dataset.stillReels === 'closed');
    assert.equal(await page.locator('main').isVisible(), true);
    pass('expired navigation reveals leave Home available');

    for (const name of ['followers', 'following']) {
      await page.goto(`https://www.instagram.com/person/${name}/`);
      await page.waitForTimeout(250);
      assert.equal(await page.locator('[role="dialog"]').isVisible(), true);
      await page.locator('input').fill('friend');
      await page.locator('#people').evaluate(n => n.scrollTop = 1500);
      await page.waitForTimeout(200);
      assert.equal(await page.locator('#people').evaluate(n => n.scrollTop), 1500);
    }
    pass('follower and following dialogs remain visible, editable, and scrollable');

    // Photo post: inner carousel works, outer post arrows hidden, AND comments stop at 10 with embedded comment gate.
    await page.goto('https://www.instagram.com/p/PHOTO/');
    await page.waitForFunction(() => document.querySelectorAll('[data-test-ig-comment][data-still-over-limit]').length === 5);
    assert.equal(await page.locator('[data-test-ig-comment]:visible').count(), 10);
    assert.equal(await page.locator('[data-finite-gate="instagram:comments"]').isVisible(), true);
    assert.equal(await page.locator('#inner').isVisible(), true);
    assert.equal(await page.locator('#outer').isVisible(), false);
    assert.equal(await page.locator('#outer-previous').isVisible(), false);
    await page.locator('#inner').click();
    assert.equal(await page.locator('#slide').textContent(), '2');
    await page.locator('#previous').click();
    assert.equal(await page.locator('#slide').textContent(), '1');
    await page.locator('#outer').evaluate(n => n.click());
    assert.equal(await page.evaluate(() => !!window.outerAdvanced), false);
    pass('photo post keeps inner carousel usable, blocks outer arrows, and stops comments at 10 with embedded gate');

    // Search/Explore freezes first 12 tiles and embeds in-page Explore gate.
    await page.goto('https://www.instagram.com/explore/');
    await page.waitForSelector('[data-finite-gate="instagram:feed"]');
    assert.equal(await page.locator('main a:not([data-still-over-limit])').count(), 12);
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.href = '/p/LATE/';
      a.textContent = 'Late result';
      document.querySelector('main').append(a);
    });
    await page.waitForFunction(() => document.querySelector('a[href="/p/LATE/"]').hasAttribute('data-still-over-limit'));
    assert.equal(await page.locator('[data-finite-gate="instagram:feed"]').isVisible(), true);
    pass('Explore freezes initial results, hides late additions, and embeds in-page gate');

    // Ten-Reel batch + More Reels wait.
    await set(Core.initialState());
    await page.goto('https://www.instagram.com/reels/R0/');
    await page.waitForFunction(() => document.querySelector('[data-still-ui="status"]')?.dataset.stillViewed === '1');
    for (let i = 1; i < 10; i++) {
      await page.locator('[aria-label="Navigate to next Reel"]').click();
      await page.waitForFunction(n => document.querySelector('[data-still-ui="status"]')?.dataset.stillViewed === String(n), i + 1, { timeout: 2500 });
    }
    assert.equal(await page.locator('[aria-label="Navigate to next Reel"]').isVisible(), false);
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, 2000);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(250);
    assert.equal(page.url(), 'https://www.instagram.com/reels/R9/');
    await page.locator('[aria-label="Navigate to previous Reel"]').click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Navigate to next Reel"]').hasAttribute('data-still-no-down'));
    pass('ten-Reel counter stops navigation, keeps Previous, and restores Down on backtracking');

    await openPopup();
    await popup.waitForFunction(() => !document.querySelector('#more-reels').disabled);
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.resolve(__dirname, '../preview/popup.png'), fullPage: true });
    pass('Instagram popup fits 600px height');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} Instagram browser checks passed, no JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
