'use strict';

const SITES = ['instagram', 'youtube', 'linkedin', 'reddit'];
const notice = document.getElementById('notice');

let state = StillCore.initialState();
let busy = false;
let instagramLoaded = false;
let instagramSync = false;

let youtube = null;
let youtubeAccess = StillYouTubePolicy.initialState();
let youtubeAccessBusy = false;
let youtubeAccessSync = false;
let youtubeAccessLoaded = false;

let usage = FiniteUsage.initial(Date.now());

let loginBlocked = null;
let loginEffective = false;
let loginBusy = false;
let loginNeedsPermissions = false;

let linkedinAccess = FiniteLinkedInPolicy.initialState();
let linkedinLoaded = false;
let linkedinBusy = false;

let gateSummary = FiniteGatePolicy.initialState();

function duration(ms) {
  return FiniteGatePolicy.formatDuration(ms);
}

function selectTab(site) {
  if (!SITES.includes(site)) return;
  for (const name of SITES) {
    document.getElementById(`${name}-panel`).hidden = name !== site;
    document.getElementById(`${name}-tab`).setAttribute('aria-selected', String(name === site));
  }
  notice.textContent = '';
  notice.classList.remove('error');
}

document.querySelectorAll('[data-site]').forEach(button =>
  button.addEventListener('click', () => selectTab(button.dataset.site))
);

// Auto-select tab matching the active browser tab (or ?site= query override).
async function autoSelectActiveSite() {
  const paramSite = new URLSearchParams(location.search).get('site');
  if (SITES.includes(paramSite)) {
    selectTab(paramSite);
    return;
  }
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeUrl = tabs?.[0]?.url || '';
    const detected = FiniteGatePolicy.detectSiteFromUrl(activeUrl);
    if (detected) {
      selectTab(detected);
      return;
    }
    // If on a non-matching regular web page, keep default tab.
    if (activeUrl && /^https?:\/\//i.test(activeUrl)) return;
    // Otherwise (e.g. popup opened in its own tab or activeTab URL omitted), check the last active supported tab.
    const res = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_SITE' });
    if (res?.site && SITES.includes(res.site)) selectTab(res.site);
  } catch { /* activeTab may be unavailable on non-web tabs */ }
}

function renderWaitButton(button, wait, label, disabled) {
  const waiting = Math.max(0, wait.readyAt - Date.now());
  button.disabled = disabled;
  for (const span of button.querySelectorAll('.button-label,.button-fill')) {
    if (span.textContent !== label) span.textContent = label;
  }
  button.setAttribute('aria-label', label);
  button.classList.toggle('is-waiting', !!wait.readyAt);
  const total = Math.max(1, wait.readyAt - wait.waitStartedAt);
  const progress = wait.readyAt ? Math.max(0, Math.min(100, (1 - waiting / total) * 100)) : 100;
  button.style.setProperty('--wait-progress', `${progress}%`);
}

function nextWait(wait, now) {
  return StillCore.waitFor(wait.windowStart && now - wait.windowStart < StillCore.DAY ? wait.requests : 0);
}

function renderInstagram() {
  const now = Date.now();
  for (const feature of StillCore.FEATURES) {
    const wait = state.navigation[feature];
    const remaining = Math.max(0, state.reveals[feature] - now);
    const waiting = Math.max(0, wait.readyAt - now);
    document.getElementById(`${feature}-reveal`).textContent =
      remaining ? `${duration(remaining)} visible` : waiting ? 'Waiting' : wait.ready ? 'Ready' : 'Hidden';
    const label = !instagramLoaded
      ? 'Checking…'
      : waiting
        ? `Wait ${duration(waiting)}`
        : wait.readyAt
          ? 'Finishing…'
          : remaining
            ? `Visible ${duration(remaining)}`
            : wait.ready
              ? (feature === 'reels' ? 'Show Reels' : 'Show Search')
              : 'Start wait';
    renderWaitButton(
      document.getElementById(feature === 'reels' ? 'show-reels' : 'show-search'),
      wait,
      label,
      !instagramLoaded || busy || !!wait.readyAt || remaining > 0
    );
    document.getElementById(`${feature}-detail`).textContent = waiting
      ? 'Ready stays available until you return.'
      : remaining
        ? 'Only the navigation button expires.'
        : wait.ready
          ? 'Click to reveal the button for 30s.'
          : `Next wait: ${duration(nextWait(wait, now))} · 30s reveal.`;
  }
  const full = state.batches.reels.seen.length >= StillCore.LIMITS.reels;
  const wait = state.more;
  const waiting = Math.max(0, wait.readyAt - now);
  const label = !instagramLoaded
    ? 'Checking…'
    : waiting
      ? `Wait ${duration(waiting)}`
      : wait.readyAt
        ? 'Finishing…'
        : wait.ready
          ? 'More Reels'
          : full
            ? 'Start wait'
            : 'More Reels';
  renderWaitButton(
    document.getElementById('more-reels'),
    wait,
    label,
    !instagramLoaded || busy || !full || !!wait.readyAt
  );
  document.getElementById('reels-count').textContent = `${state.batches.reels.seen.length} / 10`;
  document.getElementById('more-detail').textContent = waiting
    ? 'Ready stays available until you return.'
    : wait.ready
      ? 'Click when you want ten more.'
      : full
        ? `Next wait: ${duration(nextWait(wait, now))}.`
        : 'Finish this batch for ten more.';
  document.getElementById('wait-status').textContent = 'Nav waits: 10s → 30s → 1m → double (24h reset).';
}

async function sendInstagram(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result || result.error) throw new Error(result?.error || 'Finite Scroll could not connect. Reopen the popup.');
  state = StillCore.normalize(result.state);
  instagramLoaded = true;
  renderInstagram();
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy || !instagramLoaded || button.disabled) return;
  const { action, feature } = button.dataset;
  const ready = action === 'show' ? state.navigation[feature].ready : state.more.ready;
  const type = action === 'show' ? (ready ? 'SHOW' : 'WAIT_SHOW') : (ready ? 'CLAIM_REELS' : 'MORE_REELS');
  busy = true;
  renderInstagram();
  notice.classList.remove('error');
  try {
    await sendInstagram({ type, feature });
    notice.textContent = ready
      ? (action === 'show' ? 'Instagram button visible for 30 seconds.' : 'Ten more Reels unlocked.')
      : 'Wait started. Click the ready button when you return.';
  } catch (error) {
    notice.classList.add('error');
    notice.textContent = error.message;
  } finally {
    busy = false;
    renderInstagram();
  }
});

function renderYouTube() {
  const now = Date.now();
  const remaining = Math.max(0, youtubeAccess.until - now);
  const waiting = Math.max(0, youtubeAccess.readyAt - now);
  const button = document.getElementById('youtube-recommendations');
  const label = !youtubeAccessLoaded
    ? 'Checking…'
    : waiting
      ? `Wait ${duration(waiting)}`
      : youtubeAccess.readyAt
        ? 'Finishing…'
        : remaining
          ? `Visible ${duration(remaining)}`
          : youtubeAccess.ready
            ? 'Show for 1m'
            : 'Start wait';
  renderWaitButton(
    button,
    youtubeAccess,
    label,
    !youtubeAccessLoaded || youtubeAccessBusy || !!youtubeAccess.readyAt || remaining > 0
  );
  document.getElementById('youtube-access-status').textContent = waiting
    ? 'Hidden while you wait.'
    : remaining
      ? 'Recommendations visible.'
      : youtubeAccess.ready
        ? 'Ready when you are.'
        : 'Hidden by default.';
  const requests = youtubeAccess.day === StillYouTubePolicy.dayKey(now) ? youtubeAccess.requests : 0;
  document.getElementById('youtube-access-detail').textContent = waiting
    ? 'Ready stays available until you return.'
    : remaining
      ? 'Hides automatically. Playback continues.'
      : youtubeAccess.ready
        ? 'Click to start your one minute.'
        : `Next wait: ${duration(StillYouTubePolicy.waitFor(requests))}. Resets at midnight.`;
  const names = {
    home: 'Home',
    search: 'Search results',
    watch: 'Video recommendations',
    channel: 'Channel feed',
    feed: 'Subscriptions / feed',
  };
  document.getElementById('youtube-current').textContent = youtube
    ? `${names[youtube.surface] || youtube.surface} · ${youtube.count} / ${youtube.limit}`
    : 'Open YouTube to begin.';
  document.getElementById('youtube-detail').textContent = youtube?.surface === 'watch'
    ? `Comments: ${youtube.secondary} / ${youtube.secondaryLimit || 10} · player stays available`
    : 'Videos available in this batch';
  document.getElementById('youtube-reset').disabled = !youtube || busy;
}

async function syncYouTubeAccess(type = 'GET_YOUTUBE_ACCESS', force = false) {
  if (!force && youtubeAccessSync) return false;
  youtubeAccessSync = true;
  try {
    const result = await chrome.runtime.sendMessage({ type });
    if (result?.error) throw new Error(result.error);
    if (result?.access) {
      youtubeAccess = StillYouTubePolicy.normalize(result.access);
      youtubeAccessLoaded = true;
    }
    renderYouTube();
    return true;
  } finally {
    youtubeAccessSync = false;
  }
}

document.getElementById('youtube-recommendations').addEventListener('click', async () => {
  if (!youtubeAccessLoaded || youtubeAccessBusy || youtubeAccess.readyAt || youtubeAccess.until > Date.now()) return;
  const reveal = youtubeAccess.ready;
  youtubeAccessBusy = true;
  renderYouTube();
  try {
    await syncYouTubeAccess(reveal ? 'YOUTUBE_REVEAL' : 'YOUTUBE_RECOMMENDATIONS', true);
    notice.classList.remove('error');
    notice.textContent = reveal
      ? 'Recommendations visible for one minute.'
      : 'Wait started. Click Show for 1m when you return.';
  } catch (error) {
    notice.classList.add('error');
    notice.textContent = error.message;
  } finally {
    youtubeAccessBusy = false;
    renderYouTube();
  }
});

document.getElementById('youtube-reset').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  renderYouTube();
  try {
    const result = await chrome.runtime.sendMessage({ type: 'YOUTUBE_RESET' });
    if (result?.error) throw new Error(result.error);
    notice.classList.remove('error');
    notice.textContent = 'A fresh batch in your last active YouTube tab.';
  } catch (error) {
    notice.classList.add('error');
    notice.textContent = error.message;
  } finally {
    busy = false;
    renderYouTube();
  }
});

function renderUsage() {
  const days = usage && typeof usage.days === 'object' ? usage.days : {};
  const today = days[FiniteUsage.dayKey(Date.now())] || FiniteUsage.bucket();
  document.getElementById('instagram-time').textContent = FiniteGatePolicy.formatSpentTime(today.instagramMs);
  document.getElementById('youtube-time').textContent = FiniteGatePolicy.formatSpentTime(today.youtubeMs);
  document.getElementById('linkedin-time').textContent = FiniteGatePolicy.formatSpentTime(today.linkedinMs || 0);
  document.getElementById('reddit-time').textContent = FiniteGatePolicy.formatSpentTime(today.redditMs || 0);
  for (const [id, kind] of [
    ['instagram-reels', 'reels'],
    ['instagram-posts', 'posts'],
    ['youtube-videos', 'videos'],
    ['linkedin-posts', 'linkedinPosts'],
    ['reddit-posts', 'redditPosts'],
  ]) {
    document.getElementById(id).textContent = (today[kind]?.length || 0).toLocaleString();
  }
}

function renderLogin() {
  const button = document.getElementById('login-block');
  button.disabled = loginBusy || loginBlocked === null;
  button.textContent = loginBlocked === null ? 'Checking…' : loginBusy ? 'Updating…' : loginBlocked ? 'Turn off' : 'Turn on';
  button.dataset.next = loginBlocked ? 'off' : 'on';
  button.setAttribute('aria-pressed', String(!!loginBlocked));
  document.getElementById('login-state').textContent =
    loginBlocked === null ? 'Checking…' : loginBlocked ? (loginEffective ? 'On' : 'Needs access') : 'Off';
  document.getElementById('login-detail').textContent = loginNeedsPermissions
    ? 'Instagram cookie/site access needed.'
    : loginBlocked
      ? 'Logs out and blocks until turned off.'
      : 'Log out and keep login blocked.';
}

function applyLogin(result) {
  if (!result || result.error) throw new Error(result?.error || 'Could not check Instagram login blocking.');
  loginBlocked = !!result.blocked;
  loginEffective = !!result.effective;
  loginNeedsPermissions = !!result.needsPermissions;
  renderLogin();
}

async function getLogin() {
  applyLogin(await chrome.runtime.sendMessage({ type: 'GET_LOGIN_BLOCK' }));
}

document.getElementById('login-block').addEventListener('click', async () => {
  if (loginBusy || loginBlocked === null) return;
  const enable = document.getElementById('login-block').dataset.next === 'on';
  loginBusy = true;
  renderLogin();
  notice.classList.remove('error');
  try {
    const result = await chrome.runtime.sendMessage({ type: 'SET_LOGIN_BLOCK', blocked: enable });
    applyLogin(result);
    if (enable && !result.effective) throw new Error('Blocking needs Instagram cookie/site access.');
    notice.textContent = enable
      ? 'Blocking ON. Instagram signed out until you turn this off.'
      : 'Blocking OFF. You can sign in to Instagram again.';
  } catch (error) {
    notice.classList.add('error');
    notice.textContent = error.message;
    await getLogin().catch(() => {});
  } finally {
    loginBusy = false;
    renderLogin();
  }
});

function renderLinkedIn() {
  const feedWait = FiniteGatePolicy.getBucket(gateSummary, 'linkedin', 'feed').nextWaitMs;
  const networkWait = FiniteGatePolicy.getBucket(gateSummary, 'linkedin', 'network').nextWaitMs;
  for (const feature of FiniteLinkedInPolicy.FEATURES) {
    const hidden = linkedinAccess[feature]?.hidden === true;
    const button = document.getElementById(`linkedin-${feature}`);
    button.disabled = !linkedinLoaded || linkedinBusy;
    button.textContent = !linkedinLoaded ? 'Checking…' : hidden ? 'Show feed' : 'Hide feed';
    button.setAttribute('aria-pressed', String(hidden));
    document.getElementById(`linkedin-${feature}-state`).textContent = hidden ? 'Hidden' : 'Finite';
    document.getElementById(`linkedin-${feature}-detail`).textContent = hidden
      ? 'Hidden until you turn it back on.'
      : feature === 'home'
        ? `10 posts per stop · next wait ${duration(feedWait)}.`
        : `3 cards per stop · next wait ${duration(networkWait)}.`;
  }
}

async function syncLinkedIn(message = { type: 'GET_LINKEDIN_ACCESS' }) {
  const result = await chrome.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  if (result?.access) {
    linkedinAccess = FiniteLinkedInPolicy.normalize(result.access);
    linkedinLoaded = true;
  }
  renderLinkedIn();
}

for (const feature of FiniteLinkedInPolicy.FEATURES) {
  document.getElementById(`linkedin-${feature}`).addEventListener('click', async () => {
    if (linkedinBusy || !linkedinLoaded) return;
    const hide = !linkedinAccess[feature].hidden;
    linkedinBusy = true;
    renderLinkedIn();
    notice.classList.remove('error');
    try {
      await syncLinkedIn({ type: hide ? 'LINKEDIN_HIDE' : 'LINKEDIN_SHOW', feature });
      notice.textContent = hide
        ? (feature === 'home' ? 'LinkedIn Home hidden.' : 'LinkedIn recommendations hidden.')
        : (feature === 'home' ? 'LinkedIn Home visible (10 posts per stop).' : 'My Network recommendations visible (3 cards per stop).');
    } catch (error) {
      notice.classList.add('error');
      notice.textContent = error.message;
    } finally {
      linkedinBusy = false;
      renderLinkedIn();
    }
  });
}

function renderReddit() {
  const feedWait = FiniteGatePolicy.getBucket(gateSummary, 'reddit', 'feed').nextWaitMs;
  const commentsWait = FiniteGatePolicy.getBucket(gateSummary, 'reddit', 'comments').nextWaitMs;
  document.getElementById('reddit-feed-wait').textContent = `Next: ${duration(feedWait)}`;
  document.getElementById('reddit-comments-wait').textContent = `Next: ${duration(commentsWait)}`;
}

async function syncGateSummary() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_GATE_SUMMARY' });
    if (res?.gate) {
      gateSummary = FiniteGatePolicy.settle(res.gate);
      renderLinkedIn();
      renderReddit();
    }
  } catch {}
}

document.getElementById('about-toggle').addEventListener('click', event => {
  const about = document.getElementById('about');
  about.hidden = !about.hidden;
  event.target.setAttribute('aria-expanded', String(!about.hidden));
});

// Single consolidated storage listener.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.youtubeStatus) {
    youtube = changes.youtubeStatus.newValue || null;
    renderYouTube();
  }
  if (area !== 'local') return;
  if (changes.youtubeAccess) {
    youtubeAccess = StillYouTubePolicy.normalize(changes.youtubeAccess.newValue);
    youtubeAccessLoaded = true;
    renderYouTube();
  }
  if (changes.still) {
    state = StillCore.normalize(changes.still.newValue);
    instagramLoaded = true;
    renderInstagram();
  }
  if (changes.finiteUsage) {
    usage = changes.finiteUsage.newValue || FiniteUsage.initial(Date.now());
    renderUsage();
  }
  if (changes.instagramLoginBlocked && !loginBusy) {
    void getLogin().catch(() => {});
  }
  if (changes.linkedinAccess) {
    linkedinAccess = FiniteLinkedInPolicy.normalize(changes.linkedinAccess.newValue);
    linkedinLoaded = true;
    renderLinkedIn();
  }
  if (changes.finiteGate) {
    gateSummary = FiniteGatePolicy.settle(changes.finiteGate.newValue);
    renderLinkedIn();
    renderReddit();
  }
});

// Single consolidated UI refresh loop.
let tickCount = 0;
setInterval(() => {
  renderInstagram();
  renderYouTube();
  if (++tickCount % 4 === 0) renderUsage();
  if (youtubeAccess.readyAt && Date.now() >= youtubeAccess.readyAt) {
    syncYouTubeAccess().catch(() => {});
  }
  const waits = [state.more, ...StillCore.FEATURES.map(key => state.navigation[key])];
  if (!instagramSync && !busy && waits.some(wait => wait.readyAt && Date.now() >= wait.readyAt)) {
    instagramSync = true;
    sendInstagram({ type: 'GET_STATE' }).catch(() => {}).finally(() => { instagramSync = false; });
  }
}, 250);

// Initial hydration.
renderLogin();
renderLinkedIn();
renderReddit();
void autoSelectActiveSite();

sendInstagram({ type: 'GET_STATE' }).catch(error => {
  notice.textContent = error.message;
  notice.classList.add('error');
});

chrome.runtime.sendMessage({ type: 'GET_YOUTUBE' }).then(result => {
  youtube = result?.youtube || null;
  renderYouTube();
}).catch(() => renderYouTube());

syncYouTubeAccess().catch(() => {});
chrome.runtime.sendMessage({ type: 'GET_USAGE' }).then(result => {
  if (result?.usage) usage = result.usage;
  renderUsage();
}).catch(() => {});
getLogin().catch(error => {
  notice.textContent = error.message;
  notice.classList.add('error');
});
syncLinkedIn().catch(error => {
  notice.textContent = error.message;
  notice.classList.add('error');
});
void syncGateSummary();

document.getElementById('build-version').textContent = 'v' + chrome.runtime.getManifest().version;
