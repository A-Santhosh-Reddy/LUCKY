(() => {
  'use strict';

  if (window.__luckyBridgeLoaded) return;
  window.__luckyBridgeLoaded = true;

  const DEFAULT_CONFIG = {
    unlocked: false,
    autoWatch2s: true,
    speed: 1,
    showHud: true,
    shields: {
      focusLock: true,
      seekUnlock: true,
      timeWarp: false
    }
  };

  function pushConfig(cfg) {
    window.postMessage({
      __luckyChannel: 'bridge->main',
      type: 'SYNC_CONFIG',
      config: cfg || DEFAULT_CONFIG
    }, '*');
  }

  function syncFromStorage() {
    chrome.storage.local.get(['luckyConfig'], (res) => {
      pushConfig(res.luckyConfig || DEFAULT_CONFIG);
    });
  }

  syncFromStorage();
  document.addEventListener('DOMContentLoaded', syncFromStorage, { once: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.luckyConfig) {
      pushConfig(changes.luckyConfig.newValue || DEFAULT_CONFIG);
    }
  });
})();
