import * as pdfjsLib from '../lib/pdf.mjs';
import { getPDF } from '../shared/db.js';
import { getHighlights, getProgress, getNotes } from '../shared/storage.js';
import { initI18n, applyI18n, t } from '../shared/i18n.js';

import { state } from './state.js';
import { buildPlaceholders, setupLazyRender } from './renderer.js';
import { setupHighlightEvents, setEraseMode } from './highlights.js';
import { setupNoteEvents, setNoteMode } from './notes.js';
import { scrollToPage, updateNav, setupScrollTracking, setupNavEvents } from './navigation.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.mjs');

const titleEl      = document.getElementById('pdfTitle');
const pageEl       = document.getElementById('currentPage');
const totalEl      = document.getElementById('totalPages');
const errorOverlay = document.getElementById('errorOverlay');
const errorMsg     = document.getElementById('errorMsg');

// ── Init ──────────────────────────────────────────────────────────
async function init() {
  const params = new URLSearchParams(location.search);
  state.pdfId = params.get('id');
  if (!state.pdfId) { showError(t('errNoPdfId')); return; }

  try {
    const record = await getPDF(state.pdfId);
    if (!record) throw new Error(t('errNotFound'));

    titleEl.textContent  = record.name;
    document.title       = record.name;

    const source = record.type === 'local'
      ? { data: record.data }
      : { url: record.url, withCredentials: false };

    state.pdfDoc      = await pdfjsLib.getDocument(source).promise;
    state.totalPages  = state.pdfDoc.numPages;
    state.highlights  = await getHighlights(state.pdfId);
    state.notes       = await getNotes(state.pdfId);

    totalEl.textContent = state.totalPages;

    await buildPlaceholders();
    setupLazyRender();
    setupScrollTracking();
    setupNavEvents();
    setupHighlightEvents();
    setupNoteEvents();
    updateNav();

    const progress = await getProgress(state.pdfId);
    if (progress?.page > 1 && progress.page <= state.totalPages) {
      scrollToPage(progress.page, 'instant');
    }
  } catch (err) {
    showError(t('errLoad', err.message));
    console.error(err);
  }
}

// ── Keyboard shortcuts ────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  if (e.ctrlKey || e.metaKey) return; // handled by navigation.js

  if (e.key === 'ArrowLeft'  || e.key === 'PageUp')   scrollToPage(state.currentPage - 1);
  if (e.key === 'ArrowRight' || e.key === 'PageDown')  scrollToPage(state.currentPage + 1);
  if (e.key === 'e' || e.key === 'E') setEraseMode(!state.eraseMode);
  if (e.key === 'n' || e.key === 'N') {
    setNoteMode(!state.noteMode);
    if (state.noteMode) setEraseMode(false);
  }
  if (e.key === 'Escape') { setEraseMode(false); setNoteMode(false); }
});

// ── Save progress on tab close ────────────────────────────────────
window.addEventListener('pagehide', () => {
  if (state.pdfId && state.currentPage) {
    // saveProgress is synchronous-enough via chrome.storage
    chrome.storage.local.set({ [`progress:${state.pdfId}`]: { page: state.currentPage } });
  }
});

// ── Error overlay ─────────────────────────────────────────────────
function showError(msg) {
  errorMsg.textContent = msg;
  errorOverlay.classList.remove('hidden');
}

document.getElementById('btnErrorClose').addEventListener('click', () => window.close());

// ── Start ─────────────────────────────────────────────────────────
initI18n().then(() => { applyI18n(); init(); });
