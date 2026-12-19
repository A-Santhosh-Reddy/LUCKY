(() => {
  'use strict';

  if (window.__luckyControlsLoaded) return;
  window.__luckyControlsLoaded = true;

  const SPEED_STEPS = [0.5, 1, 1.5, 2, 4, 8, 12, 16];

  const prefs = {
    unlocked: false,
    speed: 1,
    shortcutsEnabled: true,
    showOverlay: true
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
    if (!media || !prefs.unlocked) return;
    try {
      if (Number.isFinite(prefs.speed) && prefs.speed >= 0.25 && prefs.speed <= 16) {
        if (Math.abs(media.playbackRate - prefs.speed) > 0.01) {
          media.playbackRate = prefs.speed;
        }
      }
    } catch (_) {}
  }

  function applyPrefsToAll() {
    if (!prefs.unlocked) return;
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
      pip: document.pictureInPictureElement === el,
      pipSupported: el.tagName === 'VIDEO' && Boolean(document.pictureInPictureEnabled) && !el.disablePictureInPicture,
      playbackRate: Number.isFinite(el.playbackRate) ? el.playbackRate : 1
    }));
    return { ok: true, url: location.href, media };
  }

  globalThis.__luckyGetStatus = getMediaStatus;

  function persistLocalFields(patch) {
    try {
      chrome.storage?.local?.get(['luckyPrefs'], (res) => {
        const cur = res?.luckyPrefs && typeof res.luckyPrefs === 'object' ? res.luckyPrefs : {};
        chrome.storage.local.set({ luckyPrefs: { ...cur, ...patch } });
      });
    } catch (_) {}
  }

  async function togglePictureInPicture(el) {
    if (!el || el.tagName !== 'VIDEO') return;
    try {
      if (document.pictureInPictureElement === el) {
        await document.exitPictureInPicture();
      } else if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      }
    } catch (_) {}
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
              persistLocalFields({ speed: r });
            }
            break;
          }
          case 'togglePiP':
            togglePictureInPicture(el);
            break;
          default:
            break;
        }
      } catch (_) {}
    }

    syncOverlay();
    return { ok: true };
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

  // ---------------------------------------------------------------------------
  // Optional Floating Clay Mini Bar (top frame only, unlocked + showOverlay)
  // ---------------------------------------------------------------------------
  let overlayHost = null;
  let overlayShadow = null;
  let overlayDragging = false;
  let dragOffset = { x: 0, y: 0 };

  function ensureOverlay() {
    if (window !== window.top || !document.documentElement) return null;
    if (overlayHost) {
      if (!overlayHost.isConnected) {
        document.documentElement.appendChild(overlayHost);
      }
      return overlayShadow;
    }

    overlayHost = document.createElement('div');
    overlayHost.id = 'lucky-clay-mini-host';
    overlayHost.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;';
    overlayShadow = overlayHost.attachShadow({ mode: 'closed' });
    overlayShadow.innerHTML = `
      <style>
        .bar {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 8px;
          border-radius: 16px;
          background: #fafcff;
          border: 2px solid rgba(255, 255, 255, 0.92);
          box-shadow:
            0 12px 24px -6px rgba(35, 50, 74, 0.22),
            0 4px 8px -2px rgba(35, 50, 74, 0.08),
            inset 0 3px 5px rgba(255, 255, 255, 0.98),
            inset 0 -4px 7px rgba(160, 176, 202, 0.24);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          color: #1c2738;
          user-select: none;
        }
        .handle {
          display: grid;
          place-items: center;
          width: 22px;
          height: 24px;
          cursor: grab;
          border-radius: 8px;
          background: #dfe6f2;
        }
        .handle:active { cursor: grabbing; }
        .btn {
          display: inline-grid;
          place-items: center;
          line-height: 1;
          height: 26px;
          min-width: 26px;
          padding: 0 7px;
          border-radius: 9px;
          border: 1.5px solid rgba(255, 255, 255, 0.92);
          background: #dfe6f2;
          color: #23324a;
          font-family: ui-monospace, "Cascadia Mono", monospace;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          box-shadow: 0 3px 6px -2px rgba(35, 50, 74, 0.14), inset 0 1px 2px rgba(255, 255, 255, 0.9);
          transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.12s ease;
        }
        .btn:hover { background: #d2dceb; }
        .btn:active { transform: scale(0.93); }
        .btn.primary {
          background: #2ec27e;
          border-color: #7ce6b4;
          color: #0c291b;
        }
        .btn.primary:hover { background: #36d089; }
        .spd {
          min-width: 34px;
          text-align: center;
          font-family: ui-monospace, "Cascadia Mono", monospace;
          font-variant-numeric: tabular-nums;
          font-size: 11.5px;
          font-weight: 700;
          color: #23324a;
          cursor: pointer;
        }
        .close {
          background: transparent;
          border: none;
          color: #71839c;
          font-size: 14px;
          line-height: 1;
          padding: 2px 4px;
          cursor: pointer;
        }
        .close:hover { color: #1c2738; }
      </style>
      <div class="bar" id="bar">
        <div class="handle" id="handle" title="Drag Lucky mini bar">
          <svg width="14" height="14" viewBox="0 0 64 64" fill="none">
            <g transform="translate(32,30)">
              <path d="M0 0 C-9 -13, -22 -6, -17 0 C-22 6, -9 13, 0 0Z" transform="rotate(45)" fill="#2ec27e"/>
              <path d="M0 0 C-9 -13, -22 -6, -17 0 C-22 6, -9 13, 0 0Z" transform="rotate(135)" fill="#23324a"/>
              <path d="M0 0 C-9 -13, -22 -6, -17 0 C-22 6, -9 13, 0 0Z" transform="rotate(225)" fill="#2ec27e"/>
              <path d="M0 0 C-9 -13, -22 -6, -17 0 C-22 6, -9 13, 0 0Z" transform="rotate(315)" fill="#23324a"/>
              <circle cx="0" cy="0" r="3" fill="#fafcff"/>
            </g>
          </svg>
        </div>
        <button class="btn" id="sDown" title="Slower ([)">−</button>
        <span class="spd" id="spd" title="Click to reset 1× (R)">1×</span>
        <button class="btn" id="sUp" title="Faster (])">+</button>
        <button class="btn" id="back" title="Back 10s (J)">−10</button>
        <button class="btn primary" id="play" title="Play/Pause (K)">Play</button>
        <button class="btn" id="fwd" title="Forward 10s (L)">+10</button>
        <button class="btn" id="pip" title="Picture-in-Picture (P)">PiP</button>
        <button class="close" id="hide" title="Hide mini bar">×</button>
      </div>
    `;

    const sh = overlayShadow;
    sh.getElementById('sDown').addEventListener('click', () => stepSpeed(-1));
    sh.getElementById('sUp').addEventListener('click', () => stepSpeed(1));
    sh.getElementById('spd').addEventListener('click', () => controlMedia(undefined, 'setSpeed', 1));
    sh.getElementById('back').addEventListener('click', () => controlMedia(0, 'seekBy', -10));
    sh.getElementById('play').addEventListener('click', () => controlMedia(0, 'togglePlay'));
    sh.getElementById('fwd').addEventListener('click', () => controlMedia(0, 'seekBy', 10));
    sh.getElementById('pip').addEventListener('click', () => controlMedia(0, 'togglePiP'));
    sh.getElementById('hide').addEventListener('click', () => {
      prefs.showOverlay = false;
      persistLocalFields({ showOverlay: false });
      syncOverlay();
    });

    const handle = sh.getElementById('handle');
    handle.addEventListener('pointerdown', (e) => {
      overlayDragging = true;
      const rect = overlayHost.getBoundingClientRect();
      dragOffset.x = e.clientX - rect.left;
      dragOffset.y = e.clientY - rect.top;
      handle.setPointerCapture?.(e.pointerId);
    });
    window.addEventListener('pointermove', (e) => {
      if (!overlayDragging || !overlayHost) return;
      overlayHost.style.right = 'auto';
      overlayHost.style.bottom = 'auto';
      overlayHost.style.left = `${Math.max(8, Math.min(window.innerWidth - 260, e.clientX - dragOffset.x))}px`;
      overlayHost.style.top = `${Math.max(8, Math.min(window.innerHeight - 48, e.clientY - dragOffset.y))}px`;
    });
    window.addEventListener('pointerup', () => { overlayDragging = false; });

    document.documentElement.appendChild(overlayHost);
    return overlayShadow;
  }

  function removeOverlay() {
    if (overlayHost && overlayHost.isConnected) {
      overlayHost.remove();
    }
  }

  function syncOverlay() {
    if (window !== window.top) return;
    const list = findAllMedia();
    if (!prefs.unlocked || !prefs.showOverlay || list.length === 0) {
      removeOverlay();
      return;
    }
    const sh = ensureOverlay();
    if (!sh) return;
    const primary = list[0];
    sh.getElementById('spd').textContent = `${prefs.speed || 1}×`;
    sh.getElementById('play').textContent = primary.paused ? 'Play' : 'Pause';
    const pipEl = sh.getElementById('pip');
    const pipOk = primary.tagName === 'VIDEO' && Boolean(document.pictureInPictureEnabled) && !primary.disablePictureInPicture;
    pipEl.style.display = pipOk ? 'inline-grid' : 'none';
    pipEl.classList.toggle('primary', document.pictureInPictureElement === primary);
  }

  // ---------------------------------------------------------------------------
  // Events & Observers
  // ---------------------------------------------------------------------------
  document.addEventListener('keydown', (e) => {
    if (!prefs.unlocked || !prefs.shortcutsEnabled) return;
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
    } else if (key === 'p') {
      e.preventDefault();
      controlMedia(0, 'togglePiP');
    }
  });

  function handleMediaEvent(e) {
    const target = (typeof e.composedPath === 'function' && e.composedPath()[0]) || e.target;
    if (target instanceof HTMLMediaElement) {
      applyPrefsToElement(target);
      syncOverlay();
    }
  }

  for (const evt of ['loadedmetadata', 'play', 'pause']) {
    document.addEventListener(evt, handleMediaEvent, true);
  }

  let mutationTimer = null;
  if (typeof MutationObserver === 'function' && document.documentElement) {
    const observer = new MutationObserver(() => {
      if (mutationTimer) return;
      mutationTimer = setTimeout(() => {
        mutationTimer = null;
        if (prefs.unlocked) {
          applyPrefsToAll();
        }
        syncOverlay();
      }, 250);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  try {
    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === 'local' && changes.luckyPrefs?.newValue) {
        Object.assign(prefs, changes.luckyPrefs.newValue);
        if (prefs.unlocked) applyPrefsToAll();
        syncOverlay();
      }
    });
  } catch (_) {}

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'GET_MEDIA_STATUS') {
      sendResponse(getMediaStatus());
    } else if (msg.type === 'SYNC_PREFS') {
      if (msg.prefs && typeof msg.prefs === 'object') {
        Object.assign(prefs, msg.prefs);
        if (prefs.unlocked) applyPrefsToAll();
        syncOverlay();
      }
      sendResponse({ ok: true });
    } else if (msg.type === 'CONTROL_MEDIA') {
      sendResponse(controlMedia(msg.index, msg.action, msg.value));
    }
  });

  try {
    chrome.storage?.local?.get(['luckyPrefs'], (res) => {
      if (res && res.luckyPrefs && typeof res.luckyPrefs === 'object') {
        Object.assign(prefs, res.luckyPrefs);
        if (prefs.unlocked) applyPrefsToAll();
        syncOverlay();
      }
    });
  } catch (_) {}
})();
