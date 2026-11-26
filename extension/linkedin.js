(() => {
  'use strict';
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
    '[data-testid="feed-load-more"]',
    '.artdeco-loader',
  ].join(',');

  const PERSON = [
    '.discover-entity-type-card',
    '.mn-discovery-person-card',
    '.mn-connection-card',
    '[data-view-name="network-discovery-profile-card"]',
    '[data-view-name="network-discovery-card"]',
    '[data-view-name="cohort-card"]',
  ].join(',');

  const LIST = '[data-view-name="cohorts-see-all-list"],.mn-pymk-list,.discover-entity-type-section,.discover-cohort,.mn-discovery__results';
  const EXCLUDED = 'aside,[role="navigation"],.msg-overlay-container,.msg-overlay-list-bubble,.invitation-card,.mn-invitation,.mn-invitations-preview,[data-view-name*="invitation"],[data-view-name="connections-list"]';

  const Gate = FiniteFeedGate;
  let surface = 'other';
  let lastPath = location.pathname;
  let access = FiniteLinkedInPolicy.initialState();
  let scheduled = false;
  let running = false;
  let again = false;
  let disconnected = false;

  const admittedPosts = new Set();
  const admittedPeople = new Set();
  const admittedComments = new WeakMap();
  const commentGates = new WeakMap();
  const activeCommentGates = new Set();
  const fallbackIds = new WeakMap();
  let nextFallbackId = 0;

  const homeGate = Gate.createGate({
    site: 'linkedin',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: FiniteLinkedInPolicy.LIMITS.home,
    onUnlock: () => schedule(),
  });

  const networkGate = Gate.createGate({
    site: 'linkedin',
    surface: 'network',
    itemLabel: 'recommendations',
    batchSize: FiniteLinkedInPolicy.LIMITS.network,
    compact: true,
    onUnlock: () => schedule(),
  });

  function isLoggedOutLanding() {
    if (location.pathname !== '/') return false;
    return !!document.querySelector('form[action*="login"], input[name="session_key"], [data-test-id="home-hero-sign-in-cta"]');
  }

  function classify() {
    const path = location.pathname;
    if (path === '/') return isLoggedOutLanding() ? 'other' : 'home';
    if (/^\/feed(?:\/|$)/.test(path) && !/^\/feed\/(?:update|saved|hashtag)(?:\/|$)/.test(path)) return 'home';
    if (/^\/mynetwork(?:\/|$)/.test(path) && !/^\/mynetwork\/(?:invite-connect|invitation-manager|network-manager)(?:\/|$)/.test(path)) return 'network';
    if (/^\/feed\/update(?:\/|$)/.test(path) || /^\/posts(?:\/|$)/.test(path)) return 'post';
    return 'other';
  }

  function mainRoot() {
    return document.querySelector('[aria-label="Primary content"]') || document.querySelector('main,[role="main"]');
  }

  function outer(root, selector) {
    if (!root) return [];
    return [...root.querySelectorAll(selector)].filter(node =>
      !node.closest(EXCLUDED) &&
      !node.closest('[data-finite-ui]') &&
      !node.parentElement?.closest(selector)
    );
  }

  function stableFallback(node, prefix) {
    if (!fallbackIds.has(node)) fallbackIds.set(node, `${prefix}-${++nextFallbackId}`);
    return fallbackIds.get(node);
  }

  function postId(node) {
    for (const element of [node, ...node.querySelectorAll('[data-urn],[data-id],[componentkey],a[href]')]) {
      for (const value of [
        element.getAttribute('data-urn'),
        element.getAttribute('data-id'),
        element.getAttribute('componentkey'),
        element.getAttribute('href'),
      ]) {
        const id = value?.match(/urn:li:(activity|share|ugcPost|sponsoredContent):([\w-]+)/) || value?.match(/activity-(\d+)/);
        if (id) return id.length === 3 ? `${id[1]}:${id[2]}` : `activity:${id[1]}`;
      }
    }
    if (node.closest('[data-testid="mainFeed"]')) {
      const key = node.getAttribute('componentkey') || '';
      if (/^(?:expanded|update-card-focus).+/.test(key)) {
        return 'opaque:' + key.replace(/^(?:expanded|update-card-focus)/, '').replace(/FeedType_.*$/, '');
      }
    }
    if (node.textContent?.trim()) return stableFallback(node, 'li-post');
    return '';
  }

  function personId(node) {
    for (const anchor of node.querySelectorAll('a[href]')) {
      try {
        const url = new URL(anchor.href, location.origin);
        if (/(^|\.)linkedin\.com$/.test(url.hostname) && /^\/(?:in|company|school|groups|events)\/[^/]+/.test(url.pathname)) {
          return url.pathname.replace(/\/$/, '');
        }
      } catch {}
    }
    return node.getAttribute('data-entity-urn') || node.getAttribute('data-id') || node.getAttribute('componentkey') || stableFallback(node, 'li-person');
  }

  function isInvitation(card) {
    const labels = [...card.querySelectorAll('button')].map(button => (button.getAttribute('aria-label') || button.textContent || '').trim());
    return labels.some(label => /^Accept\b/i.test(label)) && labels.some(label => /^Ignore\b/i.test(label));
  }

  function networkCards(root) {
    const cards = new Set(outer(root, PERSON));
    const linkSelector = 'a[href*="/in/"],a[href*="/company/"],a[href*="/school/"],a[href*="/groups/"],a[href*="/events/"]';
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
      if (card && card !== root && !card.closest(EXCLUDED)) cards.add(card);
    }
    return [...cards].filter(node => ![...cards].some(parent => parent !== node && parent.contains(node)));
  }

  function applyGates() {
    surface = classify();
    const html = document.documentElement;
    if (!html) return;
    html.dataset.finiteLinkedinSurface = surface;
    html.dataset.finiteLinkedinHome = access.home.hidden ? 'hidden' : 'open';
    html.dataset.finiteLinkedinNetwork = access.network.hidden ? 'hidden' : 'open';
    if (surface === 'home' && access.home.hidden) {
      for (const video of document.querySelectorAll('main video, [role="main"] video')) {
        if (!video.paused) video.pause();
      }
    }
  }

  function scanComments() {
    const containers = new Set();
    for (const comment of document.querySelectorAll(COMMENT)) {
      if (comment.closest('.comments-replies-list, [data-finite-linkedin-overflow], [data-finite-ui]')) continue;
      const parent = comment.parentElement;
      if (parent) containers.add(parent);
    }
    for (const gate of activeCommentGates) {
      if (!gate.host.isConnected) activeCommentGates.delete(gate);
    }
    for (const container of containers) {
      const items = [...container.children].filter(el => el.matches(COMMENT) && !el.closest('.comments-replies-list'));
      if (!items.length) continue;
      let gate = commentGates.get(container);
      if (!gate) {
        gate = Gate.createGate({
          site: 'linkedin',
          surface: 'comments',
          itemLabel: 'comments',
          batchSize: FiniteLinkedInPolicy.LIMITS.comments,
          compact: true,
          onUnlock: () => schedule(),
        });
        commentGates.set(container, gate);
        activeCommentGates.add(gate);
      }
      let seen = admittedComments.get(container);
      if (!seen) { seen = new Set(); admittedComments.set(container, seen); }
      const limit = gate.limit;
      let lastAdmitted = null;
      let overflow = 0;
      for (const item of items) {
        const id = item.getAttribute('data-id') || item.getAttribute('data-urn') || stableFallback(item, 'li-comment');
        if (!seen.has(id) && seen.size >= limit) {
          item.setAttribute('data-finite-linkedin-overflow', '');
          overflow++;
        } else {
          seen.add(id);
          item.removeAttribute('data-finite-linkedin-overflow');
          lastAdmitted = item;
        }
      }
      const atLimit = seen.size >= limit;
      const commentSection = container.closest('.comments-comments-list, section, article') || container.parentElement;
      if (commentSection) {
        for (const loader of commentSection.querySelectorAll(COMMENT_LOADERS)) {
          loader.toggleAttribute('data-finite-linkedin-loader-hidden', atLimit);
        }
      }
      gate.mount(lastAdmitted, seen.size, atLimit && (overflow > 0 || seen.size >= limit));
    }
  }

  function clearAll() {
    for (const node of document.querySelectorAll('[data-finite-linkedin-overflow],[data-finite-linkedin-loader-hidden],[data-finite-linkedin-spacer-hidden],[data-finite-linkedin-card]')) {
      node.removeAttribute('data-finite-linkedin-overflow');
      node.removeAttribute('data-finite-linkedin-loader-hidden');
      node.removeAttribute('data-finite-linkedin-spacer-hidden');
      node.removeAttribute('data-finite-linkedin-card');
    }
    homeGate.mount(null, 0, false);
    networkGate.mount(null, 0, false);
    for (const gate of activeCommentGates) gate.destroy();
    activeCommentGates.clear();
  }

  function scanHome(root) {
    if (!root || access.home.hidden) {
      homeGate.mount(null, 0, false);
      return;
    }
    const cards = outer(root, POST);
    const limit = homeGate.limit;
    let lastAdmitted = null;
    let overflow = 0;
    for (const card of cards) {
      const id = postId(card);
      if (!id) continue;
      card.setAttribute('data-finite-linkedin-card', 'home');
      if (!admittedPosts.has(id) && admittedPosts.size >= limit) {
        card.setAttribute('data-finite-linkedin-overflow', '');
        card.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); });
        overflow++;
      } else {
        admittedPosts.add(id);
        card.removeAttribute('data-finite-linkedin-overflow');
        lastAdmitted = card;
      }
    }
    const atLimit = admittedPosts.size >= limit;
    for (const loader of root.querySelectorAll(FEED_LOADERS)) {
      if (loader.closest('[data-finite-ui]')) continue;
      loader.toggleAttribute('data-finite-linkedin-loader-hidden', atLimit);
    }
    // Hide giant virtual scroll spacers when stopped at the batch limit.
    for (const div of root.querySelectorAll('div')) {
      if (div.closest('[data-finite-ui]') || div.querySelector(POST)) continue;
      const h = parseFloat(div.style?.height || '0');
      if (h >= 5000 && !div.textContent?.trim()) {
        div.toggleAttribute('data-finite-linkedin-spacer-hidden', atLimit);
      }
    }
    // Mount right after the lazy-mount wrapper if the post uses display:contents.
    const anchor = lastAdmitted?.parentElement?.hasAttribute('data-lazy-mount-id')
      ? lastAdmitted.parentElement
      : lastAdmitted;
    homeGate.mount(anchor, admittedPosts.size, atLimit && (overflow > 0 || admittedPosts.size >= limit));
  }

  function scanNetwork(root) {
    if (!root) {
      networkGate.mount(null, 0, false);
      return;
    }
    const roots = [root];
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (dialog.querySelector(`${LIST},${PERSON}`)) roots.push(dialog);
    }
    const limit = networkGate.limit;
    let lastMainAdmitted = null;
    let overflow = 0;
    for (const scope of roots) {
      const cards = networkCards(scope);
      for (const card of cards) {
        if (isInvitation(card)) {
          card.removeAttribute('data-finite-linkedin-card');
          card.removeAttribute('data-finite-linkedin-overflow');
          continue;
        }
        card.setAttribute('data-finite-linkedin-card', 'network');
        if (access.network.hidden) {
          card.setAttribute('data-finite-linkedin-overflow', '');
          continue;
        }
        const id = personId(card);
        if (!id) continue;
        if (!admittedPeople.has(id) && admittedPeople.size >= limit) {
          card.setAttribute('data-finite-linkedin-overflow', '');
          overflow++;
        } else {
          admittedPeople.add(id);
          card.removeAttribute('data-finite-linkedin-overflow');
          if (scope === root) lastMainAdmitted = card;
        }
      }
      const atLimit = access.network.hidden || admittedPeople.size >= limit;
      for (const loader of scope.querySelectorAll(FEED_LOADERS)) {
        if (loader.closest('[data-finite-ui]')) continue;
        loader.toggleAttribute('data-finite-linkedin-loader-hidden', atLimit);
      }
    }
    const atLimit = !access.network.hidden && admittedPeople.size >= limit;
    const anchor = lastMainAdmitted?.closest('ul,ol') || lastMainAdmitted;
    networkGate.mount(anchor, admittedPeople.size, atLimit && (overflow > 0 || admittedPeople.size >= limit));
  }

  function scan() {
    if (running || disconnected) { again = true; return; }
    running = true;
    try {
      const nextSurface = classify();
      if (location.pathname !== lastPath || nextSurface !== surface) {
        lastPath = location.pathname;
        if (nextSurface !== surface) {
          clearAll();
          admittedPosts.clear();
          admittedPeople.clear();
          homeGate.reset(FiniteLinkedInPolicy.LIMITS.home);
          networkGate.reset(FiniteLinkedInPolicy.LIMITS.network);
        }
      }
      applyGates();
      const root = mainRoot();
      if (surface === 'home') {
        networkGate.mount(null, 0, false);
        scanHome(root);
        scanComments();
      } else if (surface === 'network') {
        homeGate.mount(null, 0, false);
        scanNetwork(root);
      } else if (surface === 'post') {
        homeGate.mount(null, 0, false);
        networkGate.mount(null, 0, false);
        scanComments();
      } else {
        clearAll();
      }
    } finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  }

  function schedule() {
    if (disconnected) return;
    applyGates();
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 40);
  }

  globalThis.FiniteLinkedInCandidates = () => {
    if (surface !== 'home' || access.home.hidden) return [];
    const root = mainRoot();
    if (!root) return [];
    return outer(root, POST)
      .filter(node => !node.hasAttribute('data-finite-linkedin-overflow'))
      .map(element => ({ kind: 'linkedinPosts', id: postId(element), element }))
      .filter(item => item.id);
  };

  new MutationObserver(records => {
    if (records.some(r => !r.target.closest?.('[data-finite-ui]'))) schedule();
  }).observe(document, { childList: true, subtree: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.linkedinAccess) {
      access = FiniteLinkedInPolicy.normalize(changes.linkedinAccess.newValue);
      schedule();
    }
  });

  window.addEventListener('popstate', schedule);
  document.addEventListener('visibilitychange', schedule);
  setInterval(schedule, 500);
  applyGates();

  chrome.runtime.sendMessage({ type: 'GET_LINKEDIN_ACCESS' }).then(result => {
    if (result?.access) access = FiniteLinkedInPolicy.normalize(result.access);
    schedule();
  }).catch(err => {
    if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
  });
})();
