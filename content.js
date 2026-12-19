(() => {
  'use strict';

  if (window.__luckyControlsLoaded) return;
  window.__luckyControlsLoaded = true;

  const SPEED_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

  const prefs = {
    speed: 1,
    rememberVolume: true,
    volume: 1,
    muted: false,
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
      if (Number.isFinite(prefs.speed) && prefs.speed >= 0.25 && prefs.speed <= 4) {
        if (Math.abs(media.playbackRate - prefs.speed) > 0.01) {
          media.playbackRate = prefs.speed;
        }
      }
      if (prefs.rememberVolume) {
        const targetVol = clamp(Number(prefs.volume), 0, 1);
        if (Number.isFinite(targetVol) && Math.abs(media.volume - targetVol) > 0.01) {
          media.volume = targetVol;
        }
        if (Boolean(media.muted) !== Boolean(prefs.muted)) {
          media.muted = Boolean(prefs.muted);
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
      muted: Boolean(el.muted),
      volume: Number.isFinite(el.volume) ? el.volume : 1,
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
          case 'toggleMute':
            el.muted = !el.muted;
            if (prefs.rememberVolume) {
              prefs.muted = el.muted;
              savePrefs();
            }
            break;
          case 'setVolume': {
            const v = clamp(Number(value), 0, 1);
            if (Number.isFinite(v)) {
              el.volume = v;
              if (v > 0 && el.muted) el.muted = false;
              if (prefs.rememberVolume) {
                prefs.volume = v;
                prefs.muted = el.muted;
                savePrefs();
              }
            }
            break;
          }
          case 'setSpeed': {
            const r = clamp(Number(value), 0.25, 4);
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
    } else if (key === 'm') {
      e.preventDefault();
      controlMedia(0, 'toggleMute');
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

  // Apply stored speed & volume preferences when new media elements start playing
  document.addEventListener('loadedmetadata', (e) => {
    if (e.target instanceof HTMLMediaElement) {
      applyPrefsToElement(e.target);
    }
  }, true);

  document.addEventListener('volumechange', (e) => {
    if (!prefs.rememberVolume) return;
    if (e.target instanceof HTMLMediaElement && e.isTrusted) {
      prefs.volume = clamp(e.target.volume, 0, 1);
      prefs.muted = Boolean(e.target.muted);
      savePrefs();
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
