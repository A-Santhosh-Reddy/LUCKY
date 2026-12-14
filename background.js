'use strict';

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

async function getConfig() {
  const res = await chrome.storage.local.get(['luckyConfig']);
  if (res.luckyConfig) {
    return {
      ...DEFAULT_CONFIG,
      ...res.luckyConfig,
      shields: { ...DEFAULT_CONFIG.shields, ...(res.luckyConfig.shields || {}) }
    };
  }
  await chrome.storage.local.set({ luckyConfig: DEFAULT_CONFIG });
  return DEFAULT_CONFIG;
}

chrome.runtime.onInstalled.addListener(async () => {
  await getConfig();
  chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
});

async function ensureInjectedAndSynced(tabId) {
  const config = await getConfig();

  // Probe MAIN world across all frames
  let results = [];
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: () => Boolean(window.__luckyEngineLoaded)
    });
  } catch (err) {
    return { ok: false, error: err?.message || 'Cannot access this page' };
  }

  const missingFrames = results.filter((r) => !r.result).map((r) => r.frameId);
  if (missingFrames.length > 0) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: missingFrames },
        world: 'MAIN',
        files: ['engine.js']
      });
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: missingFrames },
        world: 'ISOLATED',
        files: ['bridge.js']
      });
    } catch (_) {
      // Fallback: inject into allFrames if frameIds failed
      try {
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          files: ['engine.js']
        });
      } catch (_) {}
    }
  }

  // Push latest config directly into all MAIN world frames
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      args: [config],
      func: (cfg) => {
        window.__luckyAPI?.applyConfig?.(cfg);
      }
    });
  } catch (_) {}

  return { ok: true, config };
}

async function getTabStatus(tabId) {
  const prep = await ensureInjectedAndSynced(tabId);
  if (!prep.ok) return prep;

  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    world: 'MAIN',
    func: () => (window.__luckyAPI ? window.__luckyAPI.getStatus() : null)
  });

  const videos = [];
  for (const frame of frames) {
    const info = frame.result;
    if (!info || !Array.isArray(info.videos)) continue;
    for (const v of info.videos) {
      videos.push({
        ...v,
        frameId: frame.frameId,
        frameUrl: info.url,
        isTop: info.isTop
      });
    }
  }

  try {
    chrome.action.setBadgeText({
      tabId,
      text: videos.length > 0 ? String(videos.length) : ''
    });
  } catch (_) {}

  return { ok: true, config: prep.config, videos };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      const tabId = msg.tabId;
      if (!tabId) {
        sendResponse({ ok: false, error: 'Missing tabId' });
        return;
      }

      if (msg.type === 'GET_TAB_STATUS') {
        sendResponse(await getTabStatus(tabId));
        return;
      }

      if (msg.type === 'SYNC_TAB') {
        sendResponse(await ensureInjectedAndSynced(tabId));
        return;
      }

      if (msg.type === 'RUSH_ALL') {
        const prep = await ensureInjectedAndSynced(tabId);
        if (!prep.ok) { sendResponse(prep); return; }
        const res = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          func: () => window.__luckyAPI?.rushAll?.(true)
        });
        sendResponse({ ok: true, frames: res });
        return;
      }

      if (msg.type === 'RUSH_VIDEO') {
        const prep = await ensureInjectedAndSynced(tabId);
        if (!prep.ok) { sendResponse(prep); return; }
        const res = await chrome.scripting.executeScript({
          target: { tabId, frameIds: [msg.frameId] },
          world: 'MAIN',
          args: [msg.videoIndex],
          func: (idx) => window.__luckyAPI?.rushIndex?.(idx)
        });
        sendResponse({ ok: true, result: res?.[0]?.result });
        return;
      }

      if (msg.type === 'SET_SPEED') {
        const prep = await ensureInjectedAndSynced(tabId);
        if (!prep.ok) { sendResponse(prep); return; }
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          args: [msg.speed],
          func: (spd) => window.__luckyAPI?.setSpeed?.(spd)
        });
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: 'Unknown message type' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});
