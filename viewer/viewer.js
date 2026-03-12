import * as pdfjsLib from '../lib/pdf.mjs';
import { getPDF } from '../shared/db.js';
import { getHighlights, saveHighlights, getProgress, saveProgress, getNotes, saveNotes } from '../shared/storage.js';
import { initI18n, applyI18n, t } from '../shared/i18n.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.mjs');

// ── State ────────────────────────────────────────────────────────
let pdfDoc = null;
let totalPages = 0;
let scale = 1.5;
let pdfId = null;
let highlights = [];
let notes = [];
let pendingSelection = null;
let eraseMode = false;
let noteMode = false;
let pendingNoteColor = '#FFD600';
let pendingNoteSide  = 'right';
let currentPage = 1;

// pageNum → { wrapper, naturalW, naturalH, rendered, renderTask }
const pages = new Map();

// ── DOM ──────────────────────────────────────────────────────────
const viewerEl    = document.getElementById('viewer');
const pageEl      = document.getElementById('currentPage');
const totalEl     = document.getElementById('totalPages');
const titleEl     = document.getElementById('pdfTitle');
const zoomLabel   = document.getElementById('zoomLabel');
const colorPicker = document.getElementById('colorPicker');
const errorOverlay = document.getElementById('errorOverlay');
const errorMsg    = document.getElementById('errorMsg');
const btnEraser   = document.getElementById('btnEraser');
const btnNote     = document.getElementById('btnNote');

// ── Init ─────────────────────────────────────────────────────────
async function init() {
  const params = new URLSearchParams(location.search);
  pdfId = params.get('id');
  if (!pdfId) { showError(t('errNoPdfId')); return; }

  try {
    const record = await getPDF(pdfId);
    if (!record) throw new Error(t('errNotFound'));

    titleEl.textContent = record.name;
    document.title = record.name;

    const source = record.type === 'local'
      ? { data: record.data }
      : { url: record.url, withCredentials: false };

    pdfDoc = await pdfjsLib.getDocument(source).promise;
    totalPages = pdfDoc.numPages;
    totalEl.textContent = totalPages;
    highlights = await getHighlights(pdfId);
    notes = await getNotes(pdfId);

    await buildPlaceholders();
    setupLazyRender();
    setupScrollTracking();
    updateNav();

    // Restore reading progress
    const progress = await getProgress(pdfId);
    if (progress?.page > 1 && progress.page <= totalPages) {
      scrollToPage(progress.page, 'instant');
    }
  } catch (err) {
    showError(t('errLoad', err.message));
    console.error(err);
  }
}

// ── Build page placeholders ───────────────────────────────────────
async function buildPlaceholders() {
  const p1 = await pdfDoc.getPage(1);
  const vp1 = p1.getViewport({ scale: 1 });
  const w = vp1.width * scale;
  const h = vp1.height * scale;

  for (let i = 1; i <= totalPages; i++) {
    const row = document.createElement('div');
    row.className = 'page-row';
    row.dataset.page = i;

    const leftCol = document.createElement('div');
    leftCol.className = 'note-column note-left';
    leftCol.dataset.page = i;
    leftCol.style.minHeight = `${h}px`;

    const wrapper = document.createElement('div');
    wrapper.className = 'pdf-page placeholder';
    wrapper.id = `pdf-page-${i}`;
    wrapper.dataset.page = i;
    wrapper.style.width  = `${w}px`;
    wrapper.style.height = `${h}px`;

    const rightCol = document.createElement('div');
    rightCol.className = 'note-column note-right';
    rightCol.dataset.page = i;
    rightCol.style.minHeight = `${h}px`;

    row.appendChild(leftCol);
    row.appendChild(wrapper);
    row.appendChild(rightCol);
    viewerEl.appendChild(row);

    pages.set(i, {
      wrapper,
      naturalW: vp1.width,
      naturalH: vp1.height,
      rendered: false,
      renderTask: null,
    });
  }
}

// ── Lazy rendering via IntersectionObserver ───────────────────────
function setupLazyRender() {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const pageNum = parseInt(entry.target.dataset.page);
        const info = pages.get(pageNum);
        if (info && !info.rendered) renderPage(pageNum);
      }
    },
    { root: viewerEl, rootMargin: '300px' } // render 300px before entering view
  );

  for (const { wrapper } of pages.values()) observer.observe(wrapper);
}

// ── Render a single page into its wrapper ─────────────────────────
async function renderPage(pageNum) {
  const info = pages.get(pageNum);
  if (!info || info.rendered) return;

  if (info.renderTask) { info.renderTask.cancel(); info.renderTask = null; }

  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale });

  // Store natural size for zoom recalculation
  const vp1 = page.getViewport({ scale: 1 });
  info.naturalW = vp1.width;
  info.naturalH = vp1.height;

  // Update wrapper size and expose --scale-factor for PDF.js text layer
  info.wrapper.style.width  = `${viewport.width}px`;
  info.wrapper.style.height = `${viewport.height}px`;
  info.wrapper.style.setProperty('--scale-factor', scale);
  info.wrapper.classList.remove('placeholder');

  // Canvas
  let canvas = info.wrapper.querySelector('canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    info.wrapper.appendChild(canvas);
  }
  canvas.width  = viewport.width;
  canvas.height = viewport.height;

  info.renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport });
  try {
    await info.renderTask.promise;
  } catch (e) {
    if (e?.name === 'RenderingCancelledException') return;
    throw e;
  }
  info.renderTask = null;

  renderHighlightLayer(pageNum, info.wrapper, viewport);
  await renderTextLayer(page, viewport, info.wrapper);
  renderNotesForPage(pageNum);

  // Sync note column heights with rendered page
  const row = info.wrapper.closest('.page-row');
  if (row) {
    row.querySelectorAll('.note-column').forEach((col) => {
      col.style.minHeight = `${viewport.height}px`;
    });
  }

  info.rendered = true;
}

// ── Highlight layer ───────────────────────────────────────────────
function renderHighlightLayer(pageNum, wrapper, viewport) {
  let layer = wrapper.querySelector('.highlight-layer');
  if (layer) layer.remove();

  layer = document.createElement('div');
  layer.className = 'highlight-layer';
  layer.style.width  = `${viewport.width}px`;
  layer.style.height = `${viewport.height}px`;
  if (eraseMode) layer.classList.add('erase-mode');

  const pageHighlights = highlights.filter((h) => h.page === pageNum);
  for (const hl of pageHighlights) {
    for (const r of hl.rects) {
      const div = document.createElement('div');
      div.className = 'highlight-rect';
      div.dataset.highlightId = hl.id;
      div.style.left   = `${r.x * scale}px`;
      div.style.top    = `${r.y * scale}px`;
      div.style.width  = `${r.w * scale}px`;
      div.style.height = `${r.h * scale}px`;
      div.style.backgroundColor = hl.color;
      div.addEventListener('click', onHighlightClick);
      layer.appendChild(div);
    }
  }

  // Insert after canvas, before text layer
  const canvas = wrapper.querySelector('canvas');
  canvas ? canvas.after(layer) : wrapper.prepend(layer);
}

// ── Text layer ───────────────────────────────────────────────────
async function renderTextLayer(page, viewport, wrapper) {
  let tlDiv = wrapper.querySelector('.textLayer');
  if (tlDiv) tlDiv.remove();

  tlDiv = document.createElement('div');
  tlDiv.className = 'textLayer';
  // Width/height set by PDF.js via setLayerDimensions using --scale-factor
  wrapper.appendChild(tlDiv);

  if (eraseMode) tlDiv.style.pointerEvents = 'none';

  if (pdfjsLib.TextLayer) {
    try {
      const tl = new pdfjsLib.TextLayer({
        textContentSource: page.streamTextContent(),
        container: tlDiv,
        viewport,
      });
      await tl.render();
    } catch (err) {
      console.error('TextLayer render failed:', err);
    }
  } else if (pdfjsLib.renderTextLayer) {
    const textContent = await page.getTextContent();
    await pdfjsLib.renderTextLayer({ textContentSource: textContent, container: tlDiv, viewport }).promise;
  }
}

// ── Text selection → color picker ────────────────────────────────
document.addEventListener('mouseup', (e) => {
  if (colorPicker.contains(e.target)) return;
  if (eraseMode) return;

  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.toString().trim()) {
    hideColorPicker();
    pendingSelection = null;
    return;
  }

  const range = sel.getRangeAt(0);
  pendingSelection = range;

  const selRect = range.getBoundingClientRect();
  colorPicker.style.left = `${selRect.left + selRect.width / 2}px`;
  colorPicker.style.top  = `${selRect.top - 10 + window.scrollY}px`;
  colorPicker.style.transform = 'translate(-50%, -100%)';
  colorPicker.classList.remove('hidden');
});

document.querySelectorAll('.cp-color').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!pendingSelection) return;
    applyHighlight(pendingSelection, btn.dataset.color);
    window.getSelection()?.removeAllRanges();
    pendingSelection = null;
    hideColorPicker();
  });
});

document.getElementById('cpClose').addEventListener('click', () => {
  window.getSelection()?.removeAllRanges();
  pendingSelection = null;
  hideColorPicker();
});

function hideColorPicker() {
  colorPicker.classList.add('hidden');
}

function applyHighlight(range, color) {
  // Find which page this selection belongs to
  let node = range.commonAncestorContainer;
  if (node.nodeType !== 1) node = node.parentElement;
  const wrapper = node?.closest('.pdf-page');
  if (!wrapper) return;

  const pageNum = parseInt(wrapper.dataset.page);
  const wrapperRect = wrapper.getBoundingClientRect();

  const rects = Array.from(range.getClientRects()).map((r) => ({
    x: (r.left - wrapperRect.left) / scale,
    y: (r.top  - wrapperRect.top)  / scale,
    w: r.width  / scale,
    h: r.height / scale,
  }));

  if (!rects.length) return;

  const hl = {
    id: crypto.randomUUID(),
    page: pageNum,
    color,
    text: range.toString(),
    rects,
  };

  highlights.push(hl);
  saveHighlights(pdfId, highlights);

  // Re-render only this page's highlight layer
  const info = pages.get(pageNum);
  if (info?.rendered) {
    pdfDoc.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale });
      renderHighlightLayer(pageNum, info.wrapper, viewport);
    });
  }
}

// ── Erase mode ───────────────────────────────────────────────────
function setEraseMode(active) {
  eraseMode = active;
  btnEraser.classList.toggle('active', active);
  btnEraser.title = active ? t('tipEraseActive') : t('tipErase');

  document.querySelectorAll('.highlight-layer').forEach((l) =>
    l.classList.toggle('erase-mode', active)
  );
  document.querySelectorAll('.textLayer').forEach((t) => {
    t.style.pointerEvents = active ? 'none' : '';
  });

  if (active) hideColorPicker();
}

function onHighlightClick(e) {
  if (!eraseMode) return;
  const id = e.currentTarget.dataset.highlightId;
  if (!id) return;
  highlights = highlights.filter((h) => h.id !== id);
  saveHighlights(pdfId, highlights);
  document.querySelectorAll(`.highlight-rect[data-highlight-id="${id}"]`)
    .forEach((el) => el.remove());
}

btnEraser.addEventListener('click', () => setEraseMode(!eraseMode));

// ── Helpers ──────────────────────────────────────────────────────
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Blend hex color with white at given opacity → opaque color (avoids dark-bg bleed-through)
function noteBg(hex, opacity = 0.18) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const blend = (c) => Math.round(c * opacity + 255 * (1 - opacity));
  return `rgb(${blend(r)},${blend(g)},${blend(b)})`;
}

// ── Notes ────────────────────────────────────────────────────────
const NOTE_COLORS = ['#FFD600','#00C853','#2979FF','#FF4081','#FF6D00','#D500F9'];

function renderNotesForPage(pageNum) {
  const row = document.querySelector(`.page-row[data-page="${pageNum}"]`);
  if (!row) return;
  // Clear existing static note cards (keep any open editors)
  row.querySelectorAll('.margin-note:not(.editing)').forEach((el) => el.remove());

  for (const note of notes.filter((n) => n.page === pageNum)) {
    const col = row.querySelector(`.note-column.note-${note.side}`);
    if (col) col.appendChild(buildNoteCard(note));
  }
}

function buildNoteCard(note) {
  const div = document.createElement('div');
  div.className = 'margin-note';
  div.dataset.noteId = note.id;
  div.style.top = `${note.anchorY * scale}px`;
  div.style.borderLeftColor = note.color;
  div.style.backgroundColor = noteBg(note.color);

  div.innerHTML = `
    <div class="note-header">
      <span class="note-text-preview">${esc(note.text)}</span>
      <div class="note-actions">
        <button class="note-action-btn" data-action="edit"  title="${t('tipEditNote')}">✏️</button>
        <button class="note-action-btn" data-action="delete" title="${t('tipDeleteNote')}">✕</button>
      </div>
    </div>`;

  div.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
    e.stopPropagation();
    openNoteEditor(note, div);
  });
  div.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
    e.stopPropagation();
    deleteNote(note.id);
  });
  return div;
}

function openNoteEditor(note, cardEl, isNew = false) {
  cardEl.querySelector('.note-editor')?.remove();
  cardEl.classList.add('editing');

  const editor = document.createElement('div');
  editor.className = 'note-editor';
  editor.innerHTML = `
    <textarea class="note-textarea" placeholder="${t('notePlaceholder')}">${esc(note.text)}</textarea>
    <div class="note-editor-colors">
      <span class="note-side-label">${t('noteColor')}</span>
      ${NOTE_COLORS.map((c) => `
        <button class="note-editor-color-btn ${note.color === c ? 'selected' : ''}"
          style="background:${c}" data-color="${c}"></button>`).join('')}
    </div>
    <div class="note-editor-sides">
      <span class="note-side-label">${t('noteSide')}</span>
      <button class="note-side-btn ${note.side === 'left'  ? 'selected' : ''}" data-side="left">${t('noteSideLeft')}</button>
      <button class="note-side-btn ${note.side === 'right' ? 'selected' : ''}" data-side="right">${t('noteSideRight')}</button>
    </div>
    <div class="note-editor-footer">
      <button class="note-btn-cancel">${t('btnCancelNote')}</button>
      <button class="note-btn-save">${t('btnSaveNote')}</button>
    </div>`;

  // Color picker
  editor.querySelectorAll('.note-editor-color-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      editor.querySelectorAll('.note-editor-color-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      note.color = btn.dataset.color;
      pendingNoteColor = note.color;
      cardEl.style.borderLeftColor = note.color;
      cardEl.style.backgroundColor = noteBg(note.color);
    });
  });

  // Side toggle
  editor.querySelectorAll('.note-side-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.side === note.side) return;
      editor.querySelectorAll('.note-side-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      note.side = btn.dataset.side;
      pendingNoteSide = note.side;
      // Move card to the other column
      const row = cardEl.closest('.page-row');
      row?.querySelector(`.note-column.note-${note.side}`)?.appendChild(cardEl);
    });
  });

  // Cancel
  editor.querySelector('.note-btn-cancel').addEventListener('click', () => {
    if (isNew && !editor.querySelector('.note-textarea').value.trim()) {
      deleteNote(note.id);
    } else {
      cardEl.classList.remove('editing');
      editor.remove();
    }
  });

  // Save
  editor.querySelector('.note-btn-save').addEventListener('click', () => {
    note.text = editor.querySelector('.note-textarea').value;
    const idx = notes.findIndex((n) => n.id === note.id);
    if (idx >= 0) notes[idx] = note; else notes.push(note);
    saveNotes(pdfId, notes);
    cardEl.classList.remove('editing');
    editor.remove();
    cardEl.querySelector('.note-text-preview').textContent = note.text;
  });

  cardEl.appendChild(editor);
  editor.querySelector('textarea').focus();
}

function deleteNote(noteId) {
  notes = notes.filter((n) => n.id !== noteId);
  saveNotes(pdfId, notes);
  document.querySelectorAll(`.margin-note[data-note-id="${noteId}"]`).forEach((el) => el.remove());
}

// ── Note mode ────────────────────────────────────────────────────
function setNoteMode(active) {
  noteMode = active;
  btnNote.classList.toggle('active', active);
  btnNote.title = active ? t('tipNoteActive') : t('tipNote');
  document.body.classList.toggle('note-mode', active);
  if (active) {
    setEraseMode(false);
    hideColorPicker();
  }
}

// Click on the page in note mode → create note at that Y position
viewerEl.addEventListener('click', (e) => {
  if (!noteMode) return;
  const page = e.target.closest('.pdf-page');
  if (!page) return;

  const pageNum  = parseInt(page.dataset.page);
  const pageRect = page.getBoundingClientRect();
  const anchorY  = (e.clientY - pageRect.top) / scale;

  const note = {
    id: crypto.randomUUID(),
    page: pageNum,
    anchorY,
    side: pendingNoteSide,
    color: pendingNoteColor,
    text: '',
  };

  const row = page.closest('.page-row');
  const col = row?.querySelector(`.note-column.note-${note.side}`);
  if (!col) return;

  const card = buildNoteCard(note);
  col.appendChild(card);
  openNoteEditor(note, card, true);
});

btnNote.addEventListener('click', () => setNoteMode(!noteMode));

// ── Navigation ───────────────────────────────────────────────────
function scrollToPage(pageNum, behavior = 'smooth') {
  const info = pages.get(pageNum);
  if (!info) return;
  info.wrapper.scrollIntoView({ behavior, block: 'start' });
}

function updateNav() {
  document.getElementById('btnPrev').disabled = currentPage <= 1;
  document.getElementById('btnNext').disabled = currentPage >= totalPages;
  zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

document.getElementById('btnPrev').addEventListener('click', () => scrollToPage(currentPage - 1));
document.getElementById('btnNext').addEventListener('click', () => scrollToPage(currentPage + 1));

// ── Scroll tracking ───────────────────────────────────────────────
let saveProgressTimer;

function setupScrollTracking() {
  viewerEl.addEventListener('scroll', () => {
    const viewerRect = viewerEl.getBoundingClientRect();

    let best = 1, bestScore = -Infinity;
    for (const [pageNum, info] of pages) {
      const rect = info.wrapper.getBoundingClientRect();
      if (rect.bottom < viewerRect.top || rect.top > viewerRect.bottom) continue;
      const visible = Math.min(rect.bottom, viewerRect.bottom) - Math.max(rect.top, viewerRect.top);
      if (visible > bestScore) { bestScore = visible; best = pageNum; }
    }

    if (best !== currentPage) {
      currentPage = best;
      pageEl.textContent = best;
      updateNav();
    }

    clearTimeout(saveProgressTimer);
    saveProgressTimer = setTimeout(() => saveProgress(pdfId, currentPage), 800);
  }, { passive: true });
}

// ── Keyboard ──────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft'  || e.key === 'PageUp')   scrollToPage(currentPage - 1);
  if (e.key === 'ArrowRight' || e.key === 'PageDown')  scrollToPage(currentPage + 1);
  if (e.key === 'e' || e.key === 'E') setEraseMode(!eraseMode);
  if (e.key === 'n' || e.key === 'N') setNoteMode(!noteMode);
  if (e.key === 'Escape') { setEraseMode(false); setNoteMode(false); }
});

// ── Zoom ─────────────────────────────────────────────────────────
document.getElementById('btnZoomIn').addEventListener('click',  () => setZoom(scale + 0.25));
document.getElementById('btnZoomOut').addEventListener('click', () => setZoom(scale - 0.25));

// Intercept Ctrl+Scroll (pinch on trackpad) → PDF zoom, not browser zoom
document.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.1 : -0.1;
  setZoom(scale + delta);
}, { passive: false });

// Intercept Ctrl+Plus / Ctrl+Minus browser keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  if (e.key === '+' || e.key === '=' ) { e.preventDefault(); setZoom(scale + 0.25); }
  if (e.key === '-')                   { e.preventDefault(); setZoom(scale - 0.25); }
  if (e.key === '0')                   { e.preventDefault(); setZoom(1.5); }
}, { capture: true });
document.getElementById('btnZoomFit').addEventListener('click', () => {
  const info = pages.get(currentPage);
  if (!info) return;
  const available = viewerEl.clientWidth - 32;
  setZoom(available / info.naturalW);
});

function setZoom(newScale) {
  // Before resizing: record how far into the current page the viewport top sits
  const anchorInfo = pages.get(currentPage);
  let anchorRatio = 0;
  if (anchorInfo) {
    const pageRect   = anchorInfo.wrapper.getBoundingClientRect();
    const viewerRect = viewerEl.getBoundingClientRect();
    anchorRatio = (viewerRect.top - pageRect.top) / pageRect.height;
    anchorRatio = Math.max(0, anchorRatio); // clamp; can be 0 if page top is below viewport
  }

  scale = Math.max(0.5, Math.min(4, Math.round(newScale * 100) / 100));
  updateNav();

  // Resize all placeholders and invalidate rendered content
  for (const [, info] of pages) {
    if (info.renderTask) { info.renderTask.cancel(); info.renderTask = null; }
    info.rendered = false;
    const w = info.naturalW * scale;
    const h = info.naturalH * scale;
    info.wrapper.style.width  = `${w}px`;
    info.wrapper.style.height = `${h}px`;
    info.wrapper.style.setProperty('--scale-factor', scale);
    info.wrapper.classList.add('placeholder');
    info.wrapper.innerHTML = '';
    // Sync note column heights
    const row = info.wrapper.closest('.page-row');
    if (row) row.querySelectorAll('.note-column').forEach((c) => { c.style.minHeight = `${h}px`; });
  }

  // Restore scroll: align the same relative position of the anchor page with the viewport top
  if (anchorInfo) {
    anchorInfo.wrapper.scrollIntoView({ behavior: 'instant', block: 'start' });
    viewerEl.scrollTop += anchorRatio * anchorInfo.naturalH * scale;
  }

  // Render visible pages immediately
  for (const [pageNum, info] of pages) {
    const rect = info.wrapper.getBoundingClientRect();
    const vRect = viewerEl.getBoundingClientRect();
    if (rect.bottom >= vRect.top - 400 && rect.top <= vRect.bottom + 400) {
      renderPage(pageNum);
    }
  }
}

// ── Save progress on tab close ────────────────────────────────────
window.addEventListener('pagehide', () => {
  if (pdfId && currentPage) saveProgress(pdfId, currentPage);
});

// ── Error ─────────────────────────────────────────────────────────
function showError(msg) {
  errorMsg.textContent = msg;
  errorOverlay.classList.remove('hidden');
}

// ── Start ─────────────────────────────────────────────────────────
document.getElementById('btnErrorClose').addEventListener('click', () => window.close());

initI18n().then(() => {
  applyI18n();
  init();
});
