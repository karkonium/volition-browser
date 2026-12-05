'use strict';

const SITES = ['instagram', 'facebook', 'youtube', 'linkedin', 'reddit'];
let usage = FiniteUsage.initial(Date.now());
let gateSummary = FiniteGatePolicy.initialState();
const usageToggle = document.getElementById('usage-enabled');

function selectTab(site) {
  if (!SITES.includes(site)) return;
  for (const name of SITES) {
    document.getElementById(`${name}-panel`).hidden = name !== site;
    document.getElementById(`${name}-tab`).setAttribute('aria-selected', String(name === site));
  }
}

document.querySelectorAll('[data-site]').forEach(button =>
  button.addEventListener('click', () => selectTab(button.dataset.site))
);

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
    if (activeUrl && /^https?:\/\//i.test(activeUrl)) return;
    const res = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_SITE' });
    if (res?.site && SITES.includes(res.site)) selectTab(res.site);
  } catch {}
}

function renderUsage() {
  const days = usage && typeof usage.days === 'object' ? usage.days : {};
  const today = days[FiniteUsage.dayKey(Date.now())] || FiniteUsage.bucket();
  document.getElementById('instagram-time').textContent = FiniteGatePolicy.formatSpentTime(today.instagramMs || 0);
  document.getElementById('facebook-time').textContent = FiniteGatePolicy.formatSpentTime(today.facebookMs || 0);
  document.getElementById('youtube-time').textContent = FiniteGatePolicy.formatSpentTime(today.youtubeMs || 0);
  document.getElementById('linkedin-time').textContent = FiniteGatePolicy.formatSpentTime(today.linkedinMs || 0);
  document.getElementById('reddit-time').textContent = FiniteGatePolicy.formatSpentTime(today.redditMs || 0);
  for (const [id, kind] of [
    ['instagram-reels', 'reels'],
    ['instagram-posts', 'posts'],
    ['facebook-posts', 'facebookPosts'],
    ['youtube-videos', 'videos'],
    ['linkedin-posts', 'linkedinPosts'],
    ['reddit-posts', 'redditPosts'],
  ]) {
    document.getElementById(id).textContent = (today[kind]?.length || 0).toLocaleString();
  }
}

function nextWaitLabel(site, surface) {
  const ms = FiniteGatePolicy.getBucket(gateSummary, site, surface).nextWaitMs;
  return FiniteGatePolicy.formatDuration(ms);
}

function renderGateStatus() {
  document.getElementById('ig-feed-wait').textContent = `View more · Next ${nextWaitLabel('instagram', 'feed')}`;
  document.getElementById('ig-grid-wait').textContent = `View more · Next ${nextWaitLabel('instagram', 'grid')}`;
  document.getElementById('ig-reels-wait').textContent = `12 reels · Next ${nextWaitLabel('instagram', 'reels')}`;
  document.getElementById('fb-feed-wait').textContent = `View more · Next ${nextWaitLabel('facebook', 'feed')}`;
  document.getElementById('fb-grid-wait').textContent = `View more · Next ${nextWaitLabel('facebook', 'grid')}`;
  document.getElementById('fb-comments-wait').textContent = `View more · Next ${nextWaitLabel('facebook', 'comments')}`;
  document.getElementById('yt-feed-wait').textContent = `View more · Next ${nextWaitLabel('youtube', 'feed')}`;
  document.getElementById('yt-rec-wait').textContent = `View more · Next ${nextWaitLabel('youtube', 'recommendations')}`;
  document.getElementById('yt-comments-wait').textContent = `View more · Next ${nextWaitLabel('youtube', 'comments')}`;
  document.getElementById('li-feed-wait').textContent = `View more · Next ${nextWaitLabel('linkedin', 'feed')}`;
  document.getElementById('li-comments-wait').textContent = `View more · Next ${nextWaitLabel('linkedin', 'comments')}`;
  document.getElementById('li-network-wait').textContent = `View more · Next ${nextWaitLabel('linkedin', 'network')}`;
  document.getElementById('rd-feed-wait').textContent = `View more · Next ${nextWaitLabel('reddit', 'feed')}`;
  document.getElementById('rd-comments-wait').textContent = `View more · Next ${nextWaitLabel('reddit', 'comments')}`;
}

document.getElementById('about-toggle').addEventListener('click', event => {
  const about = document.getElementById('about');
  about.hidden = !about.hidden;
  event.target.setAttribute('aria-expanded', String(!about.hidden));
});

chrome.storage.local.get('usageEnabled').then(state => {
  usageToggle.checked = state.usageEnabled === true;
  usageToggle.disabled = false;
}).catch(() => {});

usageToggle.addEventListener('change', () => {
  const enabled = usageToggle.checked;
  chrome.storage.local.set({ usageEnabled: enabled }).catch(() => { usageToggle.checked = !enabled; });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.usageEnabled) usageToggle.checked = changes.usageEnabled.newValue === true;
  if (changes.finiteUsage) {
    usage = changes.finiteUsage.newValue || FiniteUsage.initial(Date.now());
    renderUsage();
  }
  if (changes.finiteGate) {
    gateSummary = FiniteGatePolicy.settle(changes.finiteGate.newValue);
    renderGateStatus();
  }
});

void autoSelectActiveSite();
renderUsage();
renderGateStatus();

chrome.runtime.sendMessage({ type: 'GET_USAGE' }).then(res => {
  if (res?.usage) usage = res.usage;
  renderUsage();
}).catch(() => {});

chrome.runtime.sendMessage({ type: 'GET_GATE_SUMMARY' }).then(res => {
  if (res?.gate) gateSummary = FiniteGatePolicy.settle(res.gate);
  renderGateStatus();
}).catch(() => {});

setInterval(renderUsage, 1000);
document.getElementById('build-version').textContent = 'v' + chrome.runtime.getManifest().version;
