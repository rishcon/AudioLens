// Holds no state: the browser may stop it at any moment. The session lives in the offscreen document.
import type { FromBackground, ToBackground } from './messages';

const tell = (m: FromBackground) => { void chrome.runtime.sendMessage(m).catch(() => {}); };

chrome.runtime.onMessage.addListener((m: ToBackground, sender) => {
  if (m?.to !== 'background' || sender.id !== chrome.runtime.id || sender.tab) return;
  if (m.type === 'badge') { void chrome.action.setBadgeBackgroundColor({ color: '#C93400' }); void chrome.action.setBadgeText({ text: m.text }); }
  if (m.type === 'focus') void chrome.tabs.update(m.tabId, { active: true }).then((t) => t && chrome.windows.update(t.windowId, { focused: true })).catch(() => {});
  if (m.type === 'inject') {
    const { tabId } = m;
    // Works only while the browser grants access: after the operator's click and until the tab leaves the site.
    chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] }).catch(() => tell({ to: 'host', type: 'injectFailed', tabId }));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => tell({ to: 'host', type: 'closed', tabId }));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'loading') tell({ to: 'host', type: 'loading', tabId });
  // The address is visible only for tabs the operator gave access to.
  if (change.status === 'complete') tell({ to: 'host', type: 'loaded', tabId, origin: tab.url ? new URL(tab.url).origin : null, title: tab.title ?? null });
});
