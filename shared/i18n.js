// shared/i18n.js — runtime i18n with chrome.storage language preference

const STORAGE_KEY = 'language';
const DEFAULT_LANG = 'es';

export const SUPPORTED_LANGS = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
];

let strings = {};
let currentLang = DEFAULT_LANG;

/** Load strings for the stored language. Call once at startup. */
export async function initI18n() {
  currentLang = await getStoredLang();
  strings = await loadStrings(currentLang);
  return currentLang;
}

/** Change language, persist preference, reload strings. */
export async function setLanguage(lang) {
  await new Promise((resolve) =>
    chrome.storage.local.set({ [STORAGE_KEY]: lang }, resolve)
  );
  currentLang = lang;
  strings = await loadStrings(lang);
}

export function getCurrentLang() {
  return currentLang;
}

/**
 * Translate a key. Supports simple positional placeholders: %1, %2, …
 * e.g. t('confirmDelete', 'my file.pdf') → '¿Eliminar "my file.pdf"?'
 */
export function t(key, ...params) {
  let str = strings[key] ?? key;
  params.forEach((p, i) => { str = str.replaceAll(`%${i + 1}`, p); });
  return str;
}

/**
 * Apply translations to all elements that have [data-i18n].
 * Use data-i18n-attr="placeholder" (or any attr) to translate an attribute
 * instead of textContent.
 */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key  = el.dataset.i18n;
    const attr = el.dataset.i18nAttr;
    if (attr) {
      el.setAttribute(attr, t(key));
    } else {
      el.textContent = t(key);
    }
  });
}

// ── Internals ─────────────────────────────────────────────────────

async function getStoredLang() {
  return new Promise((resolve) =>
    chrome.storage.local.get(STORAGE_KEY, (res) =>
      resolve(res[STORAGE_KEY] || DEFAULT_LANG)
    )
  );
}

async function loadStrings(lang) {
  try {
    const url = chrome.runtime.getURL(`locales/${lang}.json`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  } catch (err) {
    console.warn(`i18n: failed to load "${lang}", falling back to "${DEFAULT_LANG}"`, err);
    if (lang !== DEFAULT_LANG) return loadStrings(DEFAULT_LANG);
    return {};
  }
}
