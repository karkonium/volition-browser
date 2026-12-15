/* Instagram Home reveals native posts in batches using its existing page layout. */
(() => {
  'use strict';

  const Gate = globalThis.FiniteFeedGate;
  if (!Gate) return;

  const HOME_BATCH_STEP = 12;
  const GRID_BATCH_STEP = 12;
  const REEL_STEP = 12;
  const EXPLORE_ROUTE = 'grid:explore:';
  const REELS_NAV = 'nav, [role="navigation"]';
  const REEL_VIEWER_ATTR = 'data-volition-ig-reel-viewer';
  const OVERLAY_REEL_PAUSE_ATTR = 'data-volition-ig-overlay-reel-paused';
  const REEL_SCROLL_ATTR = 'data-volition-ig-reel-scroll';
  const REEL_WITHHELD = 'data-volition-ig-reel-withheld';
  const MAIN_SELECTOR = 'main, [role="main"]';
  const POST_DIALOG = '[role="dialog"], dialog[open]';
  const REEL_PLAYER = '[aria-label="Video player" i]';
  const REEL_CLOSE = '[aria-label="Close" i], :is(button, [role="button"]):has([aria-label="Close" i])';
  const REEL_NEXT = ':is(button, [role="button"]):is([aria-label="Navigate to next Reel" i], :has([aria-label="Navigate to next Reel" i]))';
  const MASK_ATTR = 'data-volition-ig-masked';
  const GRID_LIST = 'data-volition-ig-grid-list';
  const GRID_LOADER_SHELL = 'data-volition-ig-grid-loader-shell';
  const GRID_TRACK_SIZE = '--volition-ig-grid-track-size';
  const PROFILE_SCROLL_FLOOR = '--volition-ig-profile-scroll-floor';
  const PROFILE_TABS_LOCKED = 'data-volition-ig-profile-tabs-locked';
  const PROFILE_REEL_RETURN_KEY = 'volition:instagram:profile-reel-return';
  const GRID_VIEWER_OPEN_TIMEOUT = 4000;
  const PROFILE_VIEWER_BACKGROUND = 'data-volition-ig-profile-viewer-background';
  const PROFILE_VIEWER_MASK = 'data-volition-ig-profile-viewer-mask';
  const POST_DIALOG_HIDDEN_NEXT = 'data-volition-ig-post-dialog-next';
  const POST_DIALOG_NEXT = ':is(button, [role="button"]):is([aria-label="Next post" i], :has([aria-label="Next post" i]), :not(:is(article, [role="article"]) *):is([aria-label="Next" i], :has([aria-label="Next" i])))';
  const POST_DIALOG_CONTROL = 'button, [role="button"], a[href], input, select, textarea, [contenteditable]';
  const GRID_LINKS = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';
  const GRID_SEARCH_FIELD = 'input[type="search"], input[placeholder*="Search" i], input[aria-label="Search" i], [role="searchbox"]';
  const GRID_CHROME = `nav, [role="navigation"], header, aside, footer, [role="complementary"], [role="dialog"], [role="tablist"], [${PROFILE_TABS_LOCKED}], [role="menu"], [role="search"], ${GRID_SEARCH_FIELD}, h1, h2, #saved-header, [data-testid="stories-tray"]`;
  const HOME_COLLAPSED = 'data-volition-ig-home-collapsed';
  const HOME_LIST = 'data-volition-ig-home-list';
  const HOME_STORIES = '#stories, [data-testid="stories-tray"], .stories-tray, [aria-label="Stories" i], [role="menu"]:has(a[href^="/stories/"])';
  const HOME_FEED = '[data-testid="mainFeed"], [role="feed"]';
  const HOME_ARTICLE = 'article, [role="article"]';
  const HOME_CARD_MARKERS = `${HOME_ARTICLE}, ${GRID_LINKS}, svg[aria-label*="Like" i], svg[aria-label*="Comment" i]`;
  const ROUTE_MEDIA = `${GRID_LINKS}, ${HOME_ARTICLE}, video`;
  const LOADER = '[role="progressbar"], [data-visualcompletion="loading-state"], [aria-label="Loading..."], [aria-label*="Load more" i]';

  const RESERVED_SEGMENTS = new Set([
    'explore', 'reels', 'reel', 'p', 'tv', 'stories', 'direct',
    'accounts', 'search', 'audio', 'notifications', 'settings',
    'your_activity', 'challenge', 'consent', 'privacy', 'about',
    'legal', 'developer', 'api', 'oauth', 'directory', 'lite',
  ]);

  const getItemId = Gate.createIdResolver('ig');

  let lastRouteKey = '';
  let surface = 'other';
  let routeMain = null;
  let routeMarker = null;
  let switchingMain = null;
  let switchingSince = 0;
  let gridIsEndless = true;
  let timer = 0;
  let feedFrame = 0;
  let homeLimit = 0;
  let homeCollapsed = new Set();
  let homeLists = new Set();
  const homeAdmitted = new Set();
  let homePostKeys = new WeakMap();
  let homeVisibleCards = [];
  let homeMarker = null;
  let homeTransitionMain = null;
  let homeTransitionTimer = 0;
  let restoreHomeFeed = false;
  let lastOtherMain = null;
  let lastOtherMarkers = new WeakMap();

  // Grid batches count distinct posts across native updates to the current route.
  const gridAdmitted = new Set();
  let gridLimit = 0;
  const profileTabProgress = new Map();
  let lockedProfileTabs = null;
  let profileReelReturn = readProfileReelReturn();
  let gridCollapsed = new Set();
  let gridLoaderShells = new Set();
  let gridLists = new Map();
  let profileTrackGrid = null;
  let profileGateLayout = null;
  let profileScrollRange = null;
  let gridVisibleTiles = [];
  let hiddenPostDialogNext = new Set();
  let profileViewerBackgrounds = new Set();
  let maskedProfileViewerTiles = new Set();
  let gridViewerOpening = null;
  let postOverlay = null;
  let nativeViewerVisit = null;
  let restoreGridWindow = false;
  let exploreReturnScroll = null;

  let staleGridLinks = new WeakMap();
  let lastGridLinkKeys = new WeakMap();
  let lastGridFront = [];
  let gridContentRoute = '';
  let staleClearTimer = 0;

  // The dedicated Reels tab and immersive viewers use the same pause controls.
  const admittedReels = new Set();
  let reelIdentityByVideo = new WeakMap();
  let reelUrlCode = '';
  let reelUrlVideo = null;
  let reelBudget = 0;
  let reelsPaused = true;
  let pausedReelId = '';
  let reelFrontier = null;
  let withheldReelSlides = new Set();
  let fallbackReelViewer = null;
  let pausedReelScroller = null;
  let lastTouchY = null;

  const gridSlot = document.createElement('div');
  gridSlot.dataset.finiteUi = 'ig-grid-slot';

  const profileResizeObserver = new ResizeObserver(() => {
    const range = profileScrollRange;
    if (!range?.main.contains(gridSlot) || switchingMain || postOverlay || nativeViewerVisit || postShortcode(location.pathname)) return;
    const settled = gridLimit === 0 ? range.firstTile.isConnected :
      gridVisibleTiles.length >= gridLimit && gridVisibleTiles.every(tile => tile.link.isConnected);
    if (settled) rememberProfileScrollRange(range.main, range.firstTile);
  });

  const homeSlot = document.createElement('div');
  homeSlot.dataset.finiteUi = 'ig-home-slot';

  // 9:16 Portrait Reel Card stage for /reels/*
  const reelsStage = document.createElement('div');
  reelsStage.dataset.finiteUi = 'reels-pause-stage';
  reelsStage.hidden = true;

  function setCssHold(active) {
    if (document.documentElement) {
      document.documentElement.dataset.volitionHoldFeed = active ? 'true' : 'false';
    }
  }

  function setBlankAttr(mode) {
    const html = document.documentElement;
    if (!html) return;
    if (mode) html.dataset.volitionIgBlank = mode;
    else delete html.dataset.volitionIgBlank;
  }

  function postShortcode(pathname) {
    const match = pathname?.match(/^\/(?:([\w.]+)\/)?(?:p|reels?|tv)\/([\w-]+)\/?$/);
    const code = match?.[2];
    if (!code || ['audio', 'videos'].includes(code) || RESERVED_SEGMENTS.has(match[1]?.toLowerCase())) return '';
    return code;
  }

  function routeFor(pathname, search = '') {
    const parts = String(pathname || '/').split('/').filter(Boolean);
    if (!parts.length) return { key: 'home', surface: 'feed', endless: true };
    const head = parts[0].toLowerCase();

    if (head === 'stories' || head === 'audio' || (head === 'reels' && parts[1]?.toLowerCase() === 'audio')) {
      return { key: head === 'stories' ? 'other:stories' : 'other:audio', surface: 'other', nativeViewer: true };
    }

    if (
      head === 'accounts' || head === 'direct' || head === 'challenge' ||
      head === 'consent' || head === 'privacy' || head === 'about' ||
      head === 'legal' || head === 'developer' || head === 'api' ||
      head === 'oauth' || head === 'settings'
    ) {
      return { key: `other:${head}`, surface: 'other', endless: false };
    }

    if (head === 'reels') {
      return { key: 'reels', surface: 'reels', endless: true };
    }

    if (head === 'explore' || head === 'search') {
      const sub = (parts[1] || '').toLowerCase();
      const searching = head === 'search' || sub === 'search';
      const query = searching ? new URLSearchParams(search).get('q') || '' : '';
      const endless = !sub || sub === 'tags' || sub === 'locations' || searching;
      return { key: `grid:${parts.slice(0, 3).join('/')}:${query}`, surface: 'grid', endless };
    }

    if (head === 'p' || head === 'reel' || head === 'tv') {
      return { key: `other:post:${parts[1] || ''}`, surface: 'other', endless: false };
    }

    if (!RESERVED_SEGMENTS.has(head)) {
      const shortcode = postShortcode(pathname);
      if (shortcode) return { key: `other:post:${shortcode}`, surface: 'other', endless: false };

      const sub = (parts[1] || 'posts').toLowerCase();
      const collection = parts[2] ? `/${parts[2].toLowerCase()}` : '';
      if ((sub === 'saved' && !collection) || (head === 'saved' && parts.length === 1)) {
        return { key: `other:collections:${head}`, surface: 'other', endless: false };
      }
      const endless = (sub === 'saved' && Boolean(parts[2])) || head === 'saved';
      return { key: `profile:${head}/${sub}${collection}`, surface: 'grid', endless };
    }

    return { key: `other:${head}`, surface: 'other', endless: false };
  }

  function findActiveMain() {
    let backgroundMain = null;
    for (const main of document.querySelectorAll(MAIN_SELECTOR)) {
      if (main.closest(`[hidden], ${POST_DIALOG}`) || !hasVisibleLayout(main)) continue;
      if (!main.closest('[inert], [aria-hidden="true"]')) return main;
      backgroundMain ||= main;
    }
    return backgroundMain;
  }

  function reelShortcode(pathname) {
    return /\/reels?\/[^/]+\/?$/i.test(pathname) ? postShortcode(pathname) : '';
  }

  function hasVisibleLayout(el) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') return false;
    for (let branch = el; branch && branch !== document.body; branch = branch.parentElement) {
      if (getComputedStyle(branch).opacity === '0') return false;
    }
    return true;
  }

  function isVisibleViewer(el) {
    return el.isConnected && !el.closest('[hidden], [inert], [aria-hidden="true"]') && hasVisibleLayout(el);
  }

  function gridViewerLaunch() {
    const opening = gridViewerOpening;
    if (!opening || opening.routeKey !== lastRouteKey ||
        (!opening.exploreViewerEntered && performance.now() - opening.startedAt >= GRID_VIEWER_OPEN_TIMEOUT)) {
      gridViewerOpening = null;
      return null;
    }
    const code = postShortcode(location.pathname);
    if (!code) return null;
    opening.code ||= code;
    if (opening.code !== code) return null;
    // Explore still owns the visit if Instagram shows an error in place of the player.
    if (opening.routeKey === EXPLORE_ROUTE) opening.exploreViewerEntered = true;
    return opening;
  }

  function findPostViewer(opening = gridViewerLaunch()) {
    const code = postShortcode(location.pathname);
    if (!code) return null;
    const reel = reelShortcode(location.pathname);
    if (reel && postOverlay && isVisibleViewer(postOverlay.element) &&
        (!postOverlay.content || isVisibleViewer(postOverlay.content))) {
      return { element: postOverlay.element, portal: postOverlay.portal, content: postOverlay.content };
    }
    const key = `post:${code}`;
    const admittedGridPost = surface === 'grid' && gridVisibleTiles.some(tile => tile.key === key);
    const profilePopup = surface === 'grid' && isProfileGridRoute() && (opening || admittedGridPost || isCurrentPostOverlay());
    const explorePopup = lastRouteKey === EXPLORE_ROUTE && (opening || postOverlay);
    const dialogs = [...document.querySelectorAll(POST_DIALOG)].reverse().filter(isVisibleViewer);
    if (reel || profilePopup) {
      const closeButtons = [...document.querySelectorAll(REEL_CLOSE)].filter(isVisibleViewer);
      // Explore can replace its grid with the immersive viewer, including the original main element.
      let sourceMain = routeMain?.isConnected ? routeMain : findActiveMain();
      if (explorePopup && !lastGridFront.some(({ link }) => link.isConnected && sourceMain?.contains(link))) {
        sourceMain = null;
      }
      // Some profile popups have a Close button and player but no dialog role or Reel navigation button.
      for (const close of closeButtons) {
        for (let viewer = close.parentElement; viewer && viewer !== document.body; viewer = viewer.parentElement) {
          if (sourceMain && viewer.contains(sourceMain)) break;
          if ((opening && dialogs.some(dialog => viewer.contains(dialog))) ||
              ((profilePopup || viewer.querySelector(REEL_NEXT)) && viewer.querySelector(`${REEL_PLAYER}, video`))) {
            return { element: viewer, portal: true };
          }
        }
      }
      if (explorePopup && reel) {
        const main = findActiveMain();
        if (main && main !== sourceMain && main.querySelector(REEL_NEXT) && main.querySelector(`${REEL_PLAYER}, video`)) {
          return { element: main, portal: true };
        }
      }
      // Instagram can render the close control and the player in separate layers of a profile popup.
      if ((reel || opening) && profilePopup && closeButtons.length) {
        const media = (opening && dialogs[0]) || [...document.querySelectorAll(`${REEL_PLAYER}, video`)].find(el =>
          !sourceMain?.contains(el) && !el.closest(`[${GRID_LIST}]`) && isVisibleViewer(el));
        if (media) {
          const close = closeButtons[0];
          let content = media;
          for (let parent = content.parentElement; parent && parent !== document.body; parent = content.parentElement) {
            if (parent.contains(sourceMain) || parent.contains(close)) break;
            content = parent;
          }
          return { element: close, portal: true, content };
        }
      }
    }
    const nativePlayer = `${REEL_PLAYER}, [data-testid="reel-item"]`;
    const mediaDialogs = dialogs.filter(el => el.querySelector(reel ? `${nativePlayer}, video` : HOME_ARTICLE));
    const dialog = (reel ? mediaDialogs : dialogs).find(el =>
      [...el.querySelectorAll(GRID_LINKS)].some(link => gridLinkKey(link) === key)) ||
      (reel && mediaDialogs.find(el => el.querySelector(nativePlayer))) ||
      mediaDialogs.find(el => el.matches('[aria-modal="true"], dialog[open]')) || mediaDialogs[0] ||
      (dialogs.length === 1 && (!reel || opening || (admittedGridPost && dialogs[0].querySelector(HOME_ARTICLE))) ? dialogs[0] : null);
    return dialog ? { element: dialog, portal: false } : null;
  }

  function instagramRoute(main, viewer = findPostViewer()) {
    const route = routeFor(location.pathname, location.search);
    const opening = gridViewerLaunch();
    if (isCurrentPostOverlay() || opening?.exploreViewerEntered) {
      return { key: lastRouteKey, surface, endless: gridIsEndless };
    }
    if (viewer && routeMain && (surface === 'feed' || surface === 'grid')) {
      const activeMain = main === undefined ? findActiveMain() : main;
      if (viewer.portal || opening || activeMain === routeMain || !activeMain || viewer.element.contains(activeMain) ||
          (profileTabsOwner(lastRouteKey) && viewer.element === postOverlay?.element)) {
        return { key: lastRouteKey, surface, endless: gridIsEndless };
      }
    }
    if (viewer && route.surface === 'reels') return { key: `other:post:${postShortcode(location.pathname)}`, surface: 'other' };
    return route;
  }

  function isCurrentPostOverlay() {
    return postOverlay && postShortcode(location.pathname) === postOverlay.code &&
      window.navigation?.currentEntry?.key === postOverlay.entryKey;
  }

  function isProfileGridRoute(key = lastRouteKey) {
    return key.startsWith('profile:');
  }

  function profileTabsOwner(key) {
    if (key.startsWith('profile:saved/')) return undefined;
    return key.match(/^profile:([^/]+)\/(?:posts|reels|tagged|reposts)$/)?.[1];
  }

  function readProfileReelReturn() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PROFILE_REEL_RETURN_KEY));
      if (!saved || typeof saved.owner !== 'string' || !Array.isArray(saved.tabs)) return null;
      const tabs = saved.tabs.filter(([key, state]) => typeof key === 'string' && profileTabsOwner(key) === saved.owner &&
        Number.isSafeInteger(state?.limit) && state.limit > 0 && Array.isArray(state.admitted));
      return tabs.length ? { owner: saved.owner, tabs } : null;
    } catch {
      return null;
    }
  }

  function rememberProfileReelReturn() {
    const owner = profileTabsOwner(lastRouteKey);
    if (!owner || !gridLimit || profileReelReturn?.owner === owner) return;
    const tabs = new Map(profileTabProgress);
    tabs.set(lastRouteKey, { limit: gridLimit, admitted: [...gridAdmitted] });
    profileReelReturn = { owner, tabs: [...tabs] };
    try { sessionStorage.setItem(PROFILE_REEL_RETURN_KEY, JSON.stringify(profileReelReturn)); } catch {}
  }

  function clearProfileReelReturn() {
    if (!profileReelReturn) return;
    profileReelReturn = null;
    try { sessionStorage.removeItem(PROFILE_REEL_RETURN_KEY); } catch {}
  }

  function profileTabSelected(main, route) {
    return !!main && [...main.querySelectorAll('a[href]:is([aria-current="page"], [aria-selected="true"])')]
      .some(link => routeFor(link.pathname, link.search).key === route.key);
  }

  function isSavedGridRoute(key = lastRouteKey) {
    return isProfileGridRoute(key) && (key.includes('/saved/') || key.startsWith('profile:saved/'));
  }

  // Apply blank styles before the first render.
  const initialRoute = routeFor(location.pathname, location.search);
  if (initialRoute.surface === 'feed' || initialRoute.surface === 'grid' || initialRoute.surface === 'reels') {
    setBlankAttr(initialRoute.surface);
    setCssHold(initialRoute.surface === 'reels');
  }

  function pingActive() {
    try { chrome.runtime.sendMessage({ type: 'SITE_ACTIVE' }, () => void chrome.runtime.lastError); } catch {}
  }
  pingActive();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pingActive();
  });

  function leftNavRightEdge() {
    const nav = document.querySelector('nav, [role="navigation"]');
    if (nav) {
      const r = nav.getBoundingClientRect();
      if (r.left <= 8 && r.width >= 40 && r.width <= 360 && r.height >= 300) {
        return Math.ceil(r.right);
      }
    }
    for (const link of document.querySelectorAll('a[href="/explore/"], a[href="/reels/"]')) {
      let cur = link.parentElement;
      while (cur && cur !== document.body && cur.tagName !== 'MAIN') {
        const r = cur.getBoundingClientRect();
        if (r.left <= 4 && r.top <= 8 && r.width >= 48 && r.width <= 360 && r.height >= 400) {
          return Math.ceil(r.right);
        }
        cur = cur.parentElement;
      }
    }
    const main = document.querySelector('main');
    if (main) {
      const mr = main.getBoundingClientRect();
      if (mr.left >= 48 && mr.left <= 380) return Math.ceil(mr.left);
    }
    return 0;
  }

  function mediaHref(el) {
    const a = el.matches('a') ? el : el.querySelector(GRID_LINKS);
    return a ? (a.getAttribute('href') || '').split('?')[0] : '';
  }

  function homeMediaSource(article) {
    for (const media of article.querySelectorAll('video[poster], video[src], img[src]:not([src^="data:"])')) {
      const alt = (media.getAttribute('alt') || '').toLowerCase();
      const width = Number(media.getAttribute('width'));
      if (alt.includes('profile picture') || (width > 0 && width <= 64)) continue;
      const source = (media.getAttribute('poster') || media.getAttribute('src') || '').split('?')[0];
      if (source) return source;
    }
    return '';
  }

  function articleKey(article) {
    const href = mediaHref(article);
    if (href) return href;
    const source = homeMediaSource(article);
    const text = (article.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    return source || text ? `fp:${source}|${text}` : getItemId(article);
  }

  function homePostIdentity(article) {
    for (const link of article.querySelectorAll(GRID_LINKS)) {
      const key = gridLinkKey(link);
      if (key) return key;
    }
    const source = homeMediaSource(article);
    return source && !source.startsWith('blob:') ? `media:${source.replace(/^https?:\/\/[^/]+/, '')}` : '';
  }

  function homePostKey(article) {
    const previous = homePostKeys.get(article);
    const identity = homePostIdentity(article);
    if (previous && (!identity || previous.identity === identity)) return previous.key;
    const key = identity || getItemId(article);
    if (previous && (!previous.identity || (identity.startsWith('post:') && previous.identity.startsWith('media:'))) &&
        homeAdmitted.delete(previous.key)) {
      homeAdmitted.add(key);
    }
    homePostKeys.set(article, { key, identity });
    return key;
  }

  function collectHomeFeedCards(main) {
    if (!main) return [];
    const semantic = [...main.querySelectorAll(HOME_ARTICLE)]
      .filter(a => !a.closest(`${POST_DIALOG}, [role="tablist"], nav, header, aside, [data-finite-ui]`));
    const semanticSet = new Set(semantic);
    const topSemantic = semantic.filter(el => !semanticSet.has(el.parentElement?.closest(HOME_ARTICLE)));
    if (topSemantic.length > 0) return topSemantic;

    const feedRoot = main.querySelector(HOME_FEED) || main;
    const markers = [...feedRoot.querySelectorAll(HOME_CARD_MARKERS)]
      .filter(el => !el.closest(`${POST_DIALOG}, nav, header, aside, [role="menu"], [data-testid="stories-tray"], [data-finite-ui]`));
    if (!markers.length) return [];

    const isFullPost = ch =>
      !ch.hasAttribute('data-finite-ui') &&
      Boolean(ch.querySelector?.('img, video, canvas')) &&
      Boolean(ch.querySelector?.(`${GRID_LINKS}, svg[aria-label*="Like" i], svg[aria-label*="Comment" i]`));

    const cards = [];
    const seen = new Set();
    for (const marker of markers) {
      let cur = marker;
      while (cur.parentElement && cur.parentElement !== feedRoot && cur.parentElement !== main) {
        const parent = cur.parentElement;
        if (isFullPost(cur)) {
          const postSibs = [...parent.children].filter(isFullPost);
          if (postSibs.length >= 2) break;
        }
        cur = parent;
      }
      if (!seen.has(cur) && cur !== feedRoot && cur !== main && isFullPost(cur)) {
        seen.add(cur);
        cards.push(cur);
      }
    }
    return cards;
  }

  function gridLinkKey(link) {
    const id = postShortcode(link.pathname);
    if (!id || !/(?:^|\.)instagram\.com$/i.test(link.hostname)) return '';
    return `post:${id}`;
  }

  function isVisibleGridBranch(el, visibility) {
    if (!visibility.has(el)) {
      const visible = isVisibleGridBranch(el.parentElement, visibility) &&
        !el.matches('[hidden], [inert], [aria-hidden="true"]') && el.style?.display !== 'none' &&
        (el.hasAttribute(MASK_ATTR) || getComputedStyle(el).display !== 'none');
      visibility.set(el, visible);
    }
    return visibility.get(el);
  }

  function collectGridTiles(main, viewer = null, includeHidden = false) {
    const ids = new Map();
    const linkCounts = new Map();
    const nativeVisibility = new Map([[main, true]]);
    for (const link of main.querySelectorAll(GRID_LINKS)) {
      if (viewer?.contains(link) || link.closest(`${GRID_CHROME}, [data-finite-ui]`)) continue;
      if (!includeHidden && !isVisibleGridBranch(link.parentElement, nativeVisibility)) continue;
      const key = gridLinkKey(link);
      if (!key) continue;
      ids.set(link, key);
      for (let parent = link.parentElement; parent && parent !== main; parent = parent.parentElement) {
        linkCounts.set(parent, (linkCounts.get(parent) || 0) + 1);
      }
    }
    return [...ids].map(([link, key]) => {
      let el = link;
      for (let parent = el.parentElement; linkCounts.get(parent) === 1; parent = el.parentElement) {
        if (parent.matches('section, article, [role="grid"]') || parent.querySelector(`${GRID_CHROME}, ${LOADER}`)) break;
        el = parent;
      }
      return { el, link, key };
    });
  }

  function collectReels(main) {
    if (!main) return [];
    const explicit = [...main.querySelectorAll('section, article, [data-testid="reel-item"], [role="presentation"]')]
      .filter(el => !el.closest('nav, header, [data-finite-ui]') && !inNestedReelDialog(el, main) && el.querySelector('video'));
    if (explicit.length >= 2) {
      return explicit.filter(el => !explicit.some(other => other !== el && el.contains(other)));
    }
    const videos = [...main.querySelectorAll('video')].filter(v =>
      !v.closest('nav, [data-finite-ui]') && !inNestedReelDialog(v, main));
    const items = [];
    const seen = new Set();
    for (const v of videos) {
      let cur = v;
      while (cur.parentElement && cur.parentElement !== main) {
        const sibs = [...cur.parentElement.children].filter(
          ch => !ch.hasAttribute('data-finite-ui') && (ch.matches('video') || ch.querySelector?.('video'))
        );
        if (sibs.length >= 2) break;
        cur = cur.parentElement;
      }
      if (!seen.has(cur) && cur !== main) {
        seen.add(cur);
        items.push(cur);
      }
    }
    return items;
  }

  function hasProgressLoader(root) {
    return !!root?.querySelector(LOADER);
  }

  const homeGate = Gate.createGate({
    site: 'instagram',
    surface: 'feed',
    itemLabel: 'posts',
    batchSize: HOME_BATCH_STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => {
      if (instagramRoute().surface !== 'feed' || !homeSlot.isConnected) return;
      homeLimit = Math.max(homeLimit, homeAdmitted.size + HOME_BATCH_STEP);
      homeGate.setLimit(homeLimit);
      apply();
    },
  });

  const gridGate = Gate.createGate({
    site: 'instagram',
    surface: 'grid',
    itemLabel: 'posts',
    batchSize: GRID_BATCH_STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    waitForNewItems: true,
    onUnlock: () => {
      if (instagramRoute().surface !== 'grid' || !gridSlot.isConnected) return;
      gridLimit = Math.max(gridLimit, gridAdmitted.size + GRID_BATCH_STEP);
      gridGate.setLimit(gridLimit);
      apply();
    },
  });

  const reelsGate = Gate.createGate({
    site: 'instagram',
    surface: 'reels',
    itemLabel: 'reels',
    singularItemLabel: 'reel',
    batchSize: REEL_STEP,
    initialLimit: 0,
    initialActionLabel: 'Show posts',
    continueLabel: 'View more',
    reelCard: true,
    onUnlock: () => unlockNextReelsBatch(),
  });

  function hasNavChrome(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el.matches(`${REELS_NAV}, ${POST_DIALOG}`)) return true;
    if (el.querySelector(`${REELS_NAV}, ${POST_DIALOG}`)) return true;
    const hasExplore = Boolean(el.querySelector('a[href="/explore/"]'));
    const hasReelsOrDirect = Boolean(el.querySelector('a[href="/reels/"], a[href*="/direct/"]'));
    return hasExplore && hasReelsOrDirect;
  }

  function findHomeFeedColumn(main, cards) {
    if (!main) return null;
    const cardSet = new Set(cards);
    for (const column of main.querySelectorAll('.xw7yly9')) {
      if (cards.length && cards.every(card => card !== column && column.contains(card)) && !hasNavChrome(column)) {
        return column;
      }
    }
    const storiesEl = main.querySelector(HOME_STORIES);
    const seed = cards[0] || storiesEl || main.querySelector('a[href^="/stories/"]') || main.querySelector(HOME_FEED);
    if (seed && main.contains(seed)) {
      let cur = seed;
      while (cur.parentElement && cur.parentElement !== main) {
        const parent = cur.parentElement;
        if (hasNavChrome(parent)) break;
        if (Gate.isHorizontalFlexOrSplit?.(parent, cur)) break;
        cur = parent;
      }
      if (cur && cur !== main && !cardSet.has(cur) && !hasNavChrome(cur)) {
        return cur;
      }
    }

    for (const candidate of main.querySelectorAll('.xw7yly9')) {
      if (hasNavChrome(candidate) || cardSet.has(candidate)) continue;
      const r = candidate.getBoundingClientRect();
      if (r.width >= 260 && r.width <= 760 && r.top < (window.innerHeight || 900)) {
        return candidate;
      }
    }

    for (const row of [main, ...main.children]) {
      const kids = [...row.children].filter(
        ch => ch instanceof Element && !ch.hasAttribute('data-finite-ui') && !hasNavChrome(ch) && ch.tagName !== 'ASIDE'
      );
      if (kids.length >= 2 && Gate.isHorizontalFlexOrSplit?.(row, kids[0]) && !cardSet.has(kids[0])) {
        return kids[0];
      }
    }
    return null;
  }

  function updateElementMarks(previous, next, attribute) {
    for (const el of previous) {
      if (!next.has(el)) el.removeAttribute(attribute);
    }
    for (const el of next) {
      if (!previous.has(el)) el.setAttribute(attribute, '');
    }
    return next;
  }

  function homeRows(cards, column) {
    const counts = new Map();
    for (const card of cards) {
      for (let el = card.parentElement; el && el !== column; el = el.parentElement) {
        counts.set(el, (counts.get(el) || 0) + 1);
      }
    }

    return cards.map(card => {
      let row = card;
      for (let parent = row.parentElement; counts.get(parent) === 1; parent = row.parentElement) {
        const otherContent = parent.querySelectorAll(`${HOME_STORIES}, ${LOADER}, nav, [role="navigation"], [role="dialog"], aside`);
        if (parent.matches(HOME_FEED) || [...otherContent].some(el => !row.contains(el))) break;
        row = parent;
      }
      return row;
    });
  }

  function trimHomeLists(rows, column, feed, collapsed) {
    const lists = new Set();
    if (feed) lists.add(feed);
    const lastBranches = new Map();
    for (const row of rows) {
      let child = row;
      while (child !== column && child.parentElement) {
        const parent = child.parentElement;
        if (lastBranches.get(parent) === child) break;
        lastBranches.set(parent, child);
        child = parent;
      }
    }

    for (const [parent, lastBranch] of lastBranches) {
      if (parent === column && (hasNavChrome(parent) || Gate.isHorizontalFlexOrSplit(parent, lastBranch))) continue;
      // Inline dimensions on list containers can reserve space for unrendered posts.
      lists.add(parent);
      for (let tail = lastBranch.nextElementSibling; tail; tail = tail.nextElementSibling) {
        if (tail.matches(`[data-finite-ui], ${LOADER}`) || tail.childElementCount || tail.textContent.trim()) continue;
        const inlineSize = tail.style.height || tail.style.minHeight || tail.style.blockSize;
        if (inlineSize.endsWith('px') && Number.parseFloat(inlineSize) >= 64) collapsed.add(tail);
      }
    }
    return lists;
  }

  function collapseHomeBranch(el, collapsed) {
    const chrome = 'header, [role="banner"]';
    if (collapsed.has(el) || el.matches(`[data-finite-ui], ${LOADER}, ${chrome}, aside, footer, [role="complementary"]`) || hasNavChrome(el)) return;
    if (!el.matches(HOME_ARTICLE) && (hasProgressLoader(el) || el.querySelector(chrome))) {
      for (const child of el.children) collapseHomeBranch(child, collapsed);
    } else {
      collapsed.add(el);
    }
  }

  function collapseHomeTail(boundary, column, collapsed) {
    for (let branch = boundary; branch && branch !== column; branch = branch.parentElement) {
      for (let tail = branch.nextElementSibling; tail; tail = tail.nextElementSibling) collapseHomeBranch(tail, collapsed);
    }
  }

  function updateHome(main) {
    if (!main) return;
    const cards = collectHomeFeedCards(main);
    const feed = main.querySelector(HOME_FEED);
    const stories = [...main.querySelectorAll(HOME_STORIES)]
      .filter(el => !el.closest('nav, [role="navigation"], [role="dialog"], aside, article'));
    if (!cards.length && !stories.length && !feed &&
        document.querySelector('input[type="password"], a[href*="/accounts/login"], a[href*="/accounts/emailsignup"]')) {
      homeSlot.remove();
      setBlankAttr('');
      return;
    }
    if (main === homeTransitionMain && !stories.length && !feed) {
      const hasNewHomeCards = cards.some(card => {
        const markers = [card, ...card.querySelectorAll(HOME_CARD_MARKERS)];
        return markers.every(marker => !lastOtherMarkers.has(marker)) || markers.some(marker => {
          const key = marker.matches(GRID_LINKS) ? gridLinkKey(marker) : '';
          return key && lastOtherMarkers.get(marker) !== key;
        });
      });
      if (!hasNewHomeCards) {
        if (!homeTransitionTimer) homeTransitionTimer = setTimeout(() => {
          homeTransitionTimer = 0;
          homeTransitionMain = null;
          if (surface === 'feed') schedule(false);
        }, 1250);
        return;
      }
    }
    clearTimeout(homeTransitionTimer);
    homeTransitionTimer = 0;
    homeTransitionMain = null;
    homeMarker = cards[0] || stories[0] || feed;
    if (restoreHomeFeed && cards.length) {
      if (!cards.some(card => homeAdmitted.has(homePostKey(card)))) homeAdmitted.clear();
      restoreHomeFeed = false;
    }

    const feedColumn = findHomeFeedColumn(main, cards);
    const column = feedColumn && cards.every(card => feedColumn.contains(card)) ? feedColumn : main;
    const rows = homeRows(cards, column);
    const collapsed = new Set();
    const visibleKeys = new Set();
    homeVisibleCards = [];
    let anchor = null;
    for (const [index, card] of cards.entries()) {
      const key = homePostKey(card);
      if (homeAdmitted.size < homeLimit) homeAdmitted.add(key);
      if (homeAdmitted.has(key) && !visibleKeys.has(key)) {
        visibleKeys.add(key);
        homeVisibleCards.push(card);
        anchor = rows[index];
      } else {
        collapsed.add(rows[index]);
      }
    }
    const locked = homeLimit === 0;
    const showGate = locked || homeAdmitted.size >= homeLimit;
    if (locked) {
      for (const tray of stories) collapsed.add(tray);
      for (const child of column.children) collapseHomeBranch(child, collapsed);
    } else if (showGate) {
      const boundary = anchor || (column.contains(homeSlot) ? homeSlot : null);
      collapseHomeTail(boundary, column, collapsed);
    }
    const lists = trimHomeLists(rows, column, feed, collapsed);
    // The virtualizer can remove its rows before mounting the next window.
    for (const list of homeLists) {
      if (column.contains(list)) lists.add(list);
    }
    homeLists = updateElementMarks(homeLists, lists, HOME_LIST);
    homeCollapsed = updateElementMarks(homeCollapsed, collapsed, HOME_COLLAPSED);
    setBlankAttr('');
    for (const el of collapsed) {
      for (const video of el.querySelectorAll('video')) {
        if (!video.paused) video.pause();
      }
    }

    if (!showGate) {
      homeGate.mountInside(homeSlot, homeAdmitted.size, false);
      homeSlot.remove();
      return;
    }
    if (anchor) {
      if (anchor.nextElementSibling !== homeSlot) anchor.after(homeSlot);
    } else if (!column.contains(homeSlot) || (locked && homeSlot.parentElement !== column)) {
      column.prepend(homeSlot);
    }
    homeSlot.classList.toggle('initial', locked);
    const isMainFallback = !anchor && homeSlot.parentElement === main;
    homeSlot.classList.toggle('main-fallback', isMainFallback);
    if (isMainFallback) {
      const left = Math.max(0, leftNavRightEdge() - main.getBoundingClientRect().left);
      homeSlot.style.setProperty('--volition-home-nav-inset', `${left}px`);
    }
    const width = homeVisibleCards.at(-1)?.getBoundingClientRect().width;
    homeGate.host.style.setProperty('--v-card-max-width', width ? `${Math.round(width)}px` : '420px');
    homeGate.mountInside(homeSlot, homeAdmitted.size, true);
  }

  function collapseGridBranch(el, collapsed, loaderShells) {
    const controls = `[data-finite-ui], ${GRID_CHROME}`;
    if (collapsed.has(el) || el.matches(`${controls}, ${LOADER}`)) return;
    const hasControls = el.querySelector(controls);
    const hasLoader = el.querySelector(LOADER);
    if (hasLoader && !hasControls) loaderShells.add(el);
    if (hasControls || hasLoader) {
      for (const child of el.children) collapseGridBranch(child, collapsed, loaderShells);
    } else {
      collapsed.add(el);
    }
  }

  function gridLayout(el) {
    const style = getComputedStyle(el);
    if (style.display.includes('grid')) return 'grid';
    if (style.display.includes('flex') && style.flexDirection.startsWith('row')) return style.flexWrap === 'nowrap' ? 'row' : 'wrap';
    return '';
  }

  function gridBoundary(lastTile, branches, main, tileCount) {
    for (let parent = lastTile.parentElement; parent && parent !== main; parent = parent.parentElement) {
      const layout = gridLayout(parent);
      if (parent.matches('[role="row"]') || (layout && branches.get(parent)?.count < tileCount) || layout === 'row') return parent;
      if (layout) break;
    }
    return lastTile;
  }

  function setProfileGridTracks(grid, size = '') {
    if (profileTrackGrid && profileTrackGrid !== grid) {
      profileTrackGrid.style.removeProperty(GRID_TRACK_SIZE);
    }
    if (grid && grid.style.getPropertyValue(GRID_TRACK_SIZE) !== size) {
      grid.style.setProperty(GRID_TRACK_SIZE, size);
    }
    profileTrackGrid = grid;
  }

  function profileTrackSize(grid) {
    if (getComputedStyle(grid).gridTemplateAreas !== 'none') return '';
    const nativeRows = grid.style.gridTemplateRows || (grid !== profileTrackGrid
      ? grid.computedStyleMap?.().get('grid-template-rows')?.toString()
      : '');
    if (!nativeRows) return grid.style.getPropertyValue(GRID_TRACK_SIZE);
    const repeated = nativeRows.match(/^repeat\(\s*[1-9]\d*\s*,\s*(.+?)\s*\)$/)?.[1];
    const tracks = nativeRows.trim().split(/\s+/);
    const uniform = tracks.length > 1 && tracks.every(track => track === tracks[0]) ? tracks[0] : '';
    const size = repeated || uniform;
    return size && CSS.supports('grid-auto-rows', size) ? size : '';
  }

  function clearProfileScrollRange() {
    if (!profileScrollRange) return;
    profileResizeObserver.disconnect();
    document.documentElement.style.removeProperty(PROFILE_SCROLL_FLOOR);
    profileScrollRange = null;
  }

  function rememberProfileScrollRange(main, firstTile) {
    const scroller = document.scrollingElement;
    if (!scroller) return;
    if (profileScrollRange?.main !== main) {
      clearProfileScrollRange();
      profileScrollRange = { main, firstTile, height: 0 };
      profileResizeObserver.observe(main);
      profileResizeObserver.observe(document.body);
    }
    profileScrollRange.firstTile = firstTile;
    const height = scroller.scrollHeight;
    if (height <= profileScrollRange.height) return;
    // Keep the settled end in place before Instagram can remove rows or its footer.
    profileScrollRange.height = height;
    document.documentElement.style.setProperty(PROFILE_SCROLL_FLOOR, `${height}px`);
  }

  function gridStart(firstTile, main) {
    let start = firstTile;
    for (let parent = start.parentElement; parent && parent !== main; parent = start.parentElement) {
      if (parent.matches(GRID_CHROME) || parent.querySelector(GRID_CHROME)) break;
      start = parent;
    }
    return start;
  }

  function findProfileTabBar(main, owner, tiles) {
    const tabs = [...main.querySelectorAll('a[href]')].map(link => ({ link, key: routeFor(link.pathname).key }))
      .filter(({ key }) => profileTabsOwner(key) === owner);
    const isGalleryAncestor = el => tiles.some(({ link }) => el.contains(link));
    const marked = tabs.map(({ link }) => link.closest('[role="tablist"]'))
      .find(el => el && el !== main && main.contains(el) && !isGalleryAncestor(el));
    if (marked) return marked;
    const subTab = tabs.find(({ key }) => !key.endsWith('/posts'));
    if (!subTab) return null;
    for (let bar = subTab.link.parentElement; bar && bar !== main; bar = bar.parentElement) {
      if (isGalleryAncestor(bar)) break;
      if (tabs.some(({ link, key }) => key !== subTab.key && bar.contains(link))) return bar;
    }
    return null;
  }

  function lockProfileTabs(tabs) {
    if (lockedProfileTabs === tabs) return;
    lockedProfileTabs?.removeAttribute(PROFILE_TABS_LOCKED);
    lockedProfileTabs = tabs;
    lockedProfileTabs?.setAttribute(PROFILE_TABS_LOCKED, '');
  }

  function maskProfileViewerBackground(main, viewer, opening = false) {
    const backgrounds = new Set();
    const hidden = new Set();
    if (viewer || opening) {
      const content = viewer?.content || viewer?.element;
      for (const root of new Set([routeMain, main])) {
        if (!root?.isConnected || content?.contains(root)) continue;
        backgrounds.add(root);
        for (const { el, key } of collectGridTiles(root, content, true)) {
          if (!gridAdmitted.has(key)) hidden.add(el);
          else el.removeAttribute(PROFILE_VIEWER_MASK);
        }
      }
    }
    profileViewerBackgrounds = updateElementMarks(profileViewerBackgrounds, backgrounds, PROFILE_VIEWER_BACKGROUND);
    maskedProfileViewerTiles = updateElementMarks(maskedProfileViewerTiles, hidden, PROFILE_VIEWER_MASK);
  }

  function atPostDialogBoundary(viewer) {
    const profile = surface === 'grid' && Boolean(profileTabsOwner(lastRouteKey));
    if (nativeViewerVisit || (reelShortcode(location.pathname) && !profile)) return false;
    const code = postShortcode(location.pathname);
    const key = `post:${code}`;
    if (surface === 'feed' && homeLimit > 0 && homeAdmitted.size >= homeLimit) {
      const lastCard = homeVisibleCards.at(-1);
      return lastCard?.isConnected && homePostKeys.get(lastCard)?.key === key &&
        Boolean(viewer === undefined ? findPostViewer() : viewer);
    }
    if (profile) {
      // The native gallery can detach rows while its viewer stays open.
      const tileKey = postOverlay?.code === code && postOverlay.tileKey || key;
      return [...gridAdmitted].at(-1) === tileKey && Boolean(viewer === undefined ? findPostViewer() : viewer);
    }
    if (surface === 'grid' && gridLimit > 0 && gridAdmitted.size >= gridLimit) {
      const lastTile = gridVisibleTiles.at(-1);
      return lastTile?.link.isConnected && lastTile.key === key &&
        Boolean(viewer === undefined ? findPostViewer() : viewer);
    }
    return false;
  }

  function updatePostDialogNavigation(viewer = findPostViewer()?.element || null) {
    const hidden = new Set();
    if (atPostDialogBoundary(viewer)) {
      const root = viewer === postOverlay?.element ? postOverlay.content || viewer : viewer;
      for (const button of root.querySelectorAll(`${POST_DIALOG_NEXT}, ${REEL_NEXT}`)) {
        let wrapper = button;
        // Instagram may paint the arrow's circle on a separate wrapper.
        for (let parent = wrapper.parentElement; parent && parent !== root; parent = wrapper.parentElement) {
          const otherControls = [...parent.querySelectorAll(POST_DIALOG_CONTROL)].some(control => !wrapper.contains(control));
          if (otherControls || parent.querySelector(`${HOME_ARTICLE}, video`)) break;
          wrapper = parent;
        }
        hidden.add(wrapper);
      }
    }
    hiddenPostDialogNext = updateElementMarks(hiddenPostDialogNext, hidden, POST_DIALOG_HIDDEN_NEXT);
  }

  function postViewerContains(target) {
    return postOverlay?.element.contains(target) || postOverlay?.content?.contains(target);
  }

  function isProfileReelForwardBoundary(target) {
    return Boolean(reelShortcode(location.pathname) && profileTabsOwner(lastRouteKey) && target instanceof Element &&
      postViewerContains(target) && !target.closest('input, textarea, select, [role="slider"], [contenteditable="true"]') &&
      atPostDialogBoundary(postOverlay.element));
  }

  window.addEventListener('wheel', event => {
    if (event.deltaX <= Math.abs(event.deltaY) || !isProfileReelForwardBoundary(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, passive: false });

  let profileReelTouchStart = null;
  window.addEventListener('touchstart', event => {
    profileReelTouchStart = event.touches.length === 1 && isProfileReelForwardBoundary(event.target) ? event.touches[0] : null;
  }, { capture: true, passive: true });

  window.addEventListener('touchmove', event => {
    const touch = event.touches[0];
    if (!profileReelTouchStart || event.touches.length !== 1 ||
        profileReelTouchStart.clientX - touch.clientX <= Math.abs(profileReelTouchStart.clientY - touch.clientY) ||
        !isProfileReelForwardBoundary(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, passive: false });

  function updateGrid(main) {
    if (!main) return;
    if (gridLimit > 0) lockProfileTabs(null);
    const saved = isSavedGridRoute();
    const profileGrid = isProfileGridRoute();
    const profile = profileGrid && !saved;
    const tiles = collectGridTiles(main);
    const currentTiles = tiles.filter(tile => staleGridLinks.get(tile.link) !== tile.key);
    const profileOwner = gridLimit === 0 && profileTabsOwner(lastRouteKey);
    const tabBar = profileOwner ? findProfileTabBar(main, profileOwner, tiles) : null;
    lockProfileTabs(tabBar);
    if (profile && gridLimit === 0 && !tiles.length && gridContentRoute === lastRouteKey &&
        main.contains(gridSlot) && hasProgressLoader(main)) {
      // Keep the current gate and loader geometry through an empty native render.
      return;
    }
    if (restoreGridWindow && currentTiles.length) {
      // A replacement gallery can reuse a pinned post while remounting the rest of the batch.
      const hasAdmittedTile = currentTiles.some(tile => gridAdmitted.has(tile.key));
      const replacedFromStart = currentTiles[0].key === gridAdmitted.values().next().value &&
        currentTiles.every(tile => !lastGridLinkKeys.has(tile.link));
      if (!hasAdmittedTile || (profileGrid && replacedFromStart)) gridAdmitted.clear();
      restoreGridWindow = false;
    }
    if (currentTiles.length) {
      lastGridLinkKeys = new WeakMap(currentTiles.map(({ link, key }) => [link, key]));
      lastGridFront = currentTiles.slice(0, GRID_BATCH_STEP);
      gridContentRoute = lastRouteKey;
    }
    const visibleKeys = new Set();
    gridVisibleTiles = [];
    for (const tile of currentTiles) {
      if (gridAdmitted.size < gridLimit) gridAdmitted.add(tile.key);
      if (gridAdmitted.has(tile.key) && !visibleKeys.has(tile.key)) {
        visibleKeys.add(tile.key);
        gridVisibleTiles.push(tile);
      }
    }

    const visible = new Set(gridVisibleTiles.map(tile => tile.el));
    const tileEls = new Set(tiles.map(tile => tile.el));
    const branches = new Map();
    for (const { el } of tiles) {
      for (let branch = el; branch && branch !== main; branch = branch.parentElement) {
        const state = branches.get(branch) || { count: 0, hasVisible: false };
        state.count++;
        state.hasVisible ||= visible.has(el);
        branches.set(branch, state);
      }
    }

    const collapsed = new Set();
    const loaderShells = new Set();
    const lists = new Map();
    // Restore the unlocked branches before reading any grid layout.
    for (const [branch, { hasVisible }] of branches) {
      if (hasVisible && gridCollapsed.has(branch)) branch.removeAttribute(MASK_ATTR);
      if (!hasVisible) collapseGridBranch(branch, collapsed, loaderShells);
    }
    for (const [branch, { hasVisible }] of branches) {
      if (!tileEls.has(branch) && !branch.matches(GRID_CHROME) && !branch.querySelector(GRID_CHROME)) {
        const previousLayout = !hasVisible && gridCollapsed.has(branch) ? gridLists.get(branch) : null;
        lists.set(branch, previousLayout || (gridLayout(branch) ? 'layout' : 'wrapper'));
      }
    }
    // Native virtualizers may detach a whole window before their new tiles arrive.
    for (const [list, kind] of gridLists) {
      if (!branches.has(list) && main.contains(list)) lists.set(list, kind);
    }

    const lastTile = gridVisibleTiles.at(-1)?.el;
    const boundary = lastTile ? gridBoundary(lastTile, branches, main, tiles.length) : null;
    const batchComplete = gridLimit > 0 && gridAdmitted.size >= gridLimit;
    const continuingProfile = profile && gridLimit > GRID_BATCH_STEP && boundary;
    if (tabBar || batchComplete || continuingProfile) {
      const end = tabBar || boundary || (main.contains(gridSlot) ? gridSlot : null);
      for (let branch = end; branch && branch !== main; branch = branch.parentElement) {
        for (let tail = branch.nextElementSibling; tail; tail = tail.nextElementSibling) {
          collapseGridBranch(tail, collapsed, loaderShells);
        }
      }
    }

    gridCollapsed = updateElementMarks(gridCollapsed, collapsed, MASK_ATTR);
    gridLoaderShells = updateElementMarks(gridLoaderShells, loaderShells, GRID_LOADER_SHELL);
    for (const list of gridLists.keys()) {
      if (!lists.has(list)) list.removeAttribute(GRID_LIST);
    }
    for (const [list, kind] of lists) {
      if (gridLists.get(list) !== kind) list.setAttribute(GRID_LIST, kind);
    }
    gridLists = lists;
    setBlankAttr('');
    updatePostDialogNavigation();

    const loading = [...main.querySelectorAll(LOADER)].some(loader => !loader.closest(GRID_CHROME));
    const searchActive = document.activeElement?.matches(GRID_SEARCH_FIELD);
    const staleWindow = tiles.length > 0 && !currentTiles.length && !gridAdmitted.size;
    const hasMore = gridIsEndless || loading || currentTiles.some(tile => !gridAdmitted.has(tile.key)) ||
      (main.contains(gridSlot) && gridSlot.classList.contains('complete'));
    const batchReady = gridLimit === 0 ? currentTiles.length > 0 || tabBar : batchComplete && hasMore;
    const shouldShow = !searchActive && !staleWindow && batchReady;
    // View more can reveal a partial native window before the remaining posts arrive.
    // Keep unused explicit tracks trimmed during that interval as well.
    let trackGrid = profile && boundary ? [boundary, boundary.parentElement].find(el =>
      lists.get(el) === 'layout' && gridLayout(el) === 'grid') : null;
    if (profile && !currentTiles.length && main.contains(profileTrackGrid)) trackGrid = profileTrackGrid;
    const trackSize = trackGrid ? profileTrackSize(trackGrid) : '';
    setProfileGridTracks(trackSize ? trackGrid : null, trackSize);

    if (!shouldShow) {
      gridGate.mountInside(null, gridAdmitted.size, false);
      gridSlot.remove();
      if (profile && !loading) clearProfileScrollRange();
      return;
    }

    const keepProfileBoundary = profile && batchComplete && !lastTile && profileGateLayout?.limit === gridLimit;
    // Reserve the previous boundary before trimming the native spacer so the browser never clamps the current scroll.
    gridSlot.style.paddingBlockStart = keepProfileBoundary ? `${profileGateLayout.offset}px` : '';
    if (boundary) {
      const anchor = trackSize ? trackGrid : boundary;
      if (anchor.nextElementSibling !== gridSlot) anchor.after(gridSlot);
    } else if (gridLimit === 0 && (tabBar || currentTiles.length)) {
      const start = tabBar || gridStart(currentTiles[0].el, main);
      if (start.previousElementSibling !== gridSlot) start.before(gridSlot);
    } else if (!main.contains(gridSlot)) {
      main.append(gridSlot);
    }
    gridSlot.classList.toggle('complete', gridLimit > 0);
    gridSlot.classList.toggle('saved-posts', saved);
    const recycledWindow = currentTiles.length > 0 || gridSlot.classList.contains('empty-profile-window');
    gridSlot.classList.toggle('empty-profile-window', profile && gridLimit > 0 && !lastTile && recycledWindow);
    gridGate.mountInside(gridSlot, gridAdmitted.size, true);
    const fullProfileWindow = profile && gridLimit > 0 && gridVisibleTiles.length >= gridLimit;
    if (keepProfileBoundary || (profile && lastTile &&
        (fullProfileWindow || profileGateLayout?.limit !== gridLimit || profileGateLayout.main !== main))) {
      const offset = gridSlot.getBoundingClientRect().top - main.getBoundingClientRect().top;
      if (keepProfileBoundary) {
        gridSlot.style.paddingBlockStart = `${Math.max(0, profileGateLayout.offset - offset)}px`;
      } else {
        profileGateLayout = { main, limit: gridLimit, offset: Math.max(0, offset) };
      }
    }
    if (profile && (gridLimit === 0 || fullProfileWindow)) rememberProfileScrollRange(main, currentTiles[0]?.link || tabBar);
  }

  function activeUrlShortcode() {
    return reelShortcode(location.pathname);
  }

  function overlayReelViewer() {
    return postOverlay?.reels ? postOverlay.content || postOverlay.element : null;
  }

  function activeReelViewer() {
    if (nativeViewerVisit || switchingMain) return null;
    if (surface === 'reels') return findActiveMain() || document.body;
    return reelShortcode(location.pathname) ? overlayReelViewer() : null;
  }

  function reelInputApplies(target) {
    if (nativeViewerVisit || switchingMain) return false;
    if (surface === 'reels') return true;
    const viewer = overlayReelViewer();
    if (!viewer || !reelShortcode(location.pathname)) return false;
    return target === document.body || (target instanceof Element && (reelsStage.contains(target) ||
      (viewer.contains(target) && !inNestedReelDialog(target, viewer))));
  }

  function inNestedReelDialog(element, root) {
    const dialog = element.closest(POST_DIALOG);
    return dialog && dialog !== root && root.contains(dialog);
  }

  function reelViewport(video) {
    let top = 0;
    let bottom = window.innerHeight;
    let scroller = null;
    for (let parent = video.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const overflow = getComputedStyle(parent).overflowY;
      if (overflow === 'visible') continue;
      if (!scroller && parent.scrollHeight > parent.clientHeight && /^(auto|scroll|overlay)$/.test(overflow)) {
        scroller = parent;
      }
      const contentTop = parent.getBoundingClientRect().top + parent.clientTop;
      top = Math.max(top, contentTop);
      bottom = Math.min(bottom, contentTop + parent.clientHeight);
    }
    return { top, bottom, scroller };
  }

  function activeReelId(slide, video, urlCode) {
    const linkCode = [...slide.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"]')]
      .map(link => reelShortcode(link.pathname)).find(Boolean) || '';
    const source = (video.getAttribute('src') || video.querySelector('source[src]')?.src || video.currentSrc || video.poster || '').split('?')[0];
    const previous = reelIdentityByVideo.get(video);
    if (reelUrlCode !== urlCode || (urlCode && linkCode === urlCode)) {
      reelUrlCode = urlCode;
      reelUrlVideo = urlCode ? video : null;
    } else if (reelUrlVideo === video && linkCode && previous?.linkCode !== linkCode) {
      reelUrlVideo = null;
    }
    // The canonical viewer URL can change while Instagram keeps the same video mounted.
    const code = urlCode && (!linkCode || reelUrlVideo === video) ? urlCode : linkCode;
    const sameItem = previous && (!previous.code || !code || previous.code === code) &&
      (!previous.source || !source || previous.source === source || (code && previous.code === code));
    const knownCode = code || (sameItem ? previous.code : '');
    const knownSource = source || (sameItem ? previous.source : '');
    let id = getItemId(video);
    if (knownCode) id = `reel:${knownCode}`;
    else if (knownSource) id = `src:${knownSource}`;
    // Hydration can add the permalink or source after the Reel was admitted.
    if (sameItem && previous.id !== id && admittedReels.delete(previous.id)) {
      admittedReels.add(id);
      if (reelFrontier?.id === previous.id) reelFrontier.id = id;
      if (pausedReelId === previous.id) pausedReelId = id;
    }
    reelIdentityByVideo.set(video, { id, code: knownCode, source: knownSource, linkCode });
    return id;
  }

  function detectActiveReel(main) {
    const videos = [...main.querySelectorAll('video')]
      .filter(video => !video.closest(`[hidden], ${REELS_NAV}, header, [data-finite-ui]`) && !inNestedReelDialog(video, main));
    let bestVideo = null;
    let viewport = null;
    let bestDist = Infinity;
    let bestIsNative = false;

    for (const video of videos) {
      const isNative = Boolean(video.closest('[data-testid="reel-item"]'));
      if (bestIsNative && !isNative) continue;
      const frame = video.getBoundingClientRect();
      if (!frame.width || !frame.height || frame.bottom <= 0 || frame.top >= window.innerHeight ||
          frame.right <= 0 || frame.left >= window.innerWidth) continue;
      const bounds = reelViewport(video);
      if (Math.min(frame.bottom, bounds.bottom) <= Math.max(frame.top, bounds.top)) continue;
      const dist = Math.abs((frame.top + frame.bottom - bounds.top - bounds.bottom) / 2);
      if ((isNative && !bestIsNative) || dist < bestDist) {
        bestIsNative = isNative;
        bestDist = dist;
        bestVideo = video;
        viewport = bounds;
      }
    }

    const urlCode = activeUrlShortcode();
    if (!bestVideo) {
      return urlCode ? { id: `reel:${urlCode}`, video: null, slide: null, slides: [] } : null;
    }

    let slide = bestVideo;
    while (slide.parentElement && slide.parentElement !== main) {
      if (slide.parentElement.querySelectorAll('video').length > 1) break;
      slide = slide.parentElement;
    }

    const slides = collectReels(main);
    slide = slides.find(item => item.contains(bestVideo)) || slide;
    const id = activeReelId(slide, bestVideo, urlCode);
    return { id, video: bestVideo, slide, slides, viewport };
  }

  function withholdReelsBeyondBatch(active, main) {
    if (!active || !reelFrontier) return;
    if (active.id === reelFrontier.id && active.slide) reelFrontier.slide = active.slide;
    const frontierIndex = active.slides.indexOf(reelFrontier.slide);
    if (frontierIndex < 0) return;
    const remaining = reelBudget - admittedReels.size;
    const withheld = new Set();
    for (const slide of active.slides.slice(frontierIndex + remaining + 1)) {
      let branch = slide;
      for (let parent = branch.parentElement; parent && parent !== main; parent = branch.parentElement) {
        if (parent.querySelector(`${REELS_NAV}, ${REEL_CLOSE}`) ||
            active.slides.some(other => other !== slide && parent.contains(other))) break;
        branch = parent;
      }
      withheld.add(branch);
    }
    withheldReelSlides = updateElementMarks(withheldReelSlides, withheld, REEL_WITHHELD);
  }

  function positionReelCard(active) {
    const minLeft = leftNavRightEdge() + 12;
    const frameEl = active?.video || active?.slide || null;
    if (frameEl) {
      const fr = frameEl.getBoundingClientRect();
      const top = Math.max(12, Math.ceil(fr.top), Math.ceil(active.viewport?.top ?? 0));
      const bottom = Math.min(window.innerHeight - 12, Math.floor(fr.bottom), Math.floor(active.viewport?.bottom ?? window.innerHeight));
      const left = Math.max(minLeft, Math.round(fr.left));
      const width = Math.min(Math.round(fr.right), window.innerWidth - 12) - left;
      if (width > 0 && bottom > top) {
        reelsStage.style.top = `${top}px`;
        reelsStage.style.left = `${left}px`;
        reelsStage.style.width = `${width}px`;
        reelsStage.style.height = `${bottom - top}px`;
        return;
      }
    }

    const availW = Math.max(0, window.innerWidth - minLeft);
    const cardW = Math.min(392, Math.max(0, availW - 32));
    const viewportTop = active?.viewport?.top ?? 0;
    const viewportHeight = (active?.viewport?.bottom ?? window.innerHeight) - viewportTop;
    const cardH = Math.min(696, Math.max(0, viewportHeight - 32));
    const left = Math.round(minLeft + (availW - cardW) / 2);
    const top = Math.round(viewportTop + (viewportHeight - cardH) / 2);
    reelsStage.style.top = `${top}px`;
    reelsStage.style.left = `${left}px`;
    reelsStage.style.width = `${cardW}px`;
    reelsStage.style.height = `${cardH}px`;
  }

  function setReelPauseTargets(viewer, scroller) {
    if (fallbackReelViewer !== viewer) {
      fallbackReelViewer?.removeAttribute(REEL_VIEWER_ATTR);
      fallbackReelViewer?.removeAttribute(OVERLAY_REEL_PAUSE_ATTR);
      fallbackReelViewer = viewer;
      fallbackReelViewer?.setAttribute(viewer === overlayReelViewer() ? OVERLAY_REEL_PAUSE_ATTR : REEL_VIEWER_ATTR, '');
    }
    if (pausedReelScroller !== scroller) {
      pausedReelScroller?.removeAttribute(REEL_SCROLL_ATTR);
      pausedReelScroller = scroller;
      pausedReelScroller?.setAttribute(REEL_SCROLL_ATTR, '');
    }
  }

  function releaseReelsPause() {
    reelsPaused = false;
    pausedReelId = '';
    reelsStage.hidden = true;
    setReelPauseTargets(null, null);
    setBlankAttr('');
  }

  function engageReelsPause(active, main) {
    reelsPaused = true;
    pausedReelId = active?.id || '';
    const overlayViewer = main === overlayReelViewer();
    const stageParent = overlayViewer && main.closest('dialog:modal') || document.body;
    if (reelsStage.parentElement !== stageParent) stageParent.append(reelsStage);
    positionReelCard(active);
    const scroller = active?.viewport?.scroller || null;
    const fallback = overlayViewer ? main : main === document.body ? scroller || active?.slide || null : null;
    setReelPauseTargets(fallback, scroller);
    if (!overlayViewer) setBlankAttr('reels');
    for (const v of (overlayViewer ? main : document).querySelectorAll('video')) {
      try { v.pause(); } catch {}
    }
    setCssHold(true);
    reelsGate.setLimit(reelBudget);
    reelsGate.mountInside(reelsStage, admittedReels.size, true);
    reelsStage.hidden = false;
  }

  function unlockNextReelsBatch() {
    const main = activeReelViewer();
    if (!main) return;
    reelBudget = admittedReels.size + REEL_STEP;
    reelsGate.setLimit(reelBudget);
    releaseReelsPause();
    setCssHold(admittedReels.size >= reelBudget);
    const active = detectActiveReel(main);
    updateReels(main, active);
    active?.video?.play?.().catch(() => {});
    schedule(true);
  }

  function updateReels(main = activeReelViewer(), active = main && detectActiveReel(main)) {
    if (!main) return;

    if (reelBudget === 0) {
      engageReelsPause(active, main);
      return;
    }

    if (!active?.id) return;

    if (active.id === pausedReelId) {
      engageReelsPause(active, main);
      return;
    }

    if (admittedReels.has(active.id)) {
      if (reelsPaused) releaseReelsPause();
      withholdReelsBeyondBatch(active, main);
      setCssHold(admittedReels.size >= reelBudget);
      return;
    }

    if (admittedReels.size < reelBudget) {
      admittedReels.add(active.id);
      reelFrontier = { id: active.id, slide: active.slide };
      withholdReelsBeyondBatch(active, main);
      releaseReelsPause();
      setCssHold(admittedReels.size >= reelBudget);
      return;
    }

    engageReelsPause(active, main);
  }

  function resetReelSession(budget = 0) {
    admittedReels.clear();
    reelIdentityByVideo = new WeakMap();
    reelUrlCode = '';
    reelUrlVideo = null;
    reelBudget = budget;
    reelFrontier = null;
    withheldReelSlides = updateElementMarks(withheldReelSlides, new Set(), REEL_WITHHELD);
    releaseReelsPause();
    setCssHold(false);
    reelsGate.reset(budget);
  }

  function resetAll(wasReels = false) {
    if (wasReels) {
      for (const v of document.querySelectorAll('video')) {
        try { v.pause(); } catch {}
      }
    }
    homeLimit = 0;
    gridLimit = 0;
    gridViewerOpening = null;
    postOverlay = null;
    maskProfileViewerBackground(null, null);
    restoreHomeFeed = false;
    restoreGridWindow = false;
    exploreReturnScroll = null;
    homeCollapsed = updateElementMarks(homeCollapsed, new Set(), HOME_COLLAPSED);
    homeLists = updateElementMarks(homeLists, new Set(), HOME_LIST);
    homeAdmitted.clear();
    homePostKeys = new WeakMap();
    homeVisibleCards = [];
    homeSlot.remove();
    gridCollapsed = updateElementMarks(gridCollapsed, new Set(), MASK_ATTR);
    gridLoaderShells = updateElementMarks(gridLoaderShells, new Set(), GRID_LOADER_SHELL);
    lockProfileTabs(null);
    for (const list of gridLists.keys()) list.removeAttribute(GRID_LIST);
    gridLists.clear();
    setProfileGridTracks(null);
    profileGateLayout = null;
    clearProfileScrollRange();
    gridSlot.style.paddingBlockStart = '';
    gridAdmitted.clear();
    gridVisibleTiles = [];
    gridSlot.remove();
    hiddenPostDialogNext = updateElementMarks(hiddenPostDialogNext, new Set(), POST_DIALOG_HIDDEN_NEXT);
    resetReelSession();
    reelsPaused = surface === 'reels';
    homeGate.reset(0);
    gridGate.reset(0);
    if (surface === 'feed' || surface === 'grid' || surface === 'reels') {
      setBlankAttr(surface);
      setCssHold(surface === 'reels');
    } else {
      setBlankAttr('');
      setCssHold(false);
    }
  }

  function markStaleGridNodes(links) {
    staleGridLinks = links;
    clearTimeout(staleClearTimer);
    staleClearTimer = setTimeout(() => {
      staleGridLinks = new WeakMap();
      if (surface === 'grid') schedule(false);
    }, 2500);
  }

  function currentRouteMarker(main) {
    if (!main) return null;
    for (const node of main.querySelectorAll(ROUTE_MEDIA)) {
      if (node.closest(`${POST_DIALOG}, ${REELS_NAV}, aside, header, footer, [data-finite-ui], [hidden], [inert], [aria-hidden="true"]`)) continue;
      const key = node.matches(GRID_LINKS) ? gridLinkKey(node) : node.matches(HOME_ARTICLE)
        ? homePostIdentity(node) || articleKey(node) : node.getAttribute('poster') || node.getAttribute('src') || '';
      if (!key && node.matches(GRID_LINKS)) continue;
      let branch = node;
      while (branch !== main) {
        // Ignore display:none from our own batch masks when recognizing the outgoing page.
        if (!branch.matches(`[${HOME_COLLAPSED}], [${MASK_ATTR}]`) && getComputedStyle(branch).display === 'none') break;
        branch = branch.parentElement;
      }
      if (branch === main) return { node, key };
    }
    return null;
  }

  function gridFrontChanged(main) {
    if (gridContentRoute !== lastRouteKey || !lastGridFront.length) return false;
    const front = collectGridTiles(main).slice(0, lastGridFront.length);
    return front.length !== lastGridFront.length || front.some(({ link, key }, index) =>
      link !== lastGridFront[index].link || key !== lastGridFront[index].key);
  }

  function setSwitchingMain(main) {
    if (switchingMain === main) return;
    switchingMain?.removeAttribute('data-volition-ig-switching');
    switchingMain = main;
    switchingSince = main ? performance.now() : 0;
    switchingMain?.setAttribute('data-volition-ig-switching', '');
    if (main) document.documentElement.dataset.volitionIgSwitchingRoute = surface;
    else delete document.documentElement.dataset.volitionIgSwitchingRoute;
  }

  function showNativeViewer(main) {
    if (!nativeViewerVisit) {
      nativeViewerVisit = { main: null, marker: null };
      setSwitchingMain(null);
      document.documentElement.toggleAttribute('data-volition-ig-native-viewer', true);
      setBlankAttr('');
      setCssHold(false);
      clearProfileScrollRange();
      setReelPauseTargets(null, null);
      withheldReelSlides = updateElementMarks(withheldReelSlides, new Set(), REEL_WITHHELD);
      reelsStage.hidden = true;
    }
    const marker = currentRouteMarker(main);
    if (main && (main !== routeMain || (marker && marker.node !== routeMarker?.node))) {
      nativeViewerVisit.main = main;
      nativeViewerVisit.marker = marker;
    }
  }

  function resumeFeedWindow() {
    restoreHomeFeed = surface === 'feed';
    restoreGridWindow = surface === 'grid' && (isProfileGridRoute() || lastRouteKey === EXPLORE_ROUTE);
    if (restoreGridWindow) {
      clearTimeout(staleClearTimer);
      staleGridLinks = new WeakMap();
    }
  }

  function apply() {
    if (!document.body) return;
    const reel = reelShortcode(location.pathname);
    if (reel) rememberProfileReelReturn();
    const main = findActiveMain();
    const opening = gridViewerLaunch();
    const viewer = findPostViewer(opening);
    if (opening && !viewer) {
      // Native navigation can change the URL before the viewer is mounted.
      if (profileTabsOwner(lastRouteKey)) maskProfileViewerBackground(main, null, true);
      return;
    }
    const route = instagramRoute(main, viewer);
    if (route.nativeViewer) {
      showNativeViewer(main);
      return;
    }
    if (gridViewerOpening?.exploreViewerEntered && !opening && route.key === EXPLORE_ROUTE) {
      if (!main || !isVisibleViewer(main) || !collectGridTiles(main).length) return;
      exploreReturnScroll = gridViewerOpening.scrollY;
      gridViewerOpening = null;
      resumeFeedWindow();
    }
    const marker = currentRouteMarker(main);
    if (nativeViewerVisit) {
      if (route.key === lastRouteKey && !viewer && (
        ((surface === 'feed' || surface === 'grid') && (!main || !isVisibleViewer(main))) ||
        (main && main === nativeViewerVisit.main && marker?.node === nativeViewerVisit.marker?.node && marker?.key === nativeViewerVisit.marker?.key)
      )) return;
      nativeViewerVisit = null;
      document.documentElement.removeAttribute('data-volition-ig-native-viewer');
      if (route.key === lastRouteKey && !postOverlay) resumeFeedWindow();
    }
    if (surface === 'grid' && route.key === lastRouteKey && profileTabsOwner(lastRouteKey) && (viewer || postOverlay)) {
      maskProfileViewerBackground(main, viewer || postOverlay);
    }
    if ((surface === 'feed' || surface === 'grid') && route.key === lastRouteKey && viewer) {
      const wasOverlayReels = postOverlay?.reels;
      const exploreScroll = postOverlay?.exploreScroll ?? opening?.scrollY;
      const fromExplore = exploreScroll !== undefined;
      const viewerContent = viewer.content || viewer.element;
      const overlayReels = Boolean(reel && (surface === 'feed' || fromExplore) &&
        (wasOverlayReels || viewerContent.querySelector(REEL_NEXT)));
      const code = postShortcode(location.pathname);
      postOverlay = {
        element: viewer.element,
        portal: viewer.portal,
        content: viewer.content,
        code,
        tileKey: opening?.tileKey || (postOverlay?.code === code ? postOverlay.tileKey : null),
        entryKey: window.navigation?.currentEntry?.key,
        reels: overlayReels,
        exploreScroll,
      };
      gridViewerOpening = null;
      setSwitchingMain(null);
      if (overlayReels) {
        if (!wasOverlayReels) resetReelSession(fromExplore ? 1 : REEL_STEP);
        updateReels(viewerContent);
      } else if (wasOverlayReels) {
        resetReelSession();
      }
      updatePostDialogNavigation(viewer.element);
      return;
    }
    if (isCurrentPostOverlay()) return;
    if (postOverlay && route.key === lastRouteKey) {
      // Back can change the URL before the popup is removed and the background is active again.
      if (!main || !isVisibleViewer(main) || isVisibleViewer(postOverlay.element)) return;
      if (postOverlay.reels) resetReelSession();
      exploreReturnScroll = postOverlay.exploreScroll ?? null;
      postOverlay = null;
      maskProfileViewerBackground(null, null);
      clearProfileReelReturn();
      updatePostDialogNavigation(null);
      resumeFeedWindow();
    }
    const sameContent = marker && marker.node === routeMarker?.node && marker.key === routeMarker.key;
    const postKey = `post:${postShortcode(location.pathname)}`;
    const admittedGridPost = surface === 'grid' && gridVisibleTiles.some(tile => tile.key === postKey);
    if (!main && !viewer && routeMain && (surface === 'feed' || surface === 'grid') &&
        (reelShortcode(location.pathname) || admittedGridPost)) {
      setSwitchingMain(routeMain);
      if (performance.now() - switchingSince < 1000) return;
    }
    if (!main && route.key === lastRouteKey && (surface === 'feed' || surface === 'grid')) return;
    const knownHomeWindow = route.surface === 'feed' && marker && homeMarker?.contains(marker.node);
    const profileOwner = profileTabsOwner(lastRouteKey);
    const nextProfileOwner = profileTabsOwner(route.key);
    const sameProfile = !!profileOwner && profileOwner === nextProfileOwner;
    const selectedProfileTab = route.key !== lastRouteKey && sameProfile && profileTabSelected(main, route);
    const changedGrid = route.key !== lastRouteKey && surface === 'grid' && route.surface === 'grid' &&
      main === routeMain && sameContent && gridFrontChanged(main);
    if (route.key !== lastRouteKey && (surface !== 'other' || route.surface !== 'other') &&
        main === routeMain && sameContent && !knownHomeWindow && !changedGrid && !selectedProfileTab) {
      // Instagram may update the URL well before the route's native content arrives.
      setSwitchingMain(main);
      return;
    }
    setSwitchingMain(null);
    routeMarker = marker;

    if (route.key !== lastRouteKey) {
      clearTimeout(homeTransitionTimer);
      homeTransitionTimer = 0;
      const wasReels = surface === 'reels';
      if (!sameProfile) profileTabProgress.clear();
      else if (gridLimit) profileTabProgress.set(lastRouteKey, { limit: gridLimit, admitted: [...gridAdmitted] });
      if (!sameProfile && profileReelReturn && profileReelReturn.owner === nextProfileOwner) {
        for (const [key, progress] of profileReelReturn.tabs) profileTabProgress.set(key, progress);
      }
      if (!reel) clearProfileReelReturn();
      if (route.surface === 'grid') {
        if (!changedGrid && !selectedProfileTab && surface === 'grid' && route.key !== gridContentRoute) {
          markStaleGridNodes(lastGridLinkKeys);
        } else if ((surface === 'feed' && main?.contains(homeMarker)) ||
          (wasReels && main === lastOtherMain && main?.querySelector('video'))) {
          markStaleGridNodes(new WeakMap([...main.querySelectorAll(GRID_LINKS)].map(link => [link, gridLinkKey(link)])));
        } else {
          clearTimeout(staleClearTimer);
          staleGridLinks = new WeakMap();
        }
      }
      if (surface === 'feed') lastOtherMain = null;
      homeTransitionMain = route.surface === 'feed' ? lastOtherMain : null;
      lastRouteKey = route.key;
      surface = route.surface;
      gridIsEndless = route.endless;
      resetAll(wasReels);
      if (nextProfileOwner && profileTabProgress.size) {
        const progress = profileTabProgress.get(route.key);
        gridLimit = progress?.limit ?? GRID_BATCH_STEP;
        for (const key of progress?.admitted ?? []) gridAdmitted.add(key);
        gridGate.setLimit(gridLimit);
        restoreGridWindow = !!progress;
      }
    }
    routeMain = main;

    if (surface === 'feed') {
      gridGate.mount(null, 0, false);
      reelsStage.hidden = true;
      updateHome(main);
      return;
    }

    // The URL can change before a cached route's main content has been swapped.
    if (!main?.contains(homeMarker)) {
      lastOtherMain = main;
      lastOtherMarkers = new WeakMap(Array.from(main?.querySelectorAll(HOME_CARD_MARKERS) || [], marker =>
        [marker, marker.matches(GRID_LINKS) ? gridLinkKey(marker) : '']));
    }

    if (surface === 'grid') {
      homeGate.mount(null, 0, false);
      reelsStage.hidden = true;
      updateGrid(main);
      if (exploreReturnScroll !== null && gridVisibleTiles.length) {
        window.scrollTo({ top: exploreReturnScroll, behavior: 'instant' });
        exploreReturnScroll = null;
      }
      return;
    }

    if (surface === 'reels') {
      homeGate.mount(null, 0, false);
      gridGate.mount(null, 0, false);
      updateReels();
      return;
    }

    setBlankAttr('');
    setCssHold(false);
    homeGate.mount(null, 0, false);
    gridGate.mount(null, 0, false);
    reelsStage.hidden = true;
  }

  function schedule(immediate = false) {
    if (immediate) {
      clearTimeout(timer);
      timer = 0;
      cancelAnimationFrame(feedFrame);
      feedFrame = 0;
      apply();
      return;
    }
    if (surface === 'feed' || surface === 'grid') {
      if (!feedFrame) feedFrame = requestAnimationFrame(() => {
        feedFrame = 0;
        apply();
      });
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      apply();
    }, 100);
  }

  function maybeBoundaryPause() {
    if (admittedReels.size < reelBudget - 1) return false;
    const main = activeReelViewer();
    const active = main ? detectActiveReel(main) : null;
    if (!active) return false;
    if (!admittedReels.has(active.id)) updateReels(main, active);
    if (!reelsPaused && admittedReels.size >= reelBudget && active.id === reelFrontier?.id) {
      engageReelsPause(active, main);
    }
    return reelsPaused;
  }

  function forwardReelsPaused() {
    if (nativeViewerVisit) return false;
    return reelsPaused || maybeBoundaryPause();
  }

  document.addEventListener('play', event => {
    if (nativeViewerVisit || !(event.target instanceof HTMLMediaElement)) return;
    if ((reelsPaused && reelInputApplies(event.target)) ||
        event.target.closest(`[${MASK_ATTR}], [${HOME_COLLAPSED}], [${REEL_WITHHELD}], [data-volition-ig-switching]`)) {
      event.target.pause();
    }
  }, true);

  document.addEventListener('wheel', event => {
    if (!reelInputApplies(event.target) || event.target?.closest?.(REELS_NAV)) return;
    if (event.deltaY > 0 && forwardReelsPaused()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, { capture: true, passive: false });

  document.addEventListener('touchstart', event => {
    if (reelInputApplies(event.target) && event.touches?.[0]) {
      lastTouchY = event.touches[0].clientY;
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', event => {
    if (!reelInputApplies(event.target) || event.target?.closest?.(`${REELS_NAV}, [data-finite-ui]`)) return;
    const curY = event.touches?.[0]?.clientY;
    const swipingDownFeed = lastTouchY !== null && curY !== undefined && curY < lastTouchY;
    if (swipingDownFeed && forwardReelsPaused()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, { capture: true, passive: false });

  window.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' && atPostDialogBoundary() &&
        !event.target?.closest?.('input, textarea, select, video, [role="slider"], [role="textbox"], [contenteditable]:not([contenteditable="false"])')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!reelInputApplies(event.target)) return;
    if (event.target?.closest?.(`${REELS_NAV}, [data-finite-ui], input, textarea, select, [contenteditable="true"], [role="textbox"]`)) return;
    const button = event.target?.closest?.('button, [role="button"]');
    if (event.key === ' ' && button && !button.matches(REEL_NEXT)) return;
    if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key) && forwardReelsPaused()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  document.addEventListener('click', event => {
    if (event.target?.closest?.('[data-finite-ui]')) return;
    const nextPost = event.target?.closest?.(`[${POST_DIALOG_HIDDEN_NEXT}], ${POST_DIALOG_NEXT}, ${REEL_NEXT}`);
    if (nextPost && (nextPost.closest(`[${POST_DIALOG_HIDDEN_NEXT}]`) || postViewerContains(nextPost)) &&
        atPostDialogBoundary()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const navLink = event.target?.closest?.('a[href]');
    if (navLink) {
      if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
          routeMain?.contains(navLink) && (!navLink.target || navLink.target === '_self')) {
        const tileKey = gridLinkKey(navLink);
        const fromExplore = lastRouteKey === EXPLORE_ROUTE && gridVisibleTiles.some(tile => tile.link === navLink);
        if (tileKey && (fromExplore || profileTabsOwner(lastRouteKey)) && gridAdmitted.has(tileKey) && !postViewerContains(navLink)) {
          gridViewerOpening = {
            routeKey: lastRouteKey,
            tileKey,
            code: fromExplore ? postShortcode(navLink.pathname) : '',
            scrollY: fromExplore ? window.scrollY : undefined,
            startedAt: performance.now(),
          };
        }
        if (reelShortcode(navLink.pathname)) rememberProfileReelReturn();
      }
      setTimeout(() => {
        if (instagramRoute().key !== lastRouteKey) schedule(true);
      }, 60);
    }
    if (!reelInputApplies(event.target)) return;
    const btn = event.target?.closest?.('button, [role="button"]');
    if (!btn || btn.closest(REELS_NAV)) return;
    const label = `${btn.getAttribute('aria-label') || ''} ${btn.textContent || ''}`;
    if ((btn.matches(REEL_NEXT) || /\b(?:next|down)\b/i.test(label)) && forwardReelsPaused()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  let reelScrollRaf = 0;
  document.addEventListener('scroll', () => {
    const main = activeReelViewer();
    if (!main) return;
    if (admittedReels.size >= reelBudget) {
      updateReels(main);
      return;
    }
    if (reelScrollRaf) return;
    reelScrollRaf = requestAnimationFrame(() => {
      reelScrollRaf = 0;
      updateReels();
    });
  }, { capture: true, passive: true });

  window.addEventListener('resize', () => {
    clearProfileScrollRange();
    if (surface !== 'other') schedule(true);
  }, { passive: true });

  globalThis.FiniteScrollCandidates = () => {
    if (nativeViewerVisit || switchingMain || gridViewerOpening?.exploreViewerEntered) return [];
    if (postOverlay?.element.isConnected && reelShortcode(location.pathname)) {
      const reels = overlayReelViewer();
      if (reels) {
        const active = !reelsPaused && detectActiveReel(reels);
        return active?.video ? [{ kind: 'reels', element: active.video, id: active.id }] : [];
      }
      const video = [...postOverlay.element.querySelectorAll('video')].find(hasVisibleLayout);
      return video ? [{ kind: 'reels', element: video, id: `reel:${reelShortcode(location.pathname)}` }] : [];
    }
    const route = instagramRoute();
    if (route.surface === 'other') return [];
    if (route.surface === 'reels') {
      const main = findActiveMain() || document.body;
      if (reelsPaused || !main) return [];
      return collectReels(main).map(el => ({ kind: 'reels', element: el, id: getItemId(el, mediaHref(el)) }));
    }
    if (route.surface === 'grid') {
      return gridVisibleTiles.filter(tile => tile.el.isConnected)
        .map(({ el, link }) => ({ kind: 'posts', element: el, id: getItemId(el, mediaHref(link)) }));
    }
    if (route.surface === 'feed') {
      return homeVisibleCards.filter(el => el.isConnected)
        .map(el => ({ kind: 'posts', element: el, id: articleKey(el) }));
    }
    return [];
  };

  window.addEventListener('popstate', () => schedule(true));
  window.navigation?.addEventListener('currententrychange', () => schedule(true));
  for (const eventName of ['focusin', 'focusout']) {
    document.addEventListener(eventName, event => {
      if (surface === 'grid' && event.target.matches?.(GRID_SEARCH_FIELD)) schedule(false);
    });
  }

  const observer = new MutationObserver(mutations => {
    const viewer = findPostViewer();
    const route = instagramRoute(undefined, viewer);
    if (nativeViewerVisit || route.key !== lastRouteKey ||
        (viewer && viewer.element !== postOverlay?.element && (surface === 'feed' || surface === 'grid'))) {
      schedule(true);
      return;
    }
    const reels = admittedReels.size >= reelBudget - 1 ? activeReelViewer() : null;
    if (reels && mutations.some(m =>
      reels.contains(m.target) && !m.target.closest?.('[data-finite-ui]') && (
        (m.type === 'attributes' && m.target.matches(`video, source, ${GRID_LINKS}`)) ||
        [...m.addedNodes, ...m.removedNodes].some(node => node instanceof Element &&
          (node.matches('video, source') || node.querySelector('video')))
      ))) {
      // The native viewer can swap a player or add a buffered Reel before the next scroll event.
      updateReels(reels);
    }
    const onFeed = surface === 'feed' || surface === 'grid';
    if (onFeed && mutations.some(m => m.type === 'attributes' && (
      (m.attributeName === 'href' && m.target.matches(GRID_LINKS) &&
        (routeMain?.contains(m.target) || m.target.closest(`[${PROFILE_VIEWER_BACKGROUND}]`))) ||
      (m.attributeName !== 'href' && (m.target.matches(`${MAIN_SELECTOR}, [role="dialog"], dialog`) || m.target.contains(routeMain)))
    ))) {
      schedule(true);
      return;
    }
    const nativeNodes = mutations.flatMap(m => {
      if (m.target instanceof Element && m.target.closest('[data-finite-ui]')) return [];
      if (onFeed && routeMain?.isConnected && !routeMain.contains(m.target) && !m.target.contains(routeMain) &&
          !postOverlay?.element.contains(m.target) &&
          !(m.target instanceof Element && m.target.closest(POST_DIALOG) && postShortcode(location.pathname))) {
        return [...m.addedNodes, ...m.removedNodes].filter(node => node instanceof Element &&
          (node.matches(`${MAIN_SELECTOR}, ${POST_DIALOG}`) || node.querySelector(`${MAIN_SELECTOR}, ${POST_DIALOG}`)));
      }
      return [...m.addedNodes, ...m.removedNodes].filter(node =>
        !(node instanceof Element) || !node.hasAttribute('data-finite-ui')
      );
    });
    if (!nativeNodes.length) return;
    // A recycled window can insert unadmitted articles while already at the boundary.
    const atHomeLimit = surface === 'feed' && homeLimit > 0 && homeAdmitted.size >= homeLimit;
    const replacedHomeRows = atHomeLimit && nativeNodes.some(node =>
      node instanceof Element && (node.matches(`${HOME_ARTICLE}, img, video, canvas`) ||
        node.querySelector(`${HOME_ARTICLE}, img, video, canvas`))
    );
    const replacedGridTiles = surface === 'grid' && nativeNodes.some(node =>
      node instanceof Element && (node.matches(GRID_LINKS) || node.querySelector(GRID_LINKS))
    );
    schedule(replacedHomeRows || replacedGridTiles);
  });
  observer.observe(document.documentElement || document, {
    childList: true,
    subtree: true,
    attributeFilter: ['href', 'src', 'poster', 'hidden', 'inert', 'aria-hidden', 'aria-selected', 'aria-current', 'open', 'role'],
  });

  setInterval(() => {
    if (nativeViewerVisit || switchingMain || instagramRoute().key !== lastRouteKey) schedule(true);
    else if (surface === 'reels') updateReels();
    else if (postOverlay || gridViewerOpening?.exploreViewerEntered) schedule(true);
  }, 350);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true });
  } else {
    schedule(true);
  }
})();
