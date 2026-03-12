import { state } from './state.js';
import { saveNotes } from '../shared/storage.js';
import { t } from '../shared/i18n.js';

const btnNote  = document.getElementById('btnNote');
const viewerEl = document.getElementById('viewer');

const NOTE_COLORS = ['#FFD600', '#00C853', '#2979FF', '#FF4081', '#FF6D00', '#D500F9'];

// ── Helpers ───────────────────────────────────────────────────────
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Blend hex color with white to produce an opaque light tint (avoids dark-bg bleed-through)
function noteBg(hex, opacity = 0.18) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const blend = (c) => Math.round(c * opacity + 255 * (1 - opacity));
  return `rgb(${blend(r)},${blend(g)},${blend(b)})`;
}

// ── Render ────────────────────────────────────────────────────────
export function renderNotesForPage(pageNum) {
  const row = document.querySelector(`.page-row[data-page="${pageNum}"]`);
  if (!row) return;
  row.querySelectorAll('.margin-note:not(.editing)').forEach((el) => el.remove());
  for (const note of state.notes.filter((n) => n.page === pageNum)) {
    const col = row.querySelector(`.note-column.note-${note.side}`);
    if (col) col.appendChild(buildNoteCard(note));
  }
}

function buildNoteCard(note) {
  const div = document.createElement('div');
  div.className = 'margin-note';
  div.dataset.noteId = note.id;
  div.style.top             = `${note.anchorY * state.scale}px`;
  div.style.borderLeftColor = note.color;
  div.style.backgroundColor = noteBg(note.color);

  div.innerHTML = `
    <div class="note-header">
      <span class="note-text-preview">${esc(note.text)}</span>
      <div class="note-actions">
        <button class="note-action-btn" data-action="edit"   title="${t('tipEditNote')}">✏️</button>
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

  editor.querySelectorAll('.note-editor-color-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      editor.querySelectorAll('.note-editor-color-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      note.color = btn.dataset.color;
      state.pendingNoteColor = note.color;
      cardEl.style.borderLeftColor = note.color;
      cardEl.style.backgroundColor = noteBg(note.color);
    });
  });

  editor.querySelectorAll('.note-side-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.side === note.side) return;
      editor.querySelectorAll('.note-side-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      note.side = btn.dataset.side;
      state.pendingNoteSide = note.side;
      cardEl.closest('.page-row')?.querySelector(`.note-column.note-${note.side}`)?.appendChild(cardEl);
    });
  });

  editor.querySelector('.note-btn-cancel').addEventListener('click', () => {
    if (isNew && !editor.querySelector('.note-textarea').value.trim()) {
      deleteNote(note.id);
    } else {
      cardEl.classList.remove('editing');
      editor.remove();
    }
  });

  editor.querySelector('.note-btn-save').addEventListener('click', () => {
    note.text = editor.querySelector('.note-textarea').value;
    const idx = state.notes.findIndex((n) => n.id === note.id);
    if (idx >= 0) state.notes[idx] = note; else state.notes.push(note);
    saveNotes(state.pdfId, state.notes);
    cardEl.classList.remove('editing');
    editor.remove();
    cardEl.querySelector('.note-text-preview').textContent = note.text;
  });

  cardEl.appendChild(editor);
  editor.querySelector('textarea').focus();
}

function deleteNote(noteId) {
  state.notes = state.notes.filter((n) => n.id !== noteId);
  saveNotes(state.pdfId, state.notes);
  document.querySelectorAll(`.margin-note[data-note-id="${noteId}"]`).forEach((el) => el.remove());
}

// ── Note mode ─────────────────────────────────────────────────────
export function setNoteMode(active) {
  state.noteMode = active;
  btnNote.classList.toggle('active', active);
  btnNote.title = active ? t('tipNoteActive') : t('tipNote');
  document.body.classList.toggle('note-mode', active);
  if (active) document.getElementById('colorPicker').classList.add('hidden');
}

// ── Event setup ───────────────────────────────────────────────────
export function setupNoteEvents() {
  // Re-render notes after a page is rendered (custom event from renderer.js)
  viewerEl.addEventListener('page-rendered', (e) => renderNotesForPage(e.detail.pageNum));

  // Click on page in note mode → create note
  viewerEl.addEventListener('click', (e) => {
    if (!state.noteMode) return;
    const page = e.target.closest('.pdf-page');
    if (!page) return;

    const pageNum  = parseInt(page.dataset.page);
    const pageRect = page.getBoundingClientRect();
    const anchorY  = (e.clientY - pageRect.top) / state.scale;

    const note = {
      id: crypto.randomUUID(),
      page: pageNum,
      anchorY,
      side:  state.pendingNoteSide,
      color: state.pendingNoteColor,
      text:  '',
    };

    const col = page.closest('.page-row')?.querySelector(`.note-column.note-${note.side}`);
    if (!col) return;

    const card = buildNoteCard(note);
    col.appendChild(card);
    openNoteEditor(note, card, true);
  });

  btnNote.addEventListener('click', () => setNoteMode(!state.noteMode));
}
