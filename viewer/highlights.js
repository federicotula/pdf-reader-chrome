import { state } from './state.js';
import { renderHighlightLayer } from './renderer.js';
import { saveHighlights } from '../shared/storage.js';
import { t } from '../shared/i18n.js';

const colorPicker = document.getElementById('colorPicker');
const btnEraser   = document.getElementById('btnEraser');

// ── Color picker visibility ───────────────────────────────────────
export function hideColorPicker() {
  colorPicker.classList.add('hidden');
}

function showColorPicker(range) {
  const selRect = range.getBoundingClientRect();
  colorPicker.style.left      = `${selRect.left + selRect.width / 2}px`;
  colorPicker.style.top       = `${selRect.top - 10 + window.scrollY}px`;
  colorPicker.style.transform = 'translate(-50%, -100%)';
  colorPicker.classList.remove('hidden');
}

// ── Highlight application ─────────────────────────────────────────
export function applyHighlight(range, color) {
  let node = range.commonAncestorContainer;
  if (node.nodeType !== 1) node = node.parentElement;
  const wrapper = node?.closest('.pdf-page');
  if (!wrapper) return;

  const pageNum     = parseInt(wrapper.dataset.page);
  const wrapperRect = wrapper.getBoundingClientRect();

  const rects = Array.from(range.getClientRects()).map((r) => ({
    x: (r.left - wrapperRect.left) / state.scale,
    y: (r.top  - wrapperRect.top)  / state.scale,
    w: r.width  / state.scale,
    h: r.height / state.scale,
  }));
  if (!rects.length) return;

  const hl = { id: crypto.randomUUID(), page: pageNum, color, text: range.toString(), rects };
  state.highlights.push(hl);
  saveHighlights(state.pdfId, state.highlights);

  const info = state.pages.get(pageNum);
  if (info?.rendered) {
    state.pdfDoc.getPage(pageNum).then((page) => {
      renderHighlightLayer(pageNum, info.wrapper, page.getViewport({ scale: state.scale }));
    });
  }
}

// ── Erase mode ────────────────────────────────────────────────────
export function setEraseMode(active) {
  state.eraseMode = active;
  btnEraser.classList.toggle('active', active);
  btnEraser.title = active ? t('tipEraseActive') : t('tipErase');

  document.querySelectorAll('.highlight-layer').forEach((l) => l.classList.toggle('erase-mode', active));
  document.querySelectorAll('.textLayer').forEach((el) => { el.style.pointerEvents = active ? 'none' : ''; });

  if (active) hideColorPicker();
}

// ── Event setup ───────────────────────────────────────────────────
export function setupHighlightEvents() {
  // Text selection → show color picker
  document.addEventListener('mouseup', (e) => {
    if (colorPicker.contains(e.target)) return;
    if (state.eraseMode) return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      hideColorPicker();
      state.pendingSelection = null;
      return;
    }

    state.pendingSelection = sel.getRangeAt(0);
    showColorPicker(state.pendingSelection);
  });

  // Color buttons
  document.querySelectorAll('.cp-color').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.pendingSelection) return;
      applyHighlight(state.pendingSelection, btn.dataset.color);
      window.getSelection()?.removeAllRanges();
      state.pendingSelection = null;
      hideColorPicker();
    });
  });

  // Close color picker
  document.getElementById('cpClose').addEventListener('click', () => {
    window.getSelection()?.removeAllRanges();
    state.pendingSelection = null;
    hideColorPicker();
  });

  // Erase toggle button
  btnEraser.addEventListener('click', () => setEraseMode(!state.eraseMode));
}
