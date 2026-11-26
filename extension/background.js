importScripts('core.js', 'youtube-policy.js', 'usage-core.js', 'login-guard.js', 'linkedin-policy.js', 'gate-policy.js');
const { normalize, reduce, FEATURES } = StillCore;
let queue = Promise.resolve();
const recentlyActiveTabs = new Map();

function siteForUrl(url) {
  return FiniteGatePolicy.detectSiteFromUrl(url || '');
}

async function youtubeAccess(message = {}) {
  const { youtubeAccess: raw } = await chrome.storage.local.get('youtubeAccess');
  const result = StillYouTubePolicy.reduce(raw, message);
  if (JSON.stringify(raw) !== JSON.stringify(result.state)) {
    await chrome.storage.local.set({ youtubeAccess: result.state });
  }
  return result.state;
}

async function linkedinAccess(message = {}) {
  const { linkedinAccess: raw } = await chrome.storage.local.get('linkedinAccess');
  const result = FiniteLinkedInPolicy.reduce(raw, message);
  if (JSON.stringify(raw) !== JSON.stringify(result.state)) {
    await chrome.storage.local.set({ linkedinAccess: result.state });
  }
  return result;
}

async function gateState(action, site, surface) {
  const { finiteGate: raw } = await chrome.storage.local.get('finiteGate');
  const out = action === 'advance'
    ? FiniteGatePolicy.advance(raw, site, surface)
    : FiniteGatePolicy.getBucket(raw, site, surface);
  if (JSON.stringify(raw) !== JSON.stringify(out.state)) {
    await chrome.storage.local.set({ finiteGate: out.state });
  }
  return out;
}

async function updateBadge(state) {
  const now = Date.now();
  const access = await youtubeAccess();
  const active = FEATURES.filter(key => state.reveals[key] > now).length + (access.until > now ? 1 : 0);
  const waits = [state.more, ...FEATURES.map(key => state.navigation[key])];
  await chrome.action.setBadgeBackgroundColor({ color: '#245e4c' });
  await chrome.action.setBadgeText({
    text: waits.some(wait => wait.readyAt > now) || access.readyAt > now
      ? '…'
      : access.ready || waits.some(wait => wait.ready)
        ? 'Ready'
        : active
          ? String(active)
          : '',
  });
  const next = Math.min(
    ...[
      ...FEATURES.map(key => state.reveals[key]),
      ...waits.map(wait => wait.readyAt),
      access.readyAt,
      access.until,
    ].filter(time => time > now)
  );
  if (Number.isFinite(next)) await chrome.alarms.create('still-expiry', { when: next });
  else await chrome.alarms.clear('still-expiry');
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const privileged = [
    'LINKEDIN_UNLOCK',
    'LINKEDIN_SHOW',
    'LINKEDIN_HIDE',
    'SET_LOGIN_BLOCK',
    'YOUTUBE_RECOMMENDATIONS',
    'YOUTUBE_REVEAL',
    'WAIT_SHOW',
    'CLAIM_REELS',
    'SHOW',
    'MORE_REELS',
    'UNLOCK',
    'LOCK',
    'LOCK_ALL',
    'RESET_BATCH',
    'GET_YOUTUBE',
    'YOUTUBE_RESET',
    'GET_GATE_SUMMARY',
    'GET_ACTIVE_SITE',
  ];
  const popupSender = sender.url === chrome.runtime.getURL('popup.html');
  if (privileged.includes(message?.type) && !popupSender) {
    respond({ error: 'Open the Finite Scroll popup to change access.' });
    return false;
  }

  queue = queue.catch(() => {}).then(async () => {
    const senderSite = siteForUrl(sender.url);

    if (message?.type === 'GET_LOGIN_BLOCK' || message?.type === 'SET_LOGIN_BLOCK') {
      if (message.type === 'SET_LOGIN_BLOCK' && typeof message.blocked !== 'boolean') {
        throw new Error('Choose whether to block login.');
      }
      if (message.type === 'GET_LOGIN_BLOCK' && !popupSender && senderSite !== 'instagram') {
        throw new Error('Instagram tab or extension popup required.');
      }
      const status = message.type === 'SET_LOGIN_BLOCK'
        ? await InstagramLoginGuard.set(message.blocked)
        : await InstagramLoginGuard.status();
      respond(status);
      return;
    }

    if (message?.type === 'GET_USAGE') {
      if (!popupSender) throw new Error('Extension popup required.');
      const { finiteUsage } = await chrome.storage.local.get('finiteUsage');
      respond({ usage: finiteUsage || FiniteUsage.initial(Date.now()) });
      return;
    }

    if (message?.type === 'RECORD_USAGE') {
      if (!senderSite || senderSite !== message.site || !Number.isInteger(sender.tab?.id)) {
        throw new Error('Site tab required.');
      }
      const tabId = sender.tab.id;
      const now = Date.now();
      let isActiveNow = false;
      try {
        const tab = await chrome.tabs.get(tabId);
        const win = await chrome.windows.get(tab.windowId);
        isActiveNow = !!(tab.active && win.focused);
      } catch {
        isActiveNow = false;
      }
      if (isActiveNow) {
        recentlyActiveTabs.set(tabId, now);
      } else {
        const lastActive = recentlyActiveTabs.get(tabId) || 0;
        const allowFinal = message.final === true && now - lastActive <= 12000;
        if (!allowFinal) {
          respond({ ok: true, accepted: false });
          return;
        }
        recentlyActiveTabs.delete(tabId);
      }
      // Prune stale entries from recentlyActiveTabs.
      if (recentlyActiveTabs.size > 50) {
        for (const [id, ts] of recentlyActiveTabs) {
          if (now - ts > 60000) recentlyActiveTabs.delete(id);
        }
      }
      const { finiteUsage } = await chrome.storage.local.get('finiteUsage');
      await chrome.storage.local.set({ finiteUsage: FiniteUsage.record(finiteUsage, message) });
      respond({ ok: true });
      return;
    }

    if (message?.type === 'GET_GATE_INFO' || message?.type === 'GATE_WAIT_START') {
      const { site, surface } = message;
      if (!popupSender && (!senderSite || senderSite !== site || !Number.isInteger(sender.tab?.id))) {
        throw new Error('Matching site tab required.');
      }
      const action = message.type === 'GATE_WAIT_START' ? 'advance' : 'get';
      const gate = await gateState(action, site, surface);
      const { finiteUsage } = await chrome.storage.local.get('finiteUsage');
      const summary = FiniteUsage.siteSummary(finiteUsage, site);
      respond({
        waitMs: gate.waitMs ?? gate.nextWaitMs,
        nextWaitMs: gate.nextWaitMs,
        requests: gate.requests,
        siteMs: summary.siteMs,
        siteItems: summary.siteItems,
      });
      return;
    }

    if (message?.type === 'SITE_ACTIVE') {
      if (!senderSite || !Number.isInteger(sender.tab?.id)) {
        respond({ ok: false });
        return;
      }
      await chrome.storage.session.set({
        lastActiveSite: { site: senderSite, tabId: sender.tab.id, updatedAt: Date.now() },
      });
      respond({ ok: true });
      return;
    }

    if (message?.type === 'GET_ACTIVE_SITE') {
      const { lastActiveSite } = await chrome.storage.session.get('lastActiveSite');
      if (lastActiveSite?.site && Number.isInteger(lastActiveSite.tabId)) {
        try {
          await chrome.tabs.get(lastActiveSite.tabId);
          respond({ site: lastActiveSite.site, tabId: lastActiveSite.tabId });
          return;
        } catch {}
      }
      respond({ site: null });
      return;
    }

    if (message?.type === 'GET_GATE_SUMMARY') {
      const { finiteGate: raw } = await chrome.storage.local.get('finiteGate');
      const state = FiniteGatePolicy.settle(raw);
      if (JSON.stringify(raw) !== JSON.stringify(state)) {
        await chrome.storage.local.set({ finiteGate: state });
      }
      respond({ gate: state });
      return;
    }

    if (['GET_YOUTUBE_ACCESS', 'YOUTUBE_RECOMMENDATIONS', 'YOUTUBE_REVEAL'].includes(message?.type)) {
      if (!popupSender && senderSite !== 'youtube') throw new Error('YouTube tab or popup required.');
      const access = await youtubeAccess({
        type: message.type === 'YOUTUBE_RECOMMENDATIONS'
          ? 'REQUEST'
          : message.type === 'YOUTUBE_REVEAL'
            ? 'REVEAL'
            : 'GET',
      });
      const { still } = await chrome.storage.local.get('still');
      await updateBadge(normalize(still));
      respond({ access });
      return;
    }

    if (['GET_LINKEDIN_ACCESS', 'LINKEDIN_UNLOCK', 'LINKEDIN_SHOW', 'LINKEDIN_HIDE'].includes(message?.type)) {
      if (!popupSender && !(senderSite === 'linkedin' && Number.isInteger(sender.tab?.id))) {
        throw new Error('LinkedIn tab or popup required.');
      }
      const type =
        message.type === 'LINKEDIN_HIDE' ? 'HIDE' :
        message.type === 'LINKEDIN_SHOW' || message.type === 'LINKEDIN_UNLOCK' ? 'SHOW' :
        'GET';
      const result = await linkedinAccess({ ...message, type });
      respond({ ...result, access: result.state });
      return;
    }

    if (message?.type === 'YOUTUBE_STATUS') {
      if (senderSite !== 'youtube' || !Number.isInteger(sender.tab?.id)) {
        throw new Error('YouTube tab required.');
      }
      const source = message.status || {};
      const surfaces = ['home', 'search', 'watch', 'channel', 'feed'];
      if (!surfaces.includes(source.surface)) throw new Error('Unknown YouTube view.');
      const limit = Math.max(1, Math.min(1000, Math.floor(Number(source.limit) || (source.surface === 'watch' ? 5 : 20))));
      const count = Math.max(0, Math.min(limit, Math.floor(Number(source.count) || 0)));
      const secondaryLimit = Math.max(1, Math.min(1000, Math.floor(Number(source.secondaryLimit) || 10)));
      const secondary = Math.max(0, Math.min(secondaryLimit, Math.floor(Number(source.secondary) || 0)));
      const status = { surface: source.surface, count, limit, secondary, secondaryLimit, tabId: sender.tab.id };
      await chrome.storage.session.set({ youtubeStatus: status });
      respond({ ok: true });
      return;
    }

    if (message?.type === 'GET_YOUTUBE' || message?.type === 'YOUTUBE_RESET') {
      const { youtubeStatus } = await chrome.storage.session.get('youtubeStatus');
      if (message.type === 'YOUTUBE_RESET') {
        if (!youtubeStatus) throw new Error('Open a YouTube tab first.');
        try {
          await chrome.tabs.sendMessage(youtubeStatus.tabId, { type: 'YOUTUBE_NEW_BATCH' });
        } catch {
          await chrome.storage.session.remove('youtubeStatus');
          throw new Error('Open a YouTube tab, then try again.');
        }
      }
      respond({ youtube: youtubeStatus || null });
      return;
    }

    // Instagram core state & Reel consumption
    if (!popupSender && senderSite !== 'instagram') {
      throw new Error('Instagram tab or extension popup required.');
    }
    const stored = await chrome.storage.local.get('still');
    const before = normalize(stored.still);
    const result = reduce(before, message);
    if (JSON.stringify(stored.still) !== JSON.stringify(result.state)) {
      await chrome.storage.local.set({ still: result.state });
    }
    await updateBadge(result.state);
    respond(result);
  }).catch(error => respond({ error: error.message }));
  return true;
});

function settle() {
  queue = queue.catch(() => {}).then(async () => {
    const { still } = await chrome.storage.local.get('still');
    const { state } = reduce(still, { type: 'GET_STATE' });
    if (JSON.stringify(still) !== JSON.stringify(state)) {
      await chrome.storage.local.set({ still: state });
    }
    await updateBadge(state);
  });
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'still-expiry') settle();
});

chrome.runtime.onInstalled.addListener(details => {
  queue = queue.catch(() => {}).then(async () => {
    const { still } = await chrome.storage.local.get('still');
    const { state } = reduce(still, { type: 'GET_STATE' });
    const previous = (details.previousVersion || '0.0.0').split('.').map(Number);
    if (details.reason === 'update' && (previous[0] < 1 || (previous[0] === 1 && previous[1] < 2))) {
      state.batches.reels = { seen: [], generation: state.batches.reels.generation + 1 };
    }
    await chrome.storage.local.set({ still: state });
    await updateBadge(state);
  });
});

chrome.runtime.onStartup.addListener(settle);

chrome.cookies.onChanged.addListener(change => {
  if (change.removed || !InstagramLoginGuard.instagram(change.cookie.domain)) return;
  queue = queue.catch(() => {}).then(async () => {
    if (await InstagramLoginGuard.desired()) await InstagramLoginGuard.remove(change.cookie);
  }).catch(() => {});
});
