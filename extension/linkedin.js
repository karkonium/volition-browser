/* Infinite-scroll eliminator for LinkedIn by Volition (100% isolated-world DOM/CSS):
 * - Immediate blank start ("Show posts") on LinkedIn Home (/feed/* and logged-in /), leaving nav, sidebars & composer untouched.
 * - 12-item batches across Home, Activity, Saved Items, Company Posts, Search Results, My Network, and Comments.
 */
(() => {
  'use strict';

  const Gate = globalThis.FiniteFeedGate;
  if (!Gate) return;

  const POST = [
    '.occludable-update[data-id]',
    '.feed-shared-update-v2',
    '[data-view-name="feed-full-update"]',
    '[data-urn^="urn:li:activity:"]',
    '[data-id^="urn:li:activity:"]',
    '[componentkey^="expandedurn:li:activity"]',
    '[componentkey^="expandedurn:li:sponsoredContent"]',
    '[data-testid="mainFeed"] [componentkey^="expanded"]',
    '[data-testid="mainFeed"] [componentkey^="update-card-focus"]',
    '[data-testid="mainFeed"] [role="listitem"]',
    'main [data-finite-scroll-hotkey-item]',
    '.profile-creator-shared-feed-update__container',
    '.reusable-search__result-container',
    '.entity-result__item',
    '[data-view-name="saved-item"]',
    '[data-chameleon-result-urn]',
    'article.nt-card',
    '.nt-card-list__item',
  ].join(',');

  const COMMENT = [
    '.comments-comment-item',
    '.comments-comment-entity',
    'article.comments-comment-meta',
    '[data-id^="urn:li:comment:"]',
    '[data-view-name="comment-item"]',
  ].join(',');

  const COMMENT_LOADERS = [
    '.comments-comments-list__load-more-comments-button',
    'button.comments-comments-list__show-previous-button',
    '[data-view-name="comments-load-more"]',
  ].join(',');

  const FEED_LOADERS = [
    '.scaffold-finite-scroll__load-button',
    '.scaffold-finite-scroll__loader',
    '[data-testid="feed-load-more"]',
    '[data-testid*="spinner"]',
    '[data-testid*="loader"]',
    '.artdeco-loader',
    '[role="progressbar"]',
  ].join(',');

  const PERSON = [
    '.discover-entity-type-card',
    '.mn-discovery-person-card',
    '.mn-discovery-entity-card',
    '.mn-connection-card',
    '[data-view-name="network-discovery-profile-card"]',
    '[data-view-name="network-discovery-card"]',
    '[data-view-name="cohort-card"]',
    '[data-view-name*="discovery-card"]',
  ].join(',');

  const LIST = '[data-view-name="cohorts-see-all-list"],.mn-pymk-list,.discover-entity-type-section,.discover-cohort,.mn-discovery__results';
  const EXCLUDED = 'aside,[role="navigation"],.msg-overlay-container,.msg-overlay-list-bubble,.invitation-card,.mn-invitation,.mn-invitations-preview,[data-view-name*="invitation"],[data-view-name="connections-list"]';

  const getItemId = Gate.createIdResolver('li');

  let surface = 'other';
  let lastPath = location.pathname;
  let scheduled = false;
  let running = false;
  let again = false;
  let disconnected = false;

  const activeCommentTrackers = new Map();

  function setLinkedinBlank(active) {
    const html = document.documentElement;
    if (!html) return;
    if (active) html.dataset.finiteLinkedinBlank = 'true';
    else delete html.dataset.finiteLinkedinBlank;
  }

  function isPotentialHomePath(pathname) {
    return (
      pathname === '/' ||
      (/^\/feed(?:\/|$)/.test(pathname) && !/^\/feed\/(?:update|saved|hashtag)(?:\/|$)/.test(pathname))
    );
  }

  // Zero-flash blank flag applied immediately at document_start (0ms) on LinkedIn Home!
  if (isPotentialHomePath(location.pathname)) {
    setLinkedinBlank(true);
  }

  function isLoggedOutLanding() {
    if (location.pathname !== '/') return false;
    return !!document.querySelector('form[action*="login"], input[name="session_key"], [data-test-id="home-hero-sign-in-cta"]');
  }

  function classify() {
    const path = location.pathname;
    if (path === '/') return isLoggedOutLanding() ? 'other' : 'home';
    if (/^\/feed(?:\/|$)/.test(path) && !/^\/feed\/(?:update|saved|hashtag)(?:\/|$)/.test(path)) return 'home';
    if (/^\/mynetwork(?:\/|$)/.test(path) && !/^\/mynetwork\/(?:invite-connect|invitation-manager|network-manager)(?:\/|$)/.test(path)) return 'network';
    if (
      /^\/in\/[^/]+\/(?:recent-activity|details)(?:\/|$)/.test(path) ||
      /^\/my-items(?:\/|$)/.test(path) ||
      /^\/(?:company|school)\/[^/]+\/posts(?:\/|$)/.test(path) ||
      /^\/search\/results(?:\/|$)/.test(path) ||
      /^\/notifications(?:\/|$)/.test(path)
    ) {
      return 'activity';
    }
    if (/^\/feed\/update(?:\/|$)/.test(path) || /^\/posts(?:\/|$)/.test(path)) return 'post';
    return 'other';
  }

  function mainRoot() {
    return (
      document.querySelector('[aria-label="Primary content"]') ||
      document.querySelector('.scaffold-layout__main') ||
      document.querySelector('main,[role="main"]')
    );
  }

  function outer(root, selector) {
    if (!root) return [];
    return [...root.querySelectorAll(selector)].filter(node =>
      !node.closest(EXCLUDED) &&
      !node.closest('[data-finite-ui]') &&
      !node.parentElement?.closest(selector)
    );
  }

  function postId(node) {
    for (const element of [node, ...node.querySelectorAll('[data-urn],[data-id],[data-chameleon-result-urn],[componentkey],a[href]')]) {
      for (const value of [
        element.getAttribute('data-urn'),
        element.getAttribute('data-id'),
        element.getAttribute('data-chameleon-result-urn'),
        element.getAttribute('componentkey'),
        element.getAttribute('href'),
      ]) {
        const id = value?.match(/urn:li:(activity|share|ugcPost|sponsoredContent|fsd_profile|member|company):([\w-]+)/) || value?.match(/activity-(\d+)/);
        if (id) return id.length === 3 ? `${id[1]}:${id[2]}` : `activity:${id[1]}`;
      }
    }
    if (node.closest('[data-testid="mainFeed"]')) {
      const key = node.getAttribute('componentkey') || '';
      if (/^(?:expanded|update-card-focus).+/.test(key)) {
        return 'opaque:' + key.replace(/^(?:expanded|update-card-focus)/, '').replace(/FeedType_.*$/, '');
      }
    }
    if (node.textContent?.trim()) return getItemId(node);
    return '';
  }

  function personId(node) {
    for (const anchor of node.querySelectorAll('a[href]')) {
      try {
        const url = new URL(anchor.href, location.origin);
        if (
          /(^|\.)linkedin\.com$/.test(url.hostname) &&
          /^\/(?:in|company|school|groups|events|newsletters)\/[^/]+/.test(url.pathname)
        ) {
          return url.pathname.replace(/\/$/, '');
        }
      } catch {}
    }
    return node.getAttribute('data-entity-urn') || node.getAttribute('data-id') || node.getAttribute('componentkey') || getItemId(node);
  }

  function isInvitation(card) {
    const labels = [...card.querySelectorAll('button')].map(button => (button.getAttribute('aria-label') || button.textContent || '').trim());
    return labels.some(label => /^Accept\b/i.test(label)) && labels.some(label => /^Ignore\b/i.test(label));
  }

  function networkCards(scopeRoot) {
    const roots = [scopeRoot];
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (dialog.querySelector(`${LIST},${PERSON}`)) roots.push(dialog);
    }
    const allCards = new Set();
    for (const root of roots) {
      for (const n of outer(root, PERSON)) allCards.add(n);
      const linkSelector = 'a[href*="/in/"],a[href*="/company/"],a[href*="/school/"],a[href*="/groups/"],a[href*="/events/"],a[href*="/newsletters/"]';
      for (const anchor of root.querySelectorAll(linkSelector)) {
        if (anchor.closest(EXCLUDED) || anchor.closest(PERSON) || anchor.closest('[data-finite-ui]')) continue;
        let card = anchor.closest('li,[role="listitem"],article');
        if (!card || !root.contains(card)) {
          card = anchor.parentElement;
          for (let depth = 0; depth < 5 && card?.parentElement && card.parentElement !== root; depth++) {
            const parent = card.parentElement;
            if (parent.closest(EXCLUDED)) break;
            const profiles = new Set(
              [...parent.querySelectorAll(linkSelector)].map(link => {
                try { return new URL(link.href, location.origin).pathname.replace(/\/$/, ''); }
                catch { return link.href; }
              })
            );
            if (profiles.size !== 1) break;
            card = parent;
          }
        }
        if (card && card !== root && !card.closest(EXCLUDED)) allCards.add(card);
      }
    }
    const list = [...allCards].filter(node => ![...allCards].some(parent => parent !== node && parent.contains(node)));
    return list.filter(card => {
      if (isInvitation(card)) {
        card.removeAttribute('data-finite-linkedin-card');
        card.removeAttribute('data-finite-linkedin-overflow');
        return false;
      }
      card.setAttribute('data-finite-linkedin-card', 'network');
      return true;
    });
  }

  function findFeedContainer(root, cards) {
    const explicit = root?.querySelector('[data-testid="mainFeed"], .scaffold-finite-scroll__content, .reusable-search__entity-result-list');
    if (explicit && cards.some(c => explicit.contains(c))) return explicit;
    if (cards.length >= 2) {
      const ancestors = new Set();
      for (let el = cards[0].parentElement; el && el !== document.body; el = el.parentElement) ancestors.add(el);
      for (let el = cards[1].parentElement; el && el !== document.body; el = el.parentElement) {
        if (ancestors.has(el)) return el;
      }
    }
    return cards[0]?.parentElement || root;
  }

  function directSlotIn(root, node) {
    const cards = outer(root, POST);
    const feedContainer = findFeedContainer(root, cards);
    if (!feedContainer || !node || !feedContainer.contains(node)) return node;
    let cur = node;
    while (cur.parentElement && cur.parentElement !== feedContainer) cur = cur.parentElement;
    return cur;
  }

  function syncLoadersAndSpacers(locked, root) {
    if (!root) return;
    for (const loader of root.querySelectorAll(FEED_LOADERS)) {
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-linkedin-loader-hidden', locked);
    }
    for (const div of root.querySelectorAll('div')) {
      if (div.closest('[data-finite-ui]') || div.querySelector(POST)) continue;
      const h = parseFloat(div.style?.height || '0');
      if (h >= 5000 && !div.textContent?.trim()) {
        div.toggleAttribute('data-finite-linkedin-spacer-hidden', locked);
      }
    }
  }

  function hasFeedLoader(root) {
    return !!(root?.querySelector(FEED_LOADERS));
  }

  let homeFeedTracker = null;
  let activityFeedTracker = null;
  let networkTracker = null;

  const STEP = 12;

  const homeFeedGate = Gate.createGate({
    site: 'linkedin',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => homeFeedTracker?.unlock(),
  });

  const activityFeedGate = Gate.createGate({
    site: 'linkedin',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: STEP,
    initialLimit: STEP,
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => activityFeedTracker?.unlock(),
  });

  const networkGate = Gate.createGate({
    site: 'linkedin',
    surface: 'network',
    itemLabel: 'people',
    batchSize: STEP,
    initialLimit: STEP,
    continueLabel: 'View more',
    onUnlock: () => networkTracker?.unlock(),
  });

  homeFeedTracker = Gate.createBatchTracker({
    gate: homeFeedGate,
    getRoot: mainRoot,
    collectItems: root => {
      const cards = outer(root, POST);
      for (const c of cards) c.setAttribute('data-finite-linkedin-card', surface);
      return cards;
    },
    getKey: postId,
    overflowAttr: 'data-finite-linkedin-overflow',
    cutoffAttr: 'data-finite-linkedin-cutoff',
    slotForItem: directSlotIn,
    stepSize: STEP,
    initialBlank: true,
    blankTarget: root => {
      const stream = root?.querySelector('[data-testid="mainFeed"], .scaffold-finite-scroll__content, .scaffold-finite-scroll');
      if (stream) return { target: stream, inside: true };
      return { target: root, inside: true };
    },
    onBlankChange: active => setLinkedinBlank(active && surface === 'home'),
    isEndless: true,
    minItemsForGate: 5,
    hasDomLoader: hasFeedLoader,
    holdPageFeed: () => surface === 'home',
    onItemHide: card => card.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); }),
    onLockChange: (locked, root) => syncLoadersAndSpacers(locked, root),
    onBeforeUnlock: root => {
      syncLoadersAndSpacers(false, root);
      const loadBtn = root?.querySelector('.scaffold-finite-scroll__load-button');
      loadBtn?.click();
    },
  });

  activityFeedTracker = Gate.createBatchTracker({
    gate: activityFeedGate,
    getRoot: mainRoot,
    collectItems: root => {
      const cards = outer(root, POST);
      for (const c of cards) c.setAttribute('data-finite-linkedin-card', surface);
      return cards;
    },
    getKey: postId,
    overflowAttr: 'data-finite-linkedin-overflow',
    cutoffAttr: 'data-finite-linkedin-cutoff',
    slotForItem: directSlotIn,
    stepSize: STEP,
    isEndless: false,
    minItemsForGate: 5,
    hasDomLoader: hasFeedLoader,
    holdPageFeed: () => surface === 'activity',
    onItemHide: card => card.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); }),
    onLockChange: (locked, root) => syncLoadersAndSpacers(locked, root),
    onBeforeUnlock: root => {
      syncLoadersAndSpacers(false, root);
      const loadBtn = root?.querySelector('.scaffold-finite-scroll__load-button');
      loadBtn?.click();
    },
  });

  networkTracker = Gate.createBatchTracker({
    gate: networkGate,
    getRoot: mainRoot,
    collectItems: networkCards,
    getKey: personId,
    overflowAttr: 'data-finite-linkedin-overflow',
    slotForItem: (root, card) => card.closest('ul,ol') || card,
    stepSize: STEP,
    isEndless: true,
    minItemsForGate: 5,
    hasDomLoader: hasFeedLoader,
    holdPageFeed: () => surface === 'network',
    onLockChange: (locked, root) => syncLoadersAndSpacers(locked, root),
  });

  function scanComments() {
    const containers = new Set();
    for (const comment of document.querySelectorAll(COMMENT)) {
      if (comment.closest('.comments-replies-list, [data-finite-linkedin-overflow], [data-finite-ui]')) continue;
      const parent = comment.parentElement;
      if (parent) containers.add(parent);
    }

    for (const [container, tracker] of activeCommentTrackers.entries()) {
      if (!container.isConnected) {
        tracker.gate.destroy();
        activeCommentTrackers.delete(container);
      }
    }

    for (const container of containers) {
      let entry = activeCommentTrackers.get(container);
      if (!entry) {
        let trackerRef = null;
        const gate = Gate.createGate({
          site: 'linkedin',
          surface: 'comments',
          itemLabel: 'comments',
          batchSize: STEP,
          initialLimit: STEP,
          continueLabel: 'View more',
          compact: true,
          onUnlock: () => trackerRef?.unlock(),
        });
        trackerRef = Gate.createBatchTracker({
          gate,
          getRoot: () => container,
          collectItems: root => [...root.children].filter(el => el.matches(COMMENT) && !el.closest('.comments-replies-list')),
          getKey: item => item.getAttribute('data-id') || item.getAttribute('data-urn') || getItemId(item),
          overflowAttr: 'data-finite-linkedin-overflow',
          stepSize: STEP,
          isEndless: false,
          minItemsForGate: 5,
          hasDomLoader: () => {
            const sec = container.closest('.comments-comments-list, section, article') || container.parentElement;
            return !!sec?.querySelector(COMMENT_LOADERS);
          },
          holdPageFeed: false,
          onLockChange: locked => {
            const sec = container.closest('.comments-comments-list, section, article') || container.parentElement;
            for (const loader of sec?.querySelectorAll(COMMENT_LOADERS) || []) {
              loader.toggleAttribute('data-finite-linkedin-loader-hidden', locked);
            }
          },
          onBeforeUnlock: () => {
            const sec = container.closest('.comments-comments-list, section, article') || container.parentElement;
            const btn = sec?.querySelector(COMMENT_LOADERS);
            btn?.click();
          },
        });
        entry = { gate, tracker: trackerRef };
        activeCommentTrackers.set(container, entry);
      }
      entry.tracker.update();
    }
  }

  function clearAll() {
    homeFeedTracker.reset(true);
    activityFeedTracker.reset(false);
    networkTracker.reset(false);
    setLinkedinBlank(false);
    Gate.holdFeed(false);
    for (const node of document.querySelectorAll('[data-finite-linkedin-overflow],[data-finite-linkedin-loader-hidden],[data-finite-linkedin-spacer-hidden],[data-finite-linkedin-card],[data-finite-linkedin-cutoff]')) {
      node.removeAttribute('data-finite-linkedin-overflow');
      node.removeAttribute('data-finite-linkedin-loader-hidden');
      node.removeAttribute('data-finite-linkedin-spacer-hidden');
      node.removeAttribute('data-finite-linkedin-card');
      node.removeAttribute('data-finite-linkedin-cutoff');
    }
    for (const { gate, tracker } of activeCommentTrackers.values()) {
      tracker.reset();
      gate.destroy();
    }
    activeCommentTrackers.clear();
  }

  function scan() {
    if (!document.body) return;
    if (running || disconnected) { again = true; return; }
    running = true;
    try {
      const nextSurface = classify();
      if (location.pathname !== lastPath || nextSurface !== surface) {
        const changedPath = location.pathname !== lastPath;
        lastPath = location.pathname;
        if (nextSurface !== surface || changedPath) clearAll();
      }
      surface = nextSurface;
      if (document.documentElement) document.documentElement.dataset.finiteLinkedinSurface = surface;
      if (surface === 'home') {
        activityFeedGate.mount(null, 0, false);
        networkGate.mount(null, 0, false);
        homeFeedTracker.update();
        if (homeFeedTracker.limit > 0) scanComments();
      } else if (surface === 'activity') {
        setLinkedinBlank(false);
        homeFeedGate.mount(null, 0, false);
        networkGate.mount(null, 0, false);
        activityFeedTracker.update();
        scanComments();
      } else if (surface === 'network') {
        setLinkedinBlank(false);
        homeFeedGate.mount(null, 0, false);
        activityFeedGate.mount(null, 0, false);
        networkTracker.update();
      } else if (surface === 'post') {
        setLinkedinBlank(false);
        Gate.holdFeed(false);
        homeFeedGate.mount(null, 0, false);
        activityFeedGate.mount(null, 0, false);
        networkGate.mount(null, 0, false);
        scanComments();
      } else {
        clearAll();
      }
    } finally {
      running = false;
      if (again) { again = false; schedule(false); }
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
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (
      (surface === 'home' && homeFeedTracker.limit === 0) ||
      event.target.closest('[data-finite-linkedin-overflow]') ||
      event.target.closest('[data-finite-linkedin-cutoff] ~ *')
    ) {
      event.target.pause();
    }
  }, true);

  globalThis.FiniteLinkedInCandidates = () => {
    if (surface !== 'home' && surface !== 'activity') return [];
    if (surface === 'home' && homeFeedTracker.limit === 0) return [];
    const root = mainRoot();
    if (!root) return [];
    return outer(root, POST)
      .filter(node => !node.hasAttribute('data-finite-linkedin-overflow') && !node.closest('[data-finite-linkedin-cutoff] ~ *'))
      .map(element => ({ kind: 'linkedinPosts', id: postId(element), element }))
      .filter(item => item.id);
  };

  new MutationObserver(records => {
    if (records.some(r => !(r.target instanceof Element && r.target.closest?.('[data-finite-ui]')))) schedule(false);
  }).observe(document.documentElement || document, {
    childList: true, subtree: true,
    attributeFilter: ['href', 'data-urn', 'data-id', 'data-chameleon-result-urn', 'data-entity-urn', 'componentkey'],
  });

  window.addEventListener('popstate', () => schedule(true));
  document.addEventListener('visibilitychange', () => schedule(false));
  setInterval(() => {
    if (location.pathname !== lastPath) schedule(true);
  }, 400);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true });
  } else {
    schedule(true);
  }
})();
