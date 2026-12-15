const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getExtensionWorker, launchExtensionContext } = require('./chromium-helper.cjs');

const previewDir = path.resolve(__dirname, '../preview');
fs.mkdirSync(previewDir, { recursive: true });
const nav = '<nav style="position:fixed;top:0;left:0;width:220px;bottom:0;background:#fff;border-right:1px solid #eee;z-index:1"><a id="nav-home" href="/">Home</a><br><a id="nav-reels" href="/reels/">Reels</a><br><a id="nav-search" href="/explore/">Search</a><br><a id="nav-profile" href="/alice/">Profile</a></nav>';

function gridHtml(count, prefix) {
  return `<div id="grid-wrap" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${Array.from({ length: count }, (_, i) =>
    `<div class="tile-wrap"><a data-grid-tile="${i}" style="display:block;height:120px" href="/p/${prefix}${i}/">${prefix} ${i}</a></div>`
  ).join('')}</div><div role="progressbar">Loading</div>`;
}

function homeArticleHtml(i, linkQuery) {
  return `<div class="home-post-row" style="padding-bottom:10px"><article data-test-home="${i}" style="box-sizing:border-box;height:220px;background:#fff;border:1px solid #eee"><div class="post-header"><img width="32" height="32" alt="user profile picture" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><a href="/user${i}/">user_${i}</a></div><div class="post-media"><img class="post-photo" width="400" height="120" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div><div class="post-footer"><svg aria-label="Like"></svg><a href="/p/H${i}/${linkQuery}">Home post ${i}</a><span class="caption">Caption ${i}</span></div></article></div>`;
}

function homeArticlesHtml(start, end, linkQuery = '') {
  return Array.from({ length: end - start }, (_, i) => homeArticleHtml(start + i, linkQuery)).join('');
}

function fixture(url) {
  const base = '<style>body{margin:0;padding-left:220px;font-family:system-ui}main{max-width:680px;margin:0 auto}article{display:block}</style>' + nav;
  if (url.pathname.startsWith('/accounts/login')) {
    return `${base}<main><form id="login-form"><input id="ig-user" name="username" type="text"><input id="ig-pass" name="password" type="password"><button id="ig-submit" type="submit" onclick="event.preventDefault();window.loggedIn=true">Log in</button></form></main>`;
  }
  if (url.pathname.startsWith('/reels/')) {
    if (url.searchParams.has('recycled')) {
      return `${base}<main><div id="recycled-reel-viewer" data-index="0" style="position:relative;width:460px;height:600px;overflow:hidden">
        <section><video aria-hidden="true" style="display:block;width:360px;height:520px;background:#222"></video><p id="recycled-reel-caption">Native Reel</p></section>
        <section data-testid="reel-item" style="position:absolute;top:650px"><video style="width:360px;height:520px"></video></section>
      </div></main><script>
        const viewer = document.getElementById('recycled-reel-viewer');
        viewer.addEventListener('wheel', event => {
          const index = Math.max(0, Number(viewer.dataset.index) + Math.sign(event.deltaY));
          viewer.dataset.index = String(index);
          history.replaceState({}, '', '/reels/V' + index + '/?recycled=1');
        });
      </script>`;
    }
    const slideHeight = url.searchParams.has('compact') ? 310 : 600;
    const videoHeight = slideHeight === 310 ? 260 : 520;
    const slides = Array.from({ length: 16 }, (_, i) => {
      const permalink = i ? `href="/reel/R${i}/"` : '';
      return `<section data-reel-idx="${i}" style="height:${slideHeight}px;background:#111;color:#fff;padding:16px;box-sizing:border-box"><a data-reel-permalink="${i}" ${permalink} style="color:#fff">Reel ${i + 1}</a><span data-reel-caption="${i}" style="visibility:visible">Reel caption ${i + 1}</span><video data-reel-v="${i}" style="display:block;width:360px;height:${videoHeight}px;background:#222"></video><button aria-label="Navigate to next Reel" onclick="document.getElementById('viewer').scrollTop=(${i}+1)*${slideHeight}">Next</button></section>`;
    }).join('');
    return `${base}<main><div id="viewer" style="height:${slideHeight}px;width:460px;overflow:auto">${slides}<div role="progressbar">Loading</div></div><aside id="reel-actions" style="position:fixed;top:150px;right:150px"><button aria-label="Like">12 likes</button><button aria-label="Comment">7 comments</button></aside><button aria-label="Up" style="position:fixed;top:100px;right:60px">Up</button><div role="navigation" style="position:fixed;left:32px;top:120px;z-index:2"><a id="reel-global-search" href="/explore/">Search</a></div></main>`;
  }
  if (url.pathname.startsWith('/explore/locations/') || url.pathname.startsWith('/explore/tags/')) {
    return `${base}<main><h1 id="unblocked-heading">Location or Tag Page</h1>${gridHtml(15, 'TAG')}</main>`;
  }
  if (url.pathname === '/explore/' || url.pathname.startsWith('/search')) {
    const grid = gridHtml(15, 'EXP').replace(
      '<div role="progressbar">Loading</div>',
      '<div id="explore-loading-space" style="height:160px;padding-top:70px"><div role="progressbar" style="height:3px"></div></div>'
    );
    return `${base}<main><input id="explore-search-input" placeholder="Search"><div id="explore-grid-frame" style="display:flex;flex-direction:column;justify-content:center;min-height:450px">${grid}</div></main>`;
  }
  if (url.pathname === '/smalluser/') {
    return `${base}<main><header><h2>@smalluser</h2></header>${gridHtml(4, 'SM').replace('<div role="progressbar">Loading</div>', '')}</main>`;
  }
  if (url.pathname === '/profile_scroll_fixture/') {
    const gallery = gridHtml(15, 'SCROLL').replace('<div role="progressbar">Loading</div>',
      '<div id="profile-window-loader" style="height:380px;padding-top:60px"><div role="progressbar" style="height:2px">Loading</div></div>');
    return `${base}<main><header style="height:620px"><h1 style="margin:0">Profile</h1></header><section>${gallery}</section></main><footer id="profile-scroll-footer" style="height:32px">Instagram</footer>`;
  }
  if (url.pathname === '/alice/saved/') {
    return `${base}<main><h1>Saved collections</h1><a href="/alice/saved/all-posts/">All Posts</a></main>`;
  }
  if (url.pathname === '/studio/tagged/') {
    return `${base}<main><header><h1>@studio</h1></header><section><div id="studio-tabs">
      <a href="/studio/">Posts</a><a href="/studio/reels/">Reels</a>
      <a href="/studio/reposts/">Reposts</a><a href="/studio/tagged/">Tagged</a>
      </div><p>No tagged posts yet</p></section></main>`;
  }
  if (url.pathname === '/reel/PROFILE_RETURN/') {
    return `${base}<main><h1>Native Reel</h1><video style="width:300px;height:420px"></video>
      <a href="/alice/reels/">Close Reel</a></main>`;
  }
  if (url.pathname === '/alice/' || url.pathname.startsWith('/alice/saved/') || url.pathname.startsWith('/alice/reels/')) {
    const prefix = url.pathname.includes('/saved/') ? 'SAV' : 'PRO';
    const profileReels = url.pathname === '/alice/reels/' && url.searchParams.has('nativePopup');
    const topChrome = url.pathname.includes('/saved/')
      ? '<div id="saved-header"><a href="/alice/saved/">Saved</a><h2>All Posts</h2></div>'
      : '<header><h2>@alice</h2></header><div role="tablist"><a role="tab" href="/alice/">Posts</a><a role="tab" href="/alice/saved/">Saved</a></div>';
    const rows = [0, 1, 2, 3, 4].map(r =>
      `<div class="ig-grid-row" data-row="${r}" style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;height:120px;margin-bottom:4px">${
        [0, 1, 2].map(c => {
          const idx = r * 3 + c;
          return `<div class="tile-wrap"><a data-grid-tile="${idx}" style="display:block;height:120px" href="/${profileReels ? 'reel' : 'p'}/${prefix}${idx}/">${prefix} ${idx}</a></div>`;
        }).join('')
      }</div>`
    ).join('');
    const gridBlock = `<div id="virtual-grid-panel" style="display:flex;flex-direction:column;padding-top:0px;padding-bottom:360px">${rows}</div><div class="spinner-box" style="height:80px"><div role="progressbar">Loading</div></div>`;
    return `${base}<main><div id="profile-row" style="display:flex;flex-direction:row;flex-wrap:nowrap;justify-content:center"><div id="profile-shell" style="display:flex;flex-direction:column;width:680px">${topChrome}${url.pathname.includes('/saved/') ? `<article id="saved-article">${gridBlock}</article>` : gridBlock}</div></div></main>`;
  }
  if (url.pathname.startsWith('/p/')) {
    const comments = Array.from({ length: 10 }, (_, i) => `<li data-test-ig-comment="${i}"><a href="/p/PHOTO/c/${i}/">User ${i}</a> Comment ${i}</li>`).join('');
    return `${base}<div role="dialog"><article><a href="${url.pathname}">Photo</a><a id="loc-link" href="/explore/locations/123/nyc/">New York</a><a id="tag-link" href="/explore/tags/nature/">#nature</a><ul id="ig-comments">${comments}<div role="progressbar">Loading</div></ul></article></div>`;
  }
  if (url.searchParams.has('reusedMain')) {
    return `${base}<main id="reused-main"><div id="reused-posts" style="padding-bottom:9000px">${homeArticlesHtml(0, 15)}</div></main>`;
  }
  if (url.searchParams.has('virtualized')) {
    return `${base}<main><div id="center-column" style="display:flex;flex-direction:column"><div id="home-stories" style="height:80px"><div><a href="/stories/alice/1/">Alice</a> <a href="/stories/bob/2/">Bob</a></div></div><div id="caught-up" style="height:100px">You're all caught up</div><div id="feed-window" style="display:flex;flex-direction:column;padding-top:0px;padding-bottom:6000px"></div><div><div id="home-loader" role="progressbar" aria-label="Loading" style="height:2px;width:2px"></div></div></div></main>`;
  }
  // Logged-in 2-column horizontal flex-row Home layout matching live Instagram (<main> full-width from x=0, z-index:1 nav, .xw7yly9 center column).
  const centerCls = url.searchParams.has('renamedClass') ? 'xrenamed123' : 'xw7yly9';
  return `<style>body{margin:0;font-family:system-ui}main{width:100%;margin:0}article{display:block}</style>${nav}<main id="ig-feed" style="max-width:none"><div id="home-row" style="display:flex;flex-direction:row;flex-wrap:nowrap;justify-content:center;gap:64px;padding-left:220px;padding-top:16px"><div id="center-column" class="${centerCls}" style="display:flex;flex-direction:column;width:630px;flex:0 0 630px"><div class="stories-tray" style="height:80px">Stories bar</div><div id="feed-window" style="display:flex;flex-direction:column;padding-top:0px;padding-bottom:600px">${
    homeArticlesHtml(0, 15)
  }</div><div id="home-loader" role="progressbar" aria-label="Loading" style="height:2px;width:2px"></div></div><div id="right-sidebar" style="width:319px;flex:0 0 319px">Suggested for you</div></div></main>`;
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'volition-ig-'));
  const context = await launchExtensionContext(profile, path.resolve(__dirname, '../extension'), { viewport: { width: 1280, height: 820 } });
  let checks = 0;
  const pass = x => { checks++; console.log('PASS: ' + x); };
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));

  try {
    await context.route('https://www.instagram.com/**', async r => {
      const url = new URL(r.request().url());
      return r.fulfill({ contentType: 'text/html', body: fixture(url) });
    });

    const page = await context.newPage();

    // 1. Login flow untouched.
    await page.goto('https://www.instagram.com/accounts/login/');
    await page.fill('#ig-user', 'alice');
    await page.fill('#ig-pass', 'secret-password');
    await page.click('#ig-submit');
    assert.equal(await page.evaluate(() => window.loggedIn), true);
    assert.equal(await page.locator('[data-finite-ui]').count(), 0);
    pass('Instagram login page is 100% untouched and functional');

    // 2. Home starts with a collapsed Stories and post column, then reveals posts in batches.
    await page.goto('https://www.instagram.com/');
    await page.waitForSelector('[data-finite-gate="instagram:feed"]');
    const nativeApis = await page.evaluate(() => ({
      scrollGateMain: Boolean(window.__volitionScrollGateInstalled),
      fetchNative: Function.prototype.toString.call(window.fetch).includes('[native code]'),
      xhrNative: Function.prototype.toString.call(XMLHttpRequest.prototype.send).includes('[native code]'),
      ioNative: Function.prototype.toString.call(window.IntersectionObserver).includes('[native code]'),
    }));
    assert.equal(nativeApis.scrollGateMain, false);
    assert.equal(nativeApis.fetchNative, true);
    assert.equal(nativeApis.xhrNative, true);
    assert.equal(nativeApis.ioNative, true);

    const homeGate = page.locator('[data-finite-gate="instagram:feed"]');
    const showPosts = homeGate.getByRole('button', { name: /^Show posts/ });
    const viewMore = homeGate.getByRole('button', { name: /^View more/ });
    const visibleHomePosts = page.locator('article[data-test-home]:visible');
    const visiblePostIds = () => visibleHomePosts.evaluateAll(cards => cards.map(card => Number(card.dataset.testHome)));
    const expectedPosts = count => Array.from({ length: count }, (_, i) => i);
    async function roundTripStory(originLink, storyPath) {
      const origin = page.url();
      await page.locator(originLink).evaluate((container, pathname) => {
        const main = container.closest('main');
        const link = document.createElement('a');
        link.id = 'fixture-story-link';
        link.href = pathname;
        link.textContent = 'Open story';
        link.onclick = event => {
          event.preventDefault();
          history.pushState({}, '', pathname);
          main.hidden = true;
          const story = document.createElement('main');
          story.id = 'fixture-story';
          story.innerHTML = '<article><h2>Native story</h2><video style="width:200px;height:280px"></video><button>Close story</button></article>';
          main.after(story);
          story.querySelector('button').onclick = () => {
            window.addEventListener('popstate', () => requestAnimationFrame(() => requestAnimationFrame(() => {
              story.remove();
              main.hidden = false;
            })), { once: true });
            history.back();
          };
        };
        container.append(link);
      }, storyPath);
      await page.locator('#fixture-story-link').click();
      await page.waitForURL(`**${storyPath}`);
      await page.getByRole('heading', { name: 'Native story' }).waitFor();
      assert.equal(await page.locator('#fixture-story video').isVisible(), true);
      assert.equal(await page.locator('[data-finite-gate^="instagram:"]').filter({ visible: true }).count(), 0);
      await page.getByRole('button', { name: 'Close story' }).click();
      await page.waitForURL(origin);
      await page.locator('#fixture-story').waitFor({ state: 'detached' });
    }
    const waitForHomeCount = count => page.waitForFunction(expected => {
      const posts = [...document.querySelectorAll('article[data-test-home]')];
      return posts.filter(post => post.getClientRects().length && getComputedStyle(post).visibility === 'visible').length === expected;
    }, count);
    await showPosts.waitFor();
    assert.equal(await visibleHomePosts.count(), 0, 'Home feed must start blank until Show posts is clicked');
    assert.equal(await page.locator('.stories-tray').isVisible(), false, 'Stories tray must be hidden on initial Home blank screen');
    const lockedLoader = await page.locator('#home-loader').evaluate(loader => new Promise(resolve => {
      const observer = new IntersectionObserver(([entry]) => {
        observer.disconnect();
        resolve({
          visibility: getComputedStyle(loader).visibility,
          height: loader.getBoundingClientRect().height,
          intersecting: entry.isIntersecting,
        });
      });
      observer.observe(loader);
    }));
    assert.deepEqual(lockedLoader, { visibility: 'hidden', height: 2, intersecting: true },
      'The initial loader must be invisible without losing its native intersection');
    assert.equal(await page.locator('nav').isVisible(), true);
    assert.equal(await page.locator('#right-sidebar').isVisible(), true);
    const isolationCheck = await page.evaluate(() => {
      const gate = document.querySelector('[data-finite-gate="instagram:feed"]');
      const centerCol = document.getElementById('center-column');
      const navLink = document.getElementById('nav-reels');
      const nr = navLink.getBoundingClientRect();
      const hitEl = document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2);
      return {
        gateInsideCenterCol: Boolean(gate && centerCol?.contains(gate)),
        navClickableAtZIndex1: hitEl === navLink || Boolean(navLink.contains(hitEl)),
        pageFitsViewport: document.scrollingElement.scrollHeight <= innerHeight + 1,
      };
    });
    assert.equal(isolationCheck.gateInsideCenterCol, true, 'Show posts belongs inside the Stories and feed column');
    assert.equal(isolationCheck.navClickableAtZIndex1, true, 'The nav remains clickable');
    assert.equal(isolationCheck.pageFitsViewport, true, 'Unrevealed posts take up no scrolling space');

    await showPosts.click();
    await waitForHomeCount(12);
    assert.equal(await page.locator('.stories-tray').isVisible(), true, 'Stories tray becomes visible once Show posts is clicked');
    assert.deepEqual(await visiblePostIds(), expectedPosts(12));
    const homeScrollPhysics = await page.evaluate(() => {
      const lastPost = document.querySelector('article[data-test-home="11"]').getBoundingClientRect();
      const gate = document.querySelector('[data-finite-gate="instagram:feed"]').getBoundingClientRect();
      return {
        hiddenPostHeight: document.querySelector('article[data-test-home="12"]').getBoundingClientRect().height,
        gapUnderLastPost: gate.top - lastPost.bottom,
        widthMatched: Math.abs(gate.width - lastPost.width) <= 2,
        scrollHeight: document.scrollingElement.scrollHeight,
        gapAfterGate: document.scrollingElement.scrollHeight - (scrollY + gate.bottom),
        documentCapped: document.documentElement.hasAttribute('data-volition-ig-capped'),
      };
    });
    assert.equal(homeScrollPhysics.hiddenPostHeight, 0, 'Unrevealed posts contribute no layout height');
    assert.ok(homeScrollPhysics.gapUnderLastPost >= 0 && homeScrollPhysics.gapUnderLastPost <= 32,
      `View more must sit beneath the last visible post, got ${homeScrollPhysics.gapUnderLastPost}px`);
    assert.ok(homeScrollPhysics.gapAfterGate >= -1 && homeScrollPhysics.gapAfterGate <= 64,
      `The scrollbar must end near View more, got ${homeScrollPhysics.gapAfterGate}px of trailing space`);
    assert.equal(homeScrollPhysics.widthMatched, true);
    assert.equal(homeScrollPhysics.documentCapped, false);
    const cappedLoader = await page.locator('#home-loader').evaluate(loader => ({
      visibility: getComputedStyle(loader).visibility,
      height: loader.getBoundingClientRect().height,
    }));
    assert.deepEqual(cappedLoader, { visibility: 'hidden', height: 2 },
      'View more replaces the visible loader while retaining its intersection box');
    assert.equal(await page.locator('article[data-test-home="0"] .post-header').isVisible(), true);
    assert.equal(await page.locator('article[data-test-home="0"] .caption').isVisible(), true);
    assert.equal(await homeGate.evaluate(el => el.shadowRoot.querySelector('[data-role="count-num"]').textContent.trim()), '12');

    await page.locator('#home-loader').evaluate((loader, markup) => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        const feed = document.getElementById('feed-window');
        feed.style.paddingBottom = '9000px';
        feed.insertAdjacentHTML('beforeend', markup);
      });
      observer.observe(loader);
    }, homeArticlesHtml(15, 19));
    await viewMore.scrollIntoViewIfNeeded();
    await page.mouse.move(640, 600);
    await page.mouse.wheel(0, 1800);
    await page.waitForFunction(() => Math.abs(scrollY - (document.scrollingElement.scrollHeight - innerHeight)) <= 1);
    await page.locator('article[data-test-home="18"]').waitFor({ state: 'attached' });
    await waitForHomeCount(12);
    assert.deepEqual(await visiblePostIds(), expectedPosts(12), 'Scrolling and native appends keep the same admitted posts');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), homeScrollPhysics.scrollHeight,
      'Unrevealed rows and virtualizer padding must leave the current scrollbar length unchanged');
    await viewMore.click();
    await waitForHomeCount(19);
    assert.equal(await homeGate.count(), 0, 'View more stays hidden while the second batch is incomplete');
    assert.equal(await page.locator('#home-loader').isVisible(), true, 'Instagram shows its loader while a batch fills');
    await page.locator('#feed-window').evaluate((feed, markup) => {
      feed.insertAdjacentHTML('beforeend', markup);
    }, homeArticlesHtml(19, 30));
    await waitForHomeCount(24);
    await viewMore.waitFor();
    assert.deepEqual(await visiblePostIds(), expectedPosts(24), 'The second batch stops at 24 even if more posts arrive');
    pass('Instagram Home reveals 12 posts at a time with a short, stable scroll boundary and the native loader available');

    await page.evaluate(() => {
      history.pushState({}, '', '/p/H0/');
      const dialog = document.createElement('div');
      dialog.id = 'home-post-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.textContent = 'Native post dialog';
      document.querySelector('main').append(dialog);
    });
    await page.waitForSelector('#home-post-dialog');
    assert.equal(await visibleHomePosts.count(), 24);
    await page.evaluate(() => {
      document.getElementById('home-post-dialog').remove();
      history.back();
    });
    await page.waitForURL('https://www.instagram.com/');
    assert.equal(await visibleHomePosts.count(), 24, 'Closing an overlay preserves the current Home batch');

    const savedPostsPath = '/alice/saved/all-posts/';
    const savedPostsHtml = fixture(new URL(savedPostsPath, 'https://www.instagram.com'));
    await page.evaluate(({ pathname, markup }) => {
      window.homeNavigationMarker = 'same-document';
      window.cachedHomeMain = document.getElementById('ig-feed');
      history.pushState({}, '', pathname);
      setTimeout(() => {
        const profileMain = new DOMParser().parseFromString(markup, 'text/html').querySelector('main');
        document.querySelector('main').replaceWith(profileMain);
      }, 100);
    }, { pathname: savedPostsPath, markup: savedPostsHtml });
    await page.waitForSelector('#profile-shell');
    await page.waitForSelector('[data-finite-gate="instagram:grid"]');
    await page.evaluate(() => {
      window.addEventListener('popstate', () => {
        setTimeout(() => {
          const homeMain = window.cachedHomeMain;
          homeMain.querySelector('#feed-window').style.paddingBottom = '9000px';
          document.querySelector('main').replaceWith(homeMain);
        }, 200);
      }, { once: true });
      history.back();
    });
    await page.waitForSelector('#ig-feed');
    await showPosts.waitFor();
    assert.equal(await page.evaluate(() => window.homeNavigationMarker), 'same-document', 'SPA return must preserve the document');
    assert.equal(await page.locator('.stories-tray').isVisible(), false);
    assert.equal(await visibleHomePosts.count(), 0);
    await showPosts.click();
    await waitForHomeCount(12);
    assert.deepEqual(await visiblePostIds(), expectedPosts(12));
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), homeScrollPhysics.scrollHeight,
      'Cached Home content must fit the first batch on return');
    pass('Instagram Home reopens blank after native SPA navigation and admits cached posts without a reload');

    // Also verify structural fallback when Instagram changes .xw7yly9 class name!
    await page.goto('https://www.instagram.com/?renamedClass=1');
    await page.waitForSelector('[data-finite-gate="instagram:feed"]');
    assert.equal(await page.locator('.stories-tray').isVisible(), false);
    assert.equal(await page.locator('#right-sidebar').isVisible(), true);
    assert.equal(await page.evaluate(() => document.getElementById('center-column')?.contains(document.querySelector('[data-finite-gate="instagram:feed"]'))), true);
    pass('Instagram Home scopes Show posts strictly to Stories+Feed column (even if .xw7yly9 changes), keeping z-index:1 side nav clickable');

    await page.goto('https://www.instagram.com/?virtualized=1');
    await showPosts.waitFor();
    assert.equal(await page.locator('#home-stories').isVisible(), false, 'Unlabelled Stories stay hidden while native posts are still loading');
    assert.equal(await page.locator('#caught-up').isVisible(), false, 'The native feed summary also stays behind Show posts');
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), 820, 'Native list padding must not add scrolling space on locked Home');
    await page.locator('#feed-window').evaluate((feed, markup) => {
      feed.insertAdjacentHTML('beforeend', markup);
    }, homeArticlesHtml(0, 11));
    await page.locator('article[data-test-home="10"]').waitFor({ state: 'attached' });
    await waitForHomeCount(0);
    await showPosts.click();
    await waitForHomeCount(11);
    assert.equal(await page.locator('#home-stories').isVisible(), true);
    assert.equal(await page.locator('#home-loader').isVisible(), true);
    assert.equal(await homeGate.count(), 0, 'View more stays hidden until the first 12 posts are admitted');

    const waitForWindow = (first, last) => page.waitForFunction(({ first, last }) => {
      const visibleIds = [...document.querySelectorAll('article[data-test-home]')]
        .filter(post => post.getClientRects().length && getComputedStyle(post).visibility === 'visible')
        .map(post => Number(post.dataset.testHome));
      return visibleIds.every(id => id <= last) &&
        Array.from({ length: last - first + 1 }, (_, i) => first + i).every(id => visibleIds.includes(id));
    }, { first, last });
    await page.locator('#home-loader').evaluate((loader, markup) => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        const feed = document.getElementById('feed-window');
        feed.querySelectorAll(':scope > .home-post-row').forEach(row => row.remove());
        feed.style.paddingTop = '1150px';
        feed.style.paddingBottom = '12000px';
        feed.insertAdjacentHTML('beforeend', markup);
      });
      observer.observe(loader);
    }, homeArticlesHtml(5, 19, '?source=recycled'));
    await page.evaluate(() => window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' }));
    await page.locator('article[data-test-home="18"]').waitFor({ state: 'attached' });
    await waitForWindow(5, 11);
    await viewMore.waitFor();
    assert.equal(await page.locator('#home-loader').isVisible(), false);
    const tailGap = await homeGate.evaluate(gate =>
      document.scrollingElement.scrollHeight - scrollY - gate.getBoundingClientRect().bottom);
    assert.ok(tailGap >= -1 && tailGap <= 64, `The scrollbar must end near View more after native recycling, got ${tailGap}px of trailing space`);
    const flashedPosts = await page.locator('#feed-window').evaluate(async (feed, markup) => {
      feed.insertAdjacentHTML('beforeend', markup);
      return new Promise(resolve => requestAnimationFrame(() => {
        const row = feed.lastElementChild;
        const visible = row.getClientRects().length;
        row.remove();
        resolve(visible);
      }));
    }, homeArticlesHtml(30, 31));
    assert.equal(flashedPosts, 0, 'Unadmitted rows must be collapsed before the next frame');
    const previewHeight = await page.locator('#home-loader').evaluate(async loader => {
      const preview = document.createElement('div');
      preview.innerHTML = '<img width="470" height="500" alt="Native media preview">';
      loader.after(preview);
      return new Promise(resolve => requestAnimationFrame(() => {
        const height = preview.getBoundingClientRect().height;
        preview.remove();
        resolve(height);
      }));
    });
    assert.equal(previewHeight, 0, 'Native media previews after the boundary must leave no scroll space');
    assert.equal(await page.locator('#home-loader').evaluate(loader => loader.getBoundingClientRect().height), 2);
    const emptyWindow = await page.locator('#feed-window').evaluate(async feed => {
      const rows = [...feed.querySelectorAll(':scope > .home-post-row')];
      rows.forEach(row => row.remove());
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const result = {
        gateInFeed: Boolean(feed.querySelector('[data-finite-gate="instagram:feed"]')),
        trailingPadding: getComputedStyle(feed).paddingBottom,
      };
      feed.append(...rows);
      return result;
    });
    assert.deepEqual(emptyWindow, { gateInFeed: true, trailingPadding: '0px' },
      'An empty native window must keep the gate and trimmed padding in place');
    await waitForWindow(5, 11);
    await viewMore.click();
    await waitForWindow(5, 18);
    await page.locator('#feed-window').evaluate((feed, markup) => {
      feed.querySelectorAll(':scope > .home-post-row').forEach(row => row.remove());
      feed.style.paddingTop = '2990px';
      feed.style.paddingBottom = '25800px';
      feed.insertAdjacentHTML('beforeend', markup);
    }, homeArticlesHtml(13, 30, '?source=new-window'));
    await waitForWindow(13, 23);
    pass('Instagram Home keeps one 12-post budget across recycled native windows and reveals another batch only on View more');

    await page.goto('https://www.instagram.com/?reusedMain=1');
    await showPosts.waitFor();
    const reusedMain = page.locator('#reused-main');
    const reusedGridGate = page.locator('[data-finite-gate="instagram:grid"]');
    await reusedMain.evaluate(main => {
      const article = main.querySelector('article[data-test-home="1"]');
      window.reusedRouteNodes = {
        main,
        article,
        postLink: article.querySelector('a[href^="/p/"]'),
        like: article.querySelector('svg[aria-label="Like"]'),
      };
      history.pushState({}, '', '/recycleuser/');
      main.querySelector('article[data-test-home="0"]').parentElement.remove();
    });
    await homeGate.waitFor({ state: 'detached' });
    await reusedMain.evaluate(main => {
      for (const [index, link] of [...main.querySelectorAll('a[href^="/p/"]')].entries()) {
        link.setAttribute('href', `/p/PROFILE${index}/`);
      }
    });
    await reusedGridGate.waitFor();
    await page.evaluate(() => history.back());
    await page.waitForURL('https://www.instagram.com/?reusedMain=1');
    await reusedGridGate.waitFor({ state: 'hidden' });
    await reusedMain.evaluate(main => {
      for (const [index, link] of [...main.querySelectorAll('a[href^="/p/"]')].entries()) {
        link.setAttribute('href', `/p/RETURNED${index}/`);
      }
    });
    await showPosts.waitFor();
    assert.equal(await visibleHomePosts.count(), 0, 'Recycled Home posts stay hidden until the first batch is opened');
    await showPosts.click();
    await waitForHomeCount(12);
    assert.equal(await reusedMain.evaluate(main => {
      const article = main.querySelector('article');
      const { main: previousMain, article: previousArticle, postLink, like } = window.reusedRouteNodes;
      return main === previousMain && article === previousArticle &&
        article.querySelector('a[href="/p/RETURNED0/"]') === postLink &&
        article.querySelector('svg[aria-label="Like"]') === like;
    }), true, 'The native main, article, link and Like control survive both route changes');
    assert.deepEqual(await visiblePostIds(), expectedPosts(13).slice(1));
    pass('Instagram Home resets its gate when native navigation recycles post elements and only changes their links');

    await reusedMain.evaluate(main => {
      history.pushState({}, '', '/p/RETURNED0/');
      const dialog = document.createElement('div');
      dialog.id = 'cached-main-overlay';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.innerHTML = `
        <article><h2>Native post overlay</h2><button id="home-photo-next" aria-label="Next">Next photo</button></article>
        <div id="home-next-wrapper"><button id="home-post-next" aria-label="Next post">Next post</button></div>`;
      dialog.querySelector('#home-post-next').onclick = () => {
        const next = location.pathname === '/p/RETURNED0/' ? 11 : 12;
        history.replaceState({}, '', `/p/RETURNED${next}/`);
      };
      dialog.querySelector('#home-photo-next').onclick = () => { dialog.dataset.photoAdvanced = 'true'; };
      main.after(dialog);
    });
    await page.locator('#cached-main-overlay').waitFor();
    await viewMore.waitFor();
    assert.equal(await visibleHomePosts.count(), 12, 'A real post overlay preserves the Home batch');
    const nextHomePost = page.locator('#home-post-next');
    await nextHomePost.click();
    await page.waitForURL('**/p/RETURNED11/');
    await nextHomePost.waitFor({ state: 'hidden', timeout: 2000 });
    await nextHomePost.evaluate(button => button.click());
    assert.match(page.url(), /\/p\/RETURNED11\/$/);
    await page.locator('#home-photo-next').click();
    assert.equal(await page.locator('#cached-main-overlay').getAttribute('data-photo-advanced'), 'true');
    pass('Instagram Home stops post viewer navigation at the revealed batch and keeps the photo carousel usable');
    await page.evaluate(() => {
      const popup = document.getElementById('cached-main-overlay');
      popup.style.opacity = '0';
      popup.style.pointerEvents = 'none';
      const previousMain = document.getElementById('reused-main');
      const remountedMain = previousMain.cloneNode(true);
      remountedMain.querySelectorAll('[data-finite-ui]').forEach(node => node.remove());
      remountedMain.querySelectorAll('[data-volition-ig-home-collapsed], [data-volition-ig-home-list]').forEach(node => {
        node.removeAttribute('data-volition-ig-home-collapsed');
        node.removeAttribute('data-volition-ig-home-list');
      });
      previousMain.replaceWith(remountedMain);
      history.back();
    });
    await page.waitForURL('https://www.instagram.com/?reusedMain=1');
    await viewMore.waitFor({ timeout: 2000 });
    assert.equal(await visibleHomePosts.count(), 12);
    assert.equal(await page.locator('#cached-main-overlay').count(), 1);
    pass('Instagram restores the revealed Home batch while a closed native popup remains mounted and transparent');
    await reusedMain.evaluate(main => {
      history.pushState({}, '', '/p/STANDALONE/');
      main.hidden = true;
      main.setAttribute('aria-hidden', 'true');
      const post = document.createElement('main');
      post.id = 'standalone-post';
      post.innerHTML = '<article><a href="/p/STANDALONE/">Standalone post</a><button type="button">Show comments</button></article>';
      post.querySelector('button').onclick = () => { post.dataset.commentsOpen = 'true'; };
      main.after(post);
    });
    await page.waitForURL('**/p/STANDALONE/');
    await homeGate.waitFor({ state: 'detached' });
    assert.equal(await reusedMain.count(), 1, 'The inactive Home main is still mounted');
    const standalonePost = page.locator('#standalone-post');
    await standalonePost.getByRole('button', { name: 'Show comments' }).click();
    assert.equal(await standalonePost.getAttribute('data-comments-open'), 'true');
    assert.equal(await standalonePost.locator('[data-finite-gate]').count(), 0);
    pass('Instagram distinguishes a real post overlay from a standalone post beside a hidden cached Home');

    await page.goto('https://www.instagram.com/alice/');
    const profileShow = reusedGridGate.getByRole('button', { name: /^Show posts/ });
    await profileShow.waitFor();
    const profileShell = page.locator('#profile-shell');
    const profileTabBar = profileShell.getByRole('tablist', { includeHidden: true });
    await profileTabBar.waitFor({ state: 'hidden' });
    assert.equal(await profileTabBar.evaluate(bar => bar.previousElementSibling?.dataset.finiteUi), 'ig-grid-slot');
    assert.equal(await profileShell.getByRole('heading', { name: '@alice' }).isVisible(), true);
    await profileShell.evaluate(async shell => {
      window.profileBeforeExplore = shell;
      history.pushState({}, '', '/explore/');
      // The URL and a native shell update arrive before Explore replaces the profile tiles.
      const pendingExplore = document.createElement('div');
      pendingExplore.hidden = true;
      shell.append(pendingExplore);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      history.back();
    });
    await page.waitForURL('**/alice/');
    await profileShow.waitFor({ timeout: 1000 });
    assert.equal(await profileShell.evaluate(shell => shell === window.profileBeforeExplore), true);
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 0);
    pass('Instagram restores Profile Show posts promptly when Back beats the Explore content swap');

    await page.goto('https://www.instagram.com/alice/reels/?nativePopup=1');
    await profileShow.waitFor();
    const firstProfileTile = profileShell.locator('[data-grid-tile="0"]');
    await firstProfileTile.evaluate(link => {
      link.addEventListener('click', async event => {
        event.preventDefault();
        const main = link.closest('main');
        main.hidden = true;
        history.pushState({}, '', '/reel/PRO0/');
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const overlay = document.createElement('div');
        overlay.id = 'profile-reel-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10';
        overlay.innerHTML = `
          <article style="position:absolute;top:66px;left:150px;width:340px;height:520px"><video style="width:100%;height:100%"></video></article>
          <aside style="position:absolute;top:66px;left:500px;width:280px"><textarea aria-label="Comment"></textarea></aside>
          <button type="button" aria-label="Next post" style="position:absolute;right:30px;top:310px">Next post</button>`;
        const close = document.createElement('button');
        close.id = 'profile-reel-close';
        close.textContent = 'Close';
        close.setAttribute('aria-label', 'Close');
        close.style.cssText = 'position:fixed;right:30px;top:26px;z-index:11';
        const advance = () => {
          const index = location.pathname.endsWith('/PRO11/') ? 12 : 11;
          history.replaceState({}, '', `/reels/PRO${index}/`);
        };
        const keyNext = event => {
          if (event.key === 'ArrowRight' && !event.defaultPrevented) advance();
        };
        overlay.querySelector('[aria-label="Next post"]').onclick = advance;
        overlay.addEventListener('wheel', event => {
          if (event.defaultPrevented) return;
          if (event.deltaX > 0) advance();
          if (event.deltaX < 0) history.replaceState({}, '', '/reels/PRO10/');
        });
        window.addEventListener('keydown', keyNext);
        close.onclick = () => {
          window.removeEventListener('keydown', keyNext);
          overlay.remove();
          close.remove();
          requestAnimationFrame(() => requestAnimationFrame(() => {
            main.hidden = false;
            history.back();
          }));
        };
        main.after(overlay, close);
      }, { once: true });
    });
    await profileShow.click();
    const profileMore = reusedGridGate.getByRole('button', { name: /^View more/ });
    await profileMore.waitFor();
    await profileTabBar.waitFor();
    await firstProfileTile.click();
    await page.waitForURL('**/reel/PRO0/');
    const profileReel = page.locator('#profile-reel-overlay');
    await profileReel.locator('video').waitFor();
    assert.equal((await profileReel.locator('video').boundingBox()).x, 150);
    assert.equal(await profileReel.getByRole('textbox', { name: 'Comment' }).isVisible(), true);
    assert.equal(await page.locator('[data-finite-ui="reels-pause-stage"]:visible').count(), 0);
    await profileReel.getByRole('button', { name: 'Next post' }).click();
    await page.waitForURL('**/reels/PRO11/');
    const profileReelNext = profileReel.getByRole('button', { name: 'Next post', includeHidden: true });
    await profileReelNext.waitFor({ state: 'hidden' });
    await page.keyboard.press('ArrowRight');
    await profileReel.locator('article').hover();
    await page.mouse.wheel(600, 0);
    assert.equal(new URL(page.url()).pathname, '/reels/PRO11/', 'The profile Reel viewer must not advance past the revealed grid');
    await page.mouse.wheel(-600, 0);
    await page.waitForURL('**/reels/PRO10/');
    await page.mouse.wheel(600, 0);
    await page.waitForURL('**/reels/PRO11/');
    await profileReelNext.waitFor({ state: 'hidden' });

    await profileShell.locator('#virtual-grid-panel').evaluate(panel => {
      // Instagram can remount the source grid while its roleless Reel viewer stays open.
      const replacement = panel.cloneNode(true);
      replacement.querySelectorAll('[data-finite-ui]').forEach(el => el.remove());
      for (const el of replacement.querySelectorAll('[data-volition-ig-masked]')) el.removeAttribute('data-volition-ig-masked');
      panel.replaceWith(replacement);
      replacement.closest('main').hidden = false;
    });
    await profileReel.locator('video').waitFor();
    assert.equal(await profileShell.locator('[data-grid-tile="12"]').isVisible(), false);
    assert.ok(await profileShell.locator('[data-grid-tile]:visible').count() <= 12, 'Hidden Reels must stay hidden behind the viewer');
    assert.equal(await page.locator('[data-finite-ui="reels-pause-stage"]:visible').count(), 0);
    await page.locator('#profile-reel-close').click();
    await page.waitForURL(url => url.pathname === '/alice/reels/');
    await profileMore.waitFor();
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 12);
    pass('Instagram limits native Profile Reel navigation to the admitted grid and keeps overflow hidden behind the viewer');

    const lastProfileReel = profileShell.locator('[data-grid-tile="11"]');
    await lastProfileReel.evaluate(link => {
      link.onclick = event => {
        event.preventDefault();
        const oldMain = link.closest('main');
        oldMain.setAttribute('aria-hidden', 'true');
        history.pushState({}, '', '/reel/PROFILE_NATIVE_VARIANT_1/');
        const remountedMain = oldMain.cloneNode(true);
        for (const el of remountedMain.querySelectorAll('[data-volition-ig-masked]')) el.removeAttribute('data-volition-ig-masked');
        remountedMain.querySelectorAll('[data-finite-ui]').forEach(el => el.remove());
        oldMain.replaceWith(remountedMain);
        requestAnimationFrame(() => {
          const overflow = remountedMain.querySelector('[data-grid-tile="12"]');
          remountedMain.dataset.visibleBeforeViewer = String(overflow.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }));
        });
      };
    });
    await lastProfileReel.click();
    await page.waitForURL('**/reel/PROFILE_NATIVE_VARIANT_1/');
    const remountedProfile = page.locator('main[data-visible-before-viewer]');
    await remountedProfile.waitFor({ state: 'attached' });
    assert.equal(await remountedProfile.getAttribute('data-visible-before-viewer'), 'false',
      'A URL-first profile remount must not paint the extra Reel before the viewer arrives');
    await remountedProfile.evaluate(main => {
      const overlay = document.createElement('div');
      overlay.id = 'loading-profile-viewer';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:10';
      overlay.innerHTML = '<button aria-label="Close" style="position:absolute;right:24px;top:24px">Close</button>' +
        '<div role="dialog" aria-label="Reel viewer"><button aria-label="Go back">Go back</button><button aria-label="Next">Next</button>' +
        '<article style="position:absolute;top:66px;left:150px;width:340px;height:520px"><p>Loading reel</p></article></div>';
      const advance = () => history.replaceState({}, '', '/reel/PRO12/');
      const keyNext = event => {
        if (event.key === 'ArrowRight' && !event.defaultPrevented) advance();
      };
      window.addEventListener('keydown', keyNext);
      overlay.querySelector('[aria-label="Next"]').onclick = advance;
      overlay.querySelector('[aria-label="Close"]').onclick = () => {
        window.removeEventListener('keydown', keyNext);
        overlay.remove();
        main.removeAttribute('aria-hidden');
        history.back();
      };
      main.after(overlay);
    });
    const loadingProfileViewer = page.locator('#loading-profile-viewer');
    await loadingProfileViewer.getByText('Loading reel').waitFor();
    await loadingProfileViewer.getByRole('button', { name: 'Next', includeHidden: true }).waitFor({ state: 'hidden' });
    await page.keyboard.press('ArrowRight');
    assert.equal(new URL(page.url()).pathname, '/reel/PROFILE_NATIVE_VARIANT_1/');
    assert.equal(await profileShell.locator('[data-grid-tile="12"]').isVisible(), false);
    await loadingProfileViewer.locator('article').evaluate(article => {
      article.innerHTML = '<video style="width:100%;height:100%"></video>';
    });
    await loadingProfileViewer.locator('video').waitFor();
    assert.equal(await loadingProfileViewer.getByRole('button', { name: 'Next' }).isVisible(), false);
    await loadingProfileViewer.getByRole('button', { name: 'Close' }).click();
    await page.waitForURL(url => url.pathname === '/alice/reels/');
    await profileMore.waitFor();
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 12);
    pass('Instagram retains the profile Reel boundary while a URL-first aliased viewer loads over a remounted grid');

    await roundTripStory('#profile-shell header', '/stories/highlights/1234/');
    await profileMore.waitFor();
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 12);
    pass('Instagram returns to the revealed Profile batch after a highlight closes');

    await profileShell.evaluate(shell => {
      const posts = shell.querySelector('#virtual-grid-panel');
      const createPanel = (tab, maximum) => {
        const panel = posts.cloneNode(true);
        panel.id = `profile-${tab}-panel`;
        panel.hidden = true;
        panel.style.display = 'none';
        panel.querySelectorAll('[data-finite-ui]').forEach(gate => gate.remove());
        for (const tile of panel.querySelectorAll('[data-grid-tile]')) {
          const index = Number(tile.dataset.gridTile);
          if (index >= maximum) tile.parentElement.remove();
          else tile.href = tab === 'reels' && index === 0 ? '/reel/PROFILE_RETURN/' : `/p/${tab.toUpperCase()}${index}/`;
        }
        return panel;
      };
      const reels = createPanel('reels', 15);
      const tagged = createPanel('tagged', 9);
      posts.after(reels, tagged);
      const panels = { Posts: posts, Reels: reels, Reposts: reels, Tagged: tagged };
      const tabs = shell.querySelector('[role="tablist"]');
      tabs.replaceChildren(...Object.keys(panels).map(label => {
        const tab = document.createElement('a');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(label === 'Posts'));
        tab.textContent = label;
        tab.href = label === 'Posts' ? '/alice/' : `/alice/${label.toLowerCase()}/`;
        tab.onclick = event => {
          event.preventDefault();
          history.pushState({}, '', tab.pathname);
          requestAnimationFrame(() => {
            for (const panel of new Set(Object.values(panels))) {
              panel.hidden = panel !== panels[label];
              panel.style.display = panel.hidden ? 'none' : 'flex';
            }
            for (const link of tabs.children) link.setAttribute('aria-selected', String(link === tab));
          });
        };
        return tab;
      }));
    });
    await profileShell.getByRole('tab', { name: 'Posts', exact: true }).click();
    await page.waitForURL('**/alice/');
    for (const [tab, pathname, count] of [
      ['Reels', '/alice/reels/', 12], ['Reposts', '/alice/reposts/', 12],
      ['Tagged', '/alice/tagged/', 9], ['Posts', '/alice/', 12],
    ]) {
      await profileShell.getByRole('tab', { name: tab, exact: true }).click();
      await page.waitForURL(`**${pathname}`);
      await page.waitForFunction(({ tab, count }) => {
        const selected = document.querySelector('[role="tab"][aria-selected="true"]');
        const visible = [...document.querySelectorAll('[data-grid-tile]')].filter(tile =>
          tile.getClientRects().length && getComputedStyle(tile).visibility === 'visible');
        return selected?.textContent === tab && visible.length === count;
      }, { tab, count }, { timeout: 3000 });
      assert.equal(await profileShow.isVisible(), false, `${tab} should share the one profile unlock`);
    }

    await profileShell.getByRole('tab', { name: 'Reels', exact: true }).click();
    await page.waitForURL('**/alice/reels/');
    const profileReelLink = profileShell.locator('#profile-reels-panel [data-grid-tile="0"]');
    await profileReelLink.waitFor();
    await profileReelLink.evaluate(() => {
      window.fixtureProfileBeforeReel = true;
    });
    await profileReelLink.click();
    await page.waitForURL('**/reel/PROFILE_RETURN/');
    await page.getByRole('heading', { name: 'Native Reel' }).waitFor();
    assert.equal(await page.evaluate(() => Boolean(window.fixtureProfileBeforeReel)), false);
    assert.equal(await page.locator('[data-finite-ui="reels-pause-stage"]:visible').count(), 0);
    await page.getByRole('link', { name: 'Close Reel' }).click();
    await page.waitForURL('**/alice/reels/');
    await profileMore.waitFor({ timeout: 3000 });
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 12);
    assert.equal(await profileTabBar.isVisible(), true);
    pass('Instagram restores the profile and selected Reels grid after a full-document Reel round trip');

    await profileShell.evaluate(shell => {
      history.pushState({}, '', '/bob/');
      shell.querySelector('h2').textContent = '@bob';
      for (const tile of shell.querySelectorAll('#virtual-grid-panel [data-grid-tile]')) tile.href = `/p/BOB${tile.dataset.gridTile}/`;
    });
    await profileShow.waitFor({ timeout: 3000 });
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 0);
    pass('Instagram shares one initial unlock across a profile’s Posts, Reels, Reposts and Tagged, and keeps profiles independent');

    await page.goto('https://www.instagram.com/studio/tagged/');
    await profileShow.waitFor();
    const studioTabs = page.locator('#studio-tabs');
    assert.equal(await studioTabs.isVisible(), false);
    assert.equal(await studioTabs.evaluate(bar => bar.previousElementSibling?.dataset.finiteUi), 'ig-grid-slot');
    assert.equal(await page.getByText('No tagged posts yet').isVisible(), false);
    await profileShow.click();
    await studioTabs.waitFor();
    assert.equal(await page.getByText('No tagged posts yet').isVisible(), true);
    pass('Instagram offers the same profile-wide gate when opening an empty Tagged tab directly');

    await page.goto('https://www.instagram.com/explore/');
    await reusedGridGate.waitFor();
    const reelLayout = fixture(new URL('https://www.instagram.com/reels/R0/'));
    const reelGateMountedEarly = await page.evaluate(async markup => {
      const oldMain = document.querySelector('main');
      history.pushState({}, '', '/reels/R0/');
      oldMain.append(document.createElement('span'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const mounted = Boolean(document.querySelector('[data-finite-ui="reels-pause-stage"]:not([hidden])'));
      oldMain.replaceWith(new DOMParser().parseFromString(markup, 'text/html').querySelector('main'));
      return mounted;
    }, reelLayout);
    assert.equal(reelGateMountedEarly, false, 'The Reel card must not be positioned over Explore during navigation');
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    assert.equal(await reusedGridGate.count(), 0);
    pass('Instagram waits for the Reel layout when switching directly from Explore');

    await page.goto('https://www.instagram.com/alice/');
    await profileShow.waitFor();
    assert.equal(await profileShell.locator('[data-grid-tile]:visible').count(), 0);
    const exposedProfileTiles = await page.evaluate(async markup => {
      const outgoingProfile = document.querySelector('main');
      history.pushState({}, '', '/');
      outgoingProfile.append(document.createComment('Native shell updated before Home arrived'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const visible = [...outgoingProfile.querySelectorAll('[data-grid-tile]')].filter(tile =>
        tile.getClientRects().length && getComputedStyle(tile).visibility === 'visible'
      ).length;
      const nextHome = new DOMParser().parseFromString(markup, 'text/html').querySelector('main');
      outgoingProfile.replaceWith(nextHome);
      return visible;
    }, fixture(new URL('https://www.instagram.com/')));
    assert.equal(exposedProfileTiles, 0, 'Gated Profile tiles must stay hidden while Home loads');
    await showPosts.waitFor();
    assert.equal(await visibleHomePosts.count(), 0);
    assert.equal(await page.locator('#nav-profile').isVisible(), true);
    pass('Instagram keeps the outgoing Profile grid hidden until the Home gate takes over');

    const homeReel = page.locator('article[data-test-home="0"] a[href^="/reels/"]');
    const homeReelStage = page.locator('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    await page.locator('article[data-test-home="0"]').evaluate(article => {
      const media = article.querySelector('.post-media');
      media.innerHTML = '<video id="home-inline-video" style="position:fixed;left:250px;top:400px;width:270px;height:340px"></video>';
      const link = article.querySelector('a[href^="/p/"]');
      link.href = '/reels/HOME_REEL/';
      link.textContent = 'Open Reel';
      link.addEventListener('click', event => {
        event.preventDefault();
        history.pushState({}, '', link.pathname);
        const dialog = document.createElement('div');
        const rolelessPortal = link.dataset.viewerKind === 'portal';
        dialog.id = 'home-reel-dialog';
        if (!rolelessPortal) {
          dialog.setAttribute('role', 'dialog');
          dialog.setAttribute('aria-modal', 'true');
        }
        dialog.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.45)';
        const player = '<video id="home-reel-dialog-video" style="display:block;width:100%;height:100%"></video>';
        dialog.innerHTML = `
          <button type="button" aria-label="Close" style="position:absolute;left:970px;top:44px">Close</button>
          <div style="position:absolute;left:565px;top:85px;width:350px;height:560px">${player}</div>
          <p id="home-reel-dialog-caption" style="position:absolute;left:565px;top:665px">Reel caption</p>
          <aside id="home-reel-dialog-actions" style="position:absolute;left:930px;top:420px"><button aria-label="Like">Like</button></aside>
        `;
        if (rolelessPortal) {
          dialog.style.overflow = 'hidden';
          article.closest('main').hidden = true;
          const video = dialog.querySelector('video');
          video.setAttribute('aria-hidden', 'true');
          video.parentElement.setAttribute('role', 'group');
          video.parentElement.setAttribute('aria-label', 'Video player');
          dialog.insertAdjacentHTML('beforeend', `
            <div role="group" aria-label="Video player" style="position:absolute;left:565px;top:125vh;width:350px;height:560px">
              <video aria-hidden="true" style="display:block;width:100%;height:100%"></video>
            </div>
            <button type="button" aria-label="Navigate to next Reel" style="position:absolute;left:1000px;top:450px">Down</button>
            <a href="/reels/audio/1234/" style="position:absolute;left:930px;top:555px">Original audio</a>
          `);
          let nextIndex = 0;
          dialog.querySelector('[aria-label="Navigate to next Reel"]').addEventListener('click', () => {
            nextIndex += 1;
            dialog.querySelector('#home-reel-dialog-caption').textContent = `Reel caption ${nextIndex + 1}`;
            history.replaceState({}, '', `/reels/HOME_NEXT${nextIndex}/`);
          });
          dialog.querySelector('a').onclick = event => {
            event.preventDefault();
            history.pushState({}, '', '/reels/audio/1234/');
            const audio = document.createElement('main');
            audio.id = 'fixture-audio';
            audio.innerHTML = '<article><h2>Original audio</h2><video style="width:200px;height:280px"></video><button>Back from audio</button></article>';
            dialog.replaceWith(audio);
            audio.querySelector('button').onclick = () => {
              window.addEventListener('popstate', () => requestAnimationFrame(() => requestAnimationFrame(() => {
                audio.replaceWith(dialog);
              })), { once: true });
              history.back();
            };
          };
        }
        dialog.querySelector('button').addEventListener('click', () => {
          if (dialog.dataset.closeOrder === 'url-first') {
            window.addEventListener('popstate', () => {
              requestAnimationFrame(() => requestAnimationFrame(() => dialog.remove()));
            }, { once: true });
            history.back();
            return;
          }
          dialog.remove();
          if (rolelessPortal) {
            requestAnimationFrame(() => requestAnimationFrame(() => {
              article.closest('main').hidden = false;
              history.back();
            }));
          } else {
            history.back();
          }
        }, { once: true });
        document.body.append(dialog);
      });
    });
    await showPosts.click();
    await waitForHomeCount(12);
    await homeReel.click();
    await page.waitForURL('**/reels/HOME_REEL/');
    const homeReelDialog = page.locator('#home-reel-dialog');
    const homeReelVideo = homeReelDialog.locator('#home-reel-dialog-video');
    await homeReelVideo.waitFor();
    assert.equal(await homeReelStage.count(), 0);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').isVisible(), true);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-actions').isVisible(), true);
    await homeReelDialog.evaluate(dialog => { dialog.dataset.closeOrder = 'url-first'; });
    await homeReelDialog.getByRole('button', { name: 'Close' }).click();
    await page.waitForURL('https://www.instagram.com/');
    await homeReelDialog.waitFor({ state: 'detached' });
    await homeReelStage.waitFor({ state: 'hidden' });
    await viewMore.waitFor();
    assert.deepEqual(await visiblePostIds(), expectedPosts(12));

    const extensionWorker = await getExtensionWorker(context);
    const previousReelWait = await extensionWorker.evaluate(async () => {
      const { finiteGate } = await chrome.storage.local.get('finiteGate');
      const { state } = FiniteGatePolicy.getBucket(finiteGate, 'instagram', 'reels');
      const previous = state.buckets['instagram:reels'] ?? null;
      state.buckets['instagram:reels'] = { requests: 3 };
      await chrome.storage.local.set({ finiteGate: state });
      return previous;
    });

    await homeReel.evaluate(link => { link.dataset.viewerKind = 'portal'; });
    await homeReel.click();
    await homeReelVideo.waitFor();
    assert.equal(await homeReelDialog.getAttribute('role'), null);
    assert.equal(await homeReelStage.count(), 0);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').isVisible(), true);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-actions').isVisible(), true);
    const nextOpenedReel = homeReelDialog.getByRole('button', { name: 'Navigate to next Reel' });
    await nextOpenedReel.click();
    await page.waitForURL('**/reels/HOME_NEXT1/');
    await homeReelDialog.getByRole('link', { name: 'Original audio' }).click();
    await page.waitForURL('**/reels/audio/1234/');
    await page.getByRole('heading', { name: 'Original audio' }).waitFor();
    assert.equal(await page.locator('#fixture-audio video').isVisible(), true);
    assert.equal(await homeReelStage.count(), 0);
    await page.getByRole('button', { name: 'Back from audio' }).click();
    await page.waitForURL('**/reels/HOME_NEXT1/');
    await homeReelVideo.waitFor();
    assert.equal(await homeReelStage.count(), 0, 'Going back from audio must resume the same Reel');
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').textContent(), 'Reel caption 2');
    pass('Instagram opens native audio and returns to the same Reel popup');
    for (let index = 2; index < 12; index++) {
      await nextOpenedReel.click();
      await page.waitForURL(`**/reels/HOME_NEXT${index}/`);
      assert.equal(await homeReelStage.count(), 0, `Reel ${index + 1} is inside the first batch`);
    }
    await nextOpenedReel.click();
    const homeReelMore = homeReelStage.getByRole('button', { name: /^View more/ });
    await homeReelMore.waitFor();
    assert.equal(new URL(page.url()).pathname, '/reels/HOME_NEXT11/', 'The immersive Home viewer must pause before native Next runs');
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').textContent(), 'Reel caption 12');
    assert.equal(await homeReelStage.locator('[data-role="count-num"]').textContent(), '12');
    assert.equal(await homeReelVideo.isVisible(), false);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').isVisible(), false);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-actions').isVisible(), false);
    assert.equal(await homeReelDialog.getByRole('button', { name: 'Close' }).isVisible(), true);
    await homeReelMore.click();
    const homeReelWait = homeReelStage.getByRole('button', { name: /^Wait [1-5]s$/ });
    await homeReelWait.waitFor();
    assert.equal(await homeReelWait.isDisabled(), true);
    assert.equal(await homeReelVideo.isVisible(), false, 'The Reel stays hidden during the wait');
    await homeReelStage.waitFor({ state: 'hidden' });
    await homeReelVideo.waitFor();
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').isVisible(), true);
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-actions').isVisible(), true);
    await nextOpenedReel.click();
    await page.waitForURL('**/reels/HOME_NEXT12/');
    assert.equal(await homeReelDialog.locator('#home-reel-dialog-caption').textContent(), 'Reel caption 13');
    await homeReelDialog.getByRole('button', { name: 'Close' }).click();
    await page.waitForURL('https://www.instagram.com/');
    await homeReelStage.waitFor({ state: 'hidden' });
    await viewMore.waitFor();
    assert.deepEqual(await visiblePostIds(), expectedPosts(12), 'Closing a Reel popup must preserve the admitted Home posts');
    await extensionWorker.evaluate(async previous => {
      const { finiteGate } = await chrome.storage.local.get('finiteGate');
      if (previous) finiteGate.buckets['instagram:reels'] = previous;
      else delete finiteGate.buckets['instagram:reels'];
      await chrome.storage.local.set({ finiteGate });
    }, previousReelWait);
    pass('Instagram pauses before native Next reveals Home Reel 13, waits, and restores the Home batch on close');

    await roundTripStory('.stories-tray', '/stories/alice/1234/');
    await viewMore.waitFor();
    assert.deepEqual(await visiblePostIds(), expectedPosts(12));
    pass('Instagram returns to the revealed Home batch after Stories closes');

    await page.locator('#ig-feed').evaluate((main, markup) => {
      history.pushState({}, '', '/reels/HOME_REEL/');
      for (const child of main.children) {
        child.hidden = true;
        child.style.display = 'none';
      }
      const viewer = new DOMParser().parseFromString(markup, 'text/html').querySelector('main');
      viewer.querySelector('#viewer').style.marginLeft = '460px';
      window.fixtureDedicatedViewer = [...viewer.children];
      main.append(...window.fixtureDedicatedViewer);
    }, reelLayout);
    await page.waitForFunction(() => {
      const frame = document.querySelector('#ig-feed #viewer [data-reel-v="0"]')?.getBoundingClientRect();
      const stage = document.querySelector('[data-finite-ui="reels-pause-stage"]:not([hidden])')?.getBoundingClientRect();
      return frame?.width > 0 && stage?.width > 0 && Math.abs(stage.x - frame.x) <= 8 && Math.abs(stage.y - frame.y) <= 8;
    });
    assert.equal(await page.locator('#ig-feed #home-inline-video').count(), 1, 'The cached Home media is still mounted');
    assert.equal(await page.locator('#ig-feed #viewer').isVisible(), true);
    assert.equal(await homeGate.isVisible(), false);
    pass('Instagram distinguishes native Home Reel popups from the dedicated scrolling viewer');

    await page.locator('#ig-feed').evaluate(main => {
      window.fixtureDedicatedViewer.forEach(child => child.remove());
      for (const child of main.children) {
        child.hidden = false;
        child.style.removeProperty('display');
      }
    });
    // The native Home window can return before Instagram changes the dedicated Reel URL.
    await page.waitForTimeout(160);
    await page.evaluate(() => history.pushState({}, '', '/'));
    await showPosts.waitFor({ timeout: 2000 });
    assert.equal(await visibleHomePosts.count(), 0);
    pass('Instagram shows the Home gate when the cached feed remounts before the URL changes');

    // 3. /reels/: renders as a 9:16 portrait Reel Card (not a fullscreen overlay!), unlocks 12 Reels, and stops flow at Reel #13 while allowing upward scroll!
    await page.goto('https://www.instagram.com/reels/R0/');
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    const reelsGate = page.locator('[data-finite-gate="instagram:reels"]');
    assert.equal(await reelsGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show posts');
    const navRect = await page.locator('nav').boundingBox();
    const stageRect = await page.locator('[data-finite-ui="reels-pause-stage"]').boundingBox();
    assert.ok(stageRect.x >= navRect.x + navRect.width - 1, 'Reel card must leave left nav rail uncovered');
    assert.ok(stageRect.width <= 460, `Reel card width (${stageRect.width}px) must match a 9:16 Reel card, NOT a fullscreen overlay`);
    await page.screenshot({ path: path.join(previewDir, 'ig-reel-card.png') });

    assert.equal(await page.locator('[data-reel-caption="0"]').isVisible(), false);
    assert.equal(await page.locator('#reel-actions').isVisible(), false);

    // The first batch can be opened with the keyboard.
    await reelsGate.getByRole('button', { name: /^Show posts/ }).focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('[data-finite-ui="reels-pause-stage"]')?.hidden === true);
    await page.locator('[data-reel-permalink="0"]').evaluate(link => {
      link.href = '/reels/R0/?hydrated=1';
      link.parentElement.prepend(link);
    });
    await page.waitForTimeout(200);
    for (let i = 1; i <= 11; i++) {
      await page.evaluate(idx => {
        document.getElementById('viewer').scrollTop = idx * 600;
        history.replaceState({}, '', `/reels/R${idx}/`);
      }, i);
      await page.waitForTimeout(35);
    }
    assert.equal(await page.locator('[data-finite-ui="reels-pause-stage"]').isVisible(), false);

    const nativeReelNext = page.locator('[data-reel-idx="11"]').getByRole('button', { name: 'Navigate to next Reel' });
    await nativeReelNext.click();
    await reelsGate.getByRole('button', { name: /^View more/ }).waitFor();
    assert.equal(await page.locator('#viewer').evaluate(viewer => viewer.scrollTop), 11 * 600,
      'The Reels tab must pause before native Next moves the viewport');

    // React can move its internal scroller before sending a route update.
    const visibleAtNativeScroll = await page.evaluate(() => {
      document.getElementById('viewer').scrollTop = 12 * 600;
      const visible = [document.querySelector('[data-reel-v="12"]'), document.querySelector('[data-reel-caption="12"]')]
        .map(el => el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }));
      history.replaceState({}, '', '/reels/R12/');
      return visible;
    });
    assert.deepEqual(visibleAtNativeScroll, [false, false], 'An unadmitted Reel must be hidden even before the route or scroll listener runs');
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    assert.equal(await reelsGate.evaluate(el => el.shadowRoot.querySelector('[data-role="count-num"]').textContent.trim()), '12');
    assert.match(await reelsGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), /^View more/);
    assert.equal(await page.locator('[data-reel-v="12"]').isVisible(), false);
    assert.equal(await page.locator('[data-reel-caption="12"]').isVisible(), false);
    assert.equal(await page.locator('#reel-actions').isVisible(), false);
    assert.equal(await page.locator('button[aria-label="Up"]').isVisible(), false);
    assert.equal(await page.locator('#nav-home').isVisible(), true);
    assert.equal(await page.locator('#reel-global-search').isVisible(), true);
    const pausedRect = await page.locator('[data-finite-ui="reels-pause-stage"]').boundingBox();
    await page.mouse.move(pausedRect.x + 48, pausedRect.y + 48);
    await page.mouse.wheel(0, -600);
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]', { state: 'hidden' });
    assert.equal(await page.locator('[data-reel-caption="11"]').isVisible(), true);
    assert.equal(await page.locator('#reel-actions').isVisible(), true);
    await page.evaluate(() => {
      document.getElementById('viewer').scrollTop = 12 * 600;
      history.replaceState({}, '', '/reels/R12/');
    });
    await reelsGate.getByRole('button', { name: /^View more/ }).click();
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]', { state: 'hidden' });
    assert.equal(await page.locator('[data-reel-v="12"]').isVisible(), true);
    assert.equal(await page.locator('[data-reel-caption="12"]').isVisible(), true);
    assert.equal(await page.locator('#reel-actions').isVisible(), true);
    await page.goto('https://www.instagram.com/reels/R0/?compact=1');
    await page.waitForSelector('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    const viewerFrame = await page.locator('#viewer').boundingBox();
    const compactPause = await page.locator('[data-finite-ui="reels-pause-stage"]').boundingBox();
    assert.ok(compactPause.y >= viewerFrame.y && compactPause.y + compactPause.height <= viewerFrame.y + viewerFrame.height,
      'The pause card fits the visible Reel inside its nested scroll viewport');
    pass('Instagram Reels counts hydrated posts once, pauses the full viewer, and preserves native scrolling and site navigation');

    await page.goto('https://www.instagram.com/reels/V0/?recycled=1');
    const recycledViewer = page.locator('#recycled-reel-viewer');
    const recycledVideo = recycledViewer.locator('section:first-child video');
    const recycledReelStage = page.locator('[data-finite-ui="reels-pause-stage"]:not([hidden])');
    await recycledReelStage.getByRole('button', { name: /^Show posts/ }).click();
    await recycledReelStage.waitFor({ state: 'hidden' });
    const frame = await recycledVideo.boundingBox();
    await page.mouse.move(frame.x + 20, frame.y + 20);
    for (let i = 1; i < 12; i++) {
      await page.mouse.wheel(0, 600);
      await page.waitForURL(url => url.pathname === `/reels/V${i}/`);
      assert.equal(await recycledReelStage.count(), 0, `Reel ${i + 1} still belongs to the first batch`);
    }
    await page.mouse.wheel(0, 600);
    await recycledReelStage.getByRole('button', { name: /^View more/ }).waitFor();
    assert.equal(await recycledViewer.getAttribute('data-index'), '11', 'The pause must precede the native recycled player update');
    assert.equal(await recycledReelStage.locator('[data-role="count-num"]').textContent(), '12');
    assert.equal(await recycledVideo.isVisible(), false);
    const recycledPause = await recycledReelStage.boundingBox();
    assert.ok(Math.abs(recycledPause.x - frame.x) <= 16, 'The gate must use the active recycled video, not the offscreen video');
    await recycledReelStage.getByRole('button', { name: /^View more/ }).click();
    await recycledReelStage.waitFor({ state: 'hidden' });
    await page.mouse.wheel(0, 600);
    await page.waitForURL(url => url.pathname === '/reels/V12/');
    assert.equal(await recycledVideo.isVisible(), true);
    pass('Instagram stops after 12 distinct Reel URLs even when native scrolling recycles the same visible video');

    await page.goto('https://www.instagram.com/explore/');
    await profileShow.waitFor();
    const searchNavigation = page.locator('#nav-search');
    await searchNavigation.evaluate(navLink => {
      navLink.addEventListener('click', event => {
        event.preventDefault();
        const drawer = document.createElement('aside');
        drawer.id = 'reel-search-drawer';
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-label', 'Search');
        drawer.style.cssText = 'position:fixed;left:0;top:0;width:340px;height:400px;padding:16px;background:white;z-index:5';
        drawer.innerHTML = '<input type="search" aria-label="Search"><a href="/reel/SEARCH_REEL/">Search Reel result</a>';
        const result = drawer.querySelector('a');
        result.addEventListener('click', event => {
          event.preventDefault();
          history.pushState({}, '', result.pathname);
          const dialog = document.createElement('div');
          dialog.id = 'search-reel-dialog';
          dialog.setAttribute('role', 'dialog');
          dialog.setAttribute('aria-modal', 'true');
          dialog.style.cssText = 'position:fixed;inset:0;z-index:100;transform:translate(35px,20px) scale(.92);transform-origin:top left';
          dialog.innerHTML = `
            <button type="button" aria-label="Close" style="position:absolute;left:900px;top:60px">Close</button>
            <div data-testid="reel-item" style="position:absolute;left:450px;top:120px;width:240px;height:300px">
              <video style="display:block;width:100%;height:100%"></video>
            </div>
            <p id="search-reel-caption" style="position:absolute;left:450px;top:431px">Search Reel caption</p>
            <aside id="search-reel-actions" style="position:absolute;left:710px;top:300px"><button aria-label="Like">Like</button></aside>
          `;
          const help = document.createElement('aside');
          help.id = 'search-help-dialog';
          help.setAttribute('role', 'dialog');
          help.setAttribute('aria-label', 'Search tips');
          help.style.cssText = 'position:fixed;right:4px;top:6px;z-index:110';
          help.innerHTML = '<video style="width:144px;height:84px"></video><p>Search tips</p>';
          dialog.querySelector('button').addEventListener('click', () => {
            dialog.remove();
            help.remove();
            history.back();
          }, { once: true });
          document.body.append(dialog, help);
        }, { once: true });
        document.body.append(drawer);
      }, { once: true });
    });
    await searchNavigation.click();
    const searchDrawer = page.locator('#reel-search-drawer');
    const drawerField = searchDrawer.getByRole('searchbox');
    await drawerField.fill('example Reel');
    await searchDrawer.getByRole('link', { name: 'Search Reel result' }).click();
    await page.waitForURL('**/reel/SEARCH_REEL/');
    const searchReelDialog = page.locator('#search-reel-dialog');
    await searchReelDialog.locator('video').waitFor();
    assert.equal(await homeReelStage.count(), 0);
    assert.equal(await page.locator('#search-reel-caption').isVisible(), true);
    assert.equal(await page.locator('#search-reel-actions').isVisible(), true);
    assert.equal(await page.locator('#search-help-dialog video').isVisible(), true, 'An unrelated dialog video remains untouched');
    assert.equal(await drawerField.isVisible(), true);
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0);
    await searchReelDialog.getByRole('button', { name: 'Close' }).click();
    await page.waitForURL('**/explore/');
    await homeReelStage.waitFor({ state: 'hidden' });
    await profileShow.waitFor();
    assert.equal(await drawerField.inputValue(), 'example Reel');
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0);
    pass('Instagram Search opens the compact Reel natively and restores the Search drawer and Explore lock');

    await page.goto('https://www.instagram.com/search/?q=before');
    await profileShow.waitFor();
    const pinnedSearchResult = await page.locator('[data-grid-tile="0"]').getAttribute('href');
    await page.evaluate(async () => {
      const main = document.querySelector('main');
      window.fixturePinnedResult = main.querySelector('[data-grid-tile="0"]');
      history.pushState({}, '', '/search/?q=after');
      main.append(document.createComment('Waiting for native search results'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (const item of main.querySelectorAll('[data-grid-tile]:not([data-grid-tile="0"])')) {
        item.href = `/p/SEARCH_AFTER_${item.dataset.gridTile}/`;
        item.textContent = `Result ${item.dataset.gridTile}`;
      }
    });
    await page.waitForURL('**/search/?q=after');
    await profileShow.waitFor({ timeout: 2000 });
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0);
    await profileShow.click();
    await profileMore.waitFor();
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);
    const sharedResult = page.locator(`[data-grid-tile="0"][href="${pinnedSearchResult}"]`);
    assert.equal(await sharedResult.evaluate(tile => tile === window.fixturePinnedResult), true);
    assert.equal(await sharedResult.isVisible(), true);
    pass('Instagram updates the Search gate when results change and the first tile is reused');

    await page.setViewportSize({ width: 1280, height: 520 });
    await page.goto('https://www.instagram.com/profile_scroll_fixture/');
    const lockedProfileShow = page.getByRole('button', { name: /^Show posts/ });
    await lockedProfileShow.waitFor();
    const lockedProfileState = () => page.evaluate(() => ({
      height: document.scrollingElement.scrollHeight,
      loaderHeight: document.getElementById('profile-window-loader').getBoundingClientRect().height,
      hasGate: Boolean(document.querySelector('[data-finite-gate="instagram:grid"]')),
    }));
    const initialProfileState = await lockedProfileState();
    await page.locator('#profile-window-loader [role="progressbar"]').evaluate(loader => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        const gallery = document.getElementById('grid-wrap');
        window.pendingProfileRows = [...gallery.children];
        gallery.replaceChildren();
      });
      observer.observe(loader);
    });
    await page.mouse.move(640, 420);
    await page.mouse.wheel(0, 950);
    await page.waitForFunction(() => window.pendingProfileRows?.length === 15);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await lockedProfileState(), initialProfileState,
      'The locked profile gate and scroll range must stay put during a transient native empty window');
    await page.mouse.wheel(0, 950);
    await page.waitForFunction(() => Math.abs(scrollY - (document.scrollingElement.scrollHeight - innerHeight)) <= 1);
    const lockedProfileOffset = await page.evaluate(() => scrollY);
    await page.evaluate(() => document.getElementById('grid-wrap').append(...window.pendingProfileRows));
    await page.waitForFunction(() => document.querySelectorAll('#grid-wrap [data-grid-tile]').length === 15);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await lockedProfileState(), initialProfileState);
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - lockedProfileOffset) <= 1,
      'The locked profile must not jump upward when the native tiles remount');
    assert.equal(await page.locator('#grid-wrap [data-grid-tile]:visible').count(), 0);
    pass('Instagram locked Profile keeps its gate and scroll range stable while the native window recycles');

    const lockedGateGeometry = () => lockedProfileShow.evaluate(button => ({
      height: document.scrollingElement.scrollHeight,
      offset: scrollY,
      buttonTop: button.getBoundingClientRect().top,
    }));
    const nativeProfileFooter = page.locator('#profile-scroll-footer');
    const lockedBottom = await lockedGateGeometry();
    const viewportHeight = await page.evaluate(() => innerHeight);
    assert.ok(Math.abs(lockedBottom.height - lockedBottom.offset - viewportHeight) <= 1,
      'The locked Profile starts at the scroll boundary within one CSS pixel');
    for (const removeFooter of [false, true]) {
      await nativeProfileFooter.evaluate(async (footer, removeFooter) => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (removeFooter) footer.remove();
        else footer.hidden = true;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, removeFooter);
      const settled = await lockedGateGeometry();
      assert.equal(settled.height, lockedBottom.height);
      assert.ok(Math.abs(settled.offset - lockedBottom.offset) <= 1 && Math.abs(settled.buttonTop - lockedBottom.buttonTop) <= 1,
        `The locked Profile's scrollbar and Show posts must stay put when the native footer is ${removeFooter ? 'removed' : 'hidden'}`);
      if (!removeFooter) await nativeProfileFooter.evaluate(footer => { footer.hidden = false; });
    }
    pass('Instagram locked Profile keeps Show posts in place when its native footer disappears at the scroll boundary');

    await page.goto('https://www.instagram.com/profile_scroll_fixture/');
    await page.locator('#profile-scroll-footer').evaluate(footer => { footer.style.height = '140px'; });
    await page.getByRole('button', { name: /^Show posts/ }).click();
    await page.getByRole('button', { name: /^View more/ }).waitFor();
    const profileScrollPosition = () => page.evaluate(() => ({
      height: document.scrollingElement.scrollHeight,
      offset: scrollY,
    }));
    const fullProfileHeight = (await profileScrollPosition()).height;
    await page.locator('#profile-scroll-footer').evaluate(footer => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.intersectionRatio >= 0.999)) return;
        observer.disconnect();
        window.partialProfileBottomOffset = scrollY;
        const tiles = [...document.querySelectorAll('#grid-wrap .tile-wrap')];
        tiles.slice(0, 9).forEach(tile => tile.remove());
      }, { threshold: 1 });
      observer.observe(footer);
    });
    await page.mouse.move(640, 420);
    await page.mouse.wheel(0, fullProfileHeight);
    await page.waitForFunction(() => Number.isFinite(window.partialProfileBottomOffset));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const partialProfileBottomOffset = await page.evaluate(() => window.partialProfileBottomOffset);
    const partialProfilePosition = await profileScrollPosition();
    assert.equal(partialProfilePosition.height, fullProfileHeight);
    assert.ok(Math.abs(partialProfilePosition.offset - partialProfileBottomOffset) <= 1,
      'The profile must not snap upward when earlier admitted tiles recycle at the footer');
    assert.equal(await page.locator('#grid-wrap [data-grid-tile]:visible').count(), 3);
    await page.locator('#grid-wrap').evaluate(list => {
      // The virtualizer supplies its leading offset after the first partial render.
      list.style.paddingTop = '372px';
      list.style.paddingBottom = '24000px';
      for (let index = 15; index < 21; index++) {
        const tile = list.querySelector('.tile-wrap').cloneNode(true);
        const link = tile.querySelector('[data-grid-tile]');
        link.dataset.gridTile = index;
        link.href = `/p/SCROLL${index}/`;
        list.append(tile);
      }
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const paddedProfilePosition = await profileScrollPosition();
    assert.equal(paddedProfilePosition.height, fullProfileHeight, 'Late virtualizer padding and extra posts must not grow the scrollbar');
    assert.ok(Math.abs(paddedProfilePosition.offset - partialProfileBottomOffset) <= 1);
    assert.equal(await page.locator('#grid-wrap [data-grid-tile]:visible').count(), 3);
    pass('Instagram Profile keeps the scroll offset at the footer during a partial native window replacement');

    // 4. Grid pages keep their native chrome and reveal 12 posts at a time.
    for (const gridPath of ['/explore/', '/alice/', '/alice/saved/all-posts/', '/explore/locations/123/nyc/', '/explore/tags/nature/']) {
      await page.goto('https://www.instagram.com' + gridPath);
      const gGate = page.locator('[data-finite-gate="instagram:grid"]');
      const gridMore = gGate.getByRole('button', { name: /^View more/ });
      const savedGrid = gridPath === '/alice/saved/all-posts/';
      const savedLoader = page.locator('#saved-article [role="progressbar"]');
      await gGate.getByRole('button', { name: /^Show posts/ }).waitFor();
      assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0, `${gridPath} must start blank`);
      if (gridPath === '/explore/') {
        const search = page.locator('#explore-search-input');
        const searchBounds = await search.boundingBox();
        const gap = (await gGate.boundingBox()).y - (searchBounds.y + searchBounds.height);
        assert.ok(gap >= 0 && gap <= 32, 'Show posts sits immediately below the search input');
        assert.equal(await page.locator('#explore-loading-space').evaluate(el => el.getBoundingClientRect().height), 3,
          'The locked grid keeps the native loader without reserving a large empty area');
        await search.focus();
        await gGate.waitFor({ state: 'hidden' });
        await search.fill('test search');
        assert.equal(await search.inputValue(), 'test search');
        await search.blur();
      }
      if (savedGrid) {
        assert.equal(await page.getByRole('link', { name: 'Saved', exact: true }).isVisible(), true);
        assert.equal(await page.getByRole('heading', { name: 'All Posts' }).isVisible(), true);
        assert.equal(await savedLoader.evaluate(el => getComputedStyle(el).visibility), 'hidden',
          'The Saved loader inside the gallery article should be hidden beside Show posts');
      }
      await gGate.getByRole('button', { name: /^Show posts/ }).click();
      await gridMore.waitFor();
      assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12, `${gridPath} must unlock 12 tiles`);
      const lastTile = await page.locator('[data-grid-tile="11"]').boundingBox();
      const gateBox = await gGate.boundingBox();
      assert.ok(gateBox.y >= lastTile.y + lastTile.height, `${gridPath} gate must sit after tile 12`);
      assert.equal(await page.locator('[data-grid-tile="12"]').evaluate(tile => tile.getClientRects().length), 0);
      if (gridPath === '/explore/') {
        const loader = await page.locator('[role="progressbar"]').evaluate(el => ({
          height: el.getBoundingClientRect().height,
          wrapperHeight: el.parentElement.getBoundingClientRect().height,
          visibility: getComputedStyle(el).visibility,
        }));
        assert.deepEqual(loader, { height: 3, wrapperHeight: 3, visibility: 'hidden' },
          'Explore keeps the native sentinel without leaving a gap beneath View more');

        const exploreMarkup = fixture(new URL(page.url())).replaceAll('height:120px', 'height:300px');
        await page.locator('main').evaluate((grid, markup) => {
          function mountViewer(link, kind) {
            const photo = kind === 'photo';
            const dialog = document.createElement(photo ? 'div' : 'main');
            dialog.id = 'explore-item-viewer';
            dialog.style.cssText = 'position:fixed;inset:0;z-index:100;background:#222';
            dialog.innerHTML = '<button aria-label="Close">Close</button>';
            if (photo) {
              dialog.setAttribute('role', 'dialog');
              dialog.insertAdjacentHTML('beforeend', `<article><a href="${link.pathname}">Photo post</a></article>`);
            } else if (kind === 'error') {
              dialog.insertAdjacentHTML('beforeend', '<p>Something went wrong</p>');
            } else {
              dialog.insertAdjacentHTML('beforeend', `
                <section data-testid="reel-item"><video style="display:block;width:300px;height:420px"></video></section>
                <p>First Reel caption</p><button aria-label="Like">Like</button>
                <button aria-label="Navigate to next Reel">Down</button>
              `);
              dialog.querySelector('[aria-label="Navigate to next Reel"]').onclick = () => {
                history.replaceState({}, '', '/reels/EXP_NEXT/');
              };
            }
            dialog.querySelector('[aria-label="Close"]').onclick = () => {
              window.addEventListener('popstate', () => requestAnimationFrame(() => {
                if (photo) {
                  dialog.remove();
                  return;
                }
                const remountedGrid = new DOMParser().parseFromString(markup, 'text/html').querySelector('main');
                wireExploreTiles(remountedGrid);
                dialog.replaceWith(remountedGrid);
                window.scrollTo(0, 0);
              }), { once: true });
              history.back();
            };
            if (photo) document.body.append(dialog);
            else link.closest('main').replaceWith(dialog);
          }

          function wireExploreTiles(main) {
            for (const [index, kind] of [[0, 'photo'], [10, 'error'], [11, 'reel']]) {
              const link = main.querySelector(`[data-grid-tile="${index}"]`);
              link.onclick = event => {
                event.preventDefault();
                history.pushState({}, '', kind === 'photo' ? link.pathname : `/reels/EXP${index}/`);
                requestAnimationFrame(() => mountViewer(link, kind));
              };
            }
          }
          for (const link of grid.querySelectorAll('[data-grid-tile]')) link.style.height = '300px';
          wireExploreTiles(grid);
        }, exploreMarkup);

        const exploreViewer = page.locator('#explore-item-viewer');
        const closeExploreViewer = exploreViewer.getByRole('button', { name: 'Close' });
        await page.locator('[data-grid-tile="0"]').click();
        await exploreViewer.getByText('Photo post').waitFor();
        assert.equal(await homeReelStage.count(), 0);
        await closeExploreViewer.click();
        await exploreViewer.waitFor({ state: 'detached' });
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);

        const exploreReel = page.locator('[data-grid-tile="11"]');
        await exploreReel.scrollIntoViewIfNeeded();
        const exploreScroll = await page.evaluate(() => window.scrollY);
        assert.ok(exploreScroll > 0);
        await exploreReel.click();
        await page.waitForURL('**/reels/EXP11/');
        await exploreViewer.locator('video').waitFor();
        assert.equal(await homeReelStage.count(), 0);
        assert.equal(await exploreViewer.getByText('First Reel caption').isVisible(), true);
        await exploreViewer.getByRole('button', { name: 'Navigate to next Reel' }).click();
        await homeReelStage.getByRole('button', { name: /^View more/ }).waitFor();
        assert.equal(new URL(page.url()).pathname, '/reels/EXP11/', 'Pause before native Next runs');
        assert.equal(await homeReelStage.locator('[data-role="count-num"]').textContent(), '1');
        assert.equal(await homeReelStage.locator('[data-role="count-unit"]').textContent(), 'reel');
        assert.equal(await exploreViewer.locator('video').isVisible(), false);
        assert.equal(await exploreViewer.getByText('First Reel caption').isVisible(), false);
        assert.equal(await exploreViewer.getByRole('button', { name: 'Like' }).isVisible(), false);

        await closeExploreViewer.click();
        await page.waitForURL('**/explore/');
        await gridMore.waitFor();
        assert.equal(await homeReelStage.count(), 0);
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);
        assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - exploreScroll) <= 1);
        pass('Instagram Explore opens posts and the first Reel directly, pauses before Reel 2 and restores the revealed grid');

        await page.locator('[data-grid-tile="10"]').click();
        await page.waitForURL('**/reels/EXP10/');
        const exploreError = exploreViewer.getByText('Something went wrong');
        await exploreError.waitFor();
        // Let the usual viewer-open timeout elapse while Instagram has no player to mount.
        await assert.rejects(homeReelStage.waitFor({ state: 'visible', timeout: 4500 }), { name: 'TimeoutError' });
        assert.equal(await exploreError.isVisible(), true);
        await closeExploreViewer.click();
        await page.waitForURL('**/explore/');
        await gridMore.waitFor();
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);
        assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - exploreScroll) <= 1);
        pass('Instagram Explore leaves native Reel errors visible and keeps the unlocked grid on close');
      }
      if (gridPath === '/alice/') {
        await page.evaluate(() => {
          let postIndex = 10;
          history.pushState({}, '', '/alice/p/PRO10/');
          const dialog = document.createElement('div');
          dialog.id = 'profile-post-dialog';
          dialog.setAttribute('role', 'dialog');
          dialog.innerHTML = `
            <button id="previous-profile-post" aria-label="Go back">Previous</button>
            <div id="next-profile-control" style="background:white">
              <button id="next-profile-post"><svg aria-label="Next"></svg></button>
            </div>
            <article><button id="next-photo" aria-label="Next">Next photo</button><textarea>Comment</textarea></article>
          `;
          document.querySelector('main').append(dialog);
          const move = delta => {
            postIndex += delta;
            history.replaceState({}, '', `/alice/p/PRO${postIndex}/`);
            dialog.querySelector('article').append(document.createTextNode(String(postIndex)));
          };
          dialog.querySelector('#previous-profile-post').onclick = () => move(-1);
          dialog.querySelector('#next-profile-post').onclick = () => move(1);
          dialog.querySelector('#next-photo').onclick = () => { dialog.dataset.advancedPhoto = 'yes'; };
          window.addEventListener('keydown', event => {
            if (dialog.isConnected && event.key === 'ArrowRight' && event.target.tagName !== 'TEXTAREA') move(1);
          });
        });
        await page.waitForURL('**/alice/p/PRO10/');
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);
        const nextPost = page.locator('#next-profile-post');
        await nextPost.click();
        await page.waitForURL('**/alice/p/PRO11/');
        await nextPost.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#next-profile-control').isVisible(), false, 'The entire Next control is hidden');
        await page.keyboard.press('ArrowRight');
        await nextPost.evaluate(button => button.click());
        assert.match(page.url(), /\/alice\/p\/PRO11\/$/, 'The photo dialog cannot advance past tile 12');
        const comment = page.locator('#profile-post-dialog textarea');
        await comment.evaluate(input => { input.focus(); input.setSelectionRange(0, 0); });
        await page.keyboard.press('ArrowRight');
        assert.equal(await comment.evaluate(input => input.selectionStart), 1, 'Comment editing stays native');
        await page.locator('#next-photo').click();
        assert.equal(await page.locator('#profile-post-dialog').getAttribute('data-advanced-photo'), 'yes');
        await page.locator('#previous-profile-post').click();
        await page.waitForURL('**/alice/p/PRO10/');
        await nextPost.waitFor({ state: 'visible' });
        await page.evaluate(() => {
          document.getElementById('profile-post-dialog').remove();
          history.back();
        });
        await page.waitForURL('**/alice/');
        await gridMore.waitFor();
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12, 'Closing a profile post preserves the batch');

        const panel = page.locator('#virtual-grid-panel');
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForFunction(() => scrollY === 0);
        const scrollWindow = await panel.evaluate(list => {
          const rows = [...list.querySelectorAll(':scope > .ig-grid-row')];
          const padding = list.style.paddingTop;
          const height = document.scrollingElement.scrollHeight;
          const threshold = height - innerHeight - 2;
          const samples = [];
          let later = false;
          const updateWindow = () => {
            const y = scrollY;
            const nextWindow = y >= threshold;
            samples.push(y);
            if (nextWindow === later) return;
            later = nextWindow;
            // Native virtualization keeps only the overflow row once it scrolls past this edge.
            list.style.paddingTop = later ? '2160px' : padding;
            list.replaceChildren(...(later ? rows.slice(-1) : rows.slice(0, -1)));
          };
          window.addEventListener('scroll', updateWindow, { passive: true });
          window.profileScrollWindow = {
            samples,
            restore() {
              window.removeEventListener('scroll', updateWindow);
              list.style.paddingTop = padding;
              list.replaceChildren(...rows);
              scrollTo(0, 0);
            },
          };
          return { threshold, height };
        });
        assert.ok(scrollWindow.threshold > 0, 'The first Profile batch must have room for native wheel scrolling');
        await page.mouse.move(800, 300);
        for (let i = 0; i < 3; i++) {
          await page.mouse.wheel(0, scrollWindow.threshold + 20);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        }
        const profileScroll = await page.evaluate(() => {
          const result = { samples: [...window.profileScrollWindow.samples], height: document.scrollingElement.scrollHeight };
          window.profileScrollWindow.restore();
          return result;
        });
        assert.ok(profileScroll.samples.some(y => y >= scrollWindow.threshold), 'The wheel must enter the overflow-only native window');
        assert.ok(profileScroll.samples.every((y, index, values) => index === 0 || y >= values[index - 1] - 1),
          `Forward wheel input should not bounce backwards at the Profile batch boundary, got ${profileScroll.samples.join(', ')}`);
        assert.equal(profileScroll.height, scrollWindow.height,
          'Native recycling at the bottom must preserve the exact scroll range of the admitted profile batch');
        await gridMore.waitFor();
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 12);
        pass('Instagram Profile keeps forward wheel scrolling and its scrollbar stable when the native window recycles at the bottom');

        await panel.evaluate(list => {
          window.profileGridRows = [...list.querySelectorAll('.ig-grid-row')].map(row => ({ row, cells: [...row.children] }));
          list.replaceChildren(...window.profileGridRows.flatMap(({ cells }) => cells));
          list.style.display = 'grid';
          list.style.gridTemplate = 'repeat(5, 120px) / repeat(3, 1fr)';
          list.style.gap = '4px';
        });
        await page.waitForFunction(() => {
          const slot = document.querySelector('[data-finite-ui="ig-grid-slot"]');
          return slot?.previousElementSibling?.id === 'virtual-grid-panel';
        });
        const explicitRows = await panel.evaluate(list => ({
          tracks: getComputedStyle(list).gridTemplateRows,
          tail: document.scrollingElement.scrollHeight -
            (scrollY + list.nextElementSibling.getBoundingClientRect().bottom),
        }));
        assert.equal(explicitRows.tracks, '120px 120px 120px 120px', 'The profile keeps only its four admitted tracks at native height');
        assert.ok(explicitRows.tail >= -1 && explicitRows.tail <= 32,
          `The profile scrollbar should stop near View more, got ${explicitRows.tail}px below it`);

        await panel.evaluate(list => {
          const rows = window.profileGridRows.slice(3).map(({ row, cells }) => {
            row.replaceChildren(...cells);
            return row;
          });
          list.replaceChildren(...rows);
          list.style.gridTemplate = '';
          list.style.display = 'flex';
          list.style.gap = '';
          list.style.paddingTop = '372px';
          list.style.paddingBottom = '24000px';
        });
        await page.waitForFunction(() => [...document.querySelectorAll('#virtual-grid-panel [data-grid-tile]')]
          .filter(tile => tile.getClientRects().length).length === 3);
        assert.equal(await panel.evaluate(list => getComputedStyle(list).paddingTop), '372px',
          'A recycled window keeps its native leading offset while admitted tiles remain mounted');
        const transientOffset = await panel.evaluate(async list => {
          const rows = [...list.querySelectorAll('.ig-grid-row')];
          rows.forEach(row => row.remove());
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const padding = getComputedStyle(list).paddingTop;
          list.append(...rows);
          return padding;
        });
        assert.equal(transientOffset, '372px', 'A transient native commit without rows must not zero its leading offset');
        await panel.evaluate(list => {
          window.profileGridRows[3].row.remove();
          list.style.paddingTop = '2160px';
        });
        await page.waitForFunction(() => getComputedStyle(document.getElementById('virtual-grid-panel')).paddingTop === '0px');
        await gridMore.waitFor();
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0, 'Recycling cannot admit a later profile tile');
        assert.ok(await page.evaluate(() => document.scrollingElement.scrollHeight) < 1000,
          'A fully recycled window does not reserve the virtualizer’s stale 2160px leading range');
        await page.locator('[role="progressbar"]').evaluate(loader => {
          const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            window.profileLoaderIntersected = true;
            observer.disconnect();
          });
          observer.observe(loader);
        });
        await page.evaluate(() => window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' }));
        await page.waitForFunction(() => window.profileLoaderIntersected === true);
        await panel.evaluate(list => list.prepend(window.profileGridRows[3].row));
        await page.waitForFunction(() => getComputedStyle(document.getElementById('virtual-grid-panel')).paddingTop === '2160px');
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 3);
        pass('Instagram profiles trim empty grid tracks and retain native offsets only while admitted tiles remain');

        await panel.evaluate(list => {
          list.replaceChildren(...window.profileGridRows.flatMap(({ cells }) => cells));
          list.style.display = 'grid';
          list.style.gridTemplate = 'repeat(18, 120px) / repeat(3, 1fr)';
          list.style.gap = '4px';
          list.style.paddingTop = '0px';
        });
        await page.waitForFunction(() => document.querySelector('[data-finite-ui="ig-grid-slot"]')?.previousElementSibling?.id === 'virtual-grid-panel');
        await page.keyboard.press('Control+End');
        await page.waitForFunction(() => Math.abs(scrollY - (document.scrollingElement.scrollHeight - innerHeight)) <= 1);
        const beforeMore = await page.evaluate(() => ({ height: document.scrollingElement.scrollHeight, offset: scrollY }));
        await gridMore.click();
        await page.waitForFunction(() => [...document.querySelectorAll('#virtual-grid-panel [data-grid-tile]')]
          .filter(tile => tile.getClientRects().length).length === 15);
        await gGate.waitFor({ state: 'detached' });
        const partial = await panel.evaluate(list => ({
          height: document.scrollingElement.scrollHeight,
          offset: scrollY,
          tracks: getComputedStyle(list).gridTemplateRows,
        }));
        assert.equal(partial.tracks, '120px 120px 120px 120px 120px', 'Unused native tracks stay trimmed while the next profile batch loads');
        assert.ok(partial.height - beforeMore.height <= 124, 'Only the newly visible profile row can extend the scroll range');
        assert.ok(Math.abs(partial.offset - beforeMore.offset) <= 1, 'Clicking View more with buffered rows must keep the current scroll position');

        await page.locator('[role="progressbar"]').evaluate(loader => {
          const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            const list = document.getElementById('virtual-grid-panel');
            for (let index = 15; index < 27; index++) {
              const cell = list.firstElementChild.cloneNode(true);
              const tile = cell.querySelector('[data-grid-tile]');
              tile.dataset.gridTile = index;
              tile.href = `/p/PRO${index}/`;
              list.append(cell);
            }
          });
          observer.observe(loader);
        });
        await page.keyboard.press('Control+End');
        await gridMore.waitFor();
        assert.equal(await page.locator('[data-grid-tile]:visible').count(), 24);
        assert.equal(await panel.evaluate(list => getComputedStyle(list).gridTemplateRows.split(' ').length), 8);
        assert.ok(await page.evaluate(() => scrollY) >= partial.offset, 'When the native page arrives, the profile must not snap backwards');
        pass('Instagram Profile View more keeps the scroll range stable while a native batch fills');
      }
      if (savedGrid || gridPath === '/alice/') {
        const gridLabel = savedGrid ? 'Saved All Posts' : 'Profile';
        const gridHeading = savedGrid ? 'All Posts' : '@alice';
        const admittedCount = savedGrid ? 12 : 24;
        const firstTile = page.locator('[data-grid-tile="0"]');
        const postPath = await firstTile.getAttribute('href');
        const postDialog = page.locator('#grid-return-dialog');
        for (const backgroundAttribute of ['aria-hidden', 'hidden', null]) {
          await firstTile.evaluate((link, { attribute, savedGrid }) => {
            link.addEventListener('click', event => {
              event.preventDefault();
              const main = link.closest('main');
              window.postModalMain = main;
              history.pushState({}, '', link.pathname);
              const dialog = document.createElement('div');
              dialog.id = 'grid-return-dialog';
              dialog.setAttribute('role', 'dialog');
              dialog.setAttribute('aria-modal', 'true');
              dialog.innerHTML = '<article><h2>Native post</h2><button type="button">Close post</button><section id="native-post-comments"></section></article>';
              main.after(dialog);
              if (attribute) main.setAttribute(attribute, 'true');
              const remountGrid = () => {
                const panel = main.querySelector('#virtual-grid-panel');
                const restoredPanel = panel.cloneNode(true);
                restoredPanel.querySelectorAll('[data-finite-ui]').forEach(el => el.remove());
                restoredPanel.removeAttribute('data-volition-ig-grid-list');
                restoredPanel.style.removeProperty('--volition-ig-grid-track-size');
                for (const el of restoredPanel.querySelectorAll('[data-volition-ig-masked]')) {
                  el.removeAttribute('data-volition-ig-masked');
                }
                for (const tile of restoredPanel.querySelectorAll('[data-grid-tile]')) {
                  // The pinned first profile post can survive an otherwise new window.
                  if (savedGrid || tile.dataset.gridTile !== '0') tile.href = `/p/RESTORED${tile.dataset.gridTile}/`;
                }
                panel.id = 'cached-native-grid';
                if (savedGrid) {
                  panel.hidden = true;
                  panel.inert = true;
                }
                panel.style.display = 'none';
                panel.after(restoredPanel);
              };
              if (!attribute && !savedGrid) dialog.addEventListener('fixture-remount-grid', remountGrid, { once: true });
              dialog.querySelector('button').onclick = async () => {
                // Instagram can remove its viewer before unwinding the post URL and background state.
                dialog.remove();
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                if (attribute) {
                  main.removeAttribute(attribute);
                } else if (savedGrid) {
                  remountGrid();
                }
                history.back();
              };
            }, { once: true });
          }, { attribute: backgroundAttribute, savedGrid });
          await firstTile.click();
          await page.waitForURL(url => url.pathname === postPath);
          await postDialog.getByRole('heading', { name: 'Native post' }).waitFor();
          if (!backgroundAttribute && !savedGrid) {
            await postDialog.dispatchEvent('fixture-remount-grid');
            const restoredPanel = page.locator('#virtual-grid-panel');
            const overflow = restoredPanel.locator(`[data-grid-tile="${admittedCount}"]`);
            await overflow.waitFor({ state: 'attached' });
            assert.equal(await overflow.isVisible(), false, 'The remounted gallery must keep hidden profile posts masked behind a native post');
            assert.ok(await restoredPanel.locator('[data-grid-tile]:visible').count() <= admittedCount);
          }
          await postDialog.locator('#native-post-comments').evaluate(el => {
            const comment = document.createElement('p');
            comment.textContent = 'Native comment loaded';
            el.append(comment);
          });
          await postDialog.getByRole('button', { name: 'Close post' }).click();
          await page.waitForURL(url => url.pathname === gridPath);
          await gridMore.waitFor({ timeout: 1000 });
          if (!backgroundAttribute) {
            const restoredPanel = page.locator('#virtual-grid-panel');
            await restoredPanel.locator('a[href="/p/RESTORED1/"]').waitFor({ timeout: 1000 });
            assert.equal(await restoredPanel.locator('[data-grid-tile="0"]').getAttribute('href'),
              savedGrid ? '/p/RESTORED0/' : postPath);
            const cachedPanel = page.locator('#cached-native-grid');
            assert.equal(await cachedPanel.count(), 1);
            assert.equal(await cachedPanel.isVisible(), false);
            assert.deepEqual(await cachedPanel.evaluate(panel => ({ hidden: panel.hidden, inert: panel.inert })),
              { hidden: savedGrid, inert: savedGrid });
          }
          assert.equal(await page.locator('[data-grid-tile]:visible').count(), admittedCount,
            `Closing a ${gridLabel} post must restore the admitted batch after ${backgroundAttribute || 'the gallery was replaced'}`);
          assert.equal(await page.locator('main').evaluate(main => main === window.postModalMain), true);
          assert.equal(await page.getByRole('heading', { name: gridHeading }).isVisible(), true);
        }
        pass(`Instagram ${gridLabel} restores its admitted batch after closing a post over a hidden or recycled grid`);
      }
      if (gridPath === '/explore/' || gridPath === '/alice/saved/all-posts/') {
        const panel = page.locator('#virtual-grid-panel, #grid-wrap');
        const initialEnd = savedGrid ? 21 : 30;
        const scrollHeight = await page.evaluate(() => document.scrollingElement.scrollHeight);
        if (savedGrid) {
          const savedSentinel = await savedLoader.evaluate(el => ({
            visibility: getComputedStyle(el).visibility,
            height: el.getBoundingClientRect().height,
          }));
          assert.equal(savedSentinel.visibility, 'hidden', 'Saved View more replaces the visible loader');
          assert.ok(savedSentinel.height > 0, 'The hidden Saved sentinel keeps its native intersection box');
        }
        await page.locator('[role="progressbar"]').evaluate((loader, bufferedEnd) => {
          window.appendNativeGridFixtureTiles = (start, end) => {
            const list = document.querySelector('#virtual-grid-panel, #grid-wrap');
            const rows = list.id === 'virtual-grid-panel';
            const template = list.querySelector(rows ? '.ig-grid-row' : '.tile-wrap');
            list.style.paddingBottom = '24000px';
            let index = start;
            while (index < end) {
              const item = template.cloneNode(true);
              for (const tile of item.querySelectorAll('[data-grid-tile]')) {
                tile.dataset.gridTile = index;
                tile.href = `/p/NEXT${index}/`;
                index++;
              }
              list.append(item);
            }
          };
          const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            window.appendNativeGridFixtureTiles(15, bufferedEnd);
          });
          observer.observe(loader);
        }, initialEnd);
        // Exercise the native observer at the scroll boundary without relying on shortcut focus.
        await page.evaluate(() => window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' }));
        await page.locator(`[data-grid-tile="${initialEnd - 1}"]`).waitFor({ state: 'attached' });
        assert.equal(await panel.locator('[data-grid-tile]:visible').count(), 12);
        assert.equal(await page.evaluate(() => document.scrollingElement.scrollHeight), scrollHeight,
          `${gridPath} native appends must leave the scrollbar at the first batch`);
        await gridMore.click();
        if (savedGrid) {
          await gGate.waitFor({ state: 'detached' });
          assert.equal(await panel.locator('[data-grid-tile]:visible').count(), initialEnd);
          assert.equal(await savedLoader.evaluate(el => getComputedStyle(el).visibility), 'visible',
            'Saved can show native loading while the next batch fills');
          await page.evaluate(start => window.appendNativeGridFixtureTiles(start, 30), initialEnd);
        }
        await gridMore.waitFor();
        await page.waitForFunction(() => document.querySelector('[data-finite-gate="instagram:grid"]')?.dataset.finiteGateShown === '24');
        assert.equal(await panel.locator('[data-grid-tile]:visible').count(), 24);
        if (savedGrid) {
          assert.equal(await savedLoader.evaluate(el => getComputedStyle(el).visibility), 'hidden');
          pass('Instagram Saved hides the idle loader without blocking native pagination');
        }
      }
    }

    await page.goto('https://www.instagram.com/alice/saved/');
    assert.equal(await page.getByRole('link', { name: 'All Posts' }).isVisible(), true);
    assert.equal(await page.locator('[data-finite-gate="instagram:grid"]').count(), 0);

    // Small user (4 posts): starts blank with Show posts, reveals all 4 posts on click, then hides View more since no more posts exist!
    await page.goto('https://www.instagram.com/smalluser/');
    await page.waitForSelector('[data-finite-gate="instagram:grid"]');
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 0);
    await page.locator('[data-finite-gate="instagram:grid"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(
      () => [...document.querySelectorAll('[data-grid-tile]')].filter(el => !el.closest('[data-volition-ig-masked]')).length === 4,
      null,
      { timeout: 30000 }
    );
    assert.equal(await page.locator('[data-grid-tile]:visible').count(), 4);
    assert.equal(await page.locator('[data-finite-gate="instagram:grid"]').count(), 0);
    pass('Instagram Search, Profiles, Saved All Posts, Tags & Locations start blank with Show posts and unlock 12 posts (4 rows) cleanly');

    // 5. Post comments stay 100% native Instagram (no duplicate Volition comment card).
    await page.goto('https://www.instagram.com/p/PHOTO/');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-finite-gate="instagram:comments"]').count(), 0);
    assert.equal(await page.locator('[data-test-ig-comment]:visible').count(), 10);
    assert.equal(await page.locator('#loc-link').isVisible(), true);
    pass('Instagram post comments stay native without a duplicate Volition comment gate');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} Instagram browser checks passed, no JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
