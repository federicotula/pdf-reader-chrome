#!/usr/bin/env bash
# Descarga PDF.js (build ES module) y lo coloca en lib/
# Requiere: curl, unzip

set -e

VERSION="4.9.155"
URL="https://github.com/mozilla/pdf.js/releases/download/v${VERSION}/pdfjs-${VERSION}-dist.zip"
TMP="pdfjs_tmp"

echo "Descargando PDF.js v${VERSION}..."
curl -L "$URL" -o "${TMP}.zip"

echo "Extrayendo..."
unzip -q "${TMP}.zip" -d "$TMP"

# Los archivos ES module están en build/
cp "${TMP}/build/pdf.mjs"        lib/pdf.mjs
cp "${TMP}/build/pdf.worker.mjs" lib/pdf.worker.mjs

# Limpieza
rm -rf "${TMP}" "${TMP}.zip"

echo "✓ PDF.js copiado a lib/"
echo "  lib/pdf.mjs"
echo "  lib/pdf.worker.mjs"
