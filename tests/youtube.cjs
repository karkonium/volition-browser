const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext } = require('./chromium-helper.cjs');

const output = path.resolve(__dirname, '../preview');
fs.mkdirSync(output, { recursive: true });
const extension = path.resolve(__dirname, '../extension');

function cards(tag, prefix = 'V') {
  return Array.from({ length: 25 }, (_, i) => `<${tag} style="display:block;height:120px"><yt-lockup-view-model style="display:block"><a href="/watch?v=${prefix}${i}">Video ${i + 1}</a></yt-lockup-view-model></${tag}>`).join('');
}

function fixture(url) {
  const nav = '<ytd-mini-guide-entry-renderer><a href="/shorts/">Shorts sidebar</a></ytd-mini-guide-entry-renderer><nav style="height:40px"><a href="/">YouTube Home</a><a href="/results?search_query=test">Search</a></nav>';
  const continuation = '<ytd-continuation-item-renderer id="tail" style="display:block;height:300px">More results</ytd-continuation-item-renderer>';
  if (url.pathname.startsWith('/shorts')) {
    const base = Number(url.pathname.match(/S(\d+)/)?.[1] || 1);
    const shorts = Array.from({ length: 12 }, (_, i) => `<ytd-reel-video-renderer video-id="S${base + i}" style="display:block;height:600px;width:400px"><video style="width:400px;height:600px"></video><span>Short ${base + i}</span></ytd-reel-video-renderer>`).join('');
    return `<html><body style="margin:0">${nav}<div id="viewer" style="width:420px;height:600px;overflow:auto">${shorts}</div></body></html>`;
  }
  if (url.pathname === '/watch') {
    return `<html><body>${nav}<ytd-watch-flexy style="display:block"><main><div id="movie_player"><button id="player" onclick="this.dataset.playing='true'">Play video</button><button class="ytp-size-button" onclick="document.querySelector('ytd-watch-flexy').toggleAttribute('theater')">Theatre mode</button><button class="ytp-next-button" onclick="window.switched=true">Next video</button><button class="ytp-prev-button" onclick="window.switched=true">Previous video</button><a class="ytp-ce-element" href="/watch?v=END">End screen video</a><a class="ytp-videowall-still" href="/watch?v=END2">Video wall</a><button class="ytp-cards-button">Suggested video card</button></div><ytd-playlist-panel-renderer>${Array.from({ length: 30 }, (_, i) => `<div>Playlist item ${i}</div>`).join('')}</ytd-playlist-panel-renderer></main><aside id="related"><ytd-compact-video-renderer id="related-short"><a href="/shorts/HIDDEN">Short recommendation</a></ytd-compact-video-renderer>${cards('ytd-compact-video-renderer', 'R')}${continuation}</aside><ytd-comments><ytd-sort-filter-sub-menu-renderer><button id="sort-comments">Sort by</button><tp-yt-paper-listbox role="listbox" selected="0"><tp-yt-paper-item id="sort-top" role="option" aria-selected="true">Top comments</tp-yt-paper-item><tp-yt-paper-item id="sort-newest" role="option" aria-selected="false">Newest first</tp-yt-paper-item></tp-yt-paper-listbox></ytd-sort-filter-sub-menu-renderer><div id="comment-list">${Array.from({ length: 25 }, (_, i) => `<ytd-comment-thread-renderer style="display:block;height:80px">Comment ${i + 1}<a href="/watch?v=V1&lc=C${i}">Timestamp</a><button>Reply</button></ytd-comment-thread-renderer>`).join('')}</div>${continuation}</ytd-comments></ytd-watch-flexy></body></html>`;
  }
  if (url.pathname === '/feed/subscriptions') {
    // Realistic multi-ytd-browse SPA layout: hidden Home ytd-browse comes FIRST in the DOM!
    return `<html><body style="margin:0">${nav}<ytd-browse page-subtype="home" hidden>${cards('ytd-rich-item-renderer', 'HOME')}</ytd-browse><ytd-browse id="subs-browse" style="display:block">${cards('ytd-rich-item-renderer', 'SUB')}${continuation}</ytd-browse></body></html>`;
  }
  const search = url.pathname === '/results';
  const root = search ? 'ytd-search' : 'ytd-browse';
  const tag = search ? 'ytd-video-renderer' : 'ytd-rich-item-renderer';
  return `<html><body style="margin:0">${nav}<${root} style="display:block">${search ? '<ytm-shorts-lockup-view-model id="search-short"><a href="/shorts/SEARCH0">Search Short</a></ytm-shorts-lockup-view-model>' : url.pathname === '/' ? '<ytd-rich-item-renderer id="home-short"><a href="/shorts/HOME_SHORT">Home Short</a></ytd-rich-item-renderer>' : ''}${cards(tag)}${continuation}</${root}></body></html>`;
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'still-youtube-'));
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1280, height: 820 } });
  let checks = 0;
  const pass = message => { checks++; console.log('PASS: ' + message); };
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));

  try {
    await context.route('https://www.youtube.com/**', route => route.fulfill({ contentType: 'text/html', body: fixture(new URL(route.request().url())) }));
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const page = await context.newPage();

    // 1. Home hidden by default, Shorts hidden.
    await page.goto('https://www.youtube.com/');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelectorAll('ytd-rich-item-renderer[data-still-yt-overflow]').length === 5);
    assert.equal(await page.locator('ytd-browse').isVisible(), false);
    assert.equal(await page.locator('ytd-mini-guide-entry-renderer').isVisible(), false);
    pass('YouTube Home recommendations hidden by default and Shorts sidebar removed');

    // 2. Popup auto-selects YouTube tab!
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 408, height: 600 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#youtube-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#youtube-panel').isVisible(), true);
    pass('popup automatically selects YouTube tab when YouTube is open');

    // 3. Multi-ytd-browse SPA Subscriptions page targets the visible ytd-browse, NOT the hidden Home one!
    await page.goto('https://www.youtube.com/feed/subscriptions');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelectorAll('#subs-browse ytd-rich-item-renderer[data-still-yt-overflow]').length === 5);
    assert.equal(await page.locator('#subs-browse ytd-rich-item-renderer:not([data-still-yt-overflow])').count(), 20);
    assert.equal(await page.locator('#subs-browse [data-finite-gate="youtube:feed"]').isVisible(), true);
    pass('multi-ytd-browse Subscriptions page limits the active visible feed and embeds in-page Natural Stop card');

    // 4. Search Shorts open as normal /watch?v= URLs.
    await page.goto('https://www.youtube.com/results?search_query=test');
    await page.waitForFunction(() => document.querySelector('#search-short a').href.includes('/watch?v=SEARCH0'));
    assert.equal(await page.locator('[data-finite-gate="youtube:feed"]').isVisible(), true);
    await page.locator('#search-short a').click();
    await page.waitForURL('**/watch?v=SEARCH0');
    pass('Search Shorts rewrite to normal watch URLs and Search embeds in-page feed gate');

    // 5. Watch page: theatre mode, hidden in-player next/prev, 10 comments + embedded comment gate (10s -> 20s).
    await page.goto('https://www.youtube.com/watch?v=V1');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelector('ytd-watch-flexy').hasAttribute('theater'));
    await page.waitForFunction(() => document.querySelectorAll('ytd-comments [data-still-yt-overflow]').length === 15);
    assert.equal(await page.locator('ytd-comments ytd-comment-thread-renderer:not([data-still-yt-overflow])').count(), 10);
    const commentGate = page.locator('[data-finite-gate="youtube:comments"]');
    assert.equal(await commentGate.isVisible(), true);
    await commentGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('ytd-comments ytd-comment-thread-renderer:not([data-still-yt-overflow])').length === 20, null, { timeout: 14000 });
    const nextCommentBtn = await commentGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim());
    assert.match(nextCommentBtn, /Load 10 more.*20s/);
    pass('Watch page enters theatre mode, stops comments at 10, and embedded comment gate waits 10s then unlocks 20 with 20s next wait');

    // 6. Direct /shorts/S1 redirects to /watch?v=S1.
    await page.goto('https://www.youtube.com/shorts/S1');
    await page.waitForURL('**/watch?v=S1');
    pass('direct Shorts URL redirects to ordinary watch page');

    // 7. Popup fits 600px.
    await popup.bringToFront();
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.join(output, 'youtube-popup.png'), fullPage: true });
    pass('YouTube popup fits within 600px height');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} YouTube browser checks passed; no page JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
