(() => {
  'use strict';

  if (window.__luckyControlsLoaded) return;
  window.__luckyControlsLoaded = true;

  const SPEED_STEPS = [0.5, 1, 1.5, 2, 4, 8, 12, 16];

  const prefs = {
    speed: 1,
    shortcutsEnabled: true
  };

  function collectMedia(root, out) {
    if (!root) return;
    try {
      const nodes = root.querySelectorAll('video, audio');
      for (const el of nodes) {
        if (!out.includes(el)) out.push(el);
      }
      const all = root.querySelectorAll('*');
      for (const el of all) {
        if (el.shadowRoot) {
          collectMedia(el.shadowRoot, out);
        }
      }
    } catch (_) {}
  }

  function findAllMedia() {
    const list = [];
    collectMedia(document, list);
    return list;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function applyPrefsToElement(media) {
    if (!media) return;
    try {
      if (Number.isFinite(prefs.speed) && prefs.speed >= 0.25 && prefs.speed <= 16) {
        if (Math.abs(media.playbackRate - prefs.speed) > 0.01) {
          media.playbackRate = prefs.speed;
        }
      }
    } catch (_) {}
  }

  function applyPrefsToAll() {
    for (const m of findAllMedia()) {
      applyPrefsToElement(m);
    }
  }

  function getMediaStatus() {
    const media = findAllMedia().map((el, index) => ({
      index,
      tag: el.tagName.toLowerCase(),
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      paused: Boolean(el.paused),
      ended: Boolean(el.ended),
      playbackRate: Number.isFinite(el.playbackRate) ? el.playbackRate : 1
    }));
    return { ok: true, url: location.href, media };
  }

  function controlMedia(index, action, value) {
    const list = findAllMedia();
    const targets = typeof index === 'number' && list[index] ? [list[index]] : list;
    if (targets.length === 0) return { ok: false, error: 'No media element found' };

    for (const el of targets) {
      try {
        switch (action) {
          case 'togglePlay':
            if (el.paused || el.ended) {
              el.play?.().catch(() => {});
            } else {
              el.pause?.();
            }
            break;
          case 'seekBy': {
            const delta = Number(value) || 0;
            const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
            el.currentTime = clamp((el.currentTime || 0) + delta, 0, maxDur);
            break;
          }
          case 'setSpeed': {
            const r = clamp(Number(value), 0.25, 16);
            if (Number.isFinite(r)) {
              el.playbackRate = r;
              prefs.speed = r;
              savePrefs();
            }
            break;
          }
          default:
            break;
        }
      } catch (_) {}
    }

    return { ok: true };
  }

  function savePrefs() {
    try {
      chrome.storage?.local?.set({ luckyPrefs: { ...prefs } });
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      chrome.storage?.local?.get(['luckyPrefs'], (res) => {
        if (res && res.luckyPrefs && typeof res.luckyPrefs === 'object') {
          Object.assign(prefs, res.luckyPrefs);
          applyPrefsToAll();
        }
      });
    } catch (_) {}
  }

  function isEditableTarget(target) {
    if (!target || target.nodeType !== 1) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  function stepSpeed(direction) {
    const cur = prefs.speed || 1;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < SPEED_STEPS.length; i++) {
      const diff = Math.abs(SPEED_STEPS[i] - cur);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    const nextIdx = clamp(bestIdx + direction, 0, SPEED_STEPS.length - 1);
    controlMedia(undefined, 'setSpeed', SPEED_STEPS[nextIdx]);
  }

  document.addEventListener('keydown', (e) => {
    if (!prefs.shortcutsEnabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableTarget(e.target)) return;
    const mediaList = findAllMedia();
    if (mediaList.length === 0) return;

    const key = e.key.toLowerCase();
    if (key === '[') {
      e.preventDefault();
      stepSpeed(-1);
    } else if (key === ']') {
      e.preventDefault();
      stepSpeed(1);
    } else if (key === 'r') {
      e.preventDefault();
      controlMedia(undefined, 'setSpeed', 1);
    } else if (key === 'j') {
      e.preventDefault();
      controlMedia(0, 'seekBy', -10);
    } else if (key === 'l') {
      e.preventDefault();
      controlMedia(0, 'seekBy', 10);
    } else if (key === 'k') {
      e.preventDefault();
      controlMedia(0, 'togglePlay');
    }
  });

  document.addEventListener('loadedmetadata', (e) => {
    if (e.target instanceof HTMLMediaElement) {
      applyPrefsToElement(e.target);
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'GET_MEDIA_STATUS') {
      sendResponse(getMediaStatus());
    } else if (msg.type === 'SYNC_PREFS') {
      if (msg.prefs && typeof msg.prefs === 'object') {
        Object.assign(prefs, msg.prefs);
        applyPrefsToAll();
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'CONTROL_MEDIA') {
      sendResponse(controlMedia(msg.index, msg.action, msg.value));
    }
  });

  loadPrefs();
})();
