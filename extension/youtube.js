/* Infinite-scroll eliminator for YouTube by Volition (100% isolated-world DOM/CSS):
 * - Zero MAIN-world injection, zero fetch/XHR/IntersectionObserver tampering.
 * - Initial blank screen with "Show videos" on YouTube Home (/) and Watch Sidebar Recommendations (#related).
 * - 12-item batches across Home, Watch Recommendations, Comments, Search, Subscriptions, and Channels.
 */
(() => {
  'use strict';

  const Gate = globalThis.FiniteFeedGate;
  if (!Gate) return;

  const STEP = 12;
  const OVERFLOW_ATTR = 'data-still-yt-overflow';
  const CARD = 'ytd-compact-video-renderer,ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,ytd-reel-item-renderer,ytd-channel-renderer,ytd-playlist-renderer,yt-lockup-view-model,ytd-backstage-post-thread-renderer,yt-shorts-lockup-view-model,ytm-shorts-lockup-view-model';

  let routeKey = '';
  let surface = '';
  let scheduled = false;
  let disconnected = false;
  let scanning = false;
  let theatreApplied = false;
  let theatreAttempts = 0;
  let theatreAttemptAt = 0;
  let commentBatch = null;
  let commentSortSignature = null;
  let commentSortPending = null;
  let commentSortPendingAt = 0;
  let commentSortMenuOpenedAt = 0;
  let ignoreSortSelectionChange = false;
  const identified = new WeakMap();
  const homeSlot = document.createElement('div');
  homeSlot.dataset.finiteUi = 'yt-home-slot';
  let nextId = 0;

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

  function setHtmlFlag(attr, active) {
    const html = document.documentElement;
    if (!html) return;
    if (active) html.setAttribute(attr, 'true');
    else html.removeAttribute(attr);
  }

  // Zero-flash blank flags applied immediately at document_start before first paint!
  const initSurface = classify();
  if (initSurface === 'home') setHtmlFlag('data-still-yt-home-blank', true);
  else if (initSurface === 'watch') setHtmlFlag('data-still-yt-related-blank', true);

  function createSurfaceState(initialBlank) {
    return {
      admittedKeys: new Set(),
      limit: initialBlank ? 0 : STEP,
      initialBlank,
      fetching: false,
      fetchBaseline: 0,
      timer: 0,
    };
  }

  const states = {
    home: createSurfaceState(true),
    feed: createSurfaceState(false),
    related: createSurfaceState(true),
    comments: createSurfaceState(false),
  };

  function resetState(st) {
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    st.admittedKeys.clear();
    st.limit = st.initialBlank ? 0 : STEP;
    st.fetching = false;
    st.fetchBaseline = 0;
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

  function outerCards(root, selector) {
    if (!root) return [];
    return [...root.querySelectorAll(selector)].filter(node => {
      if (node.closest('[data-finite-ui], [data-still-yt-shorts-hidden]')) return false;
      const parent = node.parentElement?.closest(selector);
      return !parent || !root.contains(parent);
    });
  }

  function contentId(node) {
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
      identified.set(node, realId);
      return realId;
    }
    if (!node.textContent.trim() && !node.querySelector('img,video')) return '';
    if (!identified.has(node)) identified.set(node, `item-${++nextId}`);
    return identified.get(node);
  }

  function syncContinuations(root, hide, isComments = false) {
    if (!root) return;
    for (const node of root.querySelectorAll('ytd-continuation-item-renderer')) {
      if (isComments && node.closest('ytd-comment-thread-renderer')) continue;
      node.toggleAttribute('data-still-yt-continuation', hide);
    }
  }

  function unlockSurface(name, root, selector, gate, isComments = false) {
    const st = states[name];
    st.limit = st.admittedKeys.size + STEP;
    gate.setLimit(st.limit);
    if (name === 'home') setHtmlFlag('data-still-yt-home-blank', false);
    if (name === 'related') setHtmlFlag('data-still-yt-related-blank', false);

    const cards = root ? outerCards(root, selector) : [];
    let unrevealedInDom = 0;
    for (const card of cards) {
      const id = contentId(card);
      if (id && !st.admittedKeys.has(id)) unrevealedInDom += 1;
    }

    if (unrevealedInDom > 0) {
      st.fetching = false;
      if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
      schedule(true);
      return;
    }

    st.fetching = true;
    st.fetchBaseline = st.admittedKeys.size;
    syncContinuations(root, false, isComments);
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      st.timer = 0;
      st.fetching = false;
      gate.setLoading(false);
      schedule(true);
    }, 3800);
  }

  const homeGate = Gate.createGate({
    site: 'youtube',
    surface: 'feed',
    itemLabel: 'videos',
    batchSize: STEP,
    initialLimit: 0,
    initialActionLabel: 'Show videos',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => unlockSurface('home', activeBrowse(), CARD, homeGate, false),
  });

  const feedGate = Gate.createGate({
    site: 'youtube',
    surface: 'feed',
    itemLabel: 'videos',
    batchSize: STEP,
    initialLimit: STEP,
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => unlockSurface('feed', surface === 'search' ? activeSearch() : activeBrowse(), CARD, feedGate, false),
  });

  const relatedGate = Gate.createGate({
    site: 'youtube',
    surface: 'recommendations',
    itemLabel: 'videos',
    batchSize: STEP,
    initialLimit: 0,
    initialActionLabel: 'Show videos',
    continueLabel: 'View more',
    compact: true,
    waitForNewItems: true,
    onUnlock: () => unlockSurface(
      'related',
      document.querySelector('ytd-watch-flexy #related, #related'),
      'ytd-compact-video-renderer,yt-lockup-view-model,ytd-video-renderer',
      relatedGate,
      false
    ),
  });

  const commentGate = Gate.createGate({
    site: 'youtube',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: STEP,
    initialLimit: STEP,
    continueLabel: 'View more',
    compact: true,
    waitForNewItems: true,
    onUnlock: () => unlockSurface('comments', document.querySelector('ytd-comments'), 'ytd-comment-thread-renderer', commentGate, true),
  });

  function mountHomeGate(root, count) {
    // The rich grid can clip its rows and tiles. Keep the action below the grid in normal page flow.
    if (root.lastElementChild !== homeSlot) root.append(homeSlot);
    homeGate.mountInside(homeSlot, count, true);
  }

  function updateSurface(name, root, selector, gate, isComments = false) {
    const st = states[name];
    if (!root) {
      gate.mount(null, 0, false);
      return 0;
    }

    const cards = outerCards(root, selector);

    // Initial blank screen (Home & Watch #related before clicking "Show videos")
    if (st.limit === 0) {
      for (const card of cards) card.setAttribute(OVERFLOW_ATTR, 'true');
      syncContinuations(root, true, isComments);
      if (name === 'home') setHtmlFlag('data-still-yt-home-blank', true);
      if (name === 'related') setHtmlFlag('data-still-yt-related-blank', true);
      gate.setLimit(0);
      if (name === 'home') mountHomeGate(root, 0);
      else gate.mountInside(root, 0, true);
      return 0;
    }

    if (name === 'home') setHtmlFlag('data-still-yt-home-blank', false);
    if (name === 'related') setHtmlFlag('data-still-yt-related-blank', false);

    if (!cards.length) {
      syncContinuations(root, false, isComments);
      if (!st.fetching) gate.mount(null, 0, false);
      return 0;
    }

    const visible = [];
    let overflowCount = 0;
    for (const card of cards) {
      const id = contentId(card);
      if (!id) continue;
      if (st.admittedKeys.has(id) || st.admittedKeys.size < st.limit) {
        st.admittedKeys.add(id);
        card.removeAttribute(OVERFLOW_ATTR);
        visible.push(card);
      } else {
        card.setAttribute(OVERFLOW_ATTR, 'true');
        overflowCount += 1;
      }
    }

    if (st.fetching && st.admittedKeys.size > st.fetchBaseline) {
      st.fetching = false;
      if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    }

    // Hide continuations when locked (not actively fetching more, or already hit the 12-item batch ceiling).
    const hideCont = !st.fetching || st.admittedKeys.size >= st.limit || overflowCount > 0;
    syncContinuations(root, hideCont, isComments);

    if (!visible.length) {
      gate.mount(null, 0, false);
      return 0;
    }

    if (name === 'home') {
      mountHomeGate(root, st.admittedKeys.size);
    } else {
      const lastCard = visible.at(-1);
      const anchor = lastCard?.closest('ytd-rich-grid-row, grid-shelf-view-model, ytd-shelf-renderer, yt-horizontal-list-renderer') || lastCard;
      gate.mount(anchor, st.admittedKeys.size, true);
    }
    return visible.length;
  }

  function cleanup() {
    for (const name of ['overflow', 'continuation', 'empty-row', 'shorts-hidden', 'cutoff']) {
      for (const node of document.querySelectorAll(`[data-still-yt-${name}]`)) {
        node.removeAttribute(`data-still-yt-${name}`);
      }
    }
    for (const st of Object.values(states)) resetState(st);
    setHtmlFlag('data-still-yt-home-blank', false);
    setHtmlFlag('data-still-yt-related-blank', false);
    homeGate.reset(0);
    homeSlot.remove();
    feedGate.reset(STEP);
    relatedGate.reset(0);
    commentGate.reset(STEP);
    Gate.clearHoldForNavigation();
    commentBatch = null;
    commentSortSignature = null;
    commentSortPending = null;
    commentSortPendingAt = 0;
    commentSortMenuOpenedAt = 0;
    ignoreSortSelectionChange = false;
  }

  function checkRoute() {
    const next = classify();
    const key = next === 'shorts' ? location.pathname : location.pathname + location.search;
    if (key === routeKey && next === surface) return;
    cleanup();
    routeKey = key;
    surface = next;
    if (surface === 'home') setHtmlFlag('data-still-yt-home-blank', true);
    if (surface === 'watch') setHtmlFlag('data-still-yt-related-blank', true);
    theatreApplied = false;
    theatreAttempts = 0;
    theatreAttemptAt = 0;
  }

  function applySurfaceFlags() {
    if (!document.documentElement) return;
    const current = classify();
    document.documentElement.dataset.stillYtSurface = current;
    const browse = activeBrowse();
    for (const node of document.querySelectorAll('ytd-browse')) {
      node.toggleAttribute('data-still-yt-home', current === 'home' && node === browse);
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
      if (!changed && !timedOut) return states.comments.admittedKeys.size;
      commentSortPending = null;
      commentSortPendingAt = 0;
      ignoreSortSelectionChange = false;
      resetState(states.comments);
      commentGate.reset(STEP);
    }

    const count = updateSurface('comments', root, 'ytd-comment-thread-renderer', commentGate, true);
    const nodes = [...root.querySelectorAll('ytd-comment-thread-renderer')];
    commentBatch = { root, nodes: new Set(nodes), ids: new Set(nodes.map(n => contentId(n))), empty: !nodes.length };
    return count;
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

  function block(event) { event.preventDefault(); event.stopImmediatePropagation(); }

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
    if (scanning || disconnected || !document.body) return;
    scanning = true;
    try {
      checkRoute();
      applySurfaceFlags();
      rewriteShortsLinks();
      if (surface === 'shorts') {
        const directUrl = normalVideoURL(location.href);
        if (directUrl) {
          location.replace(directUrl);
        } else {
          const activeShort = document.querySelector('ytd-reel-video-renderer[is-active], ytd-reel-video-renderer');
          const id = activeShort?.getAttribute('video-id') || activeShort?.dataset?.videoId;
          if (id) location.replace(`${location.origin}/watch?v=${encodeURIComponent(id)}`);
        }
      } else if (surface === 'home') {
        feedGate.mount(null, 0, false);
        relatedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
        const browse = activeBrowse();
        if (browse) hideRecommendedShorts(browse);
        updateSurface('home', browse, CARD, homeGate, false);
      } else if (surface === 'watch') {
        homeGate.mount(null, 0, false);
        feedGate.mount(null, 0, false);
        defaultTheatre();
        const related = document.querySelector('ytd-watch-flexy #related, #related');
        if (related) hideRecommendedShorts(related);
        updateSurface('related', related, 'ytd-compact-video-renderer,yt-lockup-view-model,ytd-video-renderer', relatedGate, false);
        const comments = document.querySelector('ytd-comments');
        finiteComments(comments);
      } else if (surface !== 'other') {
        homeGate.mount(null, 0, false);
        relatedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
        const root = surface === 'search' ? activeSearch() : activeBrowse();
        updateSurface('feed', root, CARD, feedGate, false);
      } else {
        homeGate.mount(null, 0, false);
        feedGate.mount(null, 0, false);
        relatedGate.mount(null, 0, false);
        commentGate.mount(null, 0, false);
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
    setTimeout(() => { scheduled = false; scan(); }, 80);
  }

  document.addEventListener('yt-navigate-finish', () => schedule(true));
  window.addEventListener('popstate', () => schedule(true));
  document.addEventListener('visibilitychange', () => schedule(false));
  new MutationObserver(records => {
    if (records.some(r => !(r.target instanceof Element && r.target.closest?.('[data-finite-ui]')))) schedule(false);
  }).observe(document.documentElement || document, {
    childList: true, subtree: true, attributeFilter: ['href', 'video-id', 'data-video-id', 'comment-id', 'data-comment-id'],
  });

  setInterval(() => {
    if (disconnected) return;
    applySurfaceFlags();
    if (location.pathname + location.search !== routeKey) schedule(true);
  }, 400);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true });
  } else {
    schedule(true);
  }
})();
