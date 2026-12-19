'use strict';

const DEFAULT_PREFS = {
  unlocked: false,
  speed: 1,
  rememberVolume: true,
  volume: 1,
  muted: false,
  shortcutsEnabled: true
};

async function getPrefs() {
  const res = await chrome.storage.local.get(['luckyPrefs']);
  if (!res.luckyPrefs || typeof res.luckyPrefs !== 'object') {
    await chrome.storage.local.set({ luckyPrefs: DEFAULT_PREFS });
    return { ...DEFAULT_PREFS };
  }
  return { ...DEFAULT_PREFS, ...res.luckyPrefs };
}

async function ensureInjected(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content.js']
    });
  } catch (_) {}
}

async function getTabFramesStatus(tabId) {
  await ensureInjected(tabId);
  const frames = await chrome.webNavigation?.getAllFrames?.({ tabId }).catch(() => null);
  const results = [];

  if (Array.isArray(frames) && frames.length > 0) {
    for (const f of frames) {
      try {
        const res = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_STATUS' }, { frameId: f.frameId });
        if (res && Array.isArray(res.media)) {
          for (const item of res.media) {
            results.push({ ...item, frameId: f.frameId, frameUrl: res.url || f.url || '', isTop: f.frameId === 0 });
          }
        }
      } catch (_) {}
    }
  } else {
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_STATUS' }, { frameId: 0 });
      if (res && Array.isArray(res.media)) {
        for (const item of res.media) {
          results.push({ ...item, frameId: 0, frameUrl: res.url || '', isTop: true });
        }
      }
    } catch (err) {
      return { ok: false, error: 'Cannot access this browser page.' };
    }
  }

  return { ok: true, media: results };
}

async function broadcastToTab(tabId, message) {
  await ensureInjected(tabId);
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => {
  getPrefs().catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) {
      return sendResponse({ ok: false, error: 'Invalid message' });
    }

    if (msg.type === 'GET_TAB_MEDIA') {
      const tabId = Number(msg.tabId);
      if (!tabId) return sendResponse({ ok: false, error: 'No active tab' });
      const data = await getTabFramesStatus(tabId);
      return sendResponse(data);
    }

    if (msg.type === 'APPLY_PREFS') {
      const prefs = await getPrefs();
      const next = { ...prefs, ...(msg.prefs || {}) };
      await chrome.storage.local.set({ luckyPrefs: next });
      if (msg.tabId) {
        await broadcastToTab(Number(msg.tabId), { type: 'SYNC_PREFS', prefs: next });
      }
      return sendResponse({ ok: true, prefs: next });
    }

    if (msg.type === 'MEDIA_ACTION') {
      const tabId = Number(msg.tabId);
      if (!tabId) return sendResponse({ ok: false, error: 'No active tab' });
      const opts = typeof msg.frameId === 'number' ? { frameId: msg.frameId } : undefined;
      try {
        const res = await chrome.tabs.sendMessage(tabId, {
          type: 'CONTROL_MEDIA',
          index: msg.index,
          action: msg.action,
          value: msg.value
        }, opts);
        return sendResponse(res || { ok: true });
      } catch (_) {
        return sendResponse({ ok: false, error: 'Media frame unavailable' });
      }
    }

    return sendResponse({ ok: false, error: 'Unknown action' });
  })();

  return true;
});
