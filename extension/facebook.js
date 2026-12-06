/* Infinite-scroll eliminator for Facebook by Volition (100% isolated-world DOM/CSS):
 * - Zero MAIN-world injection, zero fetch/XHR/IntersectionObserver tampering.
 * - Immediate blank start ("Show posts") on Facebook Home (/ and /home.php), leaving top & left nav untouched.
 * - Rock-solid 12-item batches + CSS sibling cutoff ([data-finite-fb-cutoff]) so scrolling down NEVER auto-loads more posts.
 * - 12-item batches across Home, Profiles, Pages, Groups, Friends, Watch, Search, Saved, Marketplace, Reels & Comments.
 * - Never touches logins or Messenger.
 */
(() => {
  'use strict';

  const Gate = globalThis.FiniteFeedGate;
  if (!Gate) return;

  const BATCH_STEP = 12;
  const OVERFLOW_ATTR = 'data-finite-fb-overflow';
  const CUTOFF_ATTR = 'data-finite-fb-cutoff';
  const LIST_LOCK_ATTR = 'data-finite-fb-list-locked';
  const FEED_LIST_ATTR = 'data-finite-fb-feed-list';
  const getItemId = Gate.createIdResolver('fb');

  let lastRouteKey = '';
  let surface = 'other';
  let feedIsHome = false;
  let feedIsEndless = true;
  let gridIsEndless = true;
  let timer = 0;

  const admittedFeedKeys = new Set();
  const admittedSavedKeys = new Set();
  const admittedGridKeys = new Set();
  const admittedReelKeys = new Set();

  let feedLimit = 0;
  let savedLimit = BATCH_STEP;
  let gridLimit = BATCH_STEP;
  let reelLimit = BATCH_STEP;

  let feedFetching = false;
  let savedFetching = false;
  let gridFetching = false;
  let reelFetching = false;
  let feedBaseline = 0;
  let savedBaseline = 0;
  let gridBaseline = 0;
  let reelBaseline = 0;
  let fetchTimer = 0;

  // Full-screen single-reel swipe pause stage (when Facebook /reel/* uses a 1-video swipe player).
  let swipeReelsPaused = false;
  let pendingSwipeReelId = null;
  const fbReelsStage = document.createElement('div');
  fbReelsStage.dataset.finiteUi = 'fb-reels-pause-stage';
  fbReelsStage.hidden = true;

  function setCssHold(active) {
    if (document.documentElement) {
      document.documentElement.dataset.volitionHoldFeed = active ? 'true' : 'false';
    }
  }

  function setFbBlank(active) {
    const html = document.documentElement;
    if (!html) return;
    if (active) html.dataset.finiteFbBlank = 'true';
    else delete html.dataset.finiteFbBlank;
  }

  function isLoggedOutFacebook() {
    return Boolean(
      document.querySelector(
        'input[name="email"], input[name="pass"], form[data-testid="royal_login_form"], form[action*="/login"]'
      )
    );
  }

  function classifyRoute(pathname, search) {
    const p = String(pathname || '/');
    const q = String(search || '');

    if (/^\/(?:login|recover|checkpoint|two_step_verification|help|policies|privacy|settings|messages|messenger|ads|dialog|sharer|oauth)(?:\/|$)/i.test(p)) {
      return { key: `other:${p.split('/')[1] || ''}`, surface: 'other', endless: false, isHome: false };
    }

    if (/^\/(?:reel|reels)(?:\/|$)/i.test(p)) {
      return { key: 'reels', surface: 'reels', endless: true, isHome: false };
    }

    if (/^\/saved(?:\/|$)/i.test(p)) {
      return { key: `saved:${p}`, surface: 'saved', endless: true, isHome: false };
    }

    if (/^\/marketplace(?:\/|$)/i.test(p)) {
      return { key: `grid:marketplace${p}`, surface: 'grid', endless: true, isHome: false };
    }

    if (
      (/^\/profile\.php$/i.test(p) && /[?&]sk=(?:photos|videos|reels)(?:&|$)/i.test(q)) ||
      /^\/[^/]+\/(?:photos|videos|reels|all_photos)(?:\/|$)/i.test(p)
    ) {
      return { key: `grid:${p}${q}`, surface: 'grid', endless: false, isHome: false };
    }

    if (
      /^\/(?:permalink\.php|photo(?:\.php)?|story\.php)(?:\/|$)/i.test(p) ||
      /^\/[^/]+\/posts\//i.test(p) ||
      /^\/groups\/[^/]+\/(?:posts|permalink)\//i.test(p) ||
      (/^\/watch\/?$/i.test(p) && /[?&]v=/.test(q))
    ) {
      return { key: `comments:${p}${q}`, surface: 'comments', endless: false, isHome: false };
    }

    const isHome = p === '/' || /^\/home\.php$/i.test(p);
    if (isHome || /^\/(?:friends|groups|watch|videos|search|gaming|notifications)(?:\/|$)/i.test(p)) {
      return { key: `feed:${p}${q}`, surface: 'feed', endless: true, isHome };
    }

    if (/^\/profile\.php$/i.test(p) || /^\/[a-zA-Z0-9_.-]+(?:\/)?$/.test(p)) {
      return { key: `feed:${p}${q}`, surface: 'feed', endless: false, isHome: false };
    }

    return { key: `other:${p}`, surface: 'other', endless: false, isHome: false };
  }

  // Zero-flash blank flags applied immediately at document_start (0ms) on Facebook Home!
  const initialRoute = classifyRoute(location.pathname, location.search);
  if (initialRoute.isHome) {
    setFbBlank(true);
    setCssHold(true);
  }

  function pingActive() {
    try { chrome.runtime.sendMessage({ type: 'SITE_ACTIVE' }, () => void chrome.runtime.lastError); } catch {}
  }
  pingActive();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pingActive();
  });

  function isExcludedFeedElement(el) {
    if (!el || !(el instanceof Element)) return true;
    if (el.closest('[role="navigation"], [role="banner"], [role="complementary"], [role="dialog"], [data-finite-ui]')) {
      return true;
    }
    const label = el.getAttribute('aria-label') || '';
    if (/\b(?:comment|reply)\b/i.test(label)) return true;
    return false;
  }

  function isNonPostFeedChrome(el) {
    if (!el || !(el instanceof Element)) return true;
    if (el.hasAttribute('data-finite-ui')) return true;
    if (el.matches('[role="progressbar"], [data-visualcompletion="loading-state"], [data-testid="fb-feed-sentinel"], h1, h2, h3, h4')) {
      return true;
    }
    if (el.querySelector('[role="progressbar"]') && !el.querySelector('a[href], img, video, [aria-label*="Like" i], [aria-posinset]')) {
      return true;
    }
    if (el.querySelector('[aria-label*="Stories" i], [data-pagelet*="Stories"], [aria-label*="Create a post" i], [data-pagelet*="InlineComposer"]') && !el.querySelector('[aria-posinset], a[href*="/posts/"], a[href*="permalink.php"], a[href*="story_fbid"]')) {
      return true;
    }
    const rect = el.getBoundingClientRect();
    const hasContent = Boolean(
      el.querySelector('a[href], img, video, [role="article"], [aria-posinset], [data-pagelet]') ||
      (el.textContent || '').trim().length > 20
    );
    if (rect.height === 0 && !el.hasAttribute(OVERFLOW_ATTR) && !hasContent) return true;
    if (rect.height > 0 && rect.height < 55 && !el.querySelector('a[href], img, video, [role="button"]')) {
      return true;
    }
    return false;
  }

  function postToken(el) {
    let token = '';
    const permalink = el.querySelector(
      'a[href*="/posts/"], a[href*="permalink.php"], a[href*="story_fbid"], a[href*="/photos/"], a[href*="/photo"], a[href*="/reel/"], a[href*="/videos/"]'
    );
    if (permalink) {
      try {
        const u = new URL(permalink.getAttribute('href'), location.origin);
        const idParam = u.searchParams.get('story_fbid') || u.searchParams.get('fbid') || u.searchParams.get('v');
        if (idParam) token = `url:${u.pathname}?id=${idParam}`;
        else if (!/^\/(?:photo(?:\.php)?|permalink\.php)\/?$/.test(u.pathname)) token = `url:${u.pathname}`;
      } catch {}
    }
    if (!token && el.dataset?.ft) token = `ft:${el.dataset.ft}`;
    if (!token && el.dataset?.pagelet && !/^FeedUnit_\d+$/.test(el.dataset.pagelet)) token = `pg:${el.dataset.pagelet}`;

    if (!token) {
      const posEl = el.hasAttribute('aria-posinset') ? el : el.querySelector('[aria-posinset]');
      const posVal = posEl?.getAttribute('aria-posinset');
      if (posVal) token = `pos:${posVal}`;
    }

    if (!token) {
      let mediaPart = '';
      for (const m of el.querySelectorAll('video[poster], video[src], img[src]:not([src^="data:"])')) {
        const alt = (m.getAttribute('alt') || '').toLowerCase();
        const wAttr = m.getAttribute('width');
        const wNum = wAttr ? Number(wAttr) : 0;
        if (alt.includes('profile') || (wNum > 0 && wNum <= 64)) continue;
        mediaPart = (m.getAttribute('poster') || m.getAttribute('src') || '').split('?')[0];
        if (mediaPart) break;
      }
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (mediaPart || txt) token = `fp:${mediaPart}|${txt}`;
    }

    return token || getItemId(el);
  }

  function findFeedListContainer(scopeRoot) {
    const main = scopeRoot || document.querySelector('[role="main"]');
    if (!main) return null;

    let base =
      main.querySelector('[role="feed"]') ||
      document.querySelector('[role="feed"]') ||
      main.querySelector('[data-pagelet="MainFeed"]');

    if (!base) {
      for (const h of main.querySelectorAll('h2, h3, h4')) {
        if (isExcludedFeedElement(h)) continue;
        const t = (h.textContent || '').trim();
        if (/^(?:news feed posts|feed posts|recent posts|posts)$/i.test(t)) {
          const sib = h.nextElementSibling || h.parentElement?.nextElementSibling;
          if (sib && sib.tagName === 'DIV') {
            base = sib;
            break;
          }
        }
      }
    }

    if (!base) return null;

    let list = base;
    for (let depth = 0; depth < 5; depth++) {
      const kids = [...list.children].filter(el => !el.hasAttribute('data-finite-ui') && !isNonPostFeedChrome(el));
      if (kids.length === 1 && kids[0].tagName === 'DIV' && kids[0].children.length >= 2) {
        list = kids[0];
      } else {
        break;
      }
    }
    return list;
  }

  function collectFeedPosts(scopeRoot) {
    const main = scopeRoot || document.querySelector('[role="main"]');
    if (!main) return [];

    const feedList = findFeedListContainer(main);
    const searchRoot = feedList || main.querySelector('[role="feed"], [data-pagelet="MainFeed"]') || main;

    // 1. Modern Facebook Comet [aria-posinset] feed units
    const rawPosinset = [...searchRoot.querySelectorAll('[aria-posinset]')]
      .filter(el => !isExcludedFeedElement(el));
    const posinsetUnits = rawPosinset.filter(
      el => !rawPosinset.some(other => other !== el && other.contains(el))
    );

    // 2. Classic / hybrid data-pagelet="FeedUnit_*"
    const feedUnits = [...searchRoot.querySelectorAll('div[data-pagelet*="FeedUnit"]')]
      .filter(el => !isExcludedFeedElement(el) && !el.parentElement?.closest('div[data-pagelet*="FeedUnit"]'));

    // 3. Semantic [role="article"] / fbfeed_story (excluding comments & nested shared-link sub-articles)
    const rawArticles = [...searchRoot.querySelectorAll('[role="article"], [data-testid="fbfeed_story"]')]
      .filter(el => !isExcludedFeedElement(el));
    const articles = rawArticles.filter(
      el => !rawArticles.some(other => other !== el && other.contains(el)) &&
            !posinsetUnits.some(p => p !== el && p.contains(el))
    );

    // 4. Direct slot children inside unwrapped feed list container
    const slotUnits = feedList
      ? [...feedList.children].filter(el => !isExcludedFeedElement(el) && !isNonPostFeedChrome(el))
      : [];

    // 5. Action-bar heuristic fallback for obfuscated Comet DOM without [role="feed"] or [aria-posinset]
    const actions = [...searchRoot.querySelectorAll('[aria-label="Like"], [aria-label*="Like" i], [aria-label="Leave a comment"], [aria-label="Share"], a[href*="/posts/"], a[href*="permalink.php"], a[href*="story_fbid"]')]
      .filter(el => !isExcludedFeedElement(el));
    const actionUnits = [];
    const seenAction = new Set();
    for (const anchor of actions) {
      let cur = anchor;
      while (cur.parentElement && cur.parentElement !== searchRoot && cur.parentElement !== main) {
        const p = cur.parentElement;
        const sibs = [...p.children].filter(ch => !isNonPostFeedChrome(ch));
        if (sibs.length >= 2) break;
        cur = p;
      }
      if (!seenAction.has(cur) && cur !== searchRoot && cur !== main && !isExcludedFeedElement(cur) && !isNonPostFeedChrome(cur)) {
        seenAction.add(cur);
        actionUnits.push(cur);
      }
    }

    // Pick the richest complete post list (never short-circuiting on a lone FeedUnit_0 when 15 posts exist!)
    const candidates = [posinsetUnits, slotUnits, feedUnits, articles, actionUnits].filter(arr => arr.length > 0);
    if (!candidates.length) return [];
    candidates.sort((a, b) => b.length - a.length);
    const chosen = candidates[0];

    // Normalize each post up to its direct child slot in feedList when a 1-to-1 slot exists so CSS sibling cutoff works cleanly!
    if (feedList) {
      const normalized = [];
      const seenSlots = new Set();
      for (const item of chosen) {
        if (!feedList.contains(item)) {
          if (!seenSlots.has(item)) {
            seenSlots.add(item);
            normalized.push(item);
          }
          continue;
        }
        let slot = item;
        while (slot.parentElement && slot.parentElement !== feedList) {
          const parent = slot.parentElement;
          const containsOther = chosen.some(other => other !== item && parent.contains(other));
          if (containsOther) break;
          slot = parent;
        }
        if (!seenSlots.has(slot)) {
          seenSlots.add(slot);
          normalized.push(slot);
        }
      }
      return normalized;
    }

    return chosen;
  }

  function collectSavedItems(main) {
    if (!main) return [];
    const explicit = [...main.querySelectorAll('[data-testid="saved-item"]')].filter(el => !isExcludedFeedElement(el));
    if (explicit.length > 0) return explicit;

    const links = [...main.querySelectorAll('a[href]')]
      .filter(a => !isExcludedFeedElement(a) && (a.textContent.trim() || a.querySelector('img, video')));
    const out = [];
    const seen = new Set();
    for (const a of links) {
      let item = a;
      while (item.parentElement && item.parentElement !== main) {
        const p = item.parentElement;
        const sibs = [...p.children].filter(ch => !isNonPostFeedChrome(ch) && ch.querySelector?.('a[href]'));
        if (sibs.length >= 2) break;
        item = p;
      }
      if (!seen.has(item) && item !== main && !isExcludedFeedElement(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  }

  function collectGridCards(main) {
    if (!main) return [];
    const anchors = [...main.querySelectorAll('a[href*="/marketplace/item/"], a[href*="/photo"], a[href*="/reel/"], a[href*="/videos/"]')]
      .filter(a => !isExcludedFeedElement(a));
    const tiles = [];
    const seen = new Set();
    for (const a of anchors) {
      let tile = a;
      while (tile.parentElement && tile.parentElement !== main) {
        const p = tile.parentElement;
        if (p.matches('[role="main"]')) break;
        const pLinks = p.querySelectorAll('a[href*="/marketplace/item/"], a[href*="/photo"], a[href*="/reel/"], a[href*="/videos/"]');
        if (pLinks.length > 1) break;
        tile = p;
      }
      if (!seen.has(tile)) {
        seen.add(tile);
        tiles.push(tile);
      }
    }
    return tiles;
  }

  function collectReels(main) {
    if (!main) return [];
    const cards = [...main.querySelectorAll('[data-testid="reel-item"], video')]
      .filter(el => !isExcludedFeedElement(el));
    const out = [];
    const seen = new Set();
    for (const el of cards) {
      let item = el;
      if (el.matches('video')) {
        while (item.parentElement && item.parentElement !== main) {
          const sibs = [...item.parentElement.children].filter(
            ch => !ch.hasAttribute('data-finite-ui') && (ch.matches('video') || ch.querySelector?.('video'))
          );
          if (sibs.length >= 2) break;
          item = item.parentElement;
        }
      }
      if (!seen.has(item) && item !== main) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  }

  function commentScopeRoot() {
    return document.querySelector('[role="dialog"]') || document.querySelector('[role="main"]') || document.body;
  }

  function collectComments(scope) {
    if (!scope) return [];
    return [...scope.querySelectorAll('div[role="article"][aria-label*="Comment" i], [data-testid="comment-item"]')]
      .filter(el => {
        if (el.closest('[data-finite-ui]')) return false;
        const label = el.getAttribute('aria-label') || '';
        if (/\bReply by\b/i.test(label)) return false;
        const parentComment = el.parentElement?.closest('div[role="article"][aria-label*="Comment" i]');
        return !parentComment;
      });
  }

  function hasFbLoader(root) {
    return !!root?.querySelector('[role="progressbar"], div[data-visualcompletion="loading-state"], [data-testid="fb-feed-sentinel"]');
  }

  function hasCommentLoader(scope) {
    if (hasFbLoader(scope)) return true;
    return [...(scope?.querySelectorAll('[role="button"], a') || [])]
      .some(btn => /view more comments|previous comments/i.test(btn.textContent || ''));
  }

  function clearFeedCutoffs() {
    for (const el of document.querySelectorAll(`[${CUTOFF_ATTR}], [${LIST_LOCK_ATTR}], [${FEED_LIST_ATTR}]`)) {
      el.removeAttribute(CUTOFF_ATTR);
      el.removeAttribute(LIST_LOCK_ATTR);
      el.removeAttribute(FEED_LIST_ATTR);
    }
  }

  function triggerUnlock(kind) {
    clearTimeout(fetchTimer);
    if (kind === 'feed') {
      const prevCount = admittedFeedKeys.size;
      feedLimit = prevCount + BATCH_STEP;
      feedGate.setLimit(feedLimit);
      setFbBlank(false);
      clearFeedCutoffs();

      const main = document.querySelector('[role="main"]') || document.body;
      const posts = main ? collectFeedPosts(main) : [];
      let unrevealedInDom = 0;
      for (const p of posts) {
        const k = postToken(p);
        if (!admittedFeedKeys.has(k)) unrevealedInDom += 1;
      }

      // If enough buffered posts in DOM already fill this 12-post batch (or no loader exists to fetch more), reveal & lock immediately!
      if (prevCount + unrevealedInDom >= feedLimit || (unrevealedInDom > 0 && !hasFbLoader(main))) {
        feedFetching = false;
        feedGate.setLoading(false);
        apply();
        return;
      }

      feedFetching = true;
      feedBaseline = prevCount + unrevealedInDom;
      if (unrevealedInDom > 0) {
        feedGate.setLoading(false);
      }
    } else if (kind === 'saved') {
      savedLimit = admittedSavedKeys.size + BATCH_STEP;
      savedGate.setLimit(savedLimit);
      const hadHidden = document.querySelectorAll(`[${OVERFLOW_ATTR}="true"]`).length > 0;
      if (hadHidden) { savedFetching = false; apply(); return; }
      savedFetching = true;
      savedBaseline = admittedSavedKeys.size;
    } else if (kind === 'grid') {
      gridLimit = admittedGridKeys.size + BATCH_STEP;
      gridGate.setLimit(gridLimit);
      const hadHidden = document.querySelectorAll(`[${OVERFLOW_ATTR}="true"]`).length > 0;
      if (hadHidden) { gridFetching = false; apply(); return; }
      gridFetching = true;
      gridBaseline = admittedGridKeys.size;
    } else if (kind === 'reels') {
      reelLimit = admittedReelKeys.size + BATCH_STEP;
      reelsGate.setLimit(reelLimit);
      swipeReelsPaused = false;
      fbReelsStage.hidden = true;
      if (pendingSwipeReelId) {
        admittedReelKeys.add(pendingSwipeReelId);
        pendingSwipeReelId = null;
      }
      const hadHidden = document.querySelectorAll(`[${OVERFLOW_ATTR}="true"]`).length > 0;
      if (hadHidden) { reelFetching = false; apply(); return; }
      reelFetching = true;
      reelBaseline = admittedReelKeys.size;
    }
    setCssHold(false);
    fetchTimer = setTimeout(() => {
      fetchTimer = 0;
      feedFetching = false;
      savedFetching = false;
      gridFetching = false;
      reelFetching = false;
      feedGate.setLoading(false);
      savedGate.setLoading(false);
      gridGate.setLoading(false);
      reelsGate.setLoading(false);
      setCssHold(true);
      apply();
    }, 3200);
  }

  const feedGate = Gate.createGate({
    site: 'facebook',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: BATCH_STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => triggerUnlock('feed'),
  });

  const savedGate = Gate.createGate({
    site: 'facebook',
    surface: 'feed',
    itemLabel: 'items',
    batchSize: BATCH_STEP,
    initialLimit: BATCH_STEP,
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => triggerUnlock('saved'),
  });

  const gridGate = Gate.createGate({
    site: 'facebook',
    surface: 'grid',
    itemLabel: 'items',
    batchSize: BATCH_STEP,
    initialLimit: BATCH_STEP,
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => triggerUnlock('grid'),
  });

  const reelsGate = Gate.createGate({
    site: 'facebook',
    surface: 'reels',
    itemLabel: 'reels',
    batchSize: BATCH_STEP,
    initialLimit: BATCH_STEP,
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => triggerUnlock('reels'),
  });

  let commentTracker = null;
  const commentGate = Gate.createGate({
    site: 'facebook',
    surface: 'comments',
    itemLabel: 'comments',
    batchSize: BATCH_STEP,
    initialLimit: BATCH_STEP,
    continueLabel: 'View more',
    compact: true,
    onUnlock: () => commentTracker?.unlock(),
  });

  commentTracker = Gate.createBatchTracker({
    gate: commentGate,
    getRoot: commentScopeRoot,
    collectItems: collectComments,
    getKey: comment => getItemId(comment),
    overflowAttr: 'data-finite-fb-comment-overflow',
    stepSize: BATCH_STEP,
    isEndless: false,
    minItemsForGate: 6,
    hasDomLoader: hasCommentLoader,
    holdPageFeed: () => surface === 'comments',
    onBeforeUnlock: scope => {
      const btn = [...(scope?.querySelectorAll('[role="button"], a') || [])]
        .find(b => /view more comments|previous comments/i.test(b.textContent || ''));
      btn?.click();
    },
  });

  function resolveTightPostAnchor(items, main, totalSeenCount) {
    const lastItem = items[items.length - 1];
    if (!lastItem) return null;

    let cur = lastItem;
    while (cur && cur !== main && cur !== document.body) {
      try {
        const st = getComputedStyle(cur);
        if (st.position === 'absolute' || (st.transform && st.transform !== 'none')) {
          return Gate.findOuterFeedWrapper(items, main);
        }
      } catch {}
      cur = cur.parentElement;
    }

    let slot = lastItem;
    while (slot.parentElement && slot.parentElement !== main && slot.parentElement !== document.body) {
      const parent = slot.parentElement;
      if (parent.matches('[role="feed"]')) break;
      const itemSibs = items.some(it => it !== lastItem && parent.contains(it));
      if (itemSibs) break;
      const otherElemSibs = [...parent.children].filter(ch => ch !== slot && !ch.hasAttribute('data-finite-ui'));
      if (otherElemSibs.length > 0) break;
      slot = parent;
    }

    if (totalSeenCount > items.length && slot.parentElement) {
      let sib = slot.nextElementSibling;
      let trailingNonLoaderHeight = 0;
      while (sib) {
        if (
          !sib.hasAttribute('data-finite-ui') &&
          !sib.hasAttribute(OVERFLOW_ATTR) &&
          !hasFbLoader(sib) &&
          !sib.matches('[role="progressbar"], [data-visualcompletion="loading-state"], [data-testid="fb-feed-sentinel"]')
        ) {
          trailingNonLoaderHeight += sib.getBoundingClientRect().height;
        }
        sib = sib.nextElementSibling;
      }
      if (trailingNonLoaderHeight > 300) {
        return Gate.findOuterFeedWrapper(items, main);
      }
    }

    return slot;
  }

  function applyBatchCap(allItems, admittedSet, limit, keyFn) {
    const visible = [];
    let overflowCount = 0;
    for (const el of allItems) {
      const key = keyFn(el);
      if (admittedSet.has(key) || admittedSet.size < limit) {
        admittedSet.add(key);
        el.removeAttribute(OVERFLOW_ATTR);
        visible.push(el);
      } else {
        el.setAttribute(OVERFLOW_ATTR, 'true');
        for (const v of el.querySelectorAll('video')) {
          if (!v.paused) { try { v.pause(); } catch {} }
        }
        overflowCount += 1;
      }
    }
    return { visible, overflowCount };
  }

  function updateFeed() {
    const main = document.querySelector('[role="main"]') || document.body;
    if (!main) {
      feedGate.mount(null, 0, false);
      return;
    }

    if (feedIsHome && isLoggedOutFacebook()) {
      setFbBlank(false);
      setCssHold(false);
      clearFeedCutoffs();
      feedGate.mount(null, 0, false);
      return;
    }

    const feedList = findFeedListContainer(main);
    if (feedList) feedList.setAttribute(FEED_LIST_ATTR, 'true');
    const posts = collectFeedPosts(main);

    // 1. Initial Blank Screen ("Show posts") on Facebook Home (/ and /home.php)
    if (feedLimit === 0) {
      setFbBlank(true);
      setCssHold(true);
      clearFeedCutoffs();
      if (feedList) feedList.setAttribute(FEED_LIST_ATTR, 'true');
      for (const p of posts) {
        p.setAttribute(OVERFLOW_ATTR, 'true');
        for (const v of p.querySelectorAll('video')) {
          if (!v.paused) { try { v.pause(); } catch {} }
        }
      }
      feedGate.setLimit(0);
      const blankContainer = feedList || main.querySelector('[role="feed"], [data-pagelet="MainFeed"]') || main;
      feedGate.mountInside(blankContainer, 0, true);
      return;
    }

    setFbBlank(false);

    if (!posts.length) {
      if (admittedFeedKeys.size === 0 && !feedFetching) {
        setCssHold(false);
        clearFeedCutoffs();
        feedGate.mount(null, 0, false);
      }
      return;
    }

    const { visible, overflowCount } = applyBatchCap(posts, admittedFeedKeys, feedLimit, postToken);

    // Once the full 12-post batch ceiling is reached (or overflow items exist), stop fetching immediately & lock hard!
    if (feedFetching && (admittedFeedKeys.size >= feedLimit || overflowCount > 0)) {
      feedFetching = false;
      feedGate.setLoading(false);
      clearTimeout(fetchTimer);
      fetchTimer = 0;
    }

    const hasMore =
      feedIsEndless ||
      overflowCount > 0 ||
      admittedFeedKeys.size >= 6 ||
      hasFbLoader(main);

    clearFeedCutoffs();
    if (feedList) feedList.setAttribute(FEED_LIST_ATTR, 'true');

    if (hasMore && visible.length > 0) {
      const shouldHoldNow = !feedFetching || admittedFeedKeys.size >= feedLimit || overflowCount > 0;
      setCssHold(shouldHoldNow);
      const anchor = resolveTightPostAnchor(visible, main, admittedFeedKeys.size + overflowCount);

      // Apply CSS sibling cutoff on the last allowed post slot & feed list wrapper so scrolling down NEVER auto-loads more!
      if (shouldHoldNow && anchor && anchor !== main && anchor !== document.body) {
        let virtualized = false;
        try {
          const st = getComputedStyle(anchor);
          virtualized = st.position === 'absolute' || (st.transform && st.transform !== 'none');
        } catch {}
        if (!virtualized) {
          anchor.setAttribute(CUTOFF_ATTR, 'true');
          const feedRegion = main.querySelector('[role="feed"], [data-pagelet="MainFeed"]');
          if (feedList && feedRegion && feedList !== feedRegion && feedRegion.contains(feedList)) {
            let wrap = feedList;
            while (wrap.parentElement && wrap.parentElement !== feedRegion) wrap = wrap.parentElement;
            if (wrap.parentElement === feedRegion) wrap.setAttribute(LIST_LOCK_ATTR, 'true');
          }
        }
      }

      feedGate.mount(anchor, admittedFeedKeys.size, true);
    } else {
      setCssHold(false);
      feedGate.mount(null, admittedFeedKeys.size, false);
    }
  }

  function updateSaved() {
    const main = document.querySelector('[role="main"]') || document.body;
    if (!main) {
      savedGate.mount(null, 0, false);
      return;
    }
    const items = collectSavedItems(main);
    if (!items.length) {
      if (admittedSavedKeys.size === 0 && !savedFetching) {
        setCssHold(false);
        savedGate.mount(null, 0, false);
      }
      return;
    }

    const { visible } = applyBatchCap(items, admittedSavedKeys, savedLimit, postToken);
    if (savedFetching && admittedSavedKeys.size > savedBaseline) {
      savedFetching = false;
      clearTimeout(fetchTimer);
    }

    setCssHold(!savedFetching);
    const anchor = resolveTightPostAnchor(visible, main, admittedSavedKeys.size);
    savedGate.mount(anchor, admittedSavedKeys.size, true);
  }

  function updateGrid() {
    const main = document.querySelector('[role="main"]') || document.body;
    if (!main) {
      gridGate.mount(null, 0, false);
      return;
    }
    const tiles = collectGridCards(main);
    if (!tiles.length) {
      if (admittedGridKeys.size === 0 && !gridFetching) {
        setCssHold(false);
        gridGate.mount(null, 0, false);
      }
      return;
    }

    const { visible, overflowCount } = applyBatchCap(tiles, admittedGridKeys, gridLimit, t => {
      const a = t.matches('a') ? t : t.querySelector('a[href]');
      return getItemId(t, (a?.getAttribute('href') || '').split('?')[0]);
    });
    if (gridFetching && admittedGridKeys.size > gridBaseline) {
      gridFetching = false;
      clearTimeout(fetchTimer);
    }

    const hasMore =
      gridIsEndless ||
      overflowCount > 0 ||
      admittedGridKeys.size >= 8 ||
      hasFbLoader(main);

    if (hasMore && visible.length > 0) {
      setCssHold(!gridFetching);
      const wrapper = Gate.findOuterFeedWrapper(visible, main);
      gridGate.mount(wrapper, admittedGridKeys.size, true);
    } else {
      setCssHold(false);
      gridGate.mount(null, admittedGridKeys.size, false);
    }
  }

  function updateReels() {
    const main = document.querySelector('[role="main"]') || document.body;
    if (!main) return;
    if (!fbReelsStage.isConnected && document.body) document.body.append(fbReelsStage);

    const reels = collectReels(main);
    const urlReelId = location.pathname.match(/^\/reels?\/([^/?#]+)/i)?.[1] || '';

    // Single-player swipe mode on /reel/<id>
    if (reels.length <= 1 && urlReelId) {
      const key = `url:${urlReelId}`;
      if (admittedReelKeys.has(key)) {
        swipeReelsPaused = false;
        fbReelsStage.hidden = true;
        setCssHold(admittedReelKeys.size >= reelLimit);
        return;
      }
      if (admittedReelKeys.size < reelLimit) {
        admittedReelKeys.add(key);
        swipeReelsPaused = false;
        fbReelsStage.hidden = true;
        setCssHold(admittedReelKeys.size >= reelLimit);
        return;
      }
      swipeReelsPaused = true;
      pendingSwipeReelId = key;
      for (const v of document.querySelectorAll('video')) {
        try { v.pause(); } catch {}
      }
      setCssHold(true);
      reelsGate.setLoading(false);
      reelsGate.mountInside(fbReelsStage, admittedReelKeys.size, true);
      fbReelsStage.hidden = false;
      return;
    }

    // Multi-card Reel feed container
    fbReelsStage.hidden = true;
    swipeReelsPaused = false;
    if (!reels.length) {
      if (admittedReelKeys.size === 0 && !reelFetching) {
        setCssHold(false);
        reelsGate.mount(null, 0, false);
      }
      return;
    }
    const { visible } = applyBatchCap(reels, admittedReelKeys, reelLimit, r => getItemId(r));
    if (reelFetching && admittedReelKeys.size > reelBaseline) {
      reelFetching = false;
      clearTimeout(fetchTimer);
    }
    setCssHold(!reelFetching);
    const anchor = resolveTightPostAnchor(visible, main, admittedReelKeys.size);
    reelsGate.mount(anchor, admittedReelKeys.size, true);
  }

  function resetAllTrackers(wasReels = false) {
    if (wasReels) {
      for (const v of document.querySelectorAll('video')) {
        try { v.pause(); } catch {}
      }
    }
    clearTimeout(fetchTimer);
    fetchTimer = 0;
    feedFetching = false;
    savedFetching = false;
    gridFetching = false;
    reelFetching = false;
    feedLimit = feedIsHome ? 0 : BATCH_STEP;
    savedLimit = BATCH_STEP;
    gridLimit = BATCH_STEP;
    reelLimit = BATCH_STEP;
    admittedFeedKeys.clear();
    admittedSavedKeys.clear();
    admittedGridKeys.clear();
    admittedReelKeys.clear();
    swipeReelsPaused = false;
    pendingSwipeReelId = null;
    fbReelsStage.hidden = true;
    clearFeedCutoffs();
    for (const el of document.querySelectorAll(`[${OVERFLOW_ATTR}]`)) {
      el.removeAttribute(OVERFLOW_ATTR);
    }
    feedGate.reset(feedLimit);
    savedGate.reset(BATCH_STEP);
    gridGate.reset(BATCH_STEP);
    reelsGate.reset(BATCH_STEP);
    commentTracker.reset();
    if (surface === 'feed' && feedIsHome) {
      setFbBlank(true);
      setCssHold(true);
    } else {
      setFbBlank(false);
      setCssHold(false);
    }
  }

  function apply() {
    if (!document.body) return;
    const route = classifyRoute(location.pathname, location.search);
    if (route.key !== lastRouteKey) {
      const wasReels = surface === 'reels';
      lastRouteKey = route.key;
      surface = route.surface;
      feedIsHome = route.isHome;
      feedIsEndless = route.endless;
      gridIsEndless = route.endless;
      resetAllTrackers(wasReels);
    }

    if (surface === 'feed') {
      savedGate.mount(null, 0, false);
      gridGate.mount(null, 0, false);
      reelsGate.mount(null, 0, false);
      fbReelsStage.hidden = true;
      updateFeed();
      if (document.querySelector('[role="dialog"]')) commentTracker.update();
      else commentGate.mount(null, 0, false);
      return;
    }

    setFbBlank(false);

    if (surface === 'saved') {
      feedGate.mount(null, 0, false);
      gridGate.mount(null, 0, false);
      reelsGate.mount(null, 0, false);
      fbReelsStage.hidden = true;
      updateSaved();
      commentGate.mount(null, 0, false);
      return;
    }

    if (surface === 'grid') {
      feedGate.mount(null, 0, false);
      savedGate.mount(null, 0, false);
      reelsGate.mount(null, 0, false);
      fbReelsStage.hidden = true;
      updateGrid();
      commentGate.mount(null, 0, false);
      return;
    }

    if (surface === 'reels') {
      feedGate.mount(null, 0, false);
      savedGate.mount(null, 0, false);
      gridGate.mount(null, 0, false);
      updateReels();
      commentGate.mount(null, 0, false);
      return;
    }

    if (surface === 'comments') {
      feedGate.mount(null, 0, false);
      savedGate.mount(null, 0, false);
      gridGate.mount(null, 0, false);
      reelsGate.mount(null, 0, false);
      fbReelsStage.hidden = true;
      commentTracker.update();
      return;
    }

    setCssHold(false);
    clearFeedCutoffs();
    feedGate.mount(null, 0, false);
    savedGate.mount(null, 0, false);
    gridGate.mount(null, 0, false);
    reelsGate.mount(null, 0, false);
    fbReelsStage.hidden = true;
    commentGate.mount(null, 0, false);
  }

  function schedule(immediate = false) {
    if (immediate) {
      clearTimeout(timer);
      timer = 0;
      apply();
      return;
    }
    if (surface === 'feed' && feedLimit === 0) {
      if (timer) return;
      timer = setTimeout(() => {
        timer = 0;
        apply();
      }, 16);
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      apply();
    }, 80);
  }

  document.addEventListener('play', event => {
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (
      (surface === 'reels' && swipeReelsPaused) ||
      event.target.closest?.(`[${OVERFLOW_ATTR}="true"]`) ||
      event.target.closest?.(`[${CUTOFF_ATTR}="true"] ~ *`)
    ) {
      event.target.pause();
    }
  }, true);

  document.addEventListener('wheel', event => {
    if (surface === 'reels' && swipeReelsPaused && event.deltaY > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, { capture: true, passive: false });

  window.addEventListener('keydown', event => {
    if (surface !== 'reels' || !swipeReelsPaused) return;
    if (event.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    if (['ArrowDown', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  globalThis.FiniteFacebookCandidates = () => {
    const route = classifyRoute(location.pathname, location.search);
    if (route.surface === 'other') return [];
    const main = document.querySelector('[role="main"]') || document.body;
    if (!main) return [];
    if (route.surface === 'saved') {
      return collectSavedItems(main)
        .filter(el => !el.hasAttribute(OVERFLOW_ATTR))
        .map(el => ({ kind: 'facebookPosts', element: el, id: postToken(el) }));
    }
    if (route.surface === 'grid') {
      return collectGridCards(main)
        .filter(el => !el.hasAttribute(OVERFLOW_ATTR))
        .map(el => ({ kind: 'facebookPosts', element: el, id: getItemId(el) }));
    }
    if (route.surface === 'reels') {
      if (swipeReelsPaused) return [];
      return collectReels(main)
        .filter(el => !el.hasAttribute(OVERFLOW_ATTR))
        .map(el => ({ kind: 'facebookPosts', element: el, id: getItemId(el) }));
    }
    if (route.surface === 'feed') {
      if (feedLimit === 0) return [];
      return collectFeedPosts(main)
        .filter(el => !el.hasAttribute(OVERFLOW_ATTR) && !el.closest(`[${CUTOFF_ATTR}="true"] ~ *`))
        .map(el => ({ kind: 'facebookPosts', element: el, id: postToken(el) }));
    }
    return [];
  };

  window.addEventListener('popstate', () => schedule(true));

  const observer = new MutationObserver(mutations => {
    for (const m of mutations) {
      if (m.target instanceof Element && m.target.closest?.('[data-finite-ui]')) return;
    }
    schedule(false);
  });
  observer.observe(document.documentElement || document, {
    childList: true, subtree: true, attributeFilter: ['href', 'data-ft', 'data-pagelet', 'aria-posinset'],
  });

  setInterval(() => {
    const r = classifyRoute(location.pathname, location.search);
    if (r.key !== lastRouteKey) schedule(true);
    else if (surface === 'reels') updateReels();
  }, 400);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true });
  } else {
    schedule(true);
  }
})();
