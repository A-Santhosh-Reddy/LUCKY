(() => {
  'use strict';

  if (window.__luckyEngineLoaded) return;
  window.__luckyEngineLoaded = true;

  // ---------------------------------------------------------------------------
  // 1. Capture pristine native APIs before any site script can tamper with them
  // ---------------------------------------------------------------------------
  const Native = {
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
    requestAnimationFrame: window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null,
    dateNow: Date.now.bind(Date),
    perfNow: performance.now.bind(performance),
    hasFocus: Document.prototype.hasFocus,
    attachShadow: Element.prototype.attachShadow,
    defineProperty: Object.defineProperty,
    getOwnPropertyDescriptor: Object.getOwnPropertyDescriptor,
    mediaPlay: HTMLMediaElement.prototype.play,
    mediaPause: HTMLMediaElement.prototype.pause,
    mediaDesc: {
      playbackRate: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate'),
      defaultPlaybackRate: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'defaultPlaybackRate'),
      currentTime: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'),
      duration: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration'),
      paused: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'paused'),
      ended: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'ended'),
      played: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'played')
    },
    hiddenDesc: Object.getOwnPropertyDescriptor(Document.prototype, 'hidden'),
    visibilityDesc: Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')
  };

  // Track closed Shadow DOM roots so we can discover videos hidden inside them
  const trackedShadowRoots = new Set();
  try {
    Element.prototype.attachShadow = function (init) {
      const root = Native.attachShadow.call(this, init);
      trackedShadowRoots.add(root);
      return root;
    };
  } catch (_) {}

  // ---------------------------------------------------------------------------
  // 2. Runtime State
  // ---------------------------------------------------------------------------
  const state = {
    unlocked: false,
    autoWatch2s: true,
    speed: 1,
    rushDurationMs: 2000,
    showHud: true,
    shields: {
      focusLock: true,
      seekUnlock: true,
      timeWarp: false
    }
  };

  const activeRushes = new Map();        // media -> rushSession
  const completedMetaMap = new WeakMap(); // media -> { src, duration }
  const rushedCompletedSet = new WeakSet(); // media -> true after Lucky rush completes
  const trackedMedia = new Set();        // detached or active HTMLMediaElement instances
  const intendedRates = new WeakMap();     // media -> desired playbackRate
  const rushLockedTimes = new WeakMap();   // media -> last target time during rush
  const originalMutedMap = new WeakMap();  // media -> boolean

  function getMediaSignature(media) {
    return {
      src: media.currentSrc || media.src || '',
      duration: Number(realGetDuration(media))
    };
  }

  function isAlreadyAutoCompleted(media) {
    const prev = completedMetaMap.get(media);
    if (!prev) return false;
    const cur = getMediaSignature(media);
    if (prev.src && cur.src && prev.src !== cur.src) return false;
    if (!prev.src && cur.src) return false;
    if (Number.isFinite(prev.duration) && Number.isFinite(cur.duration) && Math.abs(prev.duration - cur.duration) > 0.5) {
      return false;
    }
    return true;
  }

  // Smooth monotonic virtual clock
  let lastRealNow = Native.dateNow();
  let lastRealPerf = Native.perfNow();
  let virtualOffsetMs = 0;

  function isTimeWarpActive() {
    return state.unlocked && (state.shields.timeWarp || activeRushes.size > 0);
  }

  function getWarpMultiplier() {
    if (!state.unlocked) return 1;
    if (activeRushes.size > 0) return 16;
    if (state.shields.timeWarp) return Math.max(4, state.speed || 8);
    return 1;
  }

  function advanceVirtualClock() {
    const now = Native.dateNow();
    const perf = Native.perfNow();
    const dt = Math.max(0, now - lastRealNow);
    lastRealNow = now;
    lastRealPerf = perf;
    if (isTimeWarpActive()) {
      const mult = getWarpMultiplier();
      if (mult > 1) {
        virtualOffsetMs += dt * (mult - 1);
      }
    }
    return { now: now + virtualOffsetMs, perf: perf + virtualOffsetMs };
  }

  // ---------------------------------------------------------------------------
  // 3. Smart Selective Time-Warp & Virtual Clock
  // ---------------------------------------------------------------------------
  try {
    Date.now = function () {
      return Math.floor(advanceVirtualClock().now);
    };
    performance.now = function () {
      return advanceVirtualClock().perf;
    };
  } catch (_) {}

  try {
    window.setTimeout = function (fn, delay, ...args) {
      let ms = Number(delay) || 0;
      if (isTimeWarpActive() && ms >= 150) {
        ms = Math.max(16, Math.round(ms / getWarpMultiplier()));
      }
      return Native.setTimeout(fn, ms, ...args);
    };
    window.setInterval = function (fn, delay, ...args) {
      let ms = Number(delay) || 0;
      if (isTimeWarpActive() && ms >= 200) {
        ms = Math.max(25, Math.round(ms / getWarpMultiplier()));
      }
      return Native.setInterval(fn, ms, ...args);
    };
    if (Native.requestAnimationFrame) {
      window.requestAnimationFrame = function (cb) {
        return Native.requestAnimationFrame(() => {
          const ts = isTimeWarpActive() ? advanceVirtualClock().perf : Native.perfNow();
          cb(ts);
        });
      };
    }
  } catch (_) {}

  // ---------------------------------------------------------------------------
  // 4. Visibility & Focus Shield
  // ---------------------------------------------------------------------------
  function isFocusShieldActive() {
    return state.unlocked && (state.shields.focusLock || activeRushes.size > 0);
  }

  try {
    if (Native.hiddenDesc && Native.hiddenDesc.configurable) {
      Native.defineProperty(Document.prototype, 'hidden', {
        configurable: true,
        get() {
          if (isFocusShieldActive()) return false;
          return Native.hiddenDesc.get ? Native.hiddenDesc.get.call(this) : false;
        }
      });
    }
    if (Native.visibilityDesc && Native.visibilityDesc.configurable) {
      Native.defineProperty(Document.prototype, 'visibilityState', {
        configurable: true,
        get() {
          if (isFocusShieldActive()) return 'visible';
          return Native.visibilityDesc.get ? Native.visibilityDesc.get.call(this) : 'visible';
        }
      });
    }
    Document.prototype.hasFocus = function () {
      if (isFocusShieldActive()) return true;
      return Native.hasFocus.call(this);
    };
  } catch (_) {}

  const blockedFocusEvents = ['visibilitychange', 'webkitvisibilitychange', 'mozvisibilitychange', 'blur', 'pagehide', 'freeze'];
  for (const evtName of blockedFocusEvents) {
    window.addEventListener(evtName, (e) => {
      if (isFocusShieldActive()) {
        e.stopImmediatePropagation();
      }
    }, true);
    document.addEventListener(evtName, (e) => {
      if (isFocusShieldActive()) {
        e.stopImmediatePropagation();
      }
    }, true);
  }

  // ---------------------------------------------------------------------------
  // 5. Media Prototype Guards (Defeat Seek-Lock & Speed-Lock)
  // ---------------------------------------------------------------------------
  function realGetRate(media) {
    return Native.mediaDesc.playbackRate?.get ? Native.mediaDesc.playbackRate.get.call(media) : media.playbackRate;
  }
  function realSetRate(media, val) {
    if (Native.mediaDesc.playbackRate?.set) {
      Native.mediaDesc.playbackRate.set.call(media, val);
    } else {
      media.playbackRate = val;
    }
    if (Native.mediaDesc.defaultPlaybackRate?.set) {
      Native.mediaDesc.defaultPlaybackRate.set.call(media, val);
    }
  }
  function realGetTime(media) {
    return Native.mediaDesc.currentTime?.get ? Native.mediaDesc.currentTime.get.call(media) : media.currentTime;
  }
  function realSetTime(media, val) {
    if (Native.mediaDesc.currentTime?.set) {
      Native.mediaDesc.currentTime.set.call(media, val);
    } else {
      media.currentTime = val;
    }
  }
  function realGetDuration(media) {
    return Native.mediaDesc.duration?.get ? Native.mediaDesc.duration.get.call(media) : media.duration;
  }

  try {
    if (Native.mediaDesc.playbackRate?.configurable) {
      Native.defineProperty(HTMLMediaElement.prototype, 'playbackRate', {
        configurable: true,
        get() {
          return realGetRate(this);
        },
        set(val) {
          if (state.unlocked && (activeRushes.has(this) || (state.shields.seekUnlock && intendedRates.has(this)))) {
            const target = activeRushes.has(this) ? 16 : intendedRates.get(this);
            // Ignore attempts by site scripts to reset rate back to 1 while Lucky controls it
            if (Math.abs(val - 1) < 0.01 && target > 1.01) {
              realSetRate(this, target);
              return;
            }
          }
          realSetRate(this, val);
        }
      });
    }

    if (Native.mediaDesc.currentTime?.configurable) {
      Native.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
        configurable: true,
        get() {
          return realGetTime(this);
        },
        set(val) {
          if (state.unlocked && activeRushes.has(this) && rushLockedTimes.has(this)) {
            const lockedTarget = rushLockedTimes.get(this);
            // Ignore site anti-seek scripts trying to snap currentTime backwards during Rush
            if (val < lockedTarget - 1.5) {
              return;
            }
          }
          realSetTime(this, val);
        }
      });
    }

    if (Native.mediaDesc.played?.configurable) {
      Native.defineProperty(HTMLMediaElement.prototype, 'played', {
        configurable: true,
        get() {
          if (state.unlocked && (activeRushes.has(this) || rushedCompletedSet.has(this))) {
            const self = this;
            return {
              length: 1,
              start(idx) {
                if (idx !== 0) throw new DOMException('Index out of range', 'IndexSizeError');
                return 0;
              },
              end(idx) {
                if (idx !== 0) throw new DOMException('Index out of range', 'IndexSizeError');
                const dur = realGetDuration(self);
                const cur = realGetTime(self);
                if (rushedCompletedSet.has(self) && Number.isFinite(dur) && dur > 0) return dur;
                return Math.max(0, Number.isFinite(cur) ? cur : 0);
              }
            };
          }
          return Native.mediaDesc.played.get.call(this);
        }
      });
    }

    HTMLMediaElement.prototype.play = function (...args) {
      if (this instanceof HTMLMediaElement) trackedMedia.add(this);
      return Native.mediaPlay.apply(this, args);
    };

    HTMLMediaElement.prototype.pause = function (...args) {
      // Ignore anti-cheat pause calls while Lucky is actively completing this media
      if (state.unlocked && activeRushes.has(this)) {
        return;
      }
      return Native.mediaPause.apply(this, args);
    };
  } catch (_) {}

  // Keep seeking propagation intact for MSE/HLS segment loaders; block backward snapbacks & anti-pause instead
  document.addEventListener('seeking', (e) => {
    const media = e.target;
    if (state.unlocked && activeRushes.has(media) && state.shields.seekUnlock && rushLockedTimes.has(media)) {
      const lockedTarget = rushLockedTimes.get(media);
      if (realGetTime(media) < lockedTarget - 1.5) {
        try { realSetTime(media, lockedTarget); } catch (_) {}
      }
    }
  }, true);

  document.addEventListener('pause', (e) => {
    const media = e.target;
    if (state.unlocked && activeRushes.has(media)) {
      try { Native.mediaPlay.call(media)?.catch?.(() => {}); } catch (_) {}
    }
  }, true);

  document.addEventListener('ratechange', (e) => {
    const media = e.target;
    if (!state.unlocked || !(media instanceof HTMLMediaElement)) return;
    if (activeRushes.has(media)) {
      if (realGetRate(media) < 15.5) realSetRate(media, 16);
    } else if (state.shields.seekUnlock && intendedRates.has(media)) {
      const target = intendedRates.get(media);
      if (Math.abs(realGetRate(media) - target) > 0.05) {
        realSetRate(media, target);
      }
    }
  }, true);

  // ---------------------------------------------------------------------------
  // 6. Deep Media Discovery (Light DOM + Open & Closed Shadow DOM)
  // ---------------------------------------------------------------------------
  function collectMediaFromRoot(root, out) {
    if (!root) return;
    try {
      const medias = root.querySelectorAll('video, audio');
      for (const m of medias) {
        if (!out.includes(m)) out.push(m);
      }
      const all = root.querySelectorAll('*');
      for (const el of all) {
        if (el.shadowRoot) {
          collectMediaFromRoot(el.shadowRoot, out);
        }
      }
    } catch (_) {}
  }

  function findAllMedia() {
    const out = [];
    collectMediaFromRoot(document, out);
    for (const sr of trackedShadowRoots) {
      if (sr.isConnected) {
        collectMediaFromRoot(sr, out);
      }
    }
    for (const m of trackedMedia) {
      if (!m || !(m instanceof HTMLMediaElement)) {
        trackedMedia.delete(m);
        continue;
      }
      if (!m.isConnected && m.ended && !activeRushes.has(m)) {
        trackedMedia.delete(m);
        continue;
      }
      if (!out.includes(m)) out.push(m);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 7. Player-Specific Adapters & LMS Hooks
  // ---------------------------------------------------------------------------
  function driveThirdPartyPlayers(timeSec, rate, isEnd) {
    try {
      // YouTube Player (embed & youtube.com)
      const yt = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
      if (yt && typeof yt.seekTo === 'function') {
        try {
          yt.setPlaybackRate?.(Math.min(2, rate));
          yt.seekTo(timeSec, true);
          if (!isEnd) yt.playVideo?.();
        } catch (_) {}
      }

      // Video.js
      if (window.videojs) {
        const players = typeof window.videojs.getAllPlayers === 'function'
          ? window.videojs.getAllPlayers()
          : Object.values(window.videojs.players || {});
        for (const p of players) {
          if (!p) continue;
          try {
            p.playbackRate?.(rate);
            p.currentTime?.(timeSec);
            p.trigger?.('timeupdate');
            if (isEnd) p.trigger?.('ended');
          } catch (_) {}
        }
      }

      // JW Player
      if (typeof window.jwplayer === 'function') {
        try {
          const jw = window.jwplayer();
          if (jw && typeof jw.seek === 'function') {
            jw.setPlaybackRate?.(Math.min(4, rate));
            jw.seek(timeSec);
          }
        } catch (_) {}
      }

      // Wistia
      if (window.Wistia && typeof window.Wistia.api?.all === 'function') {
        for (const w of window.Wistia.api.all()) {
          try {
            w.playbackRate?.(rate);
            w.time?.(timeSec);
          } catch (_) {}
        }
      }

      // Plyr instances attached to video elements
      for (const m of findAllMedia()) {
        if (m.plyr) {
          try {
            m.plyr.speed = rate;
            m.plyr.currentTime = timeSec;
          } catch (_) {}
        }
      }
    } catch (_) {}
  }

  function triggerLMSAndCompletionSignals() {
    try {
      document.dispatchEvent(new CustomEvent('videoComplete', {
        detail: { progress: 100, source: 'lucky' },
        bubbles: true
      }));
    } catch (_) {}

    // SCORM 1.2 / 2004 safe completion commit if running inside an LMS course
    try {
      const candidates = [window, window.parent, window.top];
      for (const win of candidates) {
        try {
          if (!win) continue;
          if (win.API && typeof win.API.LMSSetValue === 'function') {
            win.API.LMSSetValue('cmi.core.lesson_status', 'completed');
            win.API.LMSCommit?.('');
          }
          if (win.API_1484_11 && typeof win.API_1484_11.SetValue === 'function') {
            win.API_1484_11.SetValue('cmi.completion_status', 'completed');
            win.API_1484_11.Commit?.('');
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // 8. Artistic Floating Clover HUD (Shadow DOM Isolated)
  // ---------------------------------------------------------------------------
  let hudHost = null;
  let hudShadow = null;
  let hudHideTimer = null;

  function ensureHud() {
    if (!state.showHud) return null;
    if (hudHost && hudHost.isConnected) return hudShadow;
    if (!document.documentElement) return null;

    hudHost = document.createElement('div');
    hudHost.id = 'lucky-clover-hud-host';
    hudHost.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;pointer-events:none;';
    hudShadow = Native.attachShadow.call(hudHost, { mode: 'closed' });
    hudShadow.innerHTML = `
      <style>
        .pill {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 18px;
          background: #fcfaf4;
          border: 2px solid rgba(255, 255, 255, 0.92);
          box-shadow:
            0 14px 28px -6px rgba(33, 82, 70, 0.24),
            0 4px 10px -2px rgba(33, 82, 70, 0.1),
            inset 0 3px 5px rgba(255, 255, 255, 0.96),
            inset 0 -4px 7px rgba(178, 168, 148, 0.24);
          color: #1a251f;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: -0.005em;
          opacity: 0;
          transform: translateY(8px);
          transition: opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1), transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
        }
        .pill.visible {
          opacity: 1;
          transform: translateY(0);
        }
        .clover {
          width: 20px;
          height: 20px;
          flex-shrink: 0;
        }
        .meta {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 152px;
        }
        .row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }
        .brand { color: #1a251f; font-size: 12px; font-weight: 700; }
        .pct {
          color: #215246;
          font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Menlo, monospace;
          font-size: 11px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        .pct.done { color: #b45309; }
        .bar {
          width: 100%;
          height: 5px;
          border-radius: 3px;
          background: #dbe7df;
          overflow: hidden;
        }
        .fill {
          height: 100%;
          width: 0%;
          border-radius: 3px;
          background: #f5a638;
          transition: width 0.16s cubic-bezier(0.22, 1, 0.36, 1);
        }
      </style>
      <div class="pill" id="pill">
        <svg class="clover" id="clover" viewBox="0 0 64 64" fill="none">
          <path d="M32 32 C22 14, 10 22, 16 32 C10 42, 22 50, 32 32Z" fill="#2db57d"/>
          <path d="M32 32 C14 22, 22 10, 32 16 C42 10, 50 22, 32 32Z" fill="#215246"/>
          <path d="M32 32 C42 14, 54 22, 48 32 C54 42, 42 50, 32 32Z" fill="#2db57d"/>
          <path d="M32 32 C14 42, 22 54, 32 48 C42 54, 50 42, 32 32Z" fill="#215246"/>
          <circle cx="32" cy="32" r="4" fill="#f5a638"/>
        </svg>
        <div class="meta">
          <div class="row">
            <span class="brand" id="label">Lucky · Completing</span>
            <span class="pct" id="pct">0%</span>
          </div>
          <div class="bar"><div class="fill" id="fill"></div></div>
        </div>
      </div>
    `;
    document.documentElement.appendChild(hudHost);
    return hudShadow;
  }

  function updateHud(label, percent, done = false) {
    if (!state.showHud) return;
    const sh = ensureHud();
    if (!sh) return;
    Native.clearTimeout(hudHideTimer);

    const pill = sh.getElementById('pill');
    const labelEl = sh.getElementById('label');
    const pctEl = sh.getElementById('pct');
    const fillEl = sh.getElementById('fill');

    labelEl.textContent = label;
    pctEl.textContent = `${Math.round(percent)}%`;
    pctEl.classList.toggle('done', Boolean(done));
    fillEl.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    pill.classList.add('visible');

    if (done) {
      hudHideTimer = Native.setTimeout(() => {
        pill.classList.remove('visible');
      }, 1500);
    }
  }

  // ---------------------------------------------------------------------------
  // 9. The 2-Second Clover Rush Engine
  // ---------------------------------------------------------------------------
  function waitForDuration(media, maxWaitMs = 900) {
    return new Promise((resolve) => {
      const d = realGetDuration(media);
      if (Number.isFinite(d) && d > 0) return resolve(d);

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        media.removeEventListener('loadedmetadata', onMeta);
        media.removeEventListener('durationchange', onMeta);
        resolve(realGetDuration(media));
      };
      const onMeta = () => {
        const cur = realGetDuration(media);
        if (Number.isFinite(cur) && cur > 0) finish();
      };
      media.addEventListener('loadedmetadata', onMeta);
      media.addEventListener('durationchange', onMeta);
      try { media.play?.().catch(() => {}); } catch (_) {}
      Native.setTimeout(finish, maxWaitMs);
    });
  }

  async function rushMedia(media, force = false) {
    if (!state.unlocked) return { ok: false, reason: 'locked' };
    if (!(media instanceof HTMLMediaElement)) return { ok: false, reason: 'invalid' };
    trackedMedia.add(media);
    if (activeRushes.has(media)) return { ok: true, status: 'already-rushing' };

    if (!force && isAlreadyAutoCompleted(media)) {
      return { ok: true, status: 'already-completed' };
    }

    const session = { cancelled: false, timers: [] };
    activeRushes.set(media, session);
    completedMetaMap.set(media, getMediaSignature(media));

    // Save mute state & ensure playback isn't blocked by browser autoplay policy
    if (!originalMutedMap.has(media)) {
      originalMutedMap.set(media, media.muted);
    }
    try {
      media.muted = true;
      realSetRate(media, 16);
      await Native.mediaPlay.call(media)?.catch?.(() => {});
    } catch (_) {}

    const duration = await waitForDuration(media, 800);
    if (session.cancelled) {
      activeRushes.delete(media);
      return { ok: false, reason: 'cancelled' };
    }
    completedMetaMap.set(media, getMediaSignature(media));

    // Handle live streams or unknown duration gracefully
    if (!Number.isFinite(duration) || duration <= 0) {
      updateHud('Lucky · 16x stream', 100, true);
      activeRushes.delete(media);
      return { ok: true, status: 'stream-accelerated' };
    }

    // Very short video (< 2s): just let 16x finish naturally
    if (duration <= 2.0) {
      realSetRate(media, 16);
      updateHud('Lucky · Completing', 100, true);
      Native.setTimeout(() => {
        try {
          rushedCompletedSet.add(media);
          realSetTime(media, duration);
          media.dispatchEvent(new Event('timeupdate'));
          media.dispatchEvent(new Event('ended'));
          triggerLMSAndCompletionSignals();
        } catch (_) {}
        activeRushes.delete(media);
        rushLockedTimes.delete(media);
      }, 450);
      return { ok: true, status: 'short-completed' };
    }

    // 10-milestone smooth progression over 2.0 seconds (1800ms steps + 200ms natural end)
    const fractions = [0.05, 0.15, 0.27, 0.39, 0.51, 0.63, 0.75, 0.86, 0.94, 0.992];
    const totalStepWindow = Math.max(1200, (state.rushDurationMs || 2000) - 200);
    const stepInterval = Math.floor(totalStepWindow / fractions.length);

    updateHud('Lucky · Completing', 4, false);

    fractions.forEach((frac, idx) => {
      const tId = Native.setTimeout(() => {
        if (session.cancelled || (!media.isConnected && !trackedMedia.has(media))) return;
        const current = realGetTime(media);
        const target = Math.max(current, Math.min(duration - 0.04, duration * frac));
        rushLockedTimes.set(media, target);

        try {
          realSetRate(media, 16);
          realSetTime(media, target);
          driveThirdPartyPlayers(target, 16, false);
          media.dispatchEvent(new Event('timeupdate'));
          media.dispatchEvent(new Event('progress'));
        } catch (_) {}

        updateHud('Lucky · Completing', Math.round(frac * 100), false);
      }, idx * stepInterval);
      session.timers.push(tId);
    });

    // Finalization at ~1950-2000ms
    const endTimer = Native.setTimeout(() => {
      if (session.cancelled) return;
      try {
        const nearEnd = Math.max(0, duration - 0.02);
        rushLockedTimes.set(media, nearEnd);
        realSetRate(media, 16);
        realSetTime(media, nearEnd);
        driveThirdPartyPlayers(duration, 16, true);
      } catch (_) {}

      const finishTimer = Native.setTimeout(() => {
        try {
          rushedCompletedSet.add(media);
          if (!media.ended) {
            rushLockedTimes.set(media, duration);
            realSetTime(media, duration);
            media.dispatchEvent(new Event('timeupdate'));
            media.dispatchEvent(new Event('ended'));
          }
          triggerLMSAndCompletionSignals();
          // Restore mute & configured speed
          if (originalMutedMap.has(media)) {
            media.muted = originalMutedMap.get(media);
          }
          realSetRate(media, state.speed || 1);
        } catch (_) {}

        activeRushes.delete(media);
        rushLockedTimes.delete(media);
        updateHud('Lucky · Completed', 100, true);
      }, 140);
      session.timers.push(finishTimer);
    }, fractions.length * stepInterval + 40);
    session.timers.push(endTimer);

    return { ok: true, status: 'rushing' };
  }

  function cancelAllRushes() {
    for (const [media, session] of activeRushes.entries()) {
      session.cancelled = true;
      session.timers.forEach((id) => Native.clearTimeout(id));
      rushLockedTimes.delete(media);
    }
    activeRushes.clear();
  }

  // ---------------------------------------------------------------------------
  // 10. Auto-Watch 2s Hook & Speed Application
  // ---------------------------------------------------------------------------
  function applySpeedToAll(speed) {
    state.speed = speed;
    for (const media of findAllMedia()) {
      intendedRates.set(media, speed);
      try {
        realSetRate(media, speed);
      } catch (_) {}
    }
  }

  function handleMediaActivity(media) {
    if (!state.unlocked) return;
    if (!(media instanceof HTMLMediaElement)) return;
    trackedMedia.add(media);
    if (media.ended) return;

    if (state.autoWatch2s && !activeRushes.has(media) && !isAlreadyAutoCompleted(media)) {
      const cur = realGetTime(media);
      const dur = realGetDuration(media);
      if (!media.paused && (cur > 0.05 || (Number.isFinite(dur) && dur > 0))) {
        rushMedia(media, false);
      }
    } else if (state.speed !== 1 && !activeRushes.has(media)) {
      intendedRates.set(media, state.speed);
      if (Math.abs(realGetRate(media) - state.speed) > 0.05) {
        try { realSetRate(media, state.speed); } catch (_) {}
      }
    }
  }

  // Reset completion cache on SPA source changes (e.g. YouTube/Udemy reusing one <video> element)
  for (const evt of ['loadstart', 'emptied']) {
    document.addEventListener(evt, (e) => {
      if (e.target instanceof HTMLMediaElement) {
        if (!activeRushes.has(e.target)) {
          completedMetaMap.delete(e.target);
          rushedCompletedSet.delete(e.target);
          rushLockedTimes.delete(e.target);
        }
      }
    }, true);
  }

  // Listen in capture phase for any video playback across the document & shadow DOM
  for (const evt of ['play', 'playing', 'loadeddata']) {
    document.addEventListener(evt, (e) => {
      if (e.target instanceof HTMLMediaElement) {
        handleMediaActivity(e.target);
      }
    }, true);
  }

  // Periodically check active videos (handles Shadow DOM or pre-playing videos cleanly)
  Native.setInterval(() => {
    if (!state.unlocked) return;
    for (const media of findAllMedia()) {
      if (!media.paused && !media.ended) {
        handleMediaActivity(media);
      }
    }
  }, 500);

  // ---------------------------------------------------------------------------
  // 11. Bridge Sync & Public MAIN-world API for Background/Popup
  // ---------------------------------------------------------------------------
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (typeof cfg.unlocked === 'boolean') state.unlocked = cfg.unlocked;
    if (typeof cfg.autoWatch2s === 'boolean') state.autoWatch2s = cfg.autoWatch2s;
    if (typeof cfg.speed === 'number') state.speed = cfg.speed;
    if (typeof cfg.showHud === 'boolean') state.showHud = cfg.showHud;
    if (cfg.shields && typeof cfg.shields === 'object') {
      state.shields = { ...state.shields, ...cfg.shields };
    }
    if (!state.unlocked) {
      cancelAllRushes();
    } else {
      for (const m of findAllMedia()) {
        if (!m.paused && !m.ended) handleMediaActivity(m);
      }
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__luckyChannel !== 'bridge->main') return;
    if (e.data.type === 'SYNC_CONFIG') {
      applyConfig(e.data.config);
    }
  });

  window.__luckyAPI = {
    applyConfig,
    getStatus() {
      const list = findAllMedia().map((m, idx) => ({
        index: idx,
        tag: m.tagName.toLowerCase(),
        duration: Number.isFinite(realGetDuration(m)) ? Math.round(realGetDuration(m) * 10) / 10 : 0,
        currentTime: Math.round(realGetTime(m) * 10) / 10,
        paused: m.paused,
        ended: m.ended,
        rate: realGetRate(m),
        rushing: activeRushes.has(m)
      }));
      return {
        url: location.href,
        isTop: window === window.top,
        unlocked: state.unlocked,
        videos: list
      };
    },
    async rushAll(force = true) {
      if (!state.unlocked) return { ok: false, reason: 'locked' };
      const list = findAllMedia();
      if (list.length === 0) return { ok: true, count: 0 };
      const results = await Promise.all(list.map((m) => rushMedia(m, force)));
      return { ok: true, count: list.length, results };
    },
    async rushIndex(index) {
      if (!state.unlocked) return { ok: false, reason: 'locked' };
      const list = findAllMedia();
      const target = list[index];
      if (!target) return { ok: false, reason: 'not-found' };
      return rushMedia(target, true);
    },
    setSpeed(speed) {
      if (!state.unlocked) return { ok: false, reason: 'locked' };
      applySpeedToAll(Number(speed) || 1);
      return { ok: true, speed: state.speed };
    }
  };
})();
