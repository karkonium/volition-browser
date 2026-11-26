/* LinkedIn display policy: finite by default (Home 10 posts, Network 3 cards), with optional Hide toggle. */
(function (root) {
  'use strict';
  const FEATURES = ['home', 'network'];
  const LIMITS = { home: 10, network: 3, comments: 10 };

  function initialState() {
    return {
      version: 2,
      home: { hidden: false },
      network: { hidden: false },
    };
  }

  function normalize(raw) {
    const state = initialState();
    if (!raw) return state;
    if (raw.version === 2) {
      for (const feature of FEATURES) {
        state[feature].hidden = raw[feature]?.hidden === true;
      }
      return state;
    }
    // Migrate v1 default-hidden timed grants into v2 finite-by-default mode.
    return state;
  }

  function reduce(raw, message = {}) {
    const state = normalize(raw);
    const { type, feature } = message;
    if (!FEATURES.includes(feature)) return { state };
    if (type === 'HIDE') {
      state[feature].hidden = true;
    } else if (type === 'SHOW' || type === 'UNLOCK') {
      state[feature].hidden = false;
    }
    return { state };
  }

  const api = { FEATURES, LIMITS, initialState, normalize, reduce };
  root.FiniteLinkedInPolicy = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
