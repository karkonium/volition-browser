const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchExtensionContext, getExtensionWorker } = require('./chromium-helper.cjs');

const output = path.resolve(__dirname, '../preview');
fs.mkdirSync(output, { recursive: true });
const extension = path.resolve(__dirname, '../extension');

function cards(tag, count, startIdx = 0, prefix = 'V') {
  return Array.from({ length: count }, (_, i) => {
    const idx = startIdx + i;
    return `<${tag} data-test-card="${idx}" style="display:block;height:100px"><yt-lockup-view-model style="display:block"><a href="/watch?v=${prefix}${idx}">Video ${idx + 1}</a></yt-lockup-view-model></${tag}>`;
  }).join('');
}

function fixture(url) {
  const nav = '<ytd-mini-guide-entry-renderer><a href="/shorts/">Shorts sidebar</a></ytd-mini-guide-entry-renderer><nav style="height:40px"><a href="/">YouTube Home</a><a href="/results?search_query=test">Search</a></nav>';
  const continuation = '<ytd-continuation-item-renderer id="tail" style="display:block;height:300px">More results</ytd-continuation-item-renderer>';
  if (url.pathname.startsWith('/shorts')) {
    return `<html><body>${nav}<ytd-reel-video-renderer video-id="S1"></ytd-reel-video-renderer></body></html>`;
  }
  if (url.pathname === '/watch') {
    return `<html><body>${nav}<ytd-watch-flexy style="display:block"><main><div id="movie_player"><button id="player" onclick="this.dataset.playing='true'">Play video</button><button class="ytp-size-button" onclick="document.querySelector('ytd-watch-flexy').toggleAttribute('theater')">Theatre</button><button class="ytp-next-button" onclick="window.switched=true">Next</button></div></main><aside id="related"><ytd-compact-video-renderer id="related-short"><a href="/shorts/HIDDEN">Short rec</a></ytd-compact-video-renderer><div id="related-list">${cards('ytd-compact-video-renderer', 16, 0, 'R')}</div>${continuation}</aside><ytd-comments><div id="comment-list">${Array.from({ length: 16 }, (_, i) => `<ytd-comment-thread-renderer data-test-yt-comment="${i}" style="display:block;height:70px">Comment ${i + 1}<a href="/watch?v=V1&lc=C${i}">Timestamp</a></ytd-comment-thread-renderer>`).join('')}</div>${continuation}</ytd-comments></ytd-watch-flexy></body></html>`;
  }
  if (url.pathname === '/feed/subscriptions') {
    return `<html><body style="margin:0">${nav}<ytd-browse page-subtype="home" hidden>${cards('ytd-rich-item-renderer', 8, 0, 'HOME')}</ytd-browse><ytd-browse id="subs-browse" style="display:block">${cards('ytd-rich-item-renderer', 15, 0, 'SUB')}${continuation}</ytd-browse></body></html>`;
  }
  if (url.pathname === '/' && url.searchParams.has('wrapped')) {
    return `<html><head><style>
      ytd-rich-grid-renderer { display:block; container-type:inline-size; overflow:clip; }
      #contents { display:flex; flex-wrap:wrap; }
      ytd-rich-item-renderer { flex:0 0 33.33%; overflow:hidden; }
      @container (max-width: 800px) { ytd-rich-item-renderer { flex-basis:50%; } }
    </style></head><body style="margin:0">${nav}<ytd-browse page-subtype="home" style="display:block">
      <ytd-rich-grid-renderer><div id="contents">${cards('ytd-rich-item-renderer', 30)}</div>${continuation}</ytd-rich-grid-renderer>
    </ytd-browse></body></html>`;
  }
  const search = url.pathname === '/results';
  const root = search ? 'ytd-search' : 'ytd-browse';
  const tag = search ? 'ytd-video-renderer' : 'ytd-rich-item-renderer';
  return `<html><body style="margin:0">${nav}<${root} ${url.pathname === '/' ? 'page-subtype="home"' : ''} style="display:block"><div id="grid">${search ? '<ytm-shorts-lockup-view-model id="search-short"><a href="/shorts/SEARCH0">Search Short</a></ytm-shorts-lockup-view-model>' : url.pathname === '/' ? '<ytd-rich-item-renderer id="home-short"><a href="/shorts/HOME_SHORT">Home Short</a></ytd-rich-item-renderer>' : ''}${cards(tag, 18)}</div>${continuation}</${root}></body></html>`;
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'volition-youtube-'));
  const context = await launchExtensionContext(profile, extension, { viewport: { width: 1280, height: 820 } });
  let checks = 0;
  const pass = message => { checks++; console.log('PASS: ' + message); };
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));

  try {
    await context.route('https://www.youtube.com/**', route => {
      const url = new URL(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: fixture(url) });
    });
    const page = await context.newPage();

    // 1. YouTube Home starts BLANK with "Show videos", then unlocks 12 videos + "View more", then next batch!
    await page.goto('https://www.youtube.com/');
    await page.bringToFront();
    await page.waitForSelector('[data-finite-gate="youtube:feed"]');
    assert.equal(await page.evaluate(() => Boolean(window.__volitionScrollGateInstalled)), false);
    const worker = await getExtensionWorker(context);
    const id = new URL(worker.url()).host;
    const homeGate = page.locator('[data-finite-gate="youtube:feed"]');
    assert.equal(await page.locator('ytd-rich-item-renderer[data-test-card]:visible').count(), 0, 'YouTube Home must start blank');
    assert.equal(await homeGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show videos');

    await homeGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('ytd-rich-item-renderer[data-test-card]:not([data-still-yt-overflow])').length === 12);
    assert.equal(await page.locator('ytd-rich-item-renderer[data-test-card]:visible').count(), 12);
    assert.equal(await page.locator('#home-short').isVisible(), false);
    assert.equal(await page.locator('ytd-mini-guide-entry-renderer').isVisible(), false);
    assert.equal(await homeGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'View more');

    await homeGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('ytd-rich-item-renderer[data-test-card]:not([data-still-yt-overflow])').length === 18);
    assert.equal(await page.locator('ytd-rich-item-renderer[data-test-card]:visible').count(), 18);
    pass('YouTube Home starts blank with Show videos, unlocks 12 videos, and loads next batch on View more');

    await page.goto('https://www.youtube.com/?wrapped=1');
    await homeGate.getByRole('button', { name: /^Show videos/ }).click();
    const homeMore = homeGate.getByRole('button', { name: /^View more/ });
    await homeMore.waitFor();
    const wraps = await homeGate.evaluate(gate => ({
      insideVideo: Boolean(gate.closest('ytd-rich-item-renderer')),
      top: gate.getBoundingClientRect().top,
      gridBottom: document.querySelector('ytd-rich-grid-renderer').getBoundingClientRect().bottom,
    }));
    assert.equal(wraps.insideVideo, false, 'The pause card must stay out of the clipped video tile');
    assert.ok(wraps.top >= wraps.gridBottom, 'The pause card must sit beneath the video grid');
    const reusedTile = page.locator('ytd-rich-item-renderer[data-test-card="11"]');
    await reusedTile.locator('a').evaluate(link => { link.href = '/watch?v=REPLACEMENT'; });
    await reusedTile.waitFor({ state: 'hidden' });
    assert.equal(await homeGate.getAttribute('data-finite-gate-shown'), '12');
    await reusedTile.locator('a').evaluate(link => { link.href = '/watch?v=V11'; });
    await reusedTile.waitFor({ state: 'visible' });
    pass('YouTube Home applies the batch limit when a video is replaced in an admitted tile');
    await page.setViewportSize({ width: 760, height: 510 });
    await page.keyboard.press('Control+End');
    await homeMore.click();
    await page.waitForFunction(() => document.querySelectorAll('ytd-rich-item-renderer[data-test-card]:not([data-still-yt-overflow])').length === 24);
    assert.equal(await page.locator('ytd-rich-item-renderer[data-test-card]:visible').count(), 24);
    await page.setViewportSize({ width: 1280, height: 820 });
    pass('YouTube Home keeps View more outside the clipped responsive grid and clickable after resize');

    // 2. Watch page: #related sidebar starts BLANK ("Show videos") -> unlocks 12, while comments cap at 12 + View more!
    await page.goto('https://www.youtube.com/watch?v=V1');
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelector('ytd-watch-flexy').hasAttribute('theater'));
    await page.waitForSelector('[data-finite-gate="youtube:recommendations"]');
    await page.waitForSelector('[data-finite-gate="youtube:comments"]');

    const relGate = page.locator('[data-finite-gate="youtube:recommendations"]');
    assert.equal(await page.locator('#related ytd-compact-video-renderer[data-test-card]:visible').count(), 0, 'Watch #related must start blank');
    assert.equal(await relGate.evaluate(el => el.shadowRoot.querySelector('.label').textContent.trim()), 'Show videos');

    await relGate.evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('#related ytd-compact-video-renderer[data-test-card]:not([data-still-yt-overflow])').length === 12);
    assert.equal(await page.locator('#related ytd-compact-video-renderer[data-test-card]:visible').count(), 12);
    assert.equal(await page.locator('#related-short').isVisible(), false);

    assert.equal(await page.locator('ytd-comments [data-test-yt-comment]:visible').count(), 12);
    await page.locator('[data-finite-gate="youtube:comments"]').evaluate(el => el.shadowRoot.querySelector('[data-role="action"]').click());
    await page.waitForFunction(() => document.querySelectorAll('ytd-comments [data-test-yt-comment]:not([data-still-yt-overflow])').length === 16);
    assert.equal(await page.locator('ytd-comments [data-test-yt-comment]:visible').count(), 16);
    pass('Watch page starts #related blank with Show videos (12 per click) & gates comments at 12');

    // 3. Multi-ytd-browse Subscriptions page caps at 12 videos cleanly.
    await page.goto('https://www.youtube.com/feed/subscriptions');
    await page.waitForSelector('[data-finite-gate="youtube:feed"]');
    assert.equal(await page.locator('#subs-browse ytd-rich-item-renderer:visible').count(), 12);
    pass('multi-ytd-browse Subscriptions page caps at 12 videos cleanly');

    // 4. Direct /shorts/S1 redirects to /watch?v=S1.
    await page.goto('https://www.youtube.com/shorts/S1');
    await page.waitForURL('**/watch?v=S1');
    pass('direct Shorts URL redirects to watch page');

    // 5. Popup auto-selects YouTube tab, fits <= 600px.
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 600 });
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForFunction(() => document.querySelector('#youtube-tab').getAttribute('aria-selected') === 'true');
    assert.equal(await popup.locator('#youtube-panel button').count(), 0);
    assert.match(await popup.locator('#yt-feed-wait').textContent(), /^View more · Next/);
    assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.screenshot({ path: path.join(output, 'volition-youtube-popup.png'), fullPage: true });
    pass('Volition popup auto-selects YouTube tab cleanly');

    assert.deepEqual(errors, []);
    console.log(`\n${checks} YouTube browser checks passed; no page JavaScript errors.`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
