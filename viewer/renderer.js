import * as pdfjsLib from '../lib/pdf.mjs';
import { state } from './state.js';
import { saveHighlights } from '../shared/storage.js';

const viewerEl = document.getElementById('viewer');

// ── Placeholders ──────────────────────────────────────────────────
export async function buildPlaceholders() {
  const p1  = await state.pdfDoc.getPage(1);
  const vp1 = p1.getViewport({ scale: 1 });
  const w   = vp1.width  * state.scale;
  const h   = vp1.height * state.scale;

  for (let i = 1; i <= state.totalPages; i++) {
    const row = document.createElement('div');
    row.className  = 'page-row';
    row.dataset.page = i;

    const leftCol = document.createElement('div');
    leftCol.className    = 'note-column note-left';
    leftCol.dataset.page = i;
    leftCol.style.minHeight = `${h}px`;

    const wrapper = document.createElement('div');
    wrapper.className    = 'pdf-page placeholder';
    wrapper.id           = `pdf-page-${i}`;
    wrapper.dataset.page = i;
    wrapper.style.width  = `${w}px`;
    wrapper.style.height = `${h}px`;

    const rightCol = document.createElement('div');
    rightCol.className    = 'note-column note-right';
    rightCol.dataset.page = i;
    rightCol.style.minHeight = `${h}px`;

    row.appendChild(leftCol);
    row.appendChild(wrapper);
    row.appendChild(rightCol);
    viewerEl.appendChild(row);

    state.pages.set(i, { wrapper, naturalW: vp1.width, naturalH: vp1.height, rendered: false, renderTask: null });
  }
}

// ── Lazy rendering ────────────────────────────────────────────────
export function setupLazyRender() {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const pageNum = parseInt(entry.target.dataset.page);
        const info = state.pages.get(pageNum);
        if (info && !info.rendered) renderPage(pageNum);
      }
    },
    { root: viewerEl, rootMargin: '300px' }
  );
  for (const { wrapper } of state.pages.values()) observer.observe(wrapper);
}

// ── Page rendering ────────────────────────────────────────────────
export async function renderPage(pageNum) {
  const info = state.pages.get(pageNum);
  if (!info || info.rendered) return;

  if (info.renderTask) { info.renderTask.cancel(); info.renderTask = null; }

  const page     = await state.pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: state.scale });
  const vp1      = page.getViewport({ scale: 1 });

  info.naturalW = vp1.width;
  info.naturalH = vp1.height;

  info.wrapper.style.width  = `${viewport.width}px`;
  info.wrapper.style.height = `${viewport.height}px`;
  info.wrapper.style.setProperty('--scale-factor', state.scale);
  info.wrapper.classList.remove('placeholder');

  let canvas = info.wrapper.querySelector('canvas');
  if (!canvas) { canvas = document.createElement('canvas'); info.wrapper.appendChild(canvas); }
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

  const row = info.wrapper.closest('.page-row');
  if (row) row.querySelectorAll('.note-column').forEach((c) => { c.style.minHeight = `${viewport.height}px`; });

  info.rendered = true;

  // Notify notes module (avoids circular import)
  viewerEl.dispatchEvent(new CustomEvent('page-rendered', { detail: { pageNum } }));
}

// ── Highlight layer ───────────────────────────────────────────────
export function renderHighlightLayer(pageNum, wrapper, viewport) {
  wrapper.querySelector('.highlight-layer')?.remove();

  const layer = document.createElement('div');
  layer.className    = 'highlight-layer';
  layer.style.width  = `${viewport.width}px`;
  layer.style.height = `${viewport.height}px`;
  if (state.eraseMode) layer.classList.add('erase-mode');

  for (const hl of state.highlights.filter((h) => h.page === pageNum)) {
    for (const r of hl.rects) {
      const div = document.createElement('div');
      div.className            = 'highlight-rect';
      div.dataset.highlightId  = hl.id;
      div.style.left           = `${r.x * state.scale}px`;
      div.style.top            = `${r.y * state.scale}px`;
      div.style.width          = `${r.w * state.scale}px`;
      div.style.height         = `${r.h * state.scale}px`;
      div.style.backgroundColor = hl.color;
      div.addEventListener('click', onHighlightClick);
      layer.appendChild(div);
    }
  }

  const canvas = wrapper.querySelector('canvas');
  canvas ? canvas.after(layer) : wrapper.prepend(layer);
}

function onHighlightClick(e) {
  if (!state.eraseMode) return;
  const id = e.currentTarget.dataset.highlightId;
  if (!id) return;
  state.highlights = state.highlights.filter((h) => h.id !== id);
  saveHighlights(state.pdfId, state.highlights);
  document.querySelectorAll(`.highlight-rect[data-highlight-id="${id}"]`).forEach((el) => el.remove());
}

// ── Text layer ────────────────────────────────────────────────────
export async function renderTextLayer(page, viewport, wrapper) {
  wrapper.querySelector('.textLayer')?.remove();

  const tlDiv = document.createElement('div');
  tlDiv.className = 'textLayer';
  wrapper.appendChild(tlDiv);

  if (state.eraseMode) tlDiv.style.pointerEvents = 'none';

  if (pdfjsLib.TextLayer) {
    try {
      const tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: tlDiv, viewport });
      await tl.render();
    } catch (err) {
      console.error('TextLayer render failed:', err);
    }
  } else if (pdfjsLib.renderTextLayer) {
    const textContent = await page.getTextContent();
    await pdfjsLib.renderTextLayer({ textContentSource: textContent, container: tlDiv, viewport }).promise;
  }
}
