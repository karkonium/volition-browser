(() => {
  'use strict';
  const FEED_BATCH = 10;
  const COMMENT_BATCH = 10;
  const Gate = FiniteFeedGate;

  let routeKey = '';
  let surface = 'other';
  let scheduled = false;
  let scanning = false;
  let disconnected = false;

  const admittedPosts = new Set();
  const admittedComments = new Set();
  const fallbackIds = new WeakMap();
  let nextFallbackId = 0;

  const feedGate = Gate.createGate({
    site: 'reddit',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: FEED_BATCH,
    onUnlock: () => schedule(),
  });

  const commentGate = Gate.createGate({
    site: 'reddit',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: COMMENT_BATCH,
    compact: true,
    onUnlock: () => schedule(),
  });

  function classify() {
    const path = location.pathname;
    if (/^\/(?:login|register|account|settings|prefs|chat|message|submit)(?:\/|$)/i.test(path)) return 'other';
    if (/^\/(?:r\/[^/]+\/|u(?:ser)?\/[^/]+\/)?comments\/[^/]+/i.test(path)) return 'comments';
    if (
      path === '/' ||
      /^\/(?:best|hot|new|top|rising|controversial|search)(?:\/|$)/i.test(path) ||
      /^\/r\/[^/]+(?:\/(?:hot|new|top|rising|best|controversial|search))?\/?$/i.test(path) ||
      /^\/u(?:ser)?\/[^/]+/i.test(path)
    ) {
      return 'feed';
    }
    return 'other';
  }

  function stableFallback(node, prefix) {
    if (!fallbackIds.has(node)) fallbackIds.set(node, `${prefix}-${++nextFallbackId}`);
    return fallbackIds.get(node);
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
    return node.textContent?.trim() ? stableFallback(node, 'rd-post') : '';
  }

  function commentId(node) {
    const explicit =
      node.getAttribute('thingid') ||
      node.getAttribute('data-fullname') ||
      node.getAttribute('id');
    if (explicit) return explicit;
    const link = node.querySelector('a[href*="/comments/"]')?.getAttribute('href');
    if (link) return link;
    return node.textContent?.trim() ? stableFallback(node, 'rd-comment') : '';
  }

  function findFeedPosts() {
    // Support modern shreddit (<article><shreddit-post> or standalone <shreddit-post>) and old.reddit.com.
    const selector = 'article:has(shreddit-post), shreddit-post, #siteTable > .thing.link, [data-testid="post-container"]';
    return [...document.querySelectorAll(selector)].filter(node => {
      if (node.closest('[data-finite-ui]')) return false;
      const parent = node.parentElement?.closest(selector);
      return !parent;
    });
  }

  function findTopLevelComments() {
    const shredditExplicit = [...document.querySelectorAll('shreddit-comment[depth="0"]')].filter(
      node => !node.closest('[data-finite-ui]')
    );
    if (shredditExplicit.length) return shredditExplicit;

    const shredditTop = [...document.querySelectorAll('shreddit-comment')].filter(
      node => !node.closest('[data-finite-ui]') && !node.parentElement?.closest('shreddit-comment')
    );
    if (shredditTop.length) return shredditTop;

    return [...document.querySelectorAll('.commentarea > .sitetable > .thing.comment')].filter(
      node => !node.closest('[data-finite-ui]')
    );
  }

  function cleanup() {
    for (const node of document.querySelectorAll('[data-finite-reddit-overflow],[data-finite-reddit-loader-hidden]')) {
      node.removeAttribute('data-finite-reddit-overflow');
      node.removeAttribute('data-finite-reddit-loader-hidden');
    }
    admittedPosts.clear();
    admittedComments.clear();
    feedGate.reset(FEED_BATCH);
    commentGate.reset(COMMENT_BATCH);
  }

  function checkRoute() {
    const next = classify();
    const key = location.pathname + location.search;
    if (key === routeKey && next === surface) return;
    cleanup();
    routeKey = key;
    surface = next;
    if (document.documentElement) document.documentElement.dataset.finiteRedditSurface = surface;
  }

  function scanFeed() {
    commentGate.mount(null, 0, false);
    const posts = findFeedPosts();
    const limit = feedGate.limit;
    let lastAdmitted = null;
    let overflow = 0;

    for (const post of posts) {
      const id = postId(post);
      if (!id) continue;
      if (!admittedPosts.has(id) && admittedPosts.size >= limit) {
        post.setAttribute('data-finite-reddit-overflow', '');
        post.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); });
        overflow++;
      } else {
        admittedPosts.add(id);
        post.removeAttribute('data-finite-reddit-overflow');
        lastAdmitted = post;
      }
    }

    const atLimit = admittedPosts.size >= limit;
    const loaderSelectors = [
      'shreddit-feed faceplate-partial[src*="feed"]',
      'shreddit-feed faceplate-partial[loading="lazy"]',
      'shreddit-feed-page-marker',
      '[data-testid="feed-loading-indicator"]',
      '#siteTable .nav-buttons .next-button',
      '.nav-buttons .next-button',
    ].join(',');
    for (const loader of document.querySelectorAll(loaderSelectors)) {
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-reddit-loader-hidden', atLimit);
    }

    feedGate.mount(lastAdmitted, admittedPosts.size, atLimit && (overflow > 0 || admittedPosts.size >= limit));
  }

  function scanComments() {
    feedGate.mount(null, 0, false);
    const comments = findTopLevelComments();
    const limit = commentGate.limit;
    let lastAdmitted = null;
    let overflow = 0;

    for (const comment of comments) {
      const id = commentId(comment);
      if (!id) continue;
      if (!admittedComments.has(id) && admittedComments.size >= limit) {
        comment.setAttribute('data-finite-reddit-overflow', '');
        overflow++;
      } else {
        admittedComments.add(id);
        comment.removeAttribute('data-finite-reddit-overflow');
        lastAdmitted = comment;
      }
    }

    const atLimit = admittedComments.size >= limit;
    const commentLoaderSelectors = [
      'shreddit-comment-tree > faceplate-partial',
      'shreddit-comment-tree > faceplate-batch > faceplate-partial',
      'shreddit-comment-tree faceplate-partial[src*="more-comments"]',
      '.commentarea > .sitetable > .morechildren',
    ].join(',');
    for (const loader of document.querySelectorAll(commentLoaderSelectors)) {
      // Keep reply loaders inside admitted comment threads usable.
      if (loader.closest('shreddit-comment:not([data-finite-reddit-overflow]), .thing.comment:not([data-finite-reddit-overflow])')) continue;
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-reddit-loader-hidden', atLimit);
    }

    commentGate.mount(lastAdmitted, admittedComments.size, atLimit && (overflow > 0 || admittedComments.size >= limit));
  }

  function scan() {
    if (scanning || disconnected || !document.documentElement) return;
    scanning = true;
    try {
      checkRoute();
      if (surface === 'feed') scanFeed();
      else if (surface === 'comments') scanComments();
      else {
        feedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
      }
    } finally {
      scanning = false;
    }
  }

  function schedule() {
    if (scheduled || disconnected) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 60);
  }

  document.addEventListener('play', event => {
    if (event.target instanceof HTMLMediaElement && event.target.closest('[data-finite-reddit-overflow]')) {
      event.target.pause();
    }
  }, true);

  globalThis.FiniteRedditCandidates = () => {
    if (surface === 'other') return [];
    return findFeedPosts()
      .filter(node => !node.hasAttribute('data-finite-reddit-overflow'))
      .map(element => ({ kind: 'redditPosts', id: postId(element), element }))
      .filter(item => item.id);
  };

  new MutationObserver(records => {
    if (records.some(r => !r.target.closest?.('[data-finite-ui]'))) schedule();
  }).observe(document, { childList: true, subtree: true });

  window.addEventListener('popstate', schedule);
  document.addEventListener('visibilitychange', schedule);
  setInterval(schedule, 500);
  schedule();
})();
