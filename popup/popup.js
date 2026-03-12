import { savePDF, listPDFs, deletePDF } from '../shared/db.js';
import { getProgress, deleteAllForPDF } from '../shared/storage.js';
import { initI18n, setLanguage, getCurrentLang, applyI18n, t, SUPPORTED_LANGS } from '../shared/i18n.js';

const pdfList       = document.getElementById('pdfList');
const fileInput     = document.getElementById('fileInput');
const btnAddUrl     = document.getElementById('btnAddUrl');
const urlDialog     = document.getElementById('urlDialog');
const urlInput      = document.getElementById('urlInput');
const btnCancelUrl  = document.getElementById('btnCancelUrl');
const btnConfirmUrl = document.getElementById('btnConfirmUrl');
const langSelect    = document.getElementById('langSelect');

// ── Language selector ─────────────────────────────────────────────
function buildLangSelect() {
  langSelect.innerHTML = '';
  SUPPORTED_LANGS.forEach(({ code, label }) => {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = label;
    opt.selected = code === getCurrentLang();
    langSelect.appendChild(opt);
  });
}

langSelect.addEventListener('change', async () => {
  await setLanguage(langSelect.value);
  applyI18n();
  renderList();
});

// ── PDF list ──────────────────────────────────────────────────────
async function renderList() {
  const pdfs = await listPDFs();

  if (pdfs.length === 0) {
    pdfList.innerHTML = `
      <div class="empty">
        <p>${t('emptyTitle')}</p>
        <p>${t('emptySubtitle')}</p>
      </div>`;
    return;
  }

  const progressMap = {};
  await Promise.all(pdfs.map(async (pdf) => {
    progressMap[pdf.id] = await getProgress(pdf.id);
  }));

  pdfList.innerHTML = '';
  pdfs
    .sort((a, b) => b.addedAt - a.addedAt)
    .forEach((pdf) => {
      const progress = progressMap[pdf.id];
      const item = document.createElement('div');
      item.className = 'pdf-item';
      item.dataset.id = pdf.id;

      const typeLabel = pdf.type === 'url' ? t('typeUrl') : t('typeLocal');
      const meta = `${typeLabel} · ${formatDate(pdf.addedAt)}`;
      const pageLabel = progress ? t('pageShort', progress.page) : t('noProgress');

      item.innerHTML = `
        <div class="pdf-icon">${pdf.type === 'url' ? '🌐' : '📄'}</div>
        <div class="pdf-info">
          <div class="pdf-name" title="${esc(pdf.name)}">${esc(pdf.name)}</div>
          <div class="pdf-meta">${meta} · ${pageLabel}</div>
          <div class="pdf-progress">
            <div class="pdf-progress-bar" style="width:0%"></div>
          </div>
        </div>
        <button class="btn-delete" title="${t('tipDelete')}">✕</button>`;

      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-delete')) return;
        openViewer(pdf.id);
      });

      item.querySelector('.btn-delete').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(t('confirmDelete', pdf.name))) return;
        await deletePDF(pdf.id);
        await deleteAllForPDF(pdf.id);
        renderList();
      });

      pdfList.appendChild(item);
    });
}

function openViewer(pdfId) {
  const url = chrome.runtime.getURL(`viewer/viewer.html?id=${pdfId}`);
  chrome.tabs.create({ url });
  window.close();
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(getCurrentLang(), {
    day: '2-digit', month: '2-digit', year: '2-digit',
  });
}

function esc(str) {
  return str
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Add local file ────────────────────────────────────────────────
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;
  const data = await file.arrayBuffer();
  await savePDF({
    id: crypto.randomUUID(),
    name: file.name,
    type: 'local',
    data,
    addedAt: Date.now(),
  });
  fileInput.value = '';
  renderList();
});

// ── Add by URL ────────────────────────────────────────────────────
btnAddUrl.addEventListener('click', () => {
  urlInput.value = '';
  urlDialog.classList.remove('hidden');
  urlInput.focus();
});

btnCancelUrl.addEventListener('click', () => urlDialog.classList.add('hidden'));
btnConfirmUrl.addEventListener('click', addFromUrl);
urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addFromUrl(); });

async function addFromUrl() {
  const url = urlInput.value.trim();
  if (!url) return;
  let name;
  try {
    const u = new URL(url);
    name = u.pathname.split('/').pop() || url;
  } catch {
    name = url;
  }
  if (!name.endsWith('.pdf')) name += '.pdf';
  await savePDF({ id: crypto.randomUUID(), name, type: 'url', url, addedAt: Date.now() });
  urlDialog.classList.add('hidden');
  renderList();
}

// ── Init ──────────────────────────────────────────────────────────
async function init() {
  await initI18n();
  applyI18n();
  buildLangSelect();
  renderList();
}

init();
