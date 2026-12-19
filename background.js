'use strict';

const DEFAULT_PREFS = {
  unlocked: false,
  speed: 1,
  shortcutsEnabled: true,
  showOverlay: true
};

async function getPrefs() {
  const res = await chrome.storage.local.get(['luckyPrefs']);
  if (!res.luckyPrefs || typeof res.luckyPrefs !== 'object') {
    await chrome.storage.local.set({ luckyPrefs: DEFAULT_PREFS });
    return { ...DEFAULT_PREFS };
  }
  return { ...DEFAULT_PREFS, ...res.luckyPrefs };
}

async function updateBadge(prefs) {
  try {
    const unlocked = Boolean(prefs?.unlocked);
    const speed = Number(prefs?.speed) || 1;
    if (!unlocked || Math.abs(speed - 1) < 0.01) {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    const label = `${speed}×`;
    await chrome.action.setBadgeBackgroundColor({ color: '#23324a' });
    await chrome.action.setBadgeTextColor?.({ color: '#fafcff' });
    await chrome.action.setBadgeText({ text: label });
  } catch (_) {}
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
  let injections;
  try {
    injections = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => (typeof globalThis.__luckyGetStatus === 'function' ? globalThis.__luckyGetStatus() : null)
    });
  } catch (_) {
    return { ok: false, error: 'Cannot access this browser page.' };
  }

  const results = [];
  if (Array.isArray(injections)) {
    for (const inj of injections) {
      const res = inj?.result;
      if (res && Array.isArray(res.media)) {
        for (const item of res.media) {
          results.push({
            ...item,
            frameId: inj.frameId,
            frameUrl: res.url || '',
            isTop: inj.frameId === 0
          });
        }
      }
    }
  }

  return { ok: true, media: results };
}

chrome.runtime.onInstalled.addListener(async () => {
  const prefs = await getPrefs();
  await updateBadge(prefs);
});

chrome.runtime.onStartup.addListener(async () => {
  const prefs = await getPrefs();
  await updateBadge(prefs);
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.luckyPrefs?.newValue) {
    await updateBadge(changes.luckyPrefs.newValue);
  }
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
      await updateBadge(next);
      if (msg.tabId) {
        await ensureInjected(Number(msg.tabId));
        try {
          await chrome.tabs.sendMessage(Number(msg.tabId), { type: 'SYNC_PREFS', prefs: next });
        } catch (_) {}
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
