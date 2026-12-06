/* Shared progressive wait policy by Volition:
 * 0s x 3 -> 5s x 3 -> 10s x 3 -> 15s x 3 ... (+5s every 3 unlocks, resets at local midnight).
 */
(function (root) {
  'use strict';
  const STEP_WAIT = 5000;
  const FREE_STEPS = 3;
  const DAY = 86400000;
  const SITES = ['instagram', 'facebook', 'youtube', 'linkedin', 'reddit'];
  const SURFACES = ['feed', 'comments', 'recommendations', 'network', 'reels', 'grid'];

  function dayKey(now = Date.now()) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function waitFor(requests, minWaitMs = 0) {
    const n = Number.isSafeInteger(requests) ? Math.max(0, Math.min(500, requests)) : 0;
    const computed = Math.min(DAY, Math.floor(n / FREE_STEPS) * STEP_WAIT);
    return Math.max(minWaitMs, computed);
  }

  function bucketKey(site, surface) {
    return `${site}:${surface}`;
  }

  function initialState(now = Date.now()) {
    return { version: 2, day: dayKey(now), buckets: {} };
  }

  function normalizeBucket(raw) {
    const requests = Number.isSafeInteger(raw?.requests) ? Math.max(0, Math.min(500, raw.requests)) : 0;
    return { requests };
  }

  function normalize(raw, now = Date.now()) {
    const state = initialState(now);
    if (!raw || ![1, 2].includes(raw.version)) return state;
    if (typeof raw.day === 'string') state.day = raw.day;
    if (raw.buckets && typeof raw.buckets === 'object') {
      for (const [key, value] of Object.entries(raw.buckets)) {
        const [site, surface] = key.split(':');
        if (SITES.includes(site) && SURFACES.includes(surface)) {
          state.buckets[key] = normalizeBucket(value);
        }
      }
    }
    return state;
  }

  function settle(raw, now = Date.now()) {
    const state = normalize(raw, now);
    const today = dayKey(now);
    if (state.day !== today) {
      state.day = today;
      state.buckets = {};
    }
    return state;
  }

  function minWaitForSurface() {
    return 0;
  }

  function getBucket(raw, site, surface, now = Date.now()) {
    const state = settle(raw, now);
    const minWait = minWaitForSurface(surface);
    if (!SITES.includes(site) || !SURFACES.includes(surface)) {
      return { state, requests: 0, nextWaitMs: minWait };
    }
    const key = bucketKey(site, surface);
    const requests = state.buckets[key]?.requests || 0;
    return { state, requests, nextWaitMs: waitFor(requests, minWait) };
  }

  function advance(raw, site, surface, now = Date.now()) {
    const state = settle(raw, now);
    const minWait = minWaitForSurface(surface);
    if (!SITES.includes(site) || !SURFACES.includes(surface)) {
      return { state, waitMs: minWait, requests: 0, nextWaitMs: minWait };
    }
    const key = bucketKey(site, surface);
    const current = state.buckets[key]?.requests || 0;
    const waitMs = waitFor(current, minWait);
    const nextRequests = Math.min(500, current + 1);
    state.buckets[key] = { requests: nextRequests };
    return { state, waitMs, requests: nextRequests, nextWaitMs: waitFor(nextRequests, minWait) };
  }

  function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    if (totalSeconds === 0) return '0s';
    if (totalSeconds < 60) return `${totalSeconds}s`;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (totalMinutes < 60) return `${totalMinutes}m${seconds ? ` ${seconds}s` : ''}`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}h${minutes ? ` ${minutes}m` : ''}`;
  }

  function formatSpentTime(ms) {
    const value = Math.max(0, Number(ms) || 0);
    const minutes = Math.floor(value / 60000);
    if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m`;
    return value > 0 ? '<1m' : '0m';
  }

  function formatSpentParts(ms) {
    const value = Math.max(0, Number(ms) || 0);
    const minutes = Math.floor(value / 60000);
    if (minutes >= 60) {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      return { num: m ? `${h}h ${m}` : `${h}`, unit: m ? 'mins' : (h === 1 ? 'hr' : 'hrs') };
    }
    if (minutes > 0) return { num: String(minutes), unit: minutes === 1 ? 'min' : 'mins' };
    return { num: value > 0 ? '<1' : '0', unit: 'mins' };
  }

  function detectSiteFromUrl(url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'instagram';
      if (host === 'facebook.com' || host.endsWith('.facebook.com')) return 'facebook';
      if (host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
      if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
      if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit';
    } catch {}
    return null;
  }

  const api = {
    STEP_WAIT,
    FREE_STEPS,
    DAY,
    SITES,
    SURFACES,
    dayKey,
    waitFor,
    bucketKey,
    initialState,
    normalize,
    settle,
    getBucket,
    advance,
    formatDuration,
    formatSpentTime,
    formatSpentParts,
    detectSiteFromUrl,
  };
  root.FiniteGatePolicy = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
