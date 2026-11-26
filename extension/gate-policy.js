/* Shared progressive wait policy (10s -> 20s -> 40s -> ...) for in-page feed & comment stops. */
(function (root) {
  'use strict';
  const BASE_WAIT = 10000;
  const DAY = 86400000;
  const SITES = ['instagram', 'youtube', 'linkedin', 'reddit'];
  const SURFACES = ['feed', 'comments', 'recommendations', 'network'];

  function dayKey(now = Date.now()) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function waitFor(requests) {
    const n = Number.isSafeInteger(requests) ? Math.max(0, Math.min(20, requests)) : 0;
    return Math.min(DAY, BASE_WAIT * 2 ** n);
  }

  function bucketKey(site, surface) {
    return `${site}:${surface}`;
  }

  function initialState(now = Date.now()) {
    return { version: 1, day: dayKey(now), buckets: {} };
  }

  function normalizeBucket(raw) {
    const requests = Number.isSafeInteger(raw?.requests) ? Math.max(0, Math.min(32, raw.requests)) : 0;
    return { requests };
  }

  function normalize(raw, now = Date.now()) {
    const state = initialState(now);
    if (raw?.version !== 1) return state;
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

  function getBucket(raw, site, surface, now = Date.now()) {
    const state = settle(raw, now);
    if (!SITES.includes(site) || !SURFACES.includes(surface)) {
      return { state, requests: 0, nextWaitMs: BASE_WAIT };
    }
    const key = bucketKey(site, surface);
    const requests = state.buckets[key]?.requests || 0;
    return { state, requests, nextWaitMs: waitFor(requests) };
  }

  function advance(raw, site, surface, now = Date.now()) {
    const state = settle(raw, now);
    if (!SITES.includes(site) || !SURFACES.includes(surface)) {
      return { state, waitMs: BASE_WAIT, requests: 0, nextWaitMs: BASE_WAIT };
    }
    const key = bucketKey(site, surface);
    const current = state.buckets[key]?.requests || 0;
    const waitMs = waitFor(current);
    const nextRequests = Math.min(32, current + 1);
    state.buckets[key] = { requests: nextRequests };
    return { state, waitMs, requests: nextRequests, nextWaitMs: waitFor(nextRequests) };
  }

  function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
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

  function detectSiteFromUrl(url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'instagram';
      if (host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
      if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
      if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit';
    } catch {}
    return null;
  }

  const api = {
    BASE_WAIT,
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
    detectSiteFromUrl,
  };
  root.FiniteGatePolicy = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
