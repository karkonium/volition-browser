(() => {
  'use strict';
  const Core = StillCore;
  const Gate = FiniteFeedGate;
  let state = Core.initialState();
  let ready = false;
  let currentRoute = Core.route(location.pathname);
  let lastPath = location.pathname;
  let quietReason = '';
  let scheduled = false;
  let scanning = false;
  let rescan = false;
  let disconnected = false;

  const explorePosts = new Set();
  let exploreFrozen = false;
  let exploreBatchLimit = 0;
  let selectedExplorePost = '';
  const searchSessionKey = 'still-initial-search-batch';

  function safePath(href) {
    if (!href) return '';
    try { return new URL(href, location.origin).pathname; } catch { return ''; }
  }

  function searchPostId(path) {
    const id = path.match(/^\/(?:[^/]+\/)?(?:p|reels?)\/([^/]+)\/?$/)?.[1];
    return id && !['audio', 'saved', 'liked_by'].includes(id) ? id : '';
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(searchSessionKey) || 'null');
    if (saved && (Core.route(location.pathname) === 'explore' || !!searchPostId(location.pathname))) {
      for (const id of saved.posts || []) if (typeof id === 'string') explorePosts.add(id);
      exploreFrozen = explorePosts.size > 0;
      exploreBatchLimit = explorePosts.size;
      selectedExplorePost = saved.selected || '';
      if (searchPostId(location.pathname) && searchPostId(location.pathname) !== selectedExplorePost) clearSearchSession();
    } else {
      sessionStorage.removeItem(searchSessionKey);
    }
  } catch { /* Session storage may be unavailable. */ }

  function saveSearchSession() {
    try {
      sessionStorage.setItem(searchSessionKey, JSON.stringify({ posts: [...explorePosts], selected: selectedExplorePost }));
    } catch {}
  }
  function isSearchViewer() { return exploreFrozen && !!selectedExplorePost && !!searchPostId(location.pathname); }
  function clearSearchSession() {
    explorePosts.clear();
    exploreFrozen = false;
    exploreBatchLimit = 0;
    selectedExplorePost = '';
    try { sessionStorage.removeItem(searchSessionKey); } catch {}
  }

  let searchPanel = null;
  const boundaries = new Map();
  let lastReelPosition = null;
  let activeReelId = '';
  const checked = new WeakMap();
  const fallbackIds = new WeakMap();
  let nextFallbackId = 0;
  const carousels = new WeakMap();
  const carouselPositions = new Map();
  const homePosts = new Set();
  const commentIds = new Set();
  let dockHost, dockShadow;

  // Embedded in-page natural stop cards (10s -> 20s -> 40s).
  const homeGate = Gate.createGate({
    site: 'instagram',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: Core.LIMITS.home,
    onUnlock: () => schedule(),
  });
  const exploreGate = Gate.createGate({
    site: 'instagram',
    surface: 'feed',
    itemLabel: 'results',
    batchSize: 12,
    onUnlock: () => {
      exploreBatchLimit = Math.max(exploreBatchLimit, explorePosts.size) + 12;
      schedule();
    },
  });
  const commentGate = Gate.createGate({
    site: 'instagram',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: 10,
    compact: true,
    onUnlock: () => schedule(),
  });

  function applyAccess() {
    if (!document.documentElement) return;
    for (const feature of Core.FEATURES) {
      document.documentElement.dataset[`still${feature[0].toUpperCase()}${feature.slice(1)}`] =
        ready && Core.isRevealed(state, feature) ? 'open' : 'closed';
    }
    if (quietReason === 'loading' || quietReason.startsWith('locked:')) clearQuiet();
  }

  const uiCSS = `
    :host{all:initial;color-scheme:light;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
    *{box-sizing:border-box}.reel-counter{position:fixed;right:20px;top:20px;z-index:2147483646;width:130px;padding:11px 13px;background:#202020ed;color:#f5f5f5;border:1px solid #ffffff24;border-radius:10px;pointer-events:none}.counter-labels,.counter-values,.counter-footer{display:flex;justify-content:space-between;align-items:baseline}.counter-labels{font-size:7px;letter-spacing:.8px;color:#aaa}.counter-values{margin:7px 0;font-variant-numeric:tabular-nums}.counter-values strong{font-size:25px;font-weight:600}.counter-values span{font-size:20px;color:#aaa}.counter-footer{font-size:8px;color:#aaa}.counter-footer b{font-weight:400;font-variant-numeric:tabular-nums}
  `;

  function makeHost(name) {
    const host = document.createElement('div');
    host.dataset.stillUi = name;
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = uiCSS;
    shadow.append(style);
    return [host, shadow];
  }

  function appendHost(host) {
    if (!host.isConnected) (document.body || document.documentElement)?.append(host);
  }

  function quietSurface(reason) {
    if (!document.documentElement) return;
    quietReason = reason;
    document.documentElement.dataset.stillQuiet = currentRoute;
    document.querySelectorAll('video').forEach(video => video.pause());
    dockHost?.remove();
  }

  function clearQuiet() {
    quietReason = '';
    delete document.documentElement.dataset.stillQuiet;
  }

  async function send(message) {
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (!result || result.error) throw new Error(result?.error || 'Unavailable');
      state = Core.normalize(result.state);
      return result;
    } catch (err) {
      if (String(err?.message || '').includes('Extension context invalidated')) {
        disconnected = true;
        quietSurface('offline');
      }
      return null;
    }
  }

  function visible(element, margin = 0) {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > -margin && rect.top < innerHeight + margin;
  }

  function routeMediaId() {
    const id = location.pathname.match(/^\/(?:[^/]+\/)?(?:p|reels?)\/([^/?#]+)/)?.[1];
    return id && !['audio', 'liked_by', 'saved'].includes(id) ? id : '';
  }

  function postId(element) {
    if (!element) return null;
    const links = [...element.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]')];
    const match = links
      .map(link => link.getAttribute('href')?.match(/\/(?:p|reels?)\/([^/?#]+)/))
      .find(m => m && !['audio', 'liked_by', 'saved'].includes(m[1]));
    if (match) return match[1];

    if (currentRoute === 'reels') {
      const rId = routeMediaId();
      if (rId && visible(element)) return rId;
    }

    // Prefer large primary media over tiny profile avatars, avoiding data:/blob: URLs.
    const mediaNodes = [...element.querySelectorAll('video, img')].filter(node => {
      const r = node.getBoundingClientRect();
      return r.width >= 100 && r.height >= 100;
    });
    for (const media of mediaNodes) {
      const source = media.currentSrc || media.src || '';
      if (!source || source.startsWith('data:') || source.startsWith('blob:')) continue;
      try { return new URL(source).pathname.slice(-250); } catch {}
    }

    if (element.textContent?.trim() || element.querySelector('img,video')) {
      if (!fallbackIds.has(element)) fallbackIds.set(element, `ig-node-${++nextFallbackId}`);
      return fallbackIds.get(element);
    }
    return null;
  }

  function isPostPage() { return /^\/(?:[^/]+\/)?p\/[^/]+/.test(location.pathname); }

  function mediaDialog() {
    if (Core.route(location.pathname) === 'stories' || /^\/(?:direct|accounts|create)(?:\/|$)/.test(location.pathname)) return null;
    return [...document.querySelectorAll('[role="dialog"]')].find(dialog =>
      visible(dialog) &&
      [...dialog.querySelectorAll('video,img')].some(media => {
        const rect = media.getBoundingClientRect();
        return visible(media) && rect.width >= 150 && rect.height >= 150;
      })
    ) || null;
  }

  function hasPhotoCarousel(article) {
    if (!article) return false;
    const largePhotos = [...article.querySelectorAll('img')].filter(image => {
      const rect = image.getBoundingClientRect();
      return rect.width >= 100 && rect.height >= 100;
    });
    return (
      largePhotos.filter(image => image.closest('ul li')).length >= 2 ||
      (largePhotos.length > 0 && !!article.querySelector('[aria-roledescription="carousel"],[aria-label^="Go to slide "]'))
    );
  }

  function isHorizontalLabel(button) {
    const label = `${button.getAttribute('aria-label') || ''} ${button.querySelector('svg')?.getAttribute('aria-label') || ''}`.trim();
    return /^(?:next post|previous post|next|previous|go back|left chevron|right chevron)(?:\s|$)/i.test(label);
  }

  function outerPostControl(button) {
    const label = `${button.getAttribute('aria-label') || ''} ${button.querySelector('svg')?.getAttribute('aria-label') || ''}`.trim();
    if (/^(?:next post|previous post)(?:\s|$)/i.test(label)) return true;
    if (!/^(?:next|previous|go back|left chevron|right chevron)(?:\s|$)/i.test(label)) return false;
    const scope = button.closest('article,[role="article"]') || mediaDialog()?.querySelector('article,[role="article"]') || document.querySelector('article,[role="article"]');
    if (!scope) return true;
    if (!hasPhotoCarousel(scope)) return true;
    const rect = button.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    const y = (rect.top + rect.bottom) / 2;
    const insideMedia = [...scope.querySelectorAll('img,video')].some(media => {
      const r = media.getBoundingClientRect();
      return r.width >= 100 && r.height >= 100 && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8;
    });
    if (insideMedia || button.closest('ul,[aria-roledescription="carousel"]')) return false;
    return true;
  }

  function markPostControls() {
    const viewer = isPostPage() || currentRoute === 'reels' || currentRoute === 'explore' || !!mediaDialog();
    const controls = new Set(document.querySelectorAll('[data-still-no-horizontal]'));
    if (viewer) {
      for (const el of document.querySelectorAll('button,[role="button"],a[aria-label],a:has(svg[aria-label])')) {
        if (!el.closest('[data-finite-ui]') && isHorizontalLabel(el)) controls.add(el);
      }
      for (const icon of document.querySelectorAll('svg[aria-label]')) {
        if (/^(?:next|previous|go back|left chevron|right chevron)(?:\s|$)/i.test(icon.getAttribute('aria-label') || '')) {
          const target = icon.closest('button,[role="button"],a') || icon.parentElement;
          if (target && !target.closest('[data-finite-ui]')) controls.add(target);
        }
      }
    }
    for (const button of controls) {
      if (!viewer) {
        button.removeAttribute('data-still-no-horizontal');
        continue;
      }
      const had = button.hasAttribute('data-still-no-horizontal');
      if (had) button.removeAttribute('data-still-no-horizontal');
      const shouldHide = outerPostControl(button);
      if (shouldHide) button.setAttribute('data-still-no-horizontal', '');
    }
  }

  function markReelControls() {
    const full = state.batches.reels.seen.length >= Core.LIMITS.reels;
    const atOrPastLast =
      currentRoute === 'reels' &&
      full &&
      (!activeReelId || activeReelId === state.batches.reels.seen.at(-1) || !state.batches.reels.seen.includes(activeReelId));
    for (const button of document.querySelectorAll('button,[role="button"]')) {
      if (button.closest('[data-finite-ui]')) continue;
      const label = `${button.getAttribute('aria-label') || ''} ${button.querySelector('svg')?.getAttribute('aria-label') || ''}`.trim();
      const next = /^(next|down|next reel|next video|navigate to next reel)(\s|$)/i.test(label);
      const previous = /^(previous|up|navigate to previous reel)(\s|$)/i.test(label);
      button.toggleAttribute('data-still-no-down', (atOrPastLast && next) || (isSearchViewer() && currentRoute === 'reels' && (next || previous)));
    }
  }

  function checkHome() {
    let lastAdmitted = null;
    let totalFound = 0;
    const limit = homeGate.limit;
    for (const article of document.querySelectorAll('main article,[role="main"] article,article')) {
      if (article.closest('[role="dialog"]')) continue;
      const id = postId(article);
      if (!id) continue;
      totalFound++;
      if (!homePosts.has(id) && homePosts.size >= limit) {
        article.dataset.stillOverLimit = '';
        article.querySelectorAll('video').forEach(video => { if (!video.paused) video.pause(); });
        continue;
      }
      homePosts.add(id);
      delete article.dataset.stillOverLimit;
      lastAdmitted = article;
    }
    const atLimit = homePosts.size >= limit;
    const mainEl = document.querySelector('main,[role="main"]');
    if (mainEl) {
      for (const loader of mainEl.querySelectorAll('[role="progressbar"], [aria-label="Loading..."]')) {
        if (loader.closest('[data-finite-ui]')) continue;
        loader.toggleAttribute('data-still-loader-hidden', atLimit);
      }
    }
    homeGate.mount(lastAdmitted, homePosts.size, atLimit && totalFound > 0);
  }

  function findCommentList(scope) {
    if (!scope) return null;
    const explicit = [...scope.querySelectorAll('[data-testid="post-comment-root"], [data-still-comment-item]')];
    if (explicit.length) return explicit;
    for (const ul of scope.querySelectorAll('ul')) {
      if (ul.closest('ul') && ul.closest('ul') !== ul) continue;
      // Exclude photo carousels (which have large >=150px media inside li).
      const items = [...ul.children].filter(child => child.tagName === 'LI');
      if (items.length < 2) continue;
      const hasLargeMedia = items.some(li =>
        [...li.querySelectorAll('img,video')].some(m => {
          const r = m.getBoundingClientRect();
          return r.width >= 150 && r.height >= 150;
        })
      );
      if (hasLargeMedia) continue;
      const looksLikeComments = items.some(li =>
        li.querySelector('time, a[href*="/c/"], button[aria-label*="Like" i], [role="button"]') &&
        (li.textContent || '').trim().length > 0
      );
      if (looksLikeComments) return items;
    }
    return null;
  }

  function checkComments() {
    const dialog = mediaDialog();
    const scope = dialog || (isPostPage() ? document.querySelector('main,[role="main"],article') : null);
    if (!scope || currentRoute === 'reels') {
      commentGate.mount(null, 0, false);
      return;
    }
    const items = findCommentList(scope);
    if (!items || !items.length) {
      commentGate.mount(null, 0, false);
      return;
    }
    const limit = commentGate.limit;
    let lastAdmitted = null;
    let overflowCount = 0;
    for (const item of items) {
      const link = item.querySelector('a[href*="/c/"]')?.getAttribute('href');
      const id = link || fallbackIds.get(item) || (() => {
        const k = `ig-comment-${++nextFallbackId}`;
        fallbackIds.set(item, k);
        return k;
      })();
      if (!commentIds.has(id) && commentIds.size >= limit) {
        item.dataset.stillOverLimit = '';
        overflowCount++;
      } else {
        commentIds.add(id);
        delete item.dataset.stillOverLimit;
        lastAdmitted = item;
      }
    }
    const atLimit = commentIds.size >= limit && (overflowCount > 0 || items.length >= limit);
    commentGate.mount(lastAdmitted, commentIds.size, atLimit);
  }

  function findSearchPanel() {
    if (/^\/(direct|accounts)\//.test(location.pathname)) return null;
    for (const input of document.querySelectorAll('input[placeholder*="search" i], input[aria-label="Search input"]')) {
      if (!visible(input)) continue;
      const bounds = input.getBoundingClientRect();
      if (bounds.right <= 0 || bounds.left >= innerWidth) continue;
      let parent = input.parentElement;
      while (parent && parent !== document.body) {
        if ([...parent.querySelectorAll('h1,h2,[role="heading"]')].some(h => h.textContent.trim().toLowerCase() === 'search') && parent.getBoundingClientRect().height > 200) {
          return parent;
        }
        if (parent.matches('[role="dialog"]')) break;
        parent = parent.parentElement;
      }
    }
    return null;
  }

  function checkCarousels() {
    for (const article of document.querySelectorAll('article, [role="article"], [role="dialog"]')) {
      for (const list of article.querySelectorAll('ul, [aria-roledescription="carousel"]')) {
        const slides = [...list.children].filter(child => child.querySelector('img,video'));
        if (slides.length < 2) continue;
        const bounds = list.parentElement.getBoundingClientRect();
        let position = 1;
        let nearest = Infinity;
        slides.forEach((slide, index) => {
          if (index >= Core.LIMITS.carousel) slide.dataset.stillCarouselBlocked = '';
          const media = slide.querySelector('img,video');
          const rect = media.getBoundingClientRect();
          const distance = Math.abs((rect.left + rect.right) / 2 - (bounds.left + bounds.right) / 2);
          if (rect.width > 0 && distance < nearest) { nearest = distance; position = index + 1; }
        });
        const dots = article.querySelectorAll('[aria-label^="Go to slide "]');
        if (nearest < Infinity && (!dots.length || slides.length >= dots.length)) {
          carousels.set(article, position);
          const id = postId(article);
          if (id) carouselPositions.set(id, position);
        }
      }
    }
  }

  async function checkPosts(feature) {
    const generation = state.batches[feature].generation;
    let candidates = [...document.querySelectorAll('main article, [role="main"] article, main [role="article"], [role="main"] [role="article"]')];
    if (!candidates.length) candidates = [...document.querySelectorAll('article')];
    if (feature === 'reels') {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find(node => visible(node) && node.querySelector('video'));
      const videos = [...(dialog || document).querySelectorAll('video')]
        .filter(video => visible(video) && getComputedStyle(video).visibility !== 'hidden')
        .sort((a, b) => {
          const area = video => {
            const r = video.getBoundingClientRect();
            return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(0, r.top)) *
              Math.max(0, Math.min(r.right, innerWidth) - Math.max(0, r.left));
          };
          return area(b) - area(a);
        });
      if (videos.length) {
        const video = videos[0];
        const container = video.closest('article,[role="article"],section') || video.parentElement;
        const rId = routeMediaId();
        const id = rId || postId(container);
        if (!id) return;
        const result = await send({ type: 'CONSUME', feature, id, generation });
        if (result && !result.allowed && !result.stale) {
          stopReels(container);
        } else if (result?.allowed) {
          rememberReel(container || video, id);
        }
        return;
      }
    }
    for (const article of candidates) {
      if (!article.isConnected) continue;
      const id = postId(article);
      if (!id) continue;
      const key = `${feature}:${generation}:${id}`;
      if (feature === 'reels' && state.batches.reels.seen.length >= Core.LIMITS.reels && !state.batches.reels.seen.includes(id)) {
        article.dataset.stillOverLimit = '';
        article.querySelectorAll('video').forEach(video => video.pause());
        continue;
      }
      const previous = checked.get(article);
      if (previous?.key === key) {
        if (previous.allowed) {
          if (feature === 'reels' && visible(article)) rememberReel(article, id);
        } else if (feature === 'reels') {
          stopReels(article);
        }
        continue;
      }
      if (feature === 'reels') {
        const rect = article.getBoundingClientRect();
        if (!visible(article) || rect.top > innerHeight * 0.6 || rect.bottom < innerHeight * 0.4) continue;
      }
      article.dataset.stillChecking = '';
      const result = await send({ type: 'CONSUME', feature, id, generation });
      if (!result) {
        delete article.dataset.stillChecking;
        return;
      }
      if (result.stale || currentRoute !== feature || state.batches[feature].generation !== generation) {
        delete article.dataset.stillChecking;
        schedule();
        return;
      }
      checked.set(article, { key, allowed: result.allowed });
      delete article.dataset.stillChecking;
      if (result.allowed) {
        delete article.dataset.stillOverLimit;
        if (feature === 'reels') rememberReel(article, id);
      } else {
        if (feature === 'reels') {
          stopReels(article);
          return;
        }
        article.dataset.stillOverLimit = '';
      }
    }
  }

  function scrollContainer(target) {
    let element = target instanceof Element ? target : null;
    while (element && element !== document.body && element !== document.documentElement) {
      if (element.scrollHeight > element.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(element).overflowY)) return element;
      element = element.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function setBoundary(container, max) {
    boundaries.set(container, Math.max(0, max));
    clampScroll(container);
    document.documentElement.dataset.stillLimit = currentRoute;
  }

  function clampScroll(container) {
    const max = boundaries.get(container);
    if (max === undefined || container.scrollTop <= max + 1) return false;
    const behavior = container.style.scrollBehavior;
    container.style.scrollBehavior = 'auto';
    container.scrollTop = max;
    container.style.scrollBehavior = behavior;
    return true;
  }

  function rememberReel(element, id) {
    activeReelId = id;
    const container = scrollContainer(element);
    const rect = element.getBoundingClientRect();
    const top = container === document.scrollingElement ? 0 : container.getBoundingClientRect().top;
    const position = element.matches('video') ? container.scrollTop : Math.max(0, container.scrollTop + rect.top - top);
    lastReelPosition = { container, position };
    if (state.batches.reels.seen.indexOf(id) === Core.LIMITS.reels - 1) setBoundary(container, position);
  }

  function stopReels(element) {
    element?.querySelectorAll('video').forEach(video => video.pause());
    if (element?.matches('article, [role="article"], section')) element.dataset.stillOverLimit = '';
    const scroller = scrollContainer(element);
    const fallback = lastReelPosition || { container: scroller, position: scroller.scrollTop };
    if (!boundaries.has(fallback.container)) setBoundary(fallback.container, fallback.position);
    else clampScroll(fallback.container);
    updateDock();
  }

  function checkExplore() {
    if (currentRoute !== 'explore' || !ready) {
      exploreGate.mount(null, 0, false);
      return;
    }
    const root = searchPanel || document.querySelector('main,[role="main"]');
    if (!root) return;
    const cards = [...root.querySelectorAll('a[href]')].filter(link => searchPostId(safePath(link.href)));
    if (!exploreFrozen && cards.length) {
      for (const card of cards) explorePosts.add(searchPostId(safePath(card.href)));
      exploreFrozen = true;
      exploreBatchLimit = explorePosts.size;
      saveSearchSession();
    }
    let lastAdmitted = null;
    for (const card of cards) {
      const id = searchPostId(safePath(card.href));
      if (exploreFrozen && !explorePosts.has(id) && explorePosts.size < exploreBatchLimit) {
        explorePosts.add(id);
        saveSearchSession();
      }
      const hidden = exploreFrozen && !explorePosts.has(id);
      card.toggleAttribute('data-still-over-limit', hidden);
      if (!hidden) lastAdmitted = card;
    }
    const atLimit = exploreFrozen && explorePosts.size >= exploreBatchLimit;
    for (const node of root.querySelectorAll('[role="progressbar"], [aria-label="Loading..."]')) {
      if (node.closest('[data-finite-ui]')) continue;
      node.toggleAttribute('data-still-over-limit', atLimit);
    }
    // Check bottom-up so nested rows collapse cleanly in one pass without hiding the gate.
    const divs = [...root.querySelectorAll('div')].reverse();
    for (const row of divs) {
      if (row.closest('[data-finite-ui]') || row.querySelector('[data-finite-ui]')) continue;
      const children = [...row.children];
      const allHidden = atLimit && children.length > 0 && children.every(child => child.hasAttribute('data-still-over-limit'));
      row.toggleAttribute('data-still-over-limit', allHidden);
    }
    const anchor = lastAdmitted?.closest('div:not([data-still-over-limit])') || lastAdmitted;
    exploreGate.mount(anchor && root.contains(anchor) ? anchor : lastAdmitted, explorePosts.size, atLimit && explorePosts.size > 0);
  }

  function searchViewerMedia() {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].find(node => visible(node) && node.querySelector('video,img'));
    const article = [...document.querySelectorAll('article,[role="article"]')].find(node => postId(node) === selectedExplorePost);
    const root = dialog || article || document;
    return [...root.querySelectorAll('video,article img,[role="article"] img,img')]
      .filter(media => visible(media))
      .sort((a, b) => {
        const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
        return area(b) - area(a);
      })[0];
  }

  function insidePostScroller(target) {
    const container = scrollContainer(target);
    const media = searchViewerMedia();
    return media && container !== document.scrollingElement && !container.contains(media);
  }

  function checkSearchViewer() {
    if (!isSearchViewer()) return;
    const media = searchViewerMedia();
    if (media && currentRoute === 'reels') {
      const container = scrollContainer(media);
      if (!boundaries.has(container)) setBoundary(container, container.scrollTop);
    }
    for (const article of document.querySelectorAll('article,[role="article"]')) {
      const id = [...article.querySelectorAll('a[href]')].map(link => searchPostId(safePath(link.href))).find(Boolean);
      if (id && id !== selectedExplorePost && !article.contains(media)) {
        article.dataset.stillOverLimit = '';
        article.querySelectorAll('video').forEach(video => video.pause());
      }
    }
  }

  function updateDock() {
    if (quietReason || currentRoute !== 'reels') { dockHost?.remove(); return; }
    if (!dockHost) [dockHost, dockShadow] = makeHost('status');
    appendHost(dockHost);
    let counter = dockShadow.querySelector('.reel-counter');
    if (!counter) {
      counter = document.createElement('aside');
      counter.className = 'reel-counter';
      counter.setAttribute('aria-label', 'Reels viewed and batch limit');
      counter.innerHTML = '<div class="counter-labels"><span>REELS SEEN</span><span>LIMIT</span></div><div class="counter-values" role="status" aria-live="polite"><strong>0</strong><span>/ 10</span></div><div class="counter-footer"><b></b></div>';
      dockShadow.append(counter);
    }
    const count = state.batches.reels.seen.length;
    const number = counter.querySelector('strong');
    if (number.textContent !== String(count)) number.textContent = String(count);
    counter.querySelector('b').textContent = count >= Core.LIMITS.reels ? 'Limit reached' : 'Ten per batch';
    dockHost.dataset.stillViewed = String(count);
  }

  function handleRoute() {
    searchPanel = findSearchPanel();
    if (searchPanel) searchPanel.dataset.stillQuietContent = '';
    const dialog = mediaDialog();
    const reelDialog = !isPostPage() && !!dialog?.querySelector('video');
    const next = reelDialog ? 'reels' : searchPanel ? 'explore' : Core.route(location.pathname);
    if (location.pathname === lastPath && next === currentRoute) return;
    const pathChanged = location.pathname !== lastPath;
    lastPath = location.pathname;
    if (pathChanged) {
      commentIds.clear();
      commentGate.reset(10);
    }
    if (next !== currentRoute) {
      clearQuiet();
      homePosts.clear();
      homeGate.reset(Core.LIMITS.home);
      if (next !== 'explore') exploreGate.mount(null, 0, false);
      const enteringSearchPost = exploreFrozen && !!searchPostId(location.pathname);
      const retainSearchSnapshot = exploreFrozen && (next === 'explore' || enteringSearchPost);
      document.querySelectorAll('[data-still-over-limit],[data-still-checking],[data-still-loader-hidden]').forEach(element => {
        if (!retainSearchSnapshot) delete element.dataset.stillOverLimit;
        delete element.dataset.stillChecking;
        delete element.dataset.stillLoaderHidden;
      });
      if (next !== 'explore' && !enteringSearchPost) clearSearchSession();
      boundaries.clear();
      lastReelPosition = null;
      activeReelId = '';
      delete document.documentElement.dataset.stillLimit;
    }
    currentRoute = next;
    applyAccess();
  }

  async function scan() {
    if (scanning) { rescan = true; return; }
    scanning = true;
    try {
      handleRoute();
      applyAccess();
      markPostControls();
      checkCarousels();
      if (ready && !quietReason && !disconnected) {
        if (currentRoute === 'reels') await checkPosts('reels');
        if (currentRoute === 'home') checkHome();
        else homeGate.mount(null, 0, false);
        if (currentRoute === 'explore') checkExplore();
        else exploreGate.mount(null, 0, false);
        checkComments();
      }
      checkSearchViewer();
      markReelControls();
      updateDock();
    } finally {
      scanning = false;
      if (rescan) { rescan = false; schedule(); }
    }
  }

  function schedule() {
    if (scheduled || disconnected) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; void scan(); }, 100);
  }

  function isEditable(target) {
    return !!target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
  }

  function blockEvent(event) { event.preventDefault(); event.stopImmediatePropagation(); }

  window.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || !exploreFrozen) return;
    const id = searchPostId(safePath(link.href));
    if (!id) return;
    if (!explorePosts.has(id)) { blockEvent(event); return; }
    selectedExplorePost = id;
    saveSearchSession();
  }, true);

  window.addEventListener('wheel', event => {
    if (isSearchViewer() && Math.abs(event.deltaY) > Math.abs(event.deltaX) && !insidePostScroller(event.target)) blockEvent(event);
  }, { capture: true, passive: false });

  window.addEventListener('keydown', event => {
    if (!isSearchViewer() || isEditable(event.target)) return;
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End'].includes(event.key) && !insidePostScroller(event.target)) {
      blockEvent(event);
    }
  }, true);

  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[data-still-ui],[data-finite-ui]')) return;
    const horizontal = target.closest('[data-still-no-horizontal],button,[role="button"],a');
    if ((isPostPage() || currentRoute === 'reels' || currentRoute === 'explore' || mediaDialog()) && horizontal && (horizontal.hasAttribute('data-still-no-horizontal') || outerPostControl(horizontal))) {
      blockEvent(event);
      return;
    }
    if (quietReason && target.closest('main,[role="main"],[data-still-quiet-content]')) { blockEvent(event); return; }
    const button = target.closest('button, [role="button"]');
    if (!button) return;
    const label = `${button.getAttribute('aria-label') || ''} ${button.querySelector('svg')?.getAttribute('aria-label') || ''}`.trim();
    if (quietReason && /^(navigate to (?:next|previous) reel|next|previous|go back)(\s|$)/i.test(label)) {
      blockEvent(event);
      return;
    }
    if (isSearchViewer() && /^(?:next|previous|down|up|next reel|next video|navigate to (?:next|previous) reel)(?:\s|$)/i.test(label) && !isPostPage()) {
      blockEvent(event);
      return;
    }
    if (currentRoute === 'reels' && state.batches.reels.seen.length >= Core.LIMITS.reels && /^(next|down|next reel|next video|navigate to next reel)(\s|$)/i.test(label) && [...boundaries].some(([container, max]) => container.scrollTop >= max - 2)) {
      blockEvent(event);
      return;
    }
    const slideNumber = label.match(/^Go to slide (\d+)/i);
    if (slideNumber) {
      const article = button.closest('article, [role="article"], [role="dialog"]');
      if (!article) return;
      const position = Number(slideNumber[1]);
      if (position > Core.LIMITS.carousel) {
        blockEvent(event);
      } else {
        carousels.set(article, position);
        const id = postId(article);
        if (id) carouselPositions.set(id, position);
      }
      return;
    }
    const next = /^(next|next slide|next photo|next image)(\s|$)/i.test(label);
    const previous = /^(previous|back|go back|previous slide)(\s|$)/i.test(label);
    if (!next && !previous) return;
    const article = button.closest('article, [role="article"]') || button.closest('[role="dialog"]');
    if (!article) return;
    if (currentRoute === 'reels' && !article.querySelector('img')) return;
    const id = postId(article);
    const position = id ? carouselPositions.get(id) || 1 : carousels.get(article) || 1;
    if (next && position >= Core.LIMITS.carousel) {
      blockEvent(event);
      return;
    }
    const updated = Math.max(1, position + (next ? 1 : -1));
    carousels.set(article, updated);
    if (id) carouselPositions.set(id, updated);
  }, true);

  let touchStart = null;
  document.addEventListener('touchstart', event => {
    const article = event.target.closest?.('article, [role="article"], [role="dialog"]') || (isPostPage() ? document.body : null);
    touchStart = article && event.touches.length === 1 ? { article, x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', event => {
    if (!touchStart || !event.touches[0]) return;
    const dx = touchStart.x - event.touches[0].clientX;
    const dy = touchStart.y - event.touches[0].clientY;
    if (isSearchViewer() && Math.abs(dy) > Math.abs(dx) && !insidePostScroller(event.target)) { blockEvent(event); return; }
    const id = postId(touchStart.article);
    const position = (id && carouselPositions.get(id)) || carousels.get(touchStart.article) || 1;
    if (dx > 10 && Math.abs(dx) > Math.abs(dy) && position >= Core.LIMITS.carousel) blockEvent(event);
  }, { capture: true, passive: false });

  window.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditable(event.target)) return;
    const dialog = mediaDialog();
    if (currentRoute !== 'reels' && !isPostPage() && !dialog) return;
    blockEvent(event);
    if ((!isPostPage() && !dialog) || quietReason) return;
    const focused = document.activeElement?.closest('article,[role="article"]');
    const articles = [...document.querySelectorAll('article,[role="article"]')].filter(article => visible(article));
    const article = focused || articles.find(a => a.closest('[role="dialog"]')) || articles[0];
    if (!hasPhotoCarousel(article)) return;
    const pattern = event.key === 'ArrowRight'
      ? /^(?:next|next slide|next photo|next image)(?:\s|$)/i
      : /^(?:previous|go back|back|previous slide|previous photo|previous image)(?:\s|$)/i;
    const control = [...article.querySelectorAll('button,[role="button"]')].find(button => {
      const label = `${button.getAttribute('aria-label') || ''} ${button.querySelector('svg')?.getAttribute('aria-label') || ''}`.trim();
      return pattern.test(label) && !outerPostControl(button) && visible(button) && !button.disabled && getComputedStyle(button).display !== 'none';
    });
    control?.click();
  }, true);

  document.addEventListener('keydown', event => {
    const editable = isEditable(event.target);
    if (quietReason && event.target.closest?.('main,[role="main"]') && ['ArrowDown', 'ArrowUp', 'ArrowRight', 'PageDown', 'PageUp', ' ', 'End', 'Tab'].includes(event.key)) {
      blockEvent(event);
    }
    if (!quietReason && !editable && currentRoute === 'reels' && ['ArrowDown', 'PageDown', ' ', 'End'].includes(event.key) && !event.shiftKey) {
      const container = scrollContainer(event.target);
      const max = boundaries.get(container);
      if (max !== undefined && (event.key === 'End' || container.scrollTop >= max - 2)) {
        blockEvent(event);
        if (event.key === 'End') container.scrollTop = max;
      }
    }
  }, true);

  document.addEventListener('wheel', event => {
    if (quietReason) { blockEvent(event); return; }
    if (currentRoute !== 'reels' || event.deltaY <= 0) return;
    const container = scrollContainer(event.target);
    const max = boundaries.get(container);
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    if (max !== undefined && container.scrollTop + delta > max) {
      blockEvent(event);
      container.scrollTop = max;
    }
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', event => { if (quietReason) blockEvent(event); }, { capture: true, passive: false });

  document.addEventListener('play', event => {
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (quietReason || event.target.closest('[data-still-over-limit]')) event.target.pause();
  }, true);

  document.addEventListener('scroll', event => {
    const container = event.target === document ? document.scrollingElement : event.target;
    if (currentRoute === 'reels' && clampScroll(container)) event.stopImmediatePropagation();
    if (currentRoute === 'explore') checkExplore();
    schedule();
  }, { capture: true, passive: true });

  document.addEventListener('visibilitychange', () => { applyAccess(); schedule(); });
  window.addEventListener('popstate', schedule);

  const observer = new MutationObserver(records => {
    if (records.some(record => !record.target.closest?.('[data-still-ui],[data-finite-ui]'))) schedule();
  });
  observer.observe(document, { childList: true, subtree: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.still) return;
    const oldState = state;
    state = Core.normalize(changes.still.newValue);
    const feature = currentRoute;
    if (state.batches[feature] && oldState.batches[feature]?.generation !== state.batches[feature].generation) {
      location.reload();
      return;
    }
    applyAccess();
    schedule();
  });

  function statsArea(element) {
    const r = element.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, innerWidth) - Math.max(0, r.left)) *
      Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(0, r.top));
  }

  globalThis.FiniteScrollCandidates = () => {
    if (!ready || quietReason || currentRoute === 'stories') return [];
    const dialog = mediaDialog();
    const rId = routeMediaId();
    const root = dialog || document;
    if (currentRoute === 'reels') {
      return [...root.querySelectorAll('video')]
        .sort((a, b) => statsArea(b) - statsArea(a))
        .slice(0, 1)
        .map(element => ({ kind: 'reels', id: rId || postId(element.closest('article,[role="article"],section') || element.parentElement), element }))
        .filter(item => item.id);
    }
    if (dialog || isPostPage()) {
      const scope = dialog || document.querySelector('article,[role="article"]');
      const element = scope && [...scope.querySelectorAll('img,video')].sort((a, b) => statsArea(b) - statsArea(a))[0];
      const id = rId || (scope && postId(scope));
      return element && id ? [{ kind: 'posts', id, element }] : [];
    }
    if (currentRoute !== 'home') return [];
    return [...document.querySelectorAll('article,[role="article"]')]
      .filter(article => !article.hasAttribute('data-still-over-limit'))
      .map(article => {
        const element = [...article.querySelectorAll('img,video')].sort((a, b) => statsArea(b) - statsArea(a))[0];
        return { kind: 'posts', id: postId(article), element };
      })
      .filter(item => item.id && item.element);
  };

  applyAccess();
  void send({ type: 'GET_STATE' }).then(result => {
    if (!result) return;
    ready = true;
    applyAccess();
    schedule();
  });

  setInterval(() => {
    if (disconnected) return;
    if ([state.more, ...Core.FEATURES.map(key => state.navigation[key])].some(wait => wait.readyAt && Date.now() >= wait.readyAt)) {
      void send({ type: 'GET_STATE' });
    }
    handleRoute();
    applyAccess();
    schedule();
  }, 500);
})();
