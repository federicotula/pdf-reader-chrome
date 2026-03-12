// shared/storage.js — chrome.storage.local helpers for highlights and progress

export function getHighlights(pdfId) {
  return new Promise((resolve) => {
    chrome.storage.local.get(`highlights:${pdfId}`, (res) => {
      resolve(res[`highlights:${pdfId}`] || []);
    });
  });
}

export function saveHighlights(pdfId, highlights) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [`highlights:${pdfId}`]: highlights }, resolve);
  });
}

export function getProgress(pdfId) {
  return new Promise((resolve) => {
    chrome.storage.local.get(`progress:${pdfId}`, (res) => {
      resolve(res[`progress:${pdfId}`] || null);
    });
  });
}

export function saveProgress(pdfId, page) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [`progress:${pdfId}`]: { page } }, resolve);
  });
}

export function getNotes(pdfId) {
  return new Promise((resolve) => {
    chrome.storage.local.get(`notes:${pdfId}`, (res) => {
      resolve(res[`notes:${pdfId}`] || []);
    });
  });
}

export function saveNotes(pdfId, notes) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [`notes:${pdfId}`]: notes }, resolve);
  });
}

export function deleteAllForPDF(pdfId) {
  return new Promise((resolve) => {
    chrome.storage.local.remove(
      [`highlights:${pdfId}`, `progress:${pdfId}`, `notes:${pdfId}`],
      resolve
    );
  });
}
