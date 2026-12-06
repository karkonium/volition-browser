/* Local daily aggregates. Storage is strictly aggregate counts and durations per day. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const SITES = ['instagram', 'facebook', 'youtube', 'linkedin', 'reddit'];

  function dayKey(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function initial(now) {
    return { version: 1, startedAt: now, days: {} };
  }

  function bucket() {
    return {
      instagramMs: 0,
      facebookMs: 0,
      youtubeMs: 0,
      linkedinMs: 0,
      redditMs: 0,
      reels: [],
      posts: [],
      facebookPosts: [],
      videos: [],
      linkedinPosts: [],
      redditPosts: [],
    };
  }

  function kindsForSite(site) {
    if (site === 'facebook') return ['facebookPosts'];
    if (site === 'youtube') return ['videos'];
    if (site === 'linkedin') return ['linkedinPosts'];
    if (site === 'reddit') return ['redditPosts'];
    return ['posts', 'reels'];
  }

  function siteSummary(raw, site, now = Date.now()) {
    const entry = raw?.days?.[dayKey(now)] || bucket();
    const siteMs = Number(entry[`${site}Ms`]) || 0;
    const kinds = kindsForSite(site);
    const siteItems = kinds.reduce((sum, kind) => sum + (Array.isArray(entry[kind]) ? entry[kind].length : 0), 0);
    return { siteMs, siteItems };
  }

  function record(raw, message, now = Date.now()) {
    const state = raw?.version === 1 && raw.days && typeof raw.days === 'object' ? structuredClone(raw) : initial(now);
    // Keep a month of aggregates; no page titles, account names, or URLs.
    for (const key of Object.keys(state.days)) {
      if (key < dayKey(now - 30 * DAY)) delete state.days[key];
    }
    const site = message?.site;
    if (!SITES.includes(site)) return state;
    const ms = Math.max(0, Math.min(10000, Number(message.ms) || 0));
    const start = now - ms;
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const todayMs = Math.min(ms, now - midnight.getTime());
    for (const [when, amount] of [[now, todayMs], [start, ms - todayMs]]) {
      if (!amount) continue;
      const entry = state.days[dayKey(when)] ||= bucket();
      entry[`${site}Ms`] = (Number(entry[`${site}Ms`]) || 0) + amount;
    }
    const entry = state.days[dayKey(now)] ||= bucket();
    const kinds = kindsForSite(site);
    for (const item of (Array.isArray(message.items) ? message.items : []).slice(0, 30)) {
      if (!item || !kinds.includes(item.kind) || !/^[a-f0-9]{16}$/.test(item.id)) continue;
      entry[item.kind] ||= [];
      if (entry[item.kind].length < 10000 && !entry[item.kind].includes(item.id)) {
        entry[item.kind].push(item.id);
      }
    }
    return state;
  }

  root.FiniteUsage = { SITES, dayKey, initial, bucket, siteSummary, record };
  if (typeof module !== 'undefined') module.exports = root.FiniteUsage;
})(globalThis);
