const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../extension/gate-policy.js');

const noon = new Date(2026, 10, 25, 12, 0, 0).getTime();

test('in-page gate waits double: 10s -> 20s -> 40s -> 80s and cap at 24h', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(G.waitFor), [10000, 20000, 40000, 80000, 160000]);
  assert.equal(G.waitFor(20), G.DAY);
});

test('site and surface wait buckets escalate independently and reset at local midnight', () => {
  let s = G.initialState(noon);
  let res = G.advance(s, 'reddit', 'feed', noon);
  assert.equal(res.waitMs, 10000);
  assert.equal(res.nextWaitMs, 20000);
  s = res.state;

  res = G.advance(s, 'reddit', 'feed', noon + 15000);
  assert.equal(res.waitMs, 20000);
  assert.equal(res.nextWaitMs, 40000);
  s = res.state;

  res = G.advance(s, 'reddit', 'feed', noon + 40000);
  assert.equal(res.waitMs, 40000);
  assert.equal(res.nextWaitMs, 80000);
  s = res.state;

  // Reddit comments and LinkedIn feed remain independent at 10s.
  assert.equal(G.getBucket(s, 'reddit', 'comments', noon + 45000).nextWaitMs, 10000);
  assert.equal(G.getBucket(s, 'linkedin', 'feed', noon + 45000).nextWaitMs, 10000);

  // Next local day resets all buckets to 10s.
  const nextDay = new Date(2026, 10, 26, 0, 1, 0).getTime();
  assert.equal(G.getBucket(s, 'reddit', 'feed', nextDay).nextWaitMs, 10000);
});

test('duration formatting handles seconds, minutes, and hours cleanly', () => {
  assert.equal(G.formatDuration(10000), '10s');
  assert.equal(G.formatDuration(60000), '1m');
  assert.equal(G.formatDuration(80000), '1m 20s');
  assert.equal(G.formatDuration(3600000), '1h');
  assert.equal(G.formatDuration(5400000), '1h 30m');
  assert.equal(G.formatDuration(G.DAY), '24h');
});

test('detectSiteFromUrl matches all four supported websites and mobile/old subdomains', () => {
  assert.equal(G.detectSiteFromUrl('https://www.instagram.com/'), 'instagram');
  assert.equal(G.detectSiteFromUrl('https://m.instagram.com/reels/'), 'instagram');
  assert.equal(G.detectSiteFromUrl('https://www.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(G.detectSiteFromUrl('https://m.youtube.com/'), 'youtube');
  assert.equal(G.detectSiteFromUrl('https://www.linkedin.com/feed/foryou/'), 'linkedin');
  assert.equal(G.detectSiteFromUrl('https://www.reddit.com/r/javascript/'), 'reddit');
  assert.equal(G.detectSiteFromUrl('https://old.reddit.com/r/programming/comments/123/'), 'reddit');
  assert.equal(G.detectSiteFromUrl('https://example.com/'), null);
  assert.equal(G.detectSiteFromUrl('not-a-url'), null);
});
