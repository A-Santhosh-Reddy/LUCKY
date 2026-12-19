'use strict';

const PASS_HASH = '7be7ac11ee5add5e6a5f2b383b3fa7c65f18d68a5f05aba7d9deba65b298ae08';
const SPEED_STEPS = [0.5, 1, 1.5, 2, 4, 8, 12, 16];

const DEFAULT_PREFS = {
  unlocked: false,
  speed: 1,
  shortcutsEnabled: true,
  showOverlay: true
};

let prefs = { ...DEFAULT_PREFS };
let activeTabId = null;
let pollTimer = null;

const el = {
  lockView: document.getElementById('lockView'),
  mainView: document.getElementById('mainView'),
  unlockForm: document.getElementById('unlockForm'),
  passWrap: document.getElementById('passWrap'),
  passInput: document.getElementById('passInput'),
  lockError: document.getElementById('lockError'),
  lockBtn: document.getElementById('lockBtn'),
  statusDot: document.getElementById('statusDot'),
  statusTag: document.getElementById('statusTag'),
  refreshBtn: document.getElementById('refreshBtn'),
  speedDownBtn: document.getElementById('speedDownBtn'),
  speedUpBtn: document.getElementById('speedUpBtn'),
  speedReadout: document.getElementById('speedReadout'),
  speedGrid: document.getElementById('speedGrid'),
  overlayToggle: document.getElementById('overlayToggle'),
  shortcutsToggle: document.getElementById('shortcutsToggle'),
  mediaCount: document.getElementById('mediaCount'),
  mediaList: document.getElementById('mediaList')
};

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderPrefs() {
  const spd = Number(prefs.speed) || 1;
  el.speedReadout.textContent = `${spd}×`;
  for (const btn of el.speedGrid.querySelectorAll('.speed-pill')) {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.speed) - spd) < 0.01);
  }
  el.overlayToggle.checked = Boolean(prefs.showOverlay);
  el.shortcutsToggle.checked = Boolean(prefs.shortcutsEnabled);
}

function renderEmpty(text) {
  el.mediaList.innerHTML = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/>
        <line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <span></span>
    </div>
  `;
  el.mediaList.querySelector('span').textContent = text;
}

function renderMedia(items, errorMsg = null) {
  if (errorMsg) {
    el.statusDot.classList.add('muted');
    el.statusTag.textContent = 'Protected tab';
    el.mediaCount.textContent = '0 active';
    renderEmpty(errorMsg);
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    el.statusDot.classList.add('muted');
    el.statusTag.textContent = 'No media found';
    el.mediaCount.textContent = '0 active';
    renderEmpty('No active audio or video found on this page.');
    return;
  }

  el.statusDot.classList.remove('muted');
  el.statusTag.textContent = `${items.length} media ready`;
  el.mediaCount.textContent = `${items.length} active`;
  el.mediaList.innerHTML = '';

  items.forEach((m, idx) => {
    const pct = m.duration > 0 ? Math.min(100, Math.round((m.currentTime / m.duration) * 100)) : 0;
    let host = 'Page frame';
    try {
      const u = new URL(m.frameUrl);
      host = m.isTop ? u.hostname : `Iframe · ${u.hostname}`;
    } catch (_) {}

    const card = document.createElement('div');
    card.className = 'media-item';
    card.innerHTML = `
      <div class="media-top">
        <div class="media-meta">
          <div class="media-title"></div>
          <div class="media-sub"></div>
        </div>
        <div class="media-controls">
          <button class="ctrl-btn" type="button" data-action="back" title="Back 10 seconds">−10</button>
          <button class="ctrl-btn primary" type="button" data-action="play"></button>
          <button class="ctrl-btn" type="button" data-action="fwd" title="Forward 10 seconds">+10</button>
          ${m.pipSupported ? `<button class="ctrl-btn${m.pip ? ' primary' : ''}" type="button" data-action="pip" title="Picture-in-Picture">PiP</button>` : ''}
        </div>
      </div>
      <div class="media-bar"><span style="width:${pct}%"></span></div>
    `;
    card.querySelector('.media-title').textContent = `#${idx + 1} ${String(m.tag || 'media').toUpperCase()} · ${host}`;
    card.querySelector('.media-sub').textContent = `${formatTime(m.currentTime)} / ${m.duration > 0 ? formatTime(m.duration) : 'Stream'} · ${m.playbackRate}×`;
    const playBtn = card.querySelector('[data-action="play"]');
    playBtn.title = m.paused ? 'Play' : 'Pause';
    playBtn.textContent = m.paused ? 'Play' : 'Pause';

    card.querySelector('[data-action="back"]').addEventListener('click', () => sendMediaAction(m, 'seekBy', -10));
    playBtn.addEventListener('click', () => sendMediaAction(m, 'togglePlay'));
    card.querySelector('[data-action="fwd"]').addEventListener('click', () => sendMediaAction(m, 'seekBy', 10));
    const pipBtn = card.querySelector('[data-action="pip"]');
    if (pipBtn) {
      pipBtn.addEventListener('click', () => sendMediaAction(m, 'togglePiP'));
    }

    el.mediaList.appendChild(card);
  });
}

async function saveAndSyncPrefs(patch) {
  prefs = { ...prefs, ...patch };
  renderPrefs();
  await chrome.runtime.sendMessage({
    type: 'APPLY_PREFS',
    tabId: activeTabId,
    prefs: patch
  }).catch(() => {});
}

async function sendMediaAction(item, action, value) {
  if (!activeTabId) return;
  await chrome.runtime.sendMessage({
    type: 'MEDIA_ACTION',
    tabId: activeTabId,
    frameId: item.frameId,
    index: item.index,
    action,
    value
  }).catch(() => {});
  setTimeout(scanTab, 120);
}

async function scanTab() {
  if (!activeTabId || !prefs.unlocked) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_TAB_MEDIA', tabId: activeTabId });
    if (!res || !res.ok) {
      renderMedia(null, res?.error || 'Cannot access this browser page.');
      return;
    }
    renderMedia(res.media);
  } catch (_) {
    renderMedia(null, 'Open a regular web page to control media.');
  }
}

function showView(unlocked) {
  el.lockView.classList.toggle('hidden', unlocked);
  el.mainView.classList.toggle('hidden', !unlocked);

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  if (unlocked) {
    renderPrefs();
    scanTab();
    pollTimer = setInterval(scanTab, 1200);
  } else {
    el.passInput.value = '';
    el.lockError.textContent = '';
    setTimeout(() => el.passInput.focus(), 50);
  }
}

function stepSpeed(delta) {
  const cur = Number(prefs.speed) || 1;
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < SPEED_STEPS.length; i++) {
    const diff = Math.abs(SPEED_STEPS[i] - cur);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  const nextIdx = Math.max(0, Math.min(SPEED_STEPS.length - 1, bestIdx + delta));
  saveAndSyncPrefs({ speed: SPEED_STEPS[nextIdx] });
  setTimeout(scanTab, 120);
}

el.unlockForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const hash = await sha256Hex(el.passInput.value.trim());
  if (hash === PASS_HASH) {
    await saveAndSyncPrefs({ unlocked: true });
    showView(true);
  } else {
    el.lockError.textContent = 'Incorrect passcode';
    el.passWrap.classList.remove('shake');
    void el.passWrap.offsetWidth;
    el.passWrap.classList.add('shake');
    el.passInput.select();
  }
});

el.lockBtn.addEventListener('click', async () => {
  await saveAndSyncPrefs({ unlocked: false });
  showView(false);
});

el.speedGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.speed-pill');
  if (!btn) return;
  saveAndSyncPrefs({ speed: Number(btn.dataset.speed) });
  setTimeout(scanTab, 120);
});

el.speedDownBtn.addEventListener('click', () => stepSpeed(-1));
el.speedUpBtn.addEventListener('click', () => stepSpeed(1));

el.overlayToggle.addEventListener('change', () => {
  saveAndSyncPrefs({ showOverlay: el.overlayToggle.checked });
});

el.shortcutsToggle.addEventListener('change', () => {
  saveAndSyncPrefs({ shortcutsEnabled: el.shortcutsToggle.checked });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.luckyPrefs?.newValue) return;
  const next = { ...DEFAULT_PREFS, ...changes.luckyPrefs.newValue };
  const wasUnlocked = Boolean(prefs.unlocked);
  prefs = next;
  if (Boolean(prefs.unlocked) !== wasUnlocked) {
    showView(Boolean(prefs.unlocked));
  } else if (prefs.unlocked) {
    renderPrefs();
  }
});

el.refreshBtn.addEventListener('click', scanTab);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab?.id || null;
  const res = await chrome.storage.local.get(['luckyPrefs']);
  if (res && res.luckyPrefs && typeof res.luckyPrefs === 'object') {
    prefs = { ...DEFAULT_PREFS, ...res.luckyPrefs };
  }
  showView(Boolean(prefs.unlocked));
})();

window.addEventListener('pagehide', () => {
  if (pollTimer) clearInterval(pollTimer);
});
