const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const G = require('../extension/gate-policy.js');

const noon = new Date(2026, 10, 25, 12, 0, 0).getTime();

test('updating without a reset marker preserves usage and wait counts', async () => {
  const finiteGate = G.advance(undefined, 'instagram', 'feed', noon).state;
  const finiteUsage = { version: 1, days: { [G.dayKey(noon)]: { instagramMs: 2000 } } };
  const local = { finiteGate, finiteUsage };
  let upgrade;
  const worker = vm.createContext({
    importScripts() {},
    chrome: {
      runtime: { onMessage: { addListener() {} }, onInstalled: { addListener(listener) { upgrade = listener; } } },
      storage: {
        local: {
          async get(key) { return { [key]: local[key] }; },
          async set(values) { Object.assign(local, values); },
          async remove(keys) { for (const key of keys) delete local[key]; },
        },
        session: { async remove() {} },
      },
      action: { async setBadgeText() {} },
    },
  });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../extension/background.js'), 'utf8'), worker);
  upgrade({ reason: 'update', previousVersion: '4.2.2' });
  await vm.runInContext('queue', worker);
  assert.deepEqual(local, { finiteGate, finiteUsage });
});

test('progressive wait sequence is 0s x 3, then 5s x 3, then 10s x 3, then 15s...', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => G.waitFor(n)),
    [0, 0, 0, 5000, 5000, 5000, 10000, 10000, 10000, 15000, 15000, 15000, 20000]
  );
  assert.equal(G.waitFor(500), Math.min(G.DAY, Math.floor(500 / 3) * 5000));
});

test('buckets escalate independently across all surfaces and reset at local midnight', () => {
  let s = G.initialState(noon);
  for (let i = 0; i < 3; i++) {
    const r = G.advance(s, 'reddit', 'feed', noon + i * 1000);
    assert.equal(r.waitMs, 0);
    s = r.state;
  }
  assert.equal(G.getBucket(s, 'reddit', 'feed', noon + 5000).nextWaitMs, 5000);
  assert.equal(G.getBucket(s, 'reddit', 'comments', noon + 5000).nextWaitMs, 0);
  assert.equal(G.getBucket(s, 'facebook', 'feed', noon + 5000).nextWaitMs, 0);
  assert.equal(G.getBucket(s, 'instagram', 'grid', noon + 5000).nextWaitMs, 0);

  for (let i = 0; i < 3; i++) {
    const r = G.advance(s, 'reddit', 'feed', noon + 10000 + i * 1000);
    assert.equal(r.waitMs, 5000);
    s = r.state;
  }
  assert.equal(G.getBucket(s, 'reddit', 'feed', noon + 20000).nextWaitMs, 10000);

  const nextDay = new Date(2026, 10, 26, 0, 1, 0).getTime();
  assert.equal(G.getBucket(s, 'reddit', 'feed', nextDay).nextWaitMs, 0);
});

test('duration and spent-time formatters handle 0s, seconds, minutes, and hours', () => {
  assert.equal(G.formatDuration(0), '0s');
  assert.equal(G.formatDuration(5000), '5s');
  assert.equal(G.formatDuration(60000), '1m');
  assert.equal(G.formatDuration(75000), '1m 15s');
  assert.equal(G.formatDuration(3600000), '1h');
  assert.deepEqual(G.formatSpentParts(0), { num: '0', unit: 'mins' });
  assert.deepEqual(G.formatSpentParts(15000), { num: '<1', unit: 'mins' });
  assert.deepEqual(G.formatSpentParts(60000), { num: '1', unit: 'min' });
  assert.deepEqual(G.formatSpentParts(45 * 60000), { num: '45', unit: 'mins' });
});

test('detectSiteFromUrl matches all five supported websites and mobile/old subdomains', () => {
  assert.equal(G.detectSiteFromUrl('https://www.instagram.com/'), 'instagram');
  assert.equal(G.detectSiteFromUrl('https://m.instagram.com/reels/'), 'instagram');
  assert.equal(G.detectSiteFromUrl('https://www.facebook.com/'), 'facebook');
  assert.equal(G.detectSiteFromUrl('https://m.facebook.com/saved/'), 'facebook');
  assert.equal(G.detectSiteFromUrl('https://www.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(G.detectSiteFromUrl('https://www.linkedin.com/feed/foryou/'), 'linkedin');
  assert.equal(G.detectSiteFromUrl('https://www.reddit.com/r/javascript/'), 'reddit');
  assert.equal(G.detectSiteFromUrl('https://old.reddit.com/r/programming/comments/123/'), 'reddit');
  assert.equal(G.detectSiteFromUrl('https://example.com/'), null);
});
