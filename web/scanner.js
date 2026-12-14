import { readLabel, fold, validEan } from './domain.js';
import { createReader, toTsv, toText } from './paddle.js';

// El lector PaddleOCR se carga una vez y se libera tras un rato sin uso.
const base = new URL('./lector/', import.meta.url).href;
let engine = null,
  idleTimer;
function start(progress) {
  clearTimeout(idleTimer);
  if (!engine) {
    progress('Cargando el lector…', 8);
    engine = (async () => {
      const ort = await import('./lector/ort.wasm.min.mjs');
      ort.env.wasm.wasmPaths = base;
      ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      const get = async (file, type) => {
        const res = await fetch(base + file);
        if (!res.ok) throw Error('No se pudo descargar el lector');
        return type === 'text' ? res.text() : new Uint8Array(await res.arrayBuffer());
      };
      const [det, rec, dict] = await Promise.all([get('det.ort'), get('rec.onnx'), get('dict.txt', 'text')]);
      return createReader(ort, det, rec, dict, { session: { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } });
    })();
    engine.catch(() => (engine = null));
  }
  return engine;
}
function release() {
  idleTimer = setTimeout(() => (engine = null), 1000 * 120);
}
export function stopReading() {
  clearTimeout(idleTimer);
}

export async function picture(file) {
  if (!file || file.size > 35 * 1024 * 1024) throw Error('Usa una foto de menos de 35 MB.');
  const url = URL.createObjectURL(file);
  const photo = new Image();
  try {
    await new Promise((ok, fail) => {
      photo.onload = ok;
      photo.onerror = () => fail(Error('No se pudo abrir la imagen. Prueba con una foto JPG o PNG.'));
      photo.src = url;
    });
    // Resolución suficiente para leer letra pequeña sin agotar la memoria del móvil.
    const ratio = Math.min(1, 2200 / Math.max(photo.naturalWidth, photo.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(photo.naturalWidth * ratio);
    canvas.height = Math.round(photo.naturalHeight * ratio);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

// Códigos de barras EAN/UPC con ZXing (funciona también en iPhone, que no tiene BarcodeDetector).
let zxing;
export async function barcodes(canvas) {
  try {
    zxing ||= import('./lector/zxing/reader/index.js').then((m) => {
      m.prepareZXingModule({
        overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? base + 'zxing/' + path : prefix + path) },
      });
      return m;
    });
    const { readBarcodes } = await zxing;
    const found = await readBarcodes(pixels(canvas), {
      formats: ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E'],
      tryHarder: true,
      tryRotate: true,
      maxNumberOfSymbols: 4,
    });
    const codes = found.filter((b) => b.isValid).map((b) => (b.text.length === 12 ? '0' + b.text : b.text));
    return [...new Set(codes)].filter(validEan);
  } catch {
    return [];
  }
}

export function needsReview(result) {
  const [best, next] = result.choices || [];
  return !best || best.confidence < 75 || best.score < 38 || (next && best.score - next.score <= 6);
}

export async function scan(photo, progress, nameOnly = false) {
  progress('Preparando el lector…', 5);
  try {
    const reader = await start(progress);
    progress('Buscando el texto…', 30);
    const lines = await reader.lines(pixels(photo), (f) => progress('Leyendo la etiqueta…', Math.round(35 + 55 * f)));
    const result = { ...readLabel(toText(lines), toTsv(lines)), text: toText(lines) };
    if (!nameOnly) {
      progress('Buscando el código de barras…', 94);
      const codes = await barcodes(photo);
      // El código del dibujo tiene prioridad sobre los números impresos debajo.
      if (codes.length === 1) result.ean = codes[0];
      else if (codes.length > 1 && !codes.includes(result.ean)) result.ean = '';
    }
    return result;
  } finally {
    release();
  }
}
export { fold };
