importScripts('usage-core.js', 'gate-policy.js');

let queue = Promise.resolve();
const recentlyActiveTabs = new Map();

function siteForUrl(url) {
  return FiniteGatePolicy.detectSiteFromUrl(url || '');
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

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const privileged = ['GET_GATE_SUMMARY', 'GET_ACTIVE_SITE', 'GET_USAGE'];
  const popupSender = sender.url === chrome.runtime.getURL('popup.html');
  if (privileged.includes(message?.type) && !popupSender) {
    respond({ error: 'Open the Finite Scroll popup to access this view.' });
    return false;
  }

  queue = queue.catch(() => {}).then(async () => {
    const senderSite = siteForUrl(sender.url);

    if (message?.type === 'GET_USAGE') {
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
      if (recentlyActiveTabs.size > 50) {
        for (const [id, ts] of recentlyActiveTabs) {
          if (now - ts > 60000) recentlyActiveTabs.delete(id);
        }
      }
      const { finiteUsage, usageEnabled } = await chrome.storage.local.get(['finiteUsage', 'usageEnabled']);
      if (usageEnabled !== true) {
        respond({ ok: true, accepted: false });
        return;
      }
      await chrome.storage.local.set({ finiteUsage: FiniteUsage.record(finiteUsage, message) });
      respond({ ok: true });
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

    if (message?.type === 'GET_GATE_SUMMARY') {
      const { finiteGate: raw } = await chrome.storage.local.get('finiteGate');
      const state = FiniteGatePolicy.settle(raw);
      if (JSON.stringify(raw) !== JSON.stringify(state)) {
        await chrome.storage.local.set({ finiteGate: state });
      }
      respond({ gate: state });
      return;
    }

    respond({ ok: false, error: 'Unsupported action.' });
  }).catch(error => respond({ error: error.message }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  queue = queue.catch(() => {}).then(async () => {
    await chrome.storage.local.remove(['still', 'instagramLoginGuard', 'finiteGateResetToken']);
    await chrome.storage.session.remove(['hadInstagramTab']);
    await chrome.action.setBadgeText({ text: '' });
  });
});
