/* Shared Shadow-DOM embedded in-page natural stop & progressive wait controller. */
(function (root) {
  'use strict';

  const Policy = root.FiniteGatePolicy;
  const SITE_LABELS = {
    instagram: 'Instagram',
    youtube: 'YouTube',
    linkedin: 'LinkedIn',
    reddit: 'Reddit',
  };

  function isDarkPage() {
    try {
      const html = document.documentElement;
      const body = document.body;
      if (html?.hasAttribute('dark') || html?.classList.contains('theme-dark') || html?.dataset?.theme === 'dark') {
        return true;
      }
      for (const el of [body, html]) {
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
      box-sizing: border-box;
      margin: 16px auto;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color-scheme: light dark;
    }
    * { box-sizing: border-box; }
    .card {
      --fs-bg: #f7f8f2;
      --fs-surface: #edf2e7;
      --fs-border: #d8e2d3;
      --fs-ink: #1e352d;
      --fs-muted: #58695e;
      --fs-accent: #2b604b;
      --fs-accent-hover: #214c3b;
      --fs-wait-bg: #dfe6da;
      --fs-wait-border: #c5d3bf;
      background: var(--fs-bg);
      color: var(--fs-ink);
      border: 1px solid var(--fs-border);
      border-radius: 14px;
      padding: 18px 20px;
      max-width: 620px;
      margin: 0 auto;
      box-shadow: 0 2px 10px rgba(20, 40, 30, 0.06);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card.compact {
      padding: 14px 16px;
      border-radius: 12px;
      gap: 10px;
    }
    .card.dark {
      --fs-bg: #181c1a;
      --fs-surface: #202723;
      --fs-border: #2e3a34;
      --fs-ink: #e8efe9;
      --fs-muted: #9eb0a5;
      --fs-accent: #2f7559;
      --fs-accent-hover: #388868;
      --fs-wait-bg: #26312b;
      --fs-wait-border: #35463d;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.28);
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.7px;
      text-transform: uppercase;
      color: var(--fs-muted);
    }
    .mark {
      display: inline-flex;
      gap: 2.5px;
      align-items: center;
    }
    .mark i {
      display: block;
      width: 4px;
      height: 14px;
      background: var(--fs-accent);
      border-radius: 4px;
      transform: rotate(15deg);
    }
    .mark i + i {
      height: 10px;
      margin-top: 4px;
    }
    .pill {
      font-size: 11px;
      color: var(--fs-muted);
      background: var(--fs-surface);
      border: 1px solid var(--fs-border);
      border-radius: 999px;
      padding: 3px 9px;
      font-variant-numeric: tabular-nums;
    }
    .stats {
      display: flex;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }
    .stat {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 110px;
    }
    .stat strong {
      font-size: 18px;
      font-weight: 600;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
    }
    .card.compact .stat strong {
      font-size: 15px;
    }
    .stat span {
      font-size: 11px;
      color: var(--fs-muted);
    }
    .divider {
      width: 1px;
      height: 28px;
      background: var(--fs-border);
    }
    .actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-top: 4px;
    }
    .hint {
      font-size: 12px;
      color: var(--fs-muted);
      line-height: 1.4;
      flex: 1 1 180px;
    }
    .btn {
      position: relative;
      overflow: hidden;
      appearance: none;
      border: 1px solid var(--fs-accent);
      background: var(--fs-accent);
      color: #ffffff;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      border-radius: 9px;
      padding: 9px 16px;
      min-width: 156px;
      min-height: 38px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .btn:hover:enabled {
      background: var(--fs-accent-hover);
      border-color: var(--fs-accent-hover);
    }
    .btn:focus-visible {
      outline: 2px solid var(--fs-accent);
      outline-offset: 2px;
    }
    .btn.is-waiting {
      background: var(--fs-wait-bg);
      border-color: var(--fs-wait-border);
      color: var(--fs-ink);
      cursor: wait;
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
      background: var(--fs-accent);
      color: #ffffff;
      clip-path: inset(0 calc(100% - var(--wait-progress, 0%)) 0 0);
      transition: clip-path 0.2s linear;
      pointer-events: none;
    }
    .btn.is-waiting .fill {
      display: flex;
    }
    @media (prefers-reduced-motion: reduce) {
      .btn .fill { transition: none; }
    }
  `;

  function createGate(options) {
    const {
      site,
      surface,
      itemLabel = 'posts',
      batchSize = 10,
      compact = false,
      onUnlock,
    } = options;

    let limit = batchSize;
    let shownCount = 0;
    let totalSiteMs = 0;
    let totalSiteItems = 0;
    let nextWaitMs = Policy.BASE_WAIT;
    let waitStartedAt = 0;
    let waitEndsAt = 0;
    let waiting = false;
    let requesting = false;
    let timer = null;
    let lastStatsSync = 0;
    let disconnected = false;
    let dark = false;

    const host = document.createElement('div');
    host.dataset.finiteGate = `${site}:${surface}`;
    host.dataset.finiteUi = 'gate';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CARD_CSS;
    const card = document.createElement('aside');
    card.className = `card${compact ? ' compact' : ''}`;
    card.setAttribute('aria-label', `Finite Scroll ${itemLabel} pause`);
    card.innerHTML = `
      <div class="top">
        <span class="brand"><span class="mark" aria-hidden="true"><i></i><i></i></span>Finite Scroll · Natural stop</span>
        <span class="pill" data-role="wait-pill">Next wait: 10s</span>
      </div>
      <div class="stats">
        <div class="stat">
          <strong data-role="shown-value">0 ${itemLabel}</strong>
          <span>Shown in this view</span>
        </div>
        <div class="divider" aria-hidden="true"></div>
        <div class="stat">
          <strong data-role="time-value">0m</strong>
          <span>On ${SITE_LABELS[site] || site} today</span>
        </div>
      </div>
      <div class="actions">
        <span class="hint" data-role="hint">Take a breath, or wait to load ${batchSize} more ${itemLabel}.</span>
        <button type="button" class="btn" data-role="action">
          <span class="label">Load ${batchSize} more</span>
          <span class="fill" aria-hidden="true">Load ${batchSize} more</span>
        </button>
      </div>
    `;
    shadow.append(style, card);

    const els = {
      waitPill: card.querySelector('[data-role="wait-pill"]'),
      shownValue: card.querySelector('[data-role="shown-value"]'),
      timeValue: card.querySelector('[data-role="time-value"]'),
      hint: card.querySelector('[data-role="hint"]'),
      button: card.querySelector('[data-role="action"]'),
      label: card.querySelector('.label'),
      fill: card.querySelector('.fill'),
    };

    function setButtonText(text) {
      if (els.label.textContent !== text) els.label.textContent = text;
      if (els.fill.textContent !== text) els.fill.textContent = text;
      els.button.setAttribute('aria-label', text);
    }

    function render() {
      dark = isDarkPage();
      card.classList.toggle('dark', dark);
      const now = Date.now();
      const remaining = waiting ? Math.max(0, waitEndsAt - now) : 0;

      els.shownValue.textContent = `${shownCount} ${itemLabel}`;
      els.timeValue.textContent = Policy.formatSpentTime(totalSiteMs);
      els.waitPill.textContent = waiting
        ? `Waiting ${Policy.formatDuration(remaining)}`
        : `Next wait: ${Policy.formatDuration(nextWaitMs)}`;

      if (waiting) {
        const total = Math.max(1, waitEndsAt - waitStartedAt);
        const progress = Math.max(0, Math.min(100, (1 - remaining / total) * 100));
        els.button.disabled = true;
        els.button.classList.add('is-waiting');
        els.button.style.setProperty('--wait-progress', `${progress}%`);
        setButtonText(`Wait ${Policy.formatDuration(remaining)}`);
        els.hint.textContent = `Loading ${batchSize} more ${itemLabel} when the timer finishes…`;
      } else {
        els.button.disabled = requesting;
        els.button.classList.remove('is-waiting');
        els.button.style.setProperty('--wait-progress', '100%');
        setButtonText(`Load ${batchSize} more (${Policy.formatDuration(nextWaitMs)})`);
        els.hint.textContent = `Next pause doubles automatically (10s → 20s → 40s).`;
      }

      host.dataset.finiteGateLimit = String(limit);
      host.dataset.finiteGateShown = String(shownCount);
      host.dataset.finiteGateWaiting = waiting ? 'true' : 'false';
      host.dataset.finiteGateNextWait = String(nextWaitMs);
    }

    function stopTimer() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    function finishWait() {
      stopTimer();
      waiting = false;
      waitStartedAt = 0;
      waitEndsAt = 0;
      limit += batchSize;
      render();
      if (typeof onUnlock === 'function') onUnlock(limit);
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
          if (Number.isFinite(res.siteItems)) totalSiteItems = res.siteItems;
          render();
        }
      } catch (err) {
        if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
      }
    }

    async function startWait() {
      if (waiting || requesting) return;
      requesting = true;
      render();
      let waitMs = nextWaitMs;
      let upcomingWaitMs = Math.min(Policy.DAY, waitMs * 2);
      if (!disconnected) {
        try {
          const res = await chrome.runtime.sendMessage({
            type: 'GATE_WAIT_START',
            site,
            surface,
          });
          if (res && !res.error) {
            if (Number.isFinite(res.waitMs)) waitMs = res.waitMs;
            if (Number.isFinite(res.nextWaitMs)) upcomingWaitMs = res.nextWaitMs;
            if (Number.isFinite(res.siteMs)) totalSiteMs = res.siteMs;
          }
        } catch (err) {
          if (String(err?.message || '').includes('Extension context invalidated')) disconnected = true;
        }
      }
      requesting = false;
      nextWaitMs = upcomingWaitMs;
      waitStartedAt = Date.now();
      waitEndsAt = waitStartedAt + waitMs;
      waiting = true;
      render();
      stopTimer();
      timer = setInterval(() => {
        if (Date.now() >= waitEndsAt) {
          finishWait();
        } else {
          render();
        }
      }, 150);
    }

    els.button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      void startWait();
    });

    function mount(anchor, count, shouldShow) {
      shownCount = count;
      if (!shouldShow || !anchor || !anchor.isConnected) {
        if (host.isConnected) host.remove();
        return;
      }
      const parent = anchor.parentNode;
      if (!parent) return;
      if (host.parentNode !== parent || host.previousElementSibling !== anchor) {
        anchor.insertAdjacentElement('afterend', host);
      }
      render();
      void syncStats(false);
    }

    function reset(newLimit = batchSize) {
      stopTimer();
      waiting = false;
      requesting = false;
      waitStartedAt = 0;
      waitEndsAt = 0;
      limit = newLimit;
      shownCount = 0;
      if (host.isConnected) host.remove();
      void syncStats(true);
    }

    function destroy() {
      stopTimer();
      if (host.isConnected) host.remove();
    }

    void syncStats(true);

    return {
      host,
      get limit() { return limit; },
      get waiting() { return waiting; },
      get nextWaitMs() { return nextWaitMs; },
      mount,
      reset,
      destroy,
      syncStats,
      render,
    };
  }

  root.FiniteFeedGate = { createGate, isDarkPage };
})(globalThis);
