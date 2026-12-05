(() => {
  'use strict';
  const host = location.hostname.toLowerCase();
  const site =
    host === 'facebook.com' || host.endsWith('.facebook.com') ? 'facebook' :
    host === 'youtube.com' || host.endsWith('.youtube.com') ? 'youtube' :
    host === 'linkedin.com' || host.endsWith('.linkedin.com') ? 'linkedin' :
    host === 'reddit.com' || host.endsWith('.reddit.com') ? 'reddit' :
    'instagram';

  let last = performance.now();
  let activeAt = last;
  let lastScrollAt = 0;
  let elapsed = 0;
  let sending = false;
  let ticking = false;
  let ticks = 0;
  let disconnected = false;
  let usageEnabled = false;
  let usageGeneration = 0;
  let day = new Date().toDateString();
  const dwell = new Map();
  const counted = new Set();
  const pending = new Map();

  function setUsageEnabled(value) {
    const enabled = value === true;
    if (usageEnabled === enabled) return;
    usageEnabled = enabled;
    usageGeneration++;
    last = activeAt = performance.now();
    lastScrollAt = 0;
    elapsed = 0;
    ticks = 0;
    counted.clear();
    dwell.clear();
    pending.clear();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.usageEnabled) setUsageEnabled(changes.usageEnabled.newValue);
  });
  chrome.storage.local.get('usageEnabled').then(state => {
    if (usageGeneration === 0) setUsageEnabled(state.usageEnabled);
  }).catch(() => {});

  for (const type of ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart']) {
    document.addEventListener(type, () => {
      const now = performance.now();
      activeAt = now;
      if (type === 'scroll') lastScrollAt = now;
    }, { capture: true, passive: true });
  }

  window.addEventListener('popstate', () => dwell.clear());
  window.addEventListener('volition:locationchange', () => dwell.clear());

  function visible(element) {
    if (!element?.isConnected) return false;
    try {
      if (typeof element.checkVisibility === 'function') {
        if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      }
    } catch {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    }
    const r = element.getBoundingClientRect();
    const area =
      Math.max(0, Math.min(r.right, innerWidth) - Math.max(0, r.left)) *
      Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(0, r.top));
    return r.width >= 100 && r.height >= 100 && area >= Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight) * 0.5;
  }

  function isVideoPlaying(node) {
    if (!node) return false;
    const video = node.tagName === 'VIDEO' ? node : node.querySelector?.('video');
    return !!video && !video.paused && !video.ended && video.readyState >= 2;
  }

  async function hash(value) {
    const data = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${site}:${value}`));
    return [...new Uint8Array(data)].slice(0, 8).map(n => n.toString(16).padStart(2, '0')).join('');
  }

  async function flush(final = false) {
    if (!usageEnabled || disconnected || sending || (!elapsed && !pending.size)) return;
    const generation = usageGeneration;
    sending = true;
    const ms = elapsed;
    const entries = [...pending.entries()];
    const items = entries.map(([, item]) => item);
    elapsed = 0;
    pending.clear();
    try {
      const result = await chrome.runtime.sendMessage({ type: 'RECORD_USAGE', site, ms, items, final });
      if (!result?.ok) throw new Error('Not recorded');
      if (result.accepted === false && generation === usageGeneration) {
        for (const [key] of entries) counted.delete(key);
      }
    } catch (err) {
      if (String(err?.message || '').includes('Extension context invalidated')) {
        disconnected = true;
      } else if (generation === usageGeneration) {
        // Restore pending telemetry on transient service-worker errors.
        elapsed = Math.min(10000, elapsed + ms);
        for (const [key, item] of entries) {
          if (!pending.has(key)) pending.set(key, item);
        }
      }
    } finally {
      sending = false;
    }
  }

  async function tick() {
    if (!usageEnabled || disconnected || ticking || !crypto.subtle) return;
    const generation = usageGeneration;
    ticking = true;
    try {
      const now = performance.now();
      const delta = Math.min(1500, Math.max(0, now - last));
      last = now;
      if (day !== new Date().toDateString()) {
        day = new Date().toDateString();
        counted.clear();
        dwell.clear();
      }
      const focused = document.visibilityState === 'visible' && document.hasFocus();
      if (focused && now - lastScrollAt < 180) {
        elapsed += delta;
        if (++ticks % 5 === 0 || pending.size) void flush(false);
        return;
      }
      let candidates = [];
      if (site === 'instagram') {
        candidates = globalThis.FiniteScrollCandidates?.() || [];
      } else if (site === 'facebook') {
        candidates = globalThis.FiniteFacebookCandidates?.() || [];
      } else if (site === 'linkedin') {
        candidates = globalThis.FiniteLinkedInCandidates?.() || [];
      } else if (site === 'reddit') {
        candidates = globalThis.FiniteRedditCandidates?.() || [];
      } else if (location.pathname === '/watch' && !document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')) {
        const id = new URL(location.href).searchParams.get('v');
        const element = document.querySelector('#movie_player video, video.html5-main-video');
        if (id && element) candidates = [{ kind: 'videos', id, element }];
      }

      candidates = candidates.filter(item => visible(item.element));
      const watching = candidates.some(item => isVideoPlaying(item.element));
      const active = focused && (now - activeAt < 60000 || watching);
      if (active) elapsed += delta;

      const eligible = new Set();
      for (const item of candidates) {
        const key = `${item.kind}:${item.id}`;
        const passiveView = ['posts', 'facebookPosts', 'linkedinPosts', 'redditPosts'].includes(item.kind);
        if (!active || (!passiveView && !isVideoPlaying(item.element))) continue;
        eligible.add(key);
        if (counted.has(key)) continue;
        const total = (dwell.get(key) || 0) + delta;
        dwell.set(key, total);
        const threshold = item.kind === 'videos' ? 5000 : item.kind === 'reels' ? 2000 : 1000;
        if (total < threshold) continue;
        counted.add(key);
        const id = await hash(key);
        if (generation !== usageGeneration) return;
        pending.set(key, { kind: item.kind, id });
      }
      for (const key of dwell.keys()) {
        if (!eligible.has(key)) dwell.delete(key);
      }
      if (++ticks % 5 === 0 || pending.size) void flush(false);
    } finally {
      ticking = false;
    }
  }

  function notifyActiveSite() {
    if (disconnected || document.visibilityState !== 'visible') return;
    chrome.runtime.sendMessage({ type: 'SITE_ACTIVE', site }).catch(() => {});
  }

  setInterval(() => void tick(), 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void flush(true);
    else notifyActiveSite();
  });
  window.addEventListener('focus', notifyActiveSite);
  window.addEventListener('pagehide', () => void flush(true));
  notifyActiveSite();
})();
