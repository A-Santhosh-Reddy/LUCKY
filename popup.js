'use strict';

const PASS_HASH = '7be7ac11ee5add5e6a5f2b383b3fa7c65f18d68a5f05aba7d9deba65b298ae08';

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

let currentConfig = structuredClone(DEFAULT_CONFIG);
let activeTabId = null;
let radarTimer = null;

const el = {
  lockView: document.getElementById('lockView'),
  mainView: document.getElementById('mainView'),
  unlockForm: document.getElementById('unlockForm'),
  passInput: document.getElementById('passInput'),
  passWrap: document.getElementById('passWrap'),
  lockError: document.getElementById('lockError'),
  lockBtn: document.getElementById('lockBtn'),
  statusDot: document.getElementById('statusDot'),
  statusTag: document.getElementById('statusTag'),
  rushAllBtn: document.getElementById('rushAllBtn'),
  autoWatchToggle: document.getElementById('autoWatchToggle'),
  speedReadout: document.getElementById('speedReadout'),
  speedGrid: document.getElementById('speedGrid'),
  shieldCount: document.getElementById('shieldCount'),
  shieldFocus: document.getElementById('shieldFocus'),
  shieldSeek: document.getElementById('shieldSeek'),
  shieldWarp: document.getElementById('shieldWarp'),
  shieldHud: document.getElementById('shieldHud'),
  refreshBtn: document.getElementById('refreshBtn'),
  videoList: document.getElementById('videoList')
};

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id || null;
}

async function loadConfig() {
  const res = await chrome.storage.local.get(['luckyConfig']);
  if (res.luckyConfig) {
    currentConfig = {
      ...DEFAULT_CONFIG,
      ...res.luckyConfig,
      shields: { ...DEFAULT_CONFIG.shields, ...(res.luckyConfig.shields || {}) }
    };
  } else {
    currentConfig = structuredClone(DEFAULT_CONFIG);
    await chrome.storage.local.set({ luckyConfig: currentConfig });
  }
  return currentConfig;
}

async function saveConfig() {
  await chrome.storage.local.set({ luckyConfig: currentConfig });
  if (activeTabId) {
    chrome.runtime.sendMessage({ type: 'SYNC_TAB', tabId: activeTabId }).catch(() => {});
  }
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function renderControls() {
  el.autoWatchToggle.checked = Boolean(currentConfig.autoWatch2s);
  el.speedReadout.textContent = `${currentConfig.speed}×`;

  for (const btn of el.speedGrid.querySelectorAll('.speed-pill')) {
    const spd = Number(btn.dataset.speed);
    btn.classList.toggle('active', spd === currentConfig.speed);
  }

  const focusOn = Boolean(currentConfig.shields.focusLock);
  const seekOn = Boolean(currentConfig.shields.seekUnlock);
  const warpOn = Boolean(currentConfig.shields.timeWarp);
  const hudOn = Boolean(currentConfig.showHud);

  el.shieldFocus.classList.toggle('active', focusOn);
  el.shieldSeek.classList.toggle('active', seekOn);
  el.shieldWarp.classList.toggle('active', warpOn);
  el.shieldHud.classList.toggle('active', hudOn);

  const activeCount = [focusOn, seekOn, warpOn, hudOn].filter(Boolean).length;
  el.shieldCount.textContent = `${activeCount} active`;
}

function renderEmptyRadar(text) {
  el.videoList.innerHTML = `
    <div class="empty-radar">
      <svg class="radar-info-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/>
        <path d="M12 8v4"/>
        <circle cx="12" cy="16" r="0.6" fill="currentColor" stroke="none"/>
      </svg>
      <span></span>
    </div>
  `;
  el.videoList.querySelector('span').textContent = text;
}

function renderVideos(videos, errorMsg = null) {
  if (errorMsg) {
    el.statusDot.classList.add('muted');
    el.statusTag.textContent = 'Protected tab';
    renderEmptyRadar(errorMsg);
    return;
  }

  if (!videos || videos.length === 0) {
    el.statusDot.classList.toggle('muted', !currentConfig.autoWatch2s);
    el.statusTag.textContent = currentConfig.autoWatch2s ? 'Auto-complete ready' : 'No videos found';
    renderEmptyRadar('No active videos found on this page yet.');
    return;
  }

  el.statusDot.classList.remove('muted');
  const rushingCount = videos.filter((v) => v.rushing).length;
  el.statusTag.textContent = rushingCount > 0
    ? `Completing ${rushingCount} video${rushingCount > 1 ? 's' : ''}...`
    : `${videos.length} video${videos.length > 1 ? 's' : ''} ready`;

  el.videoList.innerHTML = '';
  videos.forEach((v, idx) => {
    const pct = v.duration > 0 ? Math.min(100, Math.round((v.currentTime / v.duration) * 100)) : (v.ended ? 100 : 0);
    let host = 'Page frame';
    try {
      const u = new URL(v.frameUrl);
      host = v.isTop ? u.hostname : `Iframe · ${u.hostname}`;
    } catch (_) {}

    const item = document.createElement('div');
    item.className = 'video-item';
    item.innerHTML = `
      <div class="video-meta">
        <div class="video-title">#${idx + 1} ${v.tag.toUpperCase()} · ${host}</div>
        <div class="video-sub">${formatTime(v.currentTime)} / ${v.duration > 0 ? formatTime(v.duration) : 'Stream'} · ${v.ended ? 'Completed' : (v.rushing ? 'Completing...' : `${pct}%`)}</div>
        <div class="video-bar"><span style="width:${pct}%"></span></div>
      </div>
      <button class="btn-mini-rush" type="button">${v.ended ? 'Replay' : 'Complete'}</button>
    `;

    item.querySelector('.btn-mini-rush').addEventListener('click', async () => {
      if (!activeTabId) return;
      await chrome.runtime.sendMessage({
        type: 'RUSH_VIDEO',
        tabId: activeTabId,
        frameId: v.frameId,
        videoIndex: v.index
      });
      setTimeout(scanTab, 250);
    });

    el.videoList.appendChild(item);
  });
}

async function scanTab() {
  if (!activeTabId || !currentConfig.unlocked) return;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_TAB_STATUS', tabId: activeTabId });
    if (!res || !res.ok) {
      renderVideos(null, res?.error || 'Restricted browser page (e.g. chrome://)');
      return;
    }
    renderVideos(res.videos);
  } catch (err) {
    renderVideos(null, 'Open a web page with video to scan');
  }
}

function showView(unlocked) {
  el.lockView.classList.toggle('hidden', unlocked);
  el.mainView.classList.toggle('hidden', !unlocked);

  if (radarTimer) {
    clearInterval(radarTimer);
    radarTimer = null;
  }

  if (unlocked) {
    renderControls();
    scanTab();
    radarTimer = setInterval(scanTab, 850);
  } else {
    el.passInput.value = '';
    el.lockError.textContent = '';
    setTimeout(() => el.passInput.focus(), 50);
  }
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
el.unlockForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = el.passInput.value.trim();
  const hash = await sha256Hex(val);
  if (hash === PASS_HASH) {
    currentConfig.unlocked = true;
    await saveConfig();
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
  currentConfig.unlocked = false;
  await saveConfig();
  showView(false);
});

el.rushAllBtn.addEventListener('click', async () => {
  if (!activeTabId) return;
  el.rushAllBtn.classList.add('rushing');
  el.rushAllBtn.querySelector('strong').textContent = 'Completing...';
  await chrome.runtime.sendMessage({ type: 'RUSH_ALL', tabId: activeTabId }).catch(() => {});
  setTimeout(scanTab, 250);
  setTimeout(() => {
    el.rushAllBtn.classList.remove('rushing');
    el.rushAllBtn.querySelector('strong').textContent = 'Complete in 2s';
    scanTab();
  }, 2100);
});

el.autoWatchToggle.addEventListener('change', async () => {
  currentConfig.autoWatch2s = el.autoWatchToggle.checked;
  await saveConfig();
  renderControls();
  scanTab();
});

el.speedGrid.addEventListener('click', async (e) => {
  const btn = e.target.closest('.speed-pill');
  if (!btn) return;
  const spd = Number(btn.dataset.speed);
  currentConfig.speed = spd;
  await saveConfig();
  renderControls();
  if (activeTabId) {
    chrome.runtime.sendMessage({ type: 'SET_SPEED', tabId: activeTabId, speed: spd }).catch(() => {});
  }
});

for (const chip of [el.shieldFocus, el.shieldSeek, el.shieldWarp, el.shieldHud]) {
  chip.addEventListener('click', async () => {
    const key = chip.dataset.key;
    if (key === 'showHud') {
      currentConfig.showHud = !currentConfig.showHud;
    } else {
      currentConfig.shields[key] = !currentConfig.shields[key];
    }
    await saveConfig();
    renderControls();
  });
}

el.refreshBtn.addEventListener('click', scanTab);

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
(async () => {
  activeTabId = await getActiveTabId();
  await loadConfig();
  showView(Boolean(currentConfig.unlocked));
})();
