(() => {
  'use strict';
  const LIMIT = 20;
  const RECOMMENDATION_LIMIT = 5;
  const COMMENT_LIMIT = 10;
  const CARD = 'ytd-compact-video-renderer,ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-reel-item-renderer,ytd-channel-renderer,ytd-playlist-renderer,yt-lockup-view-model,ytd-backstage-post-thread-renderer,yt-shorts-lockup-view-model,ytm-shorts-lockup-view-model';

  const Gate = FiniteFeedGate;
  let access = StillYouTubePolicy.initialState();
  let accessRequest = false;
  let lastAccessCheck = 0;
  let routeKey = '';
  let surface = '';
  let scheduled = false;
  let disconnected = false;
  let scanning = false;
  let lastStatus = '';
  let theatreApplied = false;
  let theatreAttempts = 0;
  let theatreAttemptAt = 0;
  let budgets = new Map();
  let commentBatch = null;
  let commentSortSignature = null;
  let commentSortPending = null;
  let commentSortPendingAt = 0;
  let commentSortMenuOpenedAt = 0;
  let ignoreSortSelectionChange = false;
  const identified = new WeakMap();
  let nextId = 0;

  // Embedded in-page natural stop cards (10s -> 20s -> 40s).
  const feedGate = Gate.createGate({
    site: 'youtube',
    surface: 'feed',
    itemLabel: 'videos',
    batchSize: LIMIT,
    onUnlock: () => schedule(),
  });
  const relatedGate = Gate.createGate({
    site: 'youtube',
    surface: 'recommendations',
    itemLabel: 'recommendations',
    batchSize: RECOMMENDATION_LIMIT,
    compact: true,
    onUnlock: () => schedule(),
  });
  const commentGate = Gate.createGate({
    site: 'youtube',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: COMMENT_LIMIT,
    compact: true,
    onUnlock: () => schedule(),
  });

  function classify() {
    const path = location.pathname;
    if (/^\/shorts(?:\/|$)/.test(path)) return 'shorts';
    if (path === '/watch') return 'watch';
    if (path === '/results') return 'search';
    if (path === '/') return 'home';
    if (/^\/(?:@|channel\/|c\/|user\/)/.test(path)) return 'channel';
    if (/^\/feed\//.test(path)) return 'feed';
    return 'other';
  }

  function activeBrowse() {
    const all = [...document.querySelectorAll('ytd-browse')];
    return all.find(node => !node.hidden && getComputedStyle(node).display !== 'none') ||
      all.find(node => !node.hidden) ||
      all[0] ||
      null;
  }

  function activeSearch() {
    const all = [...document.querySelectorAll('ytd-search')];
    return all.find(node => !node.hidden) || all[0] || null;
  }

  function cleanup() {
    for (const name of ['overflow', 'continuation', 'empty-row', 'short-overflow', 'shorts-hidden']) {
      for (const node of document.querySelectorAll(`[data-still-yt-${name}]`)) {
        node.removeAttribute(`data-still-yt-${name}`);
      }
    }
    delete document.documentElement.dataset.stillYtLimit;
    feedGate.reset(LIMIT);
    relatedGate.reset(RECOMMENDATION_LIMIT);
    commentGate.reset(COMMENT_LIMIT);
  }

  function checkRoute() {
    const next = classify();
    const key = next === 'shorts' ? location.pathname : location.pathname + location.search;
    if (key === routeKey && next === surface) return;
    cleanup();
    routeKey = key;
    surface = next;
    theatreApplied = false;
    theatreAttempts = 0;
    theatreAttemptAt = 0;
    budgets = new Map();
    commentBatch = null;
    commentSortSignature = null;
    commentSortPending = null;
    commentSortPendingAt = 0;
    commentSortMenuOpenedAt = 0;
    ignoreSortSelectionChange = false;
    lastStatus = '';
  }

  function recommendationsOpen() { return access.until > Date.now(); }

  function applyRecommendationAccess() {
    if (!document.documentElement) return;
    const current = classify();
    document.documentElement.dataset.stillYtSurface = current;
    document.documentElement.dataset.stillYtRecommendations = recommendationsOpen() ? 'open' : 'closed';
    const browse = activeBrowse();
    for (const node of document.querySelectorAll('ytd-browse')) {
      node.toggleAttribute('data-still-yt-home', current === 'home' && node === browse);
    }
  }

  async function syncAccess() {
    if (accessRequest || disconnected) return;
    accessRequest = true;
    lastAccessCheck = Date.now();
    try {
      const result = await chrome.runtime.sendMessage({ type: 'GET_YOUTUBE_ACCESS' });
      if (result?.access) access = StillYouTubePolicy.normalize(result.access);
      applyRecommendationAccess();
      schedule();
    } catch (err) {
      if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
    } finally {
      accessRequest = false;
    }
  }

  function normalVideoURL(input) {
    let url;
    try { url = new URL(input, location.origin); } catch { return null; }
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) return null;
    const id = url.pathname.match(/^\/shorts\/([^/?#]+)\/?$/)?.[1];
    if (!id) return null;
    url.pathname = '/watch';
    url.searchParams.set('v', id);
    url.hash = '';
    return url.href;
  }

  function rewriteShortsLinks() {
    if (!['search', 'channel', 'feed'].includes(surface)) return;
    for (const link of document.querySelectorAll('a[href]')) {
      if (link.closest('ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, [data-still-yt-shorts-hidden]')) continue;
      const url = normalVideoURL(link.href);
      if (!url) continue;
      link.href = url;
      link.dataset.stillYtNormalShort = '';
    }
  }

  window.addEventListener('click', event => {
    const s = classify();
    if (!['search', 'channel', 'feed'].includes(s)) return;
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const url = normalVideoURL(link.href) || (link.hasAttribute('data-still-yt-normal-short') ? link.href : null);
    if (!url) return;
    link.href = url;
    event.stopImmediatePropagation();
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (link.target && link.target !== '_self')) return;
    event.preventDefault();
    location.assign(url);
  }, true);

  function hideRecommendedShorts(root) {
    if (!root) return;
    for (const node of root.querySelectorAll('[data-still-yt-shorts-hidden]')) {
      node.removeAttribute('data-still-yt-shorts-hidden');
    }
    for (const node of root.querySelectorAll('ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts],ytd-rich-section-renderer:has(a[href*="/shorts/"]),yt-shorts-lockup-view-model,ytm-shorts-lockup-view-model,ytd-reel-item-renderer')) {
      node.dataset.stillYtShortsHidden = '';
    }
    for (const card of outerCards(root, CARD)) {
      if (
        card.querySelector('a[href*="/shorts/"],yt-shorts-lockup-view-model,ytm-shorts-lockup-view-model') ||
        card.matches('yt-shorts-lockup-view-model,ytm-shorts-lockup-view-model,ytd-reel-item-renderer')
      ) {
        card.dataset.stillYtShortsHidden = '';
      }
    }
  }

  function contentId(node, seen) {
    if (node.matches('ytd-comment-thread-renderer')) {
      let realId = '';
      const explicit = node.getAttribute('comment-id') || node.dataset.commentId;
      if (explicit) {
        realId = `comment-${explicit}`;
      } else {
        for (const link of node.querySelectorAll('a[href]')) {
          try {
            const id = new URL(link.getAttribute('href'), location.origin).searchParams.get('lc');
            if (id) { realId = `comment-${id}`; break; }
          } catch {}
        }
      }
      if (realId) {
        const prev = identified.get(node);
        if (prev && prev !== realId && seen?.has(prev)) {
          seen.delete(prev);
          seen.add(realId);
        }
        identified.set(node, realId);
        return realId;
      }
      if (!node.textContent.trim()) return '';
      if (!identified.has(node)) identified.set(node, `comment-${++nextId}`);
      return identified.get(node);
    }

    let realId = node.getAttribute('video-id') || node.dataset.videoId || '';
    if (!realId) {
      for (const link of node.querySelectorAll('a[href]')) {
        try {
          const url = new URL(link.getAttribute('href'), location.origin);
          const id = url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|post)\/([^/?#]+)/)?.[1];
          if (id) { realId = id; break; }
        } catch {}
      }
    }
    if (realId) {
      const prev = identified.get(node);
      if (prev && prev !== realId && seen?.has(prev)) {
        seen.delete(prev);
        seen.add(realId);
      }
      identified.set(node, realId);
      return realId;
    }
    if (!node.textContent.trim() && !node.querySelector('img,video')) return '';
    if (!identified.has(node)) identified.set(node, `item-${++nextId}`);
    return identified.get(node);
  }

  function outerCards(root, selector) {
    return [...root.querySelectorAll(selector)].filter(node => {
      const parent = node.parentElement?.closest(selector);
      return !parent || !root.contains(parent);
    });
  }

  function beginCommentSort() {
    const root = document.querySelector('ytd-comments');
    if (!root || commentSortPending) return;
    const nodes = [...root.querySelectorAll('ytd-comment-thread-renderer')];
    commentSortPending = commentBatch
      ? { ...commentBatch }
      : { root, nodes: new Set(nodes), ids: new Set(nodes.map(n => contentId(n))), empty: !nodes.length };
    commentSortPendingAt = Date.now();
  }

  document.addEventListener('click', event => {
    if (classify() !== 'watch') return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[data-finite-ui]')) return;
    const control = target.closest('ytd-sort-filter-sub-menu-renderer,yt-sort-filter-sub-menu-renderer');
    const item = target.closest('tp-yt-paper-item,[role="option"],[role="menuitem"],[role="menuitemradio"]');
    const menuRecentlyOpened = Date.now() - commentSortMenuOpenedAt < 10000;
    const insideComments = !!control?.closest('ytd-comments');
    const insidePortal = !target.closest('ytd-comments') && !!target.closest('tp-yt-iron-dropdown, ytd-menu-popup-renderer');
    if (item && (insideComments || (menuRecentlyOpened && insidePortal))) {
      if (!item.matches('[aria-selected="true"],[aria-checked="true"],.iron-selected,[selected]')) {
        beginCommentSort();
        ignoreSortSelectionChange = true;
      }
      commentSortMenuOpenedAt = 0;
    } else if (insideComments) {
      commentSortMenuOpenedAt = Date.now();
    } else {
      commentSortMenuOpenedAt = 0;
    }
  }, true);

  function finiteComments(root) {
    if (!root) {
      commentGate.mount(null, 0, false);
      return 0;
    }
    const sort = root.querySelector('ytd-sort-filter-sub-menu-renderer,yt-sort-filter-sub-menu-renderer');
    const list = sort?.querySelector('tp-yt-paper-listbox,[role="listbox"]');
    const selected = sort?.querySelector('[aria-selected="true"],[aria-checked="true"],.iron-selected');
    const index = list?.getAttribute('selected');
    const signature = index !== null && index !== undefined
      ? `index:${index}`
      : selected?.textContent.trim() || sort?.querySelector('.selected-item')?.textContent.trim() || '';
    if (commentSortSignature !== null && signature !== commentSortSignature && signature) {
      if (ignoreSortSelectionChange) ignoreSortSelectionChange = false;
      else beginCommentSort();
    }
    commentSortSignature = signature;

    if (commentSortPending) {
      const pending = commentSortPending;
      const nodes = [...root.querySelectorAll('ytd-comment-thread-renderer')];
      if (!nodes.length) { pending.empty = true; return 0; }
      const changed =
        pending.empty ||
        root !== pending.root ||
        nodes.every(node => !pending.nodes.has(node)) ||
        nodes.some(node => !pending.ids.has(contentId(node)));
      const timedOut = Date.now() - commentSortPendingAt > 8000;
      if (!changed && !timedOut) return budgets.get('comments')?.size || 0;
      budgets.delete('comments');
      commentSortPending = null;
      commentSortPendingAt = 0;
      ignoreSortSelectionChange = false;
      commentGate.reset(COMMENT_LIMIT);
      for (const node of root.querySelectorAll('[data-still-yt-overflow],[data-still-yt-continuation]')) {
        node.removeAttribute('data-still-yt-overflow');
        node.removeAttribute('data-still-yt-continuation');
      }
    }

    const result = finite(root, 'comments', 'ytd-comment-thread-renderer', commentGate.limit, commentGate, true);
    const nodes = [...root.querySelectorAll('ytd-comment-thread-renderer')];
    commentBatch = { root, nodes: new Set(nodes), ids: new Set(nodes.map(n => contentId(n))), empty: !nodes.length };
    return result;
  }

  function finite(root, name, selector, limit, gate = null, showGate = true) {
    if (!root) {
      gate?.mount(null, 0, false);
      return 0;
    }
    let seen = budgets.get(name);
    if (!seen) { seen = new Set(); budgets.set(name, seen); }
    const admitted = [];
    let overflowCount = 0;
    for (const card of outerCards(root, selector)) {
      if (card.closest('[data-still-yt-shorts-hidden]')) continue;
      const id = contentId(card, seen);
      if (!id) continue;
      if (!seen.has(id) && seen.size >= limit) {
        card.dataset.stillYtOverflow = '';
        card.querySelectorAll('video').forEach(video => video.pause());
        overflowCount++;
      } else {
        seen.add(id);
        delete card.dataset.stillYtOverflow;
        admitted.push(card);
      }
    }

    const atLimit = seen.size >= limit;
    for (const node of root.querySelectorAll('ytd-continuation-item-renderer')) {
      if (name === 'comments' && node.closest('ytd-comment-thread-renderer')) continue;
      node.toggleAttribute('data-still-yt-continuation', atLimit);
    }
    for (const row of root.querySelectorAll('ytd-rich-grid-row')) {
      const cards = [...row.querySelectorAll('ytd-rich-item-renderer')];
      row.toggleAttribute(
        'data-still-yt-empty-row',
        atLimit && cards.length > 0 && cards.every(card => card.hasAttribute('data-still-yt-overflow') || card.hasAttribute('data-still-yt-shorts-hidden'))
      );
    }

    if (gate) {
      const lastCard = admitted.at(-1) || null;
      const anchor = lastCard?.closest('ytd-rich-grid-row') || lastCard;
      gate.mount(anchor, seen.size, showGate && atLimit && admitted.length > 0 && (overflowCount > 0 || !!root.querySelector('ytd-continuation-item-renderer') || seen.size >= limit));
    }

    return seen.size;
  }

  async function publish(count, secondary = 0) {
    if (document.visibilityState !== 'visible' || surface === 'other') return;
    const status = {
      surface,
      count,
      limit: surface === 'watch' ? relatedGate.limit : feedGate.limit,
      secondary,
      secondaryLimit: commentGate.limit,
    };
    const next = JSON.stringify(status);
    if (next === lastStatus) return;
    lastStatus = next;
    try {
      await chrome.runtime.sendMessage({ type: 'YOUTUBE_STATUS', status });
    } catch (err) {
      if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
    }
  }

  function defaultTheatre() {
    if (theatreApplied || document.fullscreenElement) return;
    const watch = document.querySelector('ytd-watch-flexy');
    if (!watch || watch.hidden) return;
    if (watch.hasAttribute('theater')) { theatreApplied = true; return; }
    const button = watch.querySelector('.ytp-size-button') || document.querySelector('#movie_player .ytp-size-button');
    if (!button || button.disabled || theatreAttempts >= 3 || Date.now() - theatreAttemptAt < 1000) return;
    theatreAttempts++;
    theatreAttemptAt = Date.now();
    button.click();
    if (watch.hasAttribute('theater')) theatreApplied = true;
  }

  const playerNavigation = '#movie_player .ytp-next-button,#movie_player .ytp-prev-button,#movie_player .ytp-ce-element,#movie_player .ytp-endscreen-content,#movie_player .ytp-videowall-still,#movie_player .ytp-autonav-endscreen-upnext-container,#movie_player .ytp-cards-button,#movie_player .ytp-cards-teaser,#movie_player .ytp-cards';
  document.addEventListener('click', event => {
    if (classify() === 'watch' && event.target.closest?.(playerNavigation)) block(event);
  }, true);

  window.addEventListener('keydown', event => {
    if (classify() !== 'watch' || event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')) return;
    if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && ['n', 'p'].includes(event.key.toLowerCase())) {
      block(event);
    }
  }, true);

  function scan() {
    if (scanning || disconnected || !document.documentElement) return;
    scanning = true;
    try {
      checkRoute();
      applyRecommendationAccess();
      rewriteShortsLinks();
      if (surface === 'shorts') {
        const directUrl = normalVideoURL(location.href);
        if (directUrl) {
          location.replace(directUrl);
        } else {
          // Handle bare /shorts/ root by redirecting active video or returning home.
          const activeShort = document.querySelector('ytd-reel-video-renderer[is-active], ytd-reel-video-renderer');
          const id = activeShort?.getAttribute('video-id') || activeShort?.dataset?.videoId;
          if (id) location.replace(`${location.origin}/watch?v=${encodeURIComponent(id)}`);
        }
      } else if (surface === 'watch') {
        feedGate.mount(null, 0, false);
        defaultTheatre();
        const related = document.querySelector('ytd-watch-flexy #related, #related');
        hideRecommendedShorts(related);
        const count = finite(related, 'related', 'ytd-compact-video-renderer,yt-lockup-view-model,ytd-video-renderer', relatedGate.limit, relatedGate, recommendationsOpen());
        const comments = document.querySelector('ytd-comments');
        const secondary = finiteComments(comments);
        void publish(count, secondary);
      } else if (surface !== 'other') {
        relatedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
        const root = surface === 'search' ? activeSearch() : activeBrowse();
        if (surface === 'home') hideRecommendedShorts(root);
        const showFeedGate = surface !== 'home' || recommendationsOpen();
        const count = finite(root, 'feed', CARD, feedGate.limit, feedGate, showFeedGate);
        void publish(count);
      } else {
        feedGate.mount(null, 0, false);
        relatedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
      }
    } finally {
      scanning = false;
    }
  }

  function schedule() {
    if (scheduled || disconnected) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 80);
  }

  function block(event) { event.preventDefault(); event.stopImmediatePropagation(); }

  document.addEventListener('yt-navigate-finish', schedule);
  window.addEventListener('popstate', schedule);
  document.addEventListener('visibilitychange', () => { lastStatus = ''; schedule(); });
  new MutationObserver(records => {
    if (records.some(r => !r.target.closest?.('[data-finite-ui]'))) schedule();
  }).observe(document, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== 'YOUTUBE_NEW_BATCH' || sender.id !== chrome.runtime.id) return;
    respond({ ok: true });
    history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    location.reload();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.youtubeAccess) {
      access = StillYouTubePolicy.normalize(changes.youtubeAccess.newValue);
      applyRecommendationAccess();
      schedule();
    }
  });

  setInterval(() => {
    if (disconnected) return;
    applyRecommendationAccess();
    if (access.readyAt && Date.now() >= access.readyAt && Date.now() - lastAccessCheck > 900) void syncAccess();
    schedule();
  }, 500);

  applyRecommendationAccess();
  void syncAccess();
  schedule();
})();
