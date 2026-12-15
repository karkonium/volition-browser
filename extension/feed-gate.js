/* Minimalist Shadow-DOM embedded stop card & 12-item batch engine by Volition.
 * Runs 100% in the isolated extension world (zero MAIN-world or network prototype tampering).
 */
(function (root) {
  'use strict';

  const Policy = root.FiniteGatePolicy;

  const VOLITION_SVG = '<svg viewBox="0 0 64 64" width="18" height="18" aria-hidden="true"><rect width="64" height="64" rx="14" fill="currentColor" opacity="0.92"/><path d="M16 19h8.6l7.4 17.4L39.4 19H48L35.4 47h-6.8L16 19z" fill="var(--v-bg)"/></svg>';

  function detectDarkPage() {
    try {
      const html = document.documentElement;
      const body = document.body;
      if (
        html?.hasAttribute('dark') ||
        html?.classList.contains('theme-dark') ||
        html?.classList.contains('dark') ||
        html?.dataset?.theme === 'dark' ||
        body?.classList.contains('theme-dark')
      ) {
        return true;
      }
      const mainEl = document.querySelector?.('main, [role="main"]');
      const appRoot = body?.firstElementChild;
      for (const el of [mainEl, appRoot, body, html]) {
        if (!el) continue;
        const bg = getComputedStyle(el).backgroundColor;
        const m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (!m) continue;
        if (m[4] !== undefined && Number(m[4]) === 0) continue;
        const lum = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
        return lum < 128;
      }
    } catch {}
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches || false;
  }

  const CARD_CSS = `
    :host {
      all: initial;
      display: block !important;
      width: 100%;
      max-width: 100%;
      grid-column: 1 / -1 !important;
      flex: 0 0 auto !important;
      align-self: stretch !important;
      clear: both;
      position: relative;
      z-index: 2;
      box-sizing: border-box;
      margin: 10px auto 14px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif;
      color-scheme: light dark;
    }
    * { box-sizing: border-box; }
    .card {
      --v-bg: #ffffff;
      --v-border: #e2e5e0;
      --v-ink: #111312;
      --v-muted: #6c736e;
      --v-btn-bg: #111312;
      --v-btn-hover: #282c2a;
      --v-btn-fg: #ffffff;
      --v-track: #ecefe9;
      --v-fill: #111312;
      background: var(--v-bg);
      color: var(--v-ink);
      border: 1px solid var(--v-border);
      border-radius: 16px;
      padding: 18px 20px;
      width: 100%;
      max-width: var(--v-card-max-width, 540px);
      margin: 0 auto;
      box-shadow: 0 2px 14px rgba(0, 0, 0, 0.05);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
      flex-wrap: wrap;
    }
    .card.compact {
      padding: 14px 16px;
      border-radius: 13px;
      gap: 12px;
    }
    .card.reel-card {
      flex-direction: column;
      justify-content: center;
      text-align: center;
      width: 100%;
      max-width: 100%;
      height: 100%;
      min-height: 100%;
      border-radius: 14px;
      padding: 32px 24px;
      gap: 26px;
      background: linear-gradient(180deg, #16181b 0%, #0e1012 100%);
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.42);
    }
    .card.reel-card .left {
      flex-direction: column;
      gap: 20px;
    }
    .card.reel-card .logo svg {
      width: 34px;
      height: 34px;
    }
    .card.reel-card .metrics {
      justify-content: center;
      gap: 22px;
    }
    .card.reel-card .metric strong {
      font-size: 36px;
    }
    .card.reel-card .btn {
      width: 100%;
      max-width: 220px;
      height: 44px;
      border-radius: 12px;
      pointer-events: auto;
      font-size: 14px;
    }
    .card.dark {
      --v-bg: #141516;
      --v-border: #2a2c2f;
      --v-ink: #f5f6f7;
      --v-muted: #93989e;
      --v-btn-bg: #f5f6f7;
      --v-btn-hover: #dfe2e5;
      --v-btn-fg: #111312;
      --v-track: #25282c;
      --v-fill: #f5f6f7;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35);
    }
    .left {
      display: flex;
      align-items: center;
      gap: 16px;
      min-width: 0;
    }
    .logo {
      display: inline-flex;
      color: var(--v-ink);
      flex: 0 0 auto;
      opacity: 0.9;
    }
    .metrics {
      display: flex;
      align-items: baseline;
      gap: 18px;
      flex-wrap: wrap;
    }
    .metric {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      transform-origin: left bottom;
    }
    .metric strong {
      font-size: 30px;
      font-weight: 700;
      letter-spacing: -1.1px;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      color: var(--v-ink);
    }
    .card.compact .metric strong {
      font-size: 24px;
      letter-spacing: -0.8px;
    }
    .metric span {
      font-size: 13px;
      font-weight: 500;
      color: var(--v-muted);
    }
    .card.compact .metric span {
      font-size: 12px;
    }
    @keyframes volitionPop {
      0% { opacity: 0.25; transform: translateY(8px) scale(0.84); }
      60% { opacity: 1; transform: translateY(-2px) scale(1.06); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    .card.popped .metric {
      animation: volitionPop 480ms cubic-bezier(0.22, 1.25, 0.36, 1) both;
    }
    .card.popped .metric:nth-child(2) {
      animation-delay: 75ms;
    }
    @media (prefers-reduced-motion: reduce) {
      .card.popped .metric { animation: none; }
    }
    .btn {
      position: relative;
      overflow: hidden;
      appearance: none;
      border: 1px solid var(--v-btn-bg);
      background: var(--v-btn-bg);
      color: var(--v-btn-fg);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      border-radius: 10px;
      padding: 0 18px;
      min-width: 136px;
      height: 40px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      transition: background 120ms ease, transform 100ms ease;
      flex: 0 0 auto;
    }
    .card.compact .btn {
      height: 36px;
      min-width: 120px;
      font-size: 12px;
      padding: 0 14px;
    }
    .btn:hover:enabled {
      background: var(--v-btn-hover);
      border-color: var(--v-btn-hover);
    }
    .btn:active:enabled {
      transform: scale(0.98);
    }
    .btn:focus-visible {
      outline: 2px solid var(--v-ink);
      outline-offset: 2px;
    }
    .btn.is-waiting {
      background: var(--v-track);
      border-color: var(--v-border);
      color: var(--v-ink);
      cursor: wait;
    }
    .btn.is-loading {
      opacity: 0.68;
      cursor: default;
      pointer-events: none;
    }
    .btn .label {
      position: relative;
      z-index: 0;
    }
    .btn .fill {
      display: none;
      position: absolute;
      inset: 0;
      align-items: center;
      justify-content: center;
      background: var(--v-fill);
      color: var(--v-btn-fg);
      will-change: clip-path;
      pointer-events: none;
    }
    .btn.is-waiting .fill {
      display: flex;
    }
  `;

  function holdFeed(active) {
    const html = document.documentElement;
    if (!html) return;
    html.dataset.volitionHoldFeed = active ? 'true' : 'false';
  }

  function clearHoldForNavigation() {
    const html = document.documentElement;
    if (!html) return;
    html.dataset.volitionHoldFeed = 'false';
    delete html.dataset.volitionHasMore;
  }

  function releaseOneBatch() {
    if (document.documentElement) {
      document.documentElement.dataset.volitionHoldFeed = 'false';
      delete document.documentElement.dataset.volitionHasMore;
    }
  }

  function createIdResolver(prefix = 'item') {
    let seq = 0;
    const ids = new WeakMap();
    return function getId(el, explicit = '') {
      if (explicit) return explicit;
      let val = ids.get(el);
      if (!val) {
        val = `${prefix}-${++seq}`;
        ids.set(el, val);
      }
      return val;
    };
  }

  function createGate(options) {
    const {
      site,
      surface,
      itemLabel = 'posts',
      singularItemLabel = itemLabel,
      batchSize = 12,
      initialLimit = batchSize,
      initialActionLabel = '',
      continueLabel = 'View more',
      compact = false,
      reelCard = false,
      waitForNewItems = false,
      onUnlock,
    } = options;

    let limit = initialLimit;
    let shownCount = 0;
    let totalSiteMs = 0;
    let nextWaitMs = 0;
    let waitStartedAt = 0;
    let waitEndsAt = 0;
    let waiting = false;
    let pendingRequest = null;
    let retryAction = null;
    let loading = false;
    let loadingBaselineCount = 0;
    let loadingTimer = 0;
    let rafId = 0;
    let lastStatsSync = 0;
    let lastThemeCheck = 0;
    let disconnected = false;
    let dark = false;
    let hasPoppedForLimit = -1;

    const host = document.createElement('div');
    host.dataset.finiteGate = `${site}:${surface}`;
    host.dataset.finiteUi = 'gate';
    if (reelCard) {
      host.style.cssText = 'height:100%;margin:0;display:block;';
    }
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CARD_CSS;
    const card = document.createElement('aside');
    card.className = `card${compact ? ' compact' : ''}${reelCard ? ' reel-card dark' : ''}`;
    card.setAttribute('aria-label', `Volition ${itemLabel} pause`);
    card.innerHTML = `
      <div class="left">
        <span class="logo">${VOLITION_SVG}</span>
        <div class="metrics">
          <div class="metric" data-role="count-wrap"><strong data-role="count-num">0</strong><span data-role="count-unit">${itemLabel}</span></div>
          <div class="metric"><strong data-role="time-num">0</strong><span data-role="time-unit">mins</span></div>
        </div>
      </div>
      <button type="button" class="btn" data-role="action">
        <span class="label">View more</span>
        <span class="fill" aria-hidden="true">View more</span>
      </button>
    `;
    shadow.append(style, card);

    const els = {
      countWrap: card.querySelector('[data-role="count-wrap"]'),
      countNum: card.querySelector('[data-role="count-num"]'),
      countUnit: card.querySelector('[data-role="count-unit"]'),
      timeNum: card.querySelector('[data-role="time-num"]'),
      timeUnit: card.querySelector('[data-role="time-unit"]'),
      button: card.querySelector('[data-role="action"]'),
      label: card.querySelector('.label'),
      fill: card.querySelector('.fill'),
    };

    let io = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting && hasPoppedForLimit !== limit) {
            hasPoppedForLimit = limit;
            card.classList.remove('popped');
            void card.offsetWidth;
            card.classList.add('popped');
          }
        }
      }, { threshold: 0.25 });
      io.observe(host);
    }

    function setButtonText(text) {
      if (els.label.textContent !== text) els.label.textContent = text;
      if (els.fill.textContent !== text) els.fill.textContent = text;
      els.button.setAttribute('aria-label', text);
    }

    function updateTheme(force = false) {
      if (reelCard) {
        card.classList.add('dark');
        return;
      }
      const now = performance.now();
      if (!force && now - lastThemeCheck < 3000) return;
      lastThemeCheck = now;
      dark = detectDarkPage();
      card.classList.toggle('dark', dark);
    }

    function clearLoadingTimer() {
      if (loadingTimer) {
        clearTimeout(loadingTimer);
        loadingTimer = 0;
      }
    }

    function setLoading(active) {
      clearLoadingTimer();
      loading = Boolean(active);
      if (loading) {
        loadingBaselineCount = shownCount;
        loadingTimer = setTimeout(() => {
          loadingTimer = 0;
          if (loading) {
            loading = false;
            if (!waiting) renderIdle();
          }
        }, 4500);
      }
      if (!waiting) renderIdle();
    }

    function renderIdle() {
      updateTheme();
      const showCount = shownCount > 0 && limit > 0;
      els.countWrap.style.display = showCount ? '' : 'none';
      els.countNum.textContent = String(shownCount);
      els.countUnit.textContent = shownCount === 1 ? singularItemLabel : itemLabel;
      const spent = Policy.formatSpentParts(totalSiteMs);
      els.timeNum.textContent = spent.num;
      els.timeUnit.textContent = spent.unit;

      els.button.disabled = Boolean(pendingRequest) || loading;
      els.button.classList.remove('is-waiting');
      els.button.classList.toggle('is-loading', loading);
      els.fill.style.clipPath = 'inset(0 100% 0 0)';

      if (loading) {
        setButtonText('Loading…');
      } else if (retryAction) {
        setButtonText('Retry');
      } else {
        const baseLabel = limit === 0 && initialActionLabel ? initialActionLabel : continueLabel;
        const text = nextWaitMs > 0 ? `${baseLabel} · ${Policy.formatDuration(nextWaitMs)}` : baseLabel;
        setButtonText(text);
      }

      host.dataset.finiteGateLimit = String(limit);
      host.dataset.finiteGateShown = String(shownCount);
      host.dataset.finiteGateWaiting = 'false';
      host.dataset.finiteGateLoading = loading ? 'true' : 'false';
      host.dataset.finiteGateNextWait = String(nextWaitMs);
    }

    function stopAnimation() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function finishWait() {
      stopAnimation();
      waiting = false;
      waitStartedAt = 0;
      waitEndsAt = 0;
      limit += batchSize;
      hasPoppedForLimit = -1;
      card.classList.remove('popped');
      if (waitForNewItems) {
        setLoading(true);
      } else {
        renderIdle();
      }
      if (typeof onUnlock === 'function') onUnlock(limit);
    }

    function stepAnimation() {
      if (!waiting) return;
      const now = performance.now();
      const total = Math.max(1, waitEndsAt - waitStartedAt);
      const remaining = Math.max(0, waitEndsAt - now);
      if (remaining <= 0) {
        finishWait();
        return;
      }
      const progress = Math.max(0, Math.min(100, ((now - waitStartedAt) / total) * 100));
      els.fill.style.clipPath = `inset(0 ${(100 - progress).toFixed(2)}% 0 0)`;
      setButtonText(`Wait ${Policy.formatDuration(remaining)}`);
      rafId = requestAnimationFrame(stepAnimation);
    }

    async function syncStats(force = false) {
      if (disconnected) return;
      const now = Date.now();
      if (!force && now - lastStatsSync < 2500) return;
      lastStatsSync = now;
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'GET_GATE_INFO',
          site,
          surface,
        });
        if (res && !res.error) {
          if (Number.isFinite(res.nextWaitMs) && !waiting) nextWaitMs = res.nextWaitMs;
          if (Number.isFinite(res.siteMs)) totalSiteMs = res.siteMs;
          if (!waiting) renderIdle();
        }
      } catch (err) {
        if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
      }
    }

    async function startWait() {
      if (waiting || pendingRequest || loading) return;
      if (retryAction) {
        retryAction();
        return;
      }
      const request = {};
      pendingRequest = request;
      renderIdle();
      let gateInfo;
      if (!disconnected) {
        try {
          gateInfo = await chrome.runtime.sendMessage({
            type: 'GATE_WAIT_START',
            site,
            surface,
          });
        } catch (err) {
          if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
        }
      }
      if (pendingRequest !== request) return;
      pendingRequest = null;
      let waitMs = nextWaitMs;
      if (gateInfo && !gateInfo.error) {
        if (Number.isFinite(gateInfo.waitMs)) waitMs = gateInfo.waitMs;
        if (Number.isFinite(gateInfo.nextWaitMs)) nextWaitMs = gateInfo.nextWaitMs;
        if (Number.isFinite(gateInfo.siteMs)) totalSiteMs = gateInfo.siteMs;
      }

      if (waitMs <= 0) {
        finishWait();
        return;
      }

      waiting = true;
      waitStartedAt = performance.now();
      waitEndsAt = waitStartedAt + waitMs;
      els.button.disabled = true;
      els.button.classList.add('is-waiting');
      host.dataset.finiteGateWaiting = 'true';
      host.dataset.finiteGateNextWait = String(nextWaitMs);
      stopAnimation();
      stepAnimation();
    }

    els.button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      void startWait();
    });

    function mount(anchor, count, shouldShow) {
      if (loading && count > loadingBaselineCount) {
        clearLoadingTimer();
        loading = false;
      }
      shownCount = count;
      if (!shouldShow || !anchor || !anchor.isConnected) {
        if (host.isConnected) host.remove();
        return;
      }
      const parent = anchor.parentNode;
      if (!parent) return;
      if (parent instanceof Element && isHorizontalFlexOrSplit(parent, anchor) && !isHorizontalFlexOrSplit(anchor, null)) {
        mountInside(anchor, count, shouldShow);
        return;
      }
      if (host.parentNode !== parent || host.previousElementSibling !== anchor) {
        anchor.insertAdjacentElement('afterend', host);
        updateTheme(true);
      }
      if (!waiting) renderIdle();
      void syncStats(false);
    }

    function mountInside(container, count, shouldShow) {
      if (loading && count > loadingBaselineCount) {
        clearLoadingTimer();
        loading = false;
      }
      shownCount = count;
      if (!shouldShow || !container || !container.isConnected) {
        if (host.isConnected) host.remove();
        return;
      }
      if (host.parentNode !== container) {
        container.append(host);
        updateTheme(true);
      }
      if (!waiting) renderIdle();
      void syncStats(false);
    }

    function reset(newLimit = initialLimit) {
      stopAnimation();
      clearLoadingTimer();
      waiting = false;
      pendingRequest = null;
      retryAction = null;
      loading = false;
      loadingBaselineCount = 0;
      waitStartedAt = 0;
      waitEndsAt = 0;
      limit = newLimit;
      shownCount = 0;
      hasPoppedForLimit = -1;
      card.classList.remove('popped');
      if (host.isConnected) host.remove();
      void syncStats(true);
    }

    function destroy() {
      stopAnimation();
      clearLoadingTimer();
      pendingRequest = null;
      io?.disconnect();
      if (host.isConnected) host.remove();
    }

    void syncStats(true);

    return {
      host,
      get limit() { return limit; },
      setLimit(val) { limit = val; if (!waiting) renderIdle(); },
      get waiting() { return waiting; },
      get loading() { return loading; },
      setLoading,
      setRetry(action) {
        retryAction = action;
        if (!waiting) renderIdle();
      },
      get nextWaitMs() { return nextWaitMs; },
      mount,
      mountInside,
      reset,
      destroy,
      syncStats,
      render: () => { if (!waiting) renderIdle(); },
    };
  }

  function isHorizontalSplitContainer(container, child) {
    if (!container || container === document.body || container === document.documentElement) return false;
    const sibs = [...container.children].filter(
      el => el instanceof Element && !el.hasAttribute('data-finite-ui') && el.getBoundingClientRect().width >= 160
    );
    if (sibs.length < 2) return false;
    const childBranch = sibs.find(el => el === child || el.contains(child));
    if (!childBranch) return false;
    const cRect = childBranch.getBoundingClientRect();
    return sibs.some(other => {
      if (other === childBranch) return false;
      const oRect = other.getBoundingClientRect();
      return Math.abs(oRect.top - cRect.top) < 80 && Math.abs(oRect.left - cRect.left) > 220;
    });
  }

  function isHorizontalFlexOrSplit(container, child) {
    if (!container || container === document.body || container === document.documentElement) return false;
    if (child && isHorizontalSplitContainer(container, child)) return true;
    try {
      const st = getComputedStyle(container);
      if (st.display.includes('flex') && (st.flexDirection === 'row' || st.flexDirection === 'row-reverse') && st.flexWrap === 'nowrap') {
        return true;
      }
    } catch {}
    return false;
  }

  function hasMultiColumnLayout(container, visibleItems) {
    if (!container || visibleItems.length < 2) return false;
    try {
      const display = getComputedStyle(container).display || '';
      if (display.includes('grid')) return true;
    } catch {}
    const r0 = visibleItems[0].getBoundingClientRect();
    const r1 = visibleItems[1].getBoundingClientRect();
    return r0.width > 0 && r1.width > 0 && Math.abs(r0.top - r1.top) < 24 && Math.abs(r0.left - r1.left) > 40;
  }

  function findSafeMountTarget(visibleItems, root) {
    if (!visibleItems.length) return { target: null, inside: false, isOuterContainer: false };
    const scopeRoot = root || document.body || document.documentElement;
    const lastItem = visibleItems[visibleItems.length - 1];

    let needsOuterWrap = false;
    let cur = lastItem;
    let virtualizedParent = null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      try {
        const st = getComputedStyle(cur);
        if (st.position === 'absolute' || (st.transform && st.transform !== 'none')) {
          needsOuterWrap = true;
          virtualizedParent = cur.parentElement;
        }
      } catch {}
      if (cur === scopeRoot) break;
      cur = cur.parentElement;
    }

    if (needsOuterWrap && virtualizedParent && virtualizedParent !== document.body && virtualizedParent !== document.documentElement) {
      let wrap = virtualizedParent;
      while (wrap.parentElement && wrap.parentElement !== document.body && wrap.parentElement !== document.documentElement) {
        if (isHorizontalFlexOrSplit(wrap.parentElement, wrap)) break;
        const pStyle = getComputedStyle(wrap.parentElement);
        if (wrap.parentElement === scopeRoot && pStyle.position !== 'relative') break;
        if (wrap.parentElement !== scopeRoot && !wrap.parentElement.contains(scopeRoot)) break;
        wrap = wrap.parentElement;
        if (wrap === scopeRoot) break;
      }
      if (wrap === document.body || wrap === document.documentElement) {
        return { target: wrap, inside: true, isOuterContainer: true };
      }
      return { target: wrap, inside: false, isOuterContainer: true };
    }

    let gridCandidate = lastItem.parentElement;
    while (gridCandidate && gridCandidate !== document.body && gridCandidate !== document.documentElement) {
      if (hasMultiColumnLayout(gridCandidate, visibleItems)) {
        if (isHorizontalFlexOrSplit(gridCandidate, lastItem)) break;
        const parent = gridCandidate.parentElement;
        if (gridCandidate === scopeRoot) {
          if (parent && parent !== document.body && !isHorizontalFlexOrSplit(parent, gridCandidate)) {
            return { target: gridCandidate, inside: false, isOuterContainer: true };
          }
          return { target: gridCandidate, inside: true, isOuterContainer: true };
        }
        return { target: gridCandidate, inside: false, isOuterContainer: true };
      }
      if (gridCandidate === scopeRoot) break;
      gridCandidate = gridCandidate.parentElement;
    }

    return { target: lastItem, inside: false, isOuterContainer: false };
  }

  function findOuterFeedWrapper(items, root) {
    if (!items || !items.length) return null;
    const scopeRoot = root || document.body || document.documentElement;
    const first = items[0];
    const last = items[items.length - 1];

    let cur = first.parentElement;
    if (items.length >= 2 && first !== last) {
      const ancestors = new Set();
      for (let el = first.parentElement; el && el !== document.documentElement; el = el.parentElement) {
        ancestors.add(el);
        if (el === scopeRoot) break;
      }
      cur = last.parentElement;
      while (cur && cur !== scopeRoot && !ancestors.has(cur)) {
        cur = cur.parentElement;
      }
    }
    if (!cur || cur === scopeRoot) {
      cur = last;
      while (cur.parentElement && cur.parentElement !== scopeRoot) {
        cur = cur.parentElement;
      }
      return cur;
    }

    const CHROME_SEL = 'header, [role="tablist"], #stories, [data-testid="stories-tray"], input[placeholder*="Search" i]';
    while (cur && cur !== scopeRoot && cur.parentElement && cur.parentElement !== document.body && cur.parentElement !== document.documentElement) {
      const parent = cur.parentElement;
      if (parent === scopeRoot) break;
      if (isHorizontalFlexOrSplit(parent, cur)) break;
      if (parent.parentElement && isHorizontalFlexOrSplit(parent.parentElement, parent)) break;
      const chromeOutside = [...parent.querySelectorAll(CHROME_SEL)].some(c => !cur.contains(c) && !c.closest('[data-finite-ui]'));
      if (chromeOutside) break;
      cur = parent;
    }
    return cur || last;
  }

  function createBatchTracker(config) {
    const {
      gate,
      getRoot = () => document.body,
      collectItems,
      getKey,
      overflowAttr,
      cutoffAttr = '',
      slotForItem = null,
      stepSize = 12,
      initialBlank = false,
      blankTarget = null,
      onBlankChange = null,
      isEndless = true,
      minItemsForGate = 5,
      hasDomLoader = null,
      onItemHide = null,
      onLockChange = null,
      onBeforeUnlock = null,
      holdPageFeed = true,
    } = config;

    let itemLimit = initialBlank ? 0 : stepSize;
    let phase = initialBlank ? 'LOCKED' : 'INITIAL_SETTLE';
    const admittedKeys = new Set();
    let settleTimer = 0;
    let unlockTimeout = 0;
    let reachedEnd = false;
    let baselineCount = 0;

    function clearTimer(id) {
      if (id) clearTimeout(id);
    }

    function clearCutoffs() {
      if (!cutoffAttr) return;
      for (const el of document.querySelectorAll(`[${cutoffAttr}]`)) {
        el.removeAttribute(cutoffAttr);
      }
    }

    function isFeedControlEnabled() {
      return typeof holdPageFeed === 'function' ? holdPageFeed() : Boolean(holdPageFeed);
    }

    function scheduleSettle(delayMs) {
      clearTimer(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = 0;
        clearTimer(unlockTimeout);
        unlockTimeout = 0;
        if (phase === 'INITIAL_SETTLE' || phase === 'LOADING_NEXT') {
          phase = 'LOCKED';
          gate.setLoading(false);
          update();
        }
      }, delayMs);
    }

    function admitItem(el, key) {
      if (key) admittedKeys.add(key);
      el.removeAttribute(overflowAttr);
    }

    function update() {
      const root = getRoot();
      if (!root) {
        gate.mount(null, 0, false);
        return;
      }

      const rawItems = collectItems(root) || [];
      const items = [];
      for (const el of rawItems) {
        const key = getKey(el);
        if (!key) continue;
        items.push({ el, key });
      }

      // Initial Blank Screen State (limit === 0 before user clicks Show posts / Show videos)
      if (itemLimit === 0) {
        clearCutoffs();
        for (const { el } of items) {
          el.setAttribute(overflowAttr, 'true');
          onItemHide?.(el);
        }
        onBlankChange?.(true);
        onLockChange?.(true, root, null);
        if (isFeedControlEnabled()) holdFeed(true);
        gate.setLimit(0);
        const dest = blankTarget ? blankTarget(root) : { target: root, inside: true };
        if (!dest?.target) {
          gate.mount(null, 0, false);
        } else if (dest.inside) {
          gate.mountInside(dest.target, 0, true);
        } else {
          gate.mount(dest.target, 0, true);
        }
        return;
      }

      onBlankChange?.(false);

      if (!items.length) {
        if (phase === 'INITIAL_SETTLE') {
          clearCutoffs();
          gate.mount(null, 0, false);
          onLockChange?.(false, root, null);
        }
        return;
      }

      const prevCount = admittedKeys.size;
      const visibleEls = [];
      let overflowCount = 0;

      for (const { el, key } of items) {
        if (admittedKeys.has(key) || admittedKeys.size < itemLimit) {
          admitItem(el, key);
          visibleEls.push(el);
        } else {
          el.setAttribute(overflowAttr, 'true');
          onItemHide?.(el);
          overflowCount += 1;
        }
      }

      if (phase === 'INITIAL_SETTLE') {
        if (admittedKeys.size >= itemLimit || overflowCount > 0) {
          clearTimer(settleTimer);
          settleTimer = 0;
          phase = 'LOCKED';
        } else {
          if (!settleTimer || admittedKeys.size > prevCount) {
            scheduleSettle(220);
          }
          return;
        }
      }

      if (phase === 'LOADING_NEXT') {
        if (admittedKeys.size >= itemLimit || overflowCount > 0) {
          clearTimer(settleTimer);
          clearTimer(unlockTimeout);
          settleTimer = 0;
          unlockTimeout = 0;
          phase = 'LOCKED';
          gate.setLoading(false);
        } else if (admittedKeys.size > baselineCount) {
          if (!settleTimer || admittedKeys.size > prevCount) {
            scheduleSettle(300);
          }
          return;
        } else {
          return;
        }
      }

      // phase === 'LOCKED'
      const endless = typeof isEndless === 'function' ? isEndless() : Boolean(isEndless);
      const domLoader = Boolean(hasDomLoader?.(root));
      const hasMoreSignal = overflowCount > 0 || endless || domLoader || admittedKeys.size >= minItemsForGate;
      const shouldShow = visibleEls.length > 0 && hasMoreSignal && !reachedEnd;
      const controlFeed = isFeedControlEnabled();

      if (controlFeed) holdFeed(shouldShow);

      clearCutoffs();
      const slottedVisible = slotForItem
        ? visibleEls.map(el => slotForItem(root, el) || el)
        : visibleEls;
      const mountInfo = findSafeMountTarget(slottedVisible, root);
      const lastSlot = slottedVisible.at(-1) || null;

      if (cutoffAttr && shouldShow && lastSlot && !mountInfo.isOuterContainer) {
        lastSlot.setAttribute(cutoffAttr, 'true');
      }

      onLockChange?.(shouldShow, root, lastSlot);

      if (!shouldShow || !mountInfo.target) {
        gate.mount(null, admittedKeys.size, false);
      } else if (mountInfo.inside) {
        gate.mountInside(mountInfo.target, admittedKeys.size, true);
      } else {
        gate.mount(mountInfo.target, admittedKeys.size, true);
      }
    }

    function unlock() {
      const root = getRoot();
      reachedEnd = false;
      const prevCount = admittedKeys.size;
      itemLimit = prevCount + stepSize;
      gate.setLimit(itemLimit);
      onBlankChange?.(false);

      if (root) {
        const rawItems = collectItems(root) || [];
        for (const el of rawItems) {
          const key = getKey(el);
          if (!key) continue;
          if (admittedKeys.has(key) || admittedKeys.size < itemLimit) {
            admitItem(el, key);
          } else {
            el.setAttribute(overflowAttr, 'true');
          }
        }
      }

      const revealedCount = admittedKeys.size - prevCount;
      const controlFeed = isFeedControlEnabled();
      const hasLoader = Boolean(root && hasDomLoader?.(root));
      const endless = typeof isEndless === 'function' ? isEndless() : Boolean(isEndless);

      // If buffered DOM items already satisfied the new batch (or revealed items and no further loader is immediately ready), lock smoothly!
      if (admittedKeys.size >= itemLimit || (revealedCount > 0 && !hasLoader)) {
        phase = 'LOCKED';
        gate.setLoading(false);
        update();
        return;
      }

      // If we revealed some buffered items (e.g. 8 out of 12) while a loader also exists, show those immediately and trigger loader in background!
      if (revealedCount > 0) {
        clearCutoffs();
        onLockChange?.(false, root, null);
        if (controlFeed) holdFeed(false);
        onBeforeUnlock?.(root);
        phase = 'LOCKED';
        gate.setLoading(false);
        update();
        return;
      }

      // Otherwise wait for the site's native loader/button to fetch the next batch!
      baselineCount = admittedKeys.size;
      phase = 'LOADING_NEXT';
      clearTimer(settleTimer);
      settleTimer = 0;
      clearCutoffs();
      gate.setLoading(true);
      onLockChange?.(false, root, null);
      onBeforeUnlock?.(root);
      if (controlFeed) holdFeed(false);

      clearTimer(unlockTimeout);
      unlockTimeout = setTimeout(() => {
        unlockTimeout = 0;
        if (phase === 'LOADING_NEXT') {
          phase = 'LOCKED';
          gate.setLoading(false);
          const currentRoot = getRoot();
          const loaderStillThere = Boolean(currentRoot && hasDomLoader?.(currentRoot));
          if (admittedKeys.size === baselineCount && !loaderStillThere && !endless) {
            reachedEnd = true;
          }
          update();
        }
      }, 3500);
    }

    function reset(resetToBlank = initialBlank) {
      clearTimer(settleTimer);
      clearTimer(unlockTimeout);
      settleTimer = 0;
      unlockTimeout = 0;
      itemLimit = resetToBlank ? 0 : stepSize;
      phase = resetToBlank ? 'LOCKED' : 'INITIAL_SETTLE';
      admittedKeys.clear();
      reachedEnd = false;
      baselineCount = 0;
      clearCutoffs();
      for (const el of document.querySelectorAll(`[${overflowAttr}]`)) {
        el.removeAttribute(overflowAttr);
      }
      onBlankChange?.(resetToBlank);
      if (isFeedControlEnabled()) {
        clearHoldForNavigation();
      }
      gate.reset(itemLimit);
      gate.mount(null, 0, false);
    }

    return {
      update,
      unlock,
      reset,
      get count() { return admittedKeys.size; },
      get limit() { return itemLimit; },
      get phase() { return phase; },
    };
  }

  root.FiniteFeedGate = {
    createGate,
    holdFeed,
    clearHoldForNavigation,
    releaseOneBatch,
    detectDarkPage,
    createIdResolver,
    isHorizontalFlexOrSplit,
    findSafeMountTarget,
    findOuterFeedWrapper,
    createBatchTracker,
    VOLITION_SVG,
  };
})(globalThis);
