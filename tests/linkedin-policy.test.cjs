const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../extension/linkedin-policy.js');

test('LinkedIn defaults to visible finite surfaces (not blank)', () => {
  const s = p.initialState();
  assert.equal(s.version, 2);
  assert.equal(s.home.hidden, false);
  assert.equal(s.network.hidden, false);
});

test('LinkedIn supports explicit Hide and Show toggles independently', () => {
  let s = p.reduce(null, { type: 'HIDE', feature: 'home' }).state;
  assert.equal(s.home.hidden, true);
  assert.equal(s.network.hidden, false);
  s = p.reduce(s, { type: 'SHOW', feature: 'home' }).state;
  assert.equal(s.home.hidden, false);
  s = p.reduce(s, { type: 'HIDE', feature: 'network' }).state;
  assert.equal(s.network.hidden, true);
});

test('legacy v1 hidden state migrates cleanly to v2 finite-by-default mode', () => {
  const legacy = { version: 1, home: { until: 0, generation: 1, seen: [] }, network: { until: 0, generation: 0, seen: [] } };
  const s = p.normalize(legacy);
  assert.equal(s.version, 2);
  assert.equal(s.home.hidden, false);
  assert.equal(s.network.hidden, false);
});
