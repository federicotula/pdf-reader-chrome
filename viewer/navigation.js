import { state } from './state.js';
import { renderPage } from './renderer.js';
import { saveProgress } from '../shared/storage.js';

const viewerEl  = document.getElementById('viewer');
const pageEl    = document.getElementById('currentPage');
const zoomLabel = document.getElementById('zoomLabel');

// ── Page navigation ───────────────────────────────────────────────
export function scrollToPage(pageNum, behavior = 'smooth') {
  const info = state.pages.get(pageNum);
  if (!info) return;
  info.wrapper.scrollIntoView({ behavior, block: 'start' });
}

export function updateNav() {
  document.getElementById('btnPrev').disabled = state.currentPage <= 1;
  document.getElementById('btnNext').disabled = state.currentPage >= state.totalPages;
  zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
}

// ── Scroll tracking ───────────────────────────────────────────────
export function setupScrollTracking() {
  let saveTimer;

  viewerEl.addEventListener('scroll', () => {
    const viewerRect = viewerEl.getBoundingClientRect();
    let best = 1, bestScore = -Infinity;

    for (const [pageNum, info] of state.pages) {
      const rect = info.wrapper.getBoundingClientRect();
      if (rect.bottom < viewerRect.top || rect.top > viewerRect.bottom) continue;
      const visible = Math.min(rect.bottom, viewerRect.bottom) - Math.max(rect.top, viewerRect.top);
      if (visible > bestScore) { bestScore = visible; best = pageNum; }
    }

    if (best !== state.currentPage) {
      state.currentPage = best;
      pageEl.textContent = best;
      updateNav();
    }

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveProgress(state.pdfId, state.currentPage), 800);
  }, { passive: true });
}

// ── Zoom ──────────────────────────────────────────────────────────
export function setZoom(newScale) {
  const anchorInfo = state.pages.get(state.currentPage);
  let anchorRatio = 0;
  if (anchorInfo) {
    const pageRect   = anchorInfo.wrapper.getBoundingClientRect();
    const viewerRect = viewerEl.getBoundingClientRect();
    anchorRatio = Math.max(0, (viewerRect.top - pageRect.top) / pageRect.height);
  }

  state.scale = Math.max(0.5, Math.min(4, Math.round(newScale * 100) / 100));
  updateNav();

  for (const [, info] of state.pages) {
    if (info.renderTask) { info.renderTask.cancel(); info.renderTask = null; }
    info.rendered = false;
    const w = info.naturalW * state.scale;
    const h = info.naturalH * state.scale;
    info.wrapper.style.width  = `${w}px`;
    info.wrapper.style.height = `${h}px`;
    info.wrapper.style.setProperty('--scale-factor', state.scale);
    info.wrapper.classList.add('placeholder');
    info.wrapper.innerHTML = '';
    info.wrapper.closest('.page-row')?.querySelectorAll('.note-column')
      .forEach((c) => { c.style.minHeight = `${h}px`; });
  }

  if (anchorInfo) {
    anchorInfo.wrapper.scrollIntoView({ behavior: 'instant', block: 'start' });
    viewerEl.scrollTop += anchorRatio * anchorInfo.naturalH * state.scale;
  }

  // Re-render visible pages
  const vRect = viewerEl.getBoundingClientRect();
  for (const [pageNum, info] of state.pages) {
    const rect = info.wrapper.getBoundingClientRect();
    if (rect.bottom >= vRect.top - 400 && rect.top <= vRect.bottom + 400) renderPage(pageNum);
  }
}

// ── Event setup ───────────────────────────────────────────────────
export function setupNavEvents() {
  document.getElementById('btnPrev').addEventListener('click', () => scrollToPage(state.currentPage - 1));
  document.getElementById('btnNext').addEventListener('click', () => scrollToPage(state.currentPage + 1));

  document.getElementById('btnZoomIn').addEventListener('click',  () => setZoom(state.scale + 0.25));
  document.getElementById('btnZoomOut').addEventListener('click', () => setZoom(state.scale - 0.25));
  document.getElementById('btnZoomFit').addEventListener('click', () => {
    const info = state.pages.get(state.currentPage);
    if (!info) return;
    setZoom((viewerEl.clientWidth - 32) / info.naturalW);
  });

  // Ctrl+Scroll → PDF zoom (prevent browser zoom)
  document.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(state.scale + (e.deltaY < 0 ? 0.1 : -0.1));
  }, { passive: false });

  // Ctrl+Plus / Ctrl+Minus keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(state.scale + 0.25); }
    if (e.key === '-')                  { e.preventDefault(); setZoom(state.scale - 0.25); }
    if (e.key === '0')                  { e.preventDefault(); setZoom(1.5); }
  }, { capture: true });
}
