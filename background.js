const TITLE = 'Plexbord: pop out / return to tab';
function isPlex(url) {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.pathname.startsWith('/web') || u.hostname === 'app.plex.tv');
  } catch { return false; }
}
async function setState(tabId, popped) {
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: popped ? 'OUT' : '' }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#E5A00D' }),
    chrome.action.setTitle({ tabId, title: popped ? 'Plexbord: return to tab' : TITLE })
  ]);
}
async function report(tabId, error) {
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: '!' }),
    chrome.action.setTitle({ tabId, title: error }),
    chrome.tabs.sendMessage(tabId, { type: 'FLOAT_ERROR', error })
  ]);
}
chrome.action.onClicked.addListener(tab => {
  if (!tab.id) return;
  if (!isPlex(tab.url)) { report(tab.id, 'Open Plex Web and start a video first.'); return; }
  chrome.scripting.executeScript({
    target: { tabId: tab.id }, world: 'ISOLATED', files: ['pip.js', 'activate.js']
  }).then(async results => {
    const result = results.find(f => f.frameId === 0)?.result;
    if (result?.ok) { if (!result.pending) await setState(tab.id, !!result.popped); }
    else await report(tab.id, result?.error || 'Refresh Plex and try Float again.');
  }).catch(() => report(tab.id, 'Refresh Plex, then use the Float button over the video.'));
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender.tab?.id || sender.frameId !== 0 || !isPlex(sender.url)) return false;
  if (message?.type === 'FLOAT_PIP_STATE' && typeof message.popped === 'boolean')
    setState(sender.tab.id, message.popped).catch(() => {});
  // Screenshot fallback for streams that block frame reads. Needs activeTab (granted when the
  // toolbar icon or shortcut was used on this tab); otherwise Chrome refuses and we say so.
  // "Back to tab" in the enhanced popout window: bring this tab and its window to the front.
  if (message?.type === 'FLOAT_FOCUS_TAB') {
    chrome.tabs.update(sender.tab.id, { active: true }).catch(() => {});
    chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
    return false;
  }
  if (message?.type === 'FLOAT_CAPTURE') {
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' })
      .then(dataUrl => sendResponse({ ok: true, dataUrl }))
      .catch(e => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true;
  }
  return false;
});
