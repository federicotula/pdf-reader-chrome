import { savePDF, listPDFs } from './shared/db.js';

// tabId -> url  (in-memory; rebuilt on activation for .pdf URLs)
const pdfTabs = new Map();

function isPdfUrl(url) {
  if (!url) return false;
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.pdf');
  } catch { return false; }
}

async function markTabAsPdf(tabId, url) {
  pdfTabs.set(tabId, url);

  const pdfs = await listPDFs();
  const exists = pdfs.some(p => p.type === 'url' && p.url === url);

  chrome.action.setBadgeText({ text: 'PDF', tabId });
  chrome.action.setBadgeBackgroundColor({ color: exists ? '#22c55e' : '#ef4444', tabId });
  // Remove popup so onClicked fires instead
  chrome.action.setPopup({ tabId, popup: '' });
}

function unmarkTab(tabId) {
  pdfTabs.delete(tabId);
  chrome.action.setBadgeText({ text: '', tabId });
  chrome.action.setPopup({ tabId, popup: 'popup/popup.html' });
}

// ── Detect via response Content-Type header ────────────────────────
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.type !== 'main_frame') return;
    const ct = details.responseHeaders
      ?.find(h => h.name.toLowerCase() === 'content-type');
    if (ct?.value?.toLowerCase().includes('application/pdf')) {
      markTabAsPdf(details.tabId, details.url);
    }
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

// ── Detect via URL extension ───────────────────────────────────────
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url !== undefined && !isPdfUrl(changeInfo.url)) {
    // Navigated away from a PDF
    unmarkTab(tabId);
  }
  if (changeInfo.status === 'complete' && tab.url && isPdfUrl(tab.url)) {
    markTabAsPdf(tabId, tab.url);
  }
});

// Re-evaluate when switching tabs (handles service-worker restarts)
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (!tab?.url) return;
    if (pdfTabs.has(tabId)) return; // already known
    if (isPdfUrl(tab.url)) {
      markTabAsPdf(tabId, tab.url);
    } else {
      chrome.action.setBadgeText({ text: '', tabId });
      chrome.action.setPopup({ tabId, popup: 'popup/popup.html' });
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pdfTabs.delete(tabId);
});

// ── Click handler (fires only when popup is empty = PDF tab) ───────
chrome.action.onClicked.addListener(async (tab) => {
  const url = pdfTabs.get(tab.id) ?? (isPdfUrl(tab.url) ? tab.url : null);
  if (!url) return;

  const pdfs = await listPDFs();
  const exists = pdfs.some(p => p.type === 'url' && p.url === url);

  if (!exists) {
    let name;
    try { name = new URL(url).pathname.split('/').pop() || url; } catch { name = url; }
    if (!name.toLowerCase().endsWith('.pdf')) name += '.pdf';
    await savePDF({ id: crypto.randomUUID(), name, type: 'url', url, addedAt: Date.now() });
  }

  // Visual feedback: green checkmark for 1.5 s, then back to PDF badge
  chrome.action.setBadgeText({ text: '✓', tabId: tab.id });
  chrome.action.setBadgeBackgroundColor({ color: '#22c55e', tabId: tab.id });
  setTimeout(() => {
    chrome.action.setBadgeText({ text: 'PDF', tabId: tab.id });
    chrome.action.setBadgeBackgroundColor({ color: '#22c55e', tabId: tab.id });
  }, 1500);
});
