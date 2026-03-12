# PDF Reader — Chrome Extension

Extensión de Chrome para leer PDFs con resaltado de texto y seguimiento de progreso.

## Características

- **Lista de PDFs**: agrega archivos locales o por URL desde el popup de la extensión
- **Resaltado**: seleccioná texto y elegí entre 6 colores; los resaltados se guardan automáticamente
- **Progreso de lectura**: al cerrar el visor recuerda en qué página estabas y te lleva ahí al volver

## Setup

### 1. Descargar PDF.js

```bash
./download_pdfjs.sh
```

Esto descarga PDF.js v4.9 y coloca `pdf.mjs` y `pdf.worker.mjs` en la carpeta `lib/`.

> Si preferís hacerlo manualmente: descargá el release de https://github.com/mozilla/pdf.js/releases
> y copiá `build/pdf.mjs` y `build/pdf.worker.mjs` a `lib/`.

### 2. Cargar en Chrome

1. Abrí `chrome://extensions`
2. Activá **Modo desarrollador** (esquina superior derecha)
3. Hacé clic en **Cargar descomprimida**
4. Seleccioná la carpeta `readerExtension`

## Estructura

```
readerExtension/
├── manifest.json
├── popup/
│   ├── popup.html      # UI del popup (lista de PDFs)
│   ├── popup.css
│   └── popup.js
├── viewer/
│   ├── viewer.html     # Visor de PDF
│   ├── viewer.css
│   └── viewer.js
├── shared/
│   ├── db.js           # IndexedDB (almacena archivos PDF)
│   └── storage.js      # chrome.storage.local (resaltados y progreso)
├── lib/
│   ├── pdf.mjs         # PDF.js (descargar con script)
│   └── pdf.worker.mjs
└── download_pdfjs.sh
```

## Uso

- **Agregar PDF local**: clic en la extensión → botón "Archivo" → elegí un .pdf
- **Agregar por URL**: clic en la extensión → botón "URL" → pegá la dirección
- **Abrir PDF**: clic en cualquier ítem de la lista
- **Resaltar texto**: seleccioná texto en el visor → elegí color en la paleta flotante
- **Navegar páginas**: botones ← → en la barra, o teclas de flecha
- **Zoom**: botones − + en la barra, o "Ajustar" para ajustar al ancho
- **Eliminar PDF**: hover sobre el ítem en el popup → botón ✕

## Almacenamiento

| Qué | Dónde |
|-----|-------|
| Archivos PDF locales | IndexedDB (sin límite práctico) |
| URLs de PDF | IndexedDB |
| Resaltados | `chrome.storage.local` |
| Progreso de lectura | `chrome.storage.local` |
