/* Infinite-scroll eliminator for Reddit by Volition:
 * Preserves Reddit's initial rendered batch across Home, Subreddits, User Saved/Submitted,
 * old.reddit.com, and Comments, then replaces endless loading with a seamless "View more" card.
 */
(() => {
  'use strict';

  const Gate = globalThis.FiniteFeedGate;
  if (!Gate) return;

  const getItemId = Gate.createIdResolver('rd');

  let routeKey = '';
  let surface = 'other';
  let scheduled = false;
  let scanning = false;
  let disconnected = false;
  let classicRequest = null;

  const OFF_FEED = [
    'recent-posts',
    '[data-testid="recent-posts"]',
    '[aria-label*="Recent posts" i]',
    'aside',
    '[role="complementary"]',
    '#right-sidebar-container',
    'left-nav-container',
    '[aria-label*="highlight" i]',
  ].join(',');

  function setRedditBlank(active) {
    const html = document.documentElement;
    if (!html) return;
    if (active) html.dataset.finiteRedditBlank = 'true';
    else delete html.dataset.finiteRedditBlank;
  }

  function classify() {
    const path = location.pathname;
    if (/^\/(?:login|register|account|settings|prefs|chat|message|submit)(?:\/|$)/i.test(path)) return 'other';
    if (/^\/(?:r\/[^/]+\/|u(?:ser)?\/[^/]+\/)?comments\/[^/]+/i.test(path)) return 'comments';
    if (
      path === '/' ||
      /^\/(?:best|hot|new|top|rising|controversial|search|explore)(?:\/|$)/i.test(path) ||
      /^\/r\/[^/]+(?:\/(?:hot|new|top|rising|best|controversial|search))?\/?$/i.test(path) ||
      /^\/m\/[^/]+(?:\/.*)?$/i.test(path) ||
      /^\/u(?:ser)?\/[^/]+/i.test(path)
    ) {
      return 'feed';
    }
    return 'other';
  }

  // Zero-flash blank flag applied immediately at document_start (0ms) on Reddit feeds!
  if (classify() === 'feed') {
    setRedditBlank(true);
  }

  function postId(node) {
    const inner = node.matches('shreddit-post') ? node : node.querySelector('shreddit-post');
    const explicit =
      inner?.getAttribute('id') ||
      node.getAttribute('data-fullname') ||
      node.getAttribute('id') ||
      inner?.getAttribute('permalink');
    if (explicit && /^t3_|^\/r\//.test(explicit)) return explicit;
    const link = node.querySelector('a[href*="/comments/"]')?.getAttribute('href');
    const match = link?.match(/\/comments\/([^/?#]+)/);
    if (match) return `t3_${match[1]}`;
    if (explicit) return explicit;
    return node.textContent?.trim() ? getItemId(node) : '';
  }

  function commentId(node) {
    const explicit =
      node.getAttribute('thingid') ||
      node.getAttribute('data-fullname') ||
      node.getAttribute('id');
    if (explicit) return explicit;
    const link = node.querySelector('a[href*="/comments/"]')?.getAttribute('href');
    const match = link?.match(/\/comments\/[^/]+\/[^/]+\/([^/?#]+)/);
    if (match) return `t1_${match[1]}`;
    return node.textContent?.trim() ? getItemId(node) : '';
  }

  function feedRoot() {
    return document.querySelector('shreddit-feed') ||
      document.querySelector('#siteTable') ||
      document.querySelector('main') ||
      null;
  }

  function findFeedPosts(root) {
    if (!root) return [];
    const selector = 'article:has(shreddit-post), shreddit-post, #siteTable > .thing.link, [data-testid="post-container"]';
    return [...root.querySelectorAll(selector)].filter(node => {
      if (node.closest(OFF_FEED)) return false;
      if (node.matches('shreddit-ad-post, [promoted], .promoted')) return false;
      if (node.querySelector('shreddit-ad-post')) return false;
      const parent = node.parentElement?.closest(selector);
      return !parent || !root.contains(parent);
    });
  }

  function findTopLevelComments(root) {
    const scope = root || document;
    const shredditExplicit = [...scope.querySelectorAll('shreddit-comment[depth="0"]')].filter(
      node => !node.closest('[data-finite-ui]')
    );
    if (shredditExplicit.length) return shredditExplicit;

    const shredditTop = [...scope.querySelectorAll('shreddit-comment')].filter(
      node => !node.closest('[data-finite-ui]') && !node.parentElement?.closest('shreddit-comment')
    );
    if (shredditTop.length) return shredditTop;

    return [...scope.querySelectorAll('.commentarea > .sitetable > .thing.comment')].filter(
      node => !node.closest('[data-finite-ui]')
    );
  }

  function directChildOf(container, node) {
    if (!container || !node || !container.contains(node)) return node;
    let cur = node;
    while (cur.parentElement && cur.parentElement !== container) cur = cur.parentElement;
    return cur;
  }

  const FEED_LOADER_SEL = [
    'shreddit-feed faceplate-partial[src*="feed"]',
    'shreddit-feed faceplate-partial[src*="more-posts"]',
    'shreddit-feed faceplate-partial[loading="lazy"]',
    'shreddit-feed-page-marker',
    '[data-testid="feed-loading-indicator"]',
    '#siteTable .nav-buttons .next-button',
    '.nav-buttons .next-button',
  ].join(',');

  const COMMENT_LOADER_SEL = [
    'shreddit-comment-tree > faceplate-partial',
    'shreddit-comment-tree > faceplate-batch > faceplate-partial',
    'shreddit-comment-tree faceplate-partial[src*="more-comments"]',
    '.commentarea > .sitetable > .morechildren',
  ].join(',');

  function hasFeedLoader(root) {
    return !!(root?.querySelector(FEED_LOADER_SEL) || document.querySelector('#siteTable .nav-buttons .next-button a[href]'));
  }

  function hasCommentLoader(root) {
    for (const loader of (root || document).querySelectorAll(COMMENT_LOADER_SEL)) {
      if (!loader.closest('shreddit-comment:not([data-finite-reddit-overflow]), .thing.comment:not([data-finite-reddit-overflow])')) {
        return true;
      }
    }
    return false;
  }

  function syncFeedLoaders(locked) {
    for (const loader of document.querySelectorAll(FEED_LOADER_SEL)) {
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-reddit-loader-hidden', locked);
    }
  }

  function syncCommentLoaders(locked) {
    for (const loader of document.querySelectorAll(COMMENT_LOADER_SEL)) {
      if (loader.closest('shreddit-comment:not([data-finite-reddit-overflow]), .thing.comment:not([data-finite-reddit-overflow])')) continue;
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-reddit-loader-hidden', locked);
    }
  }

  async function loadNextOldRedditPage() {
    const siteTable = document.querySelector('#siteTable');
    const nextAnchor = siteTable?.querySelector('.nav-buttons .next-button a[href]');
    if (!nextAnchor || nextAnchor.origin !== location.origin || classicRequest) return;

    const controller = new AbortController();
    const pageUrl = location.href;
    const isCurrent = () => classicRequest === controller && siteTable.isConnected && location.href === pageUrl;
    classicRequest = controller;
    feedGate.setLoading(true);
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(nextAnchor.href, { credentials: 'same-origin', redirect: 'error', signal: controller.signal });
      if (!res.ok) throw new Error('Unable to load the next Reddit page');
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      if (!isCurrent()) return;
      const nextPage = doc.querySelector('#siteTable');
      if (!nextPage) throw new Error('Missing Reddit feed');

      const nextHref = nextPage.querySelector('.nav-buttons .next-button a[href]')?.getAttribute('href');
      const nextUrl = nextHref ? new URL(nextHref, res.url) : null;
      if (nextUrl && (nextUrl.origin !== location.origin || nextUrl.href === nextAnchor.href)) {
        throw new Error('Invalid Reddit pagination cursor');
      }

      const existing = new Set(findFeedPosts(siteTable).map(postId));
      const navButtons = siteTable.querySelector('.nav-buttons');
      for (const thing of nextPage.querySelectorAll(':scope > .thing.link')) {
        const key = postId(thing);
        if (!key || existing.has(key)) continue;
        existing.add(key);
        const imported = document.importNode(thing, true);
        if (navButtons) navButtons.insertAdjacentElement('beforebegin', imported);
        else siteTable.append(imported);
      }
      if (nextUrl) nextAnchor.href = nextUrl.href;
      else nextAnchor.closest('.next-button')?.remove();
      feedGate.setRetry(null);
    } catch {
      if (isCurrent()) feedGate.setRetry(() => void loadNextOldRedditPage());
    } finally {
      clearTimeout(timeout);
      if (classicRequest === controller) {
        classicRequest = null;
        feedGate.setLoading(false);
        schedule(true);
      }
    }
  }

  const STEP = 12;
  let feedTracker = null;
  let commentTracker = null;

  const feedGate = Gate.createGate({
    site: 'reddit',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => feedTracker?.unlock(),
  });

  const commentGate = Gate.createGate({
    site: 'reddit',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: STEP,
    initialLimit: STEP,
    continueLabel: 'View more',
    compact: true,
    onUnlock: () => commentTracker?.unlock(),
  });

  feedTracker = Gate.createBatchTracker({
    gate: feedGate,
    getRoot: feedRoot,
    collectItems: findFeedPosts,
    getKey: postId,
    overflowAttr: 'data-finite-reddit-overflow',
    cutoffAttr: 'data-finite-reddit-cutoff',
    slotForItem: directChildOf,
    stepSize: STEP,
    initialBlank: true,
    onBlankChange: active => setRedditBlank(active && surface === 'feed'),
    isEndless: () => !document.querySelector('#siteTable'),
    minItemsForGate: Infinity,
    hasDomLoader: hasFeedLoader,
    onItemHide: post => post.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); }),
    onLockChange: locked => syncFeedLoaders(locked),
    onBeforeUnlock: () => {
      syncFeedLoaders(false);
      if (document.querySelector('#siteTable .nav-buttons .next-button a[href]')) {
        void loadNextOldRedditPage();
      }
    },
  });

  commentTracker = Gate.createBatchTracker({
    gate: commentGate,
    getRoot: () => document.querySelector('shreddit-comment-tree') || document.querySelector('.commentarea') || document.querySelector('main') || document.body,
    collectItems: findTopLevelComments,
    getKey: commentId,
    overflowAttr: 'data-finite-reddit-overflow',
    stepSize: STEP,
    isEndless: false,
    minItemsForGate: 5,
    hasDomLoader: hasCommentLoader,
    holdPageFeed: () => surface === 'comments',
    onLockChange: locked => syncCommentLoaders(locked),
    onBeforeUnlock: root => {
      syncCommentLoaders(false);
      const oldMore = root?.querySelector('.morechildren a');
      oldMore?.click();
    },
  });

  function cleanup() {
    classicRequest?.abort();
    classicRequest = null;
    feedTracker.reset(true);
    commentTracker.reset(false);
    setRedditBlank(false);
    syncFeedLoaders(false);
    syncCommentLoaders(false);
    Gate.holdFeed(false);
  }

  function checkRoute() {
    const next = classify();
    const key = location.pathname + location.search;
    if (key === routeKey && next === surface) return;
    cleanup();
    routeKey = key;
    surface = next;
    if (surface === 'feed') setRedditBlank(true);
    if (document.documentElement) document.documentElement.dataset.finiteRedditSurface = surface;
  }

  function scan() {
    if (scanning || disconnected || !document.body) return;
    scanning = true;
    try {
      checkRoute();
      if (surface === 'feed') {
        commentGate.mount(null, 0, false);
        feedTracker.update();
      } else if (surface === 'comments') {
        setRedditBlank(false);
        feedGate.mount(null, 0, false);
        commentTracker.update();
      } else {
        setRedditBlank(false);
        feedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
        Gate.holdFeed(false);
      }
    } finally {
      scanning = false;
    }
  }

  function schedule(immediate = false) {
    if (disconnected) return;
    if (immediate) {
      scheduled = false;
      scan();
      return;
    }
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      scan();
    });
  }

  document.addEventListener('play', event => {
    if (
      event.target instanceof HTMLMediaElement &&
      (event.target.closest('[data-finite-reddit-overflow]') || event.target.closest('[data-finite-reddit-cutoff] ~ *'))
    ) {
      event.target.pause();
    }
  }, true);

  globalThis.FiniteRedditCandidates = () => {
    if (surface === 'other') return [];
    if (surface === 'feed' && feedTracker.limit === 0) return [];
    const root = surface === 'feed' ? feedRoot() : document.querySelector('main') || document;
    return findFeedPosts(root)
      .filter(node => !node.hasAttribute('data-finite-reddit-overflow') && !node.closest('[data-finite-reddit-cutoff] ~ *'))
      .map(element => ({ kind: 'redditPosts', id: postId(element), element }))
      .filter(item => item.id);
  };

  new MutationObserver(records => {
    if (records.some(r => !(r.target instanceof Element && r.target.closest?.('[data-finite-ui]')))) schedule(false);
  }).observe(document.documentElement || document, {
    childList: true, subtree: true, attributeFilter: ['id', 'data-fullname', 'permalink', 'thingid', 'href'],
  });

  window.addEventListener('popstate', () => schedule(true));
  document.addEventListener('visibilitychange', () => schedule(false));
  setInterval(() => {
    if (location.pathname + location.search !== routeKey) schedule(true);
  }, 400);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true });
  } else {
    schedule(true);
  }
})();
