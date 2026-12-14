import { cpSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const out = process.argv[2] === '--pages' ? 'docs' : 'dist';
rmSync(out, { recursive: true, force: true });
cpSync('web', out, { recursive: true });
mkdirSync(out + '/lector/zxing/reader', { recursive: true });
const copy = (from, to) => cpSync('node_modules/' + from, out + '/' + to);
// Motor ONNX Runtime para WebAssembly (sin hilos: GitHub Pages no permite aislamiento entre orígenes).
for (const name of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'])
  copy('onnxruntime-web/dist/' + name, 'lector/' + name);
// Modelos PP-OCRv5 móviles (detección y reconocimiento multilingüe) y su diccionario.
copy('pdfmarkdown-ppocrv5-models/detection/PP-OCRv5_mobile_det_infer.ort', 'lector/det.ort');
copy('pdfmarkdown-ppocrv5-models/recognition/PP-OCRv5_mobile_rec_infer.onnx', 'lector/rec.onnx');
copy('pdfmarkdown-ppocrv5-models/recognition/ppocrv5_dict.txt', 'lector/dict.txt');
// Lector de códigos de barras (ZXing en WebAssembly).
copy('zxing-wasm/dist/es/share.js', 'lector/zxing/share.js');
copy('zxing-wasm/dist/es/reader/index.js', 'lector/zxing/reader/index.js');
copy('zxing-wasm/dist/reader/zxing_reader.wasm', 'lector/zxing/zxing_reader.wasm');
copy('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', 'manrope.woff2');
const icons =
  'list-checks tags store circle-help smartphone wifi-off settings settings-2 camera pencil plus scan-line shopping-basket image share-2 check list-plus chevron-down chevron-right chevron-left check-check circle-check search tag clock calendar-days triangle-alert x trash-2 minus arrow-up-down circle-plus wallet badge-euro shopping-cart clipboard-list notebook-pen boxes package milk cup-soda egg croissant apple wheat beef carrot fish banana coffee bean drumstick salad cooking-pot popcorn pizza cookie candy leaf cherry ice-cream-cone package-open milk-off package-plus lock-keyhole shield-check download upload file-json book-open lightbulb list-restart flask-conical eye-off eye scan-text receipt-text copy archive-restore rotate-ccw ellipsis-vertical history trending-down map-pin info file-down archive utensils circle-x square-pen scan-barcode barcode locate map-pinned users route sparkles sandwich soup beer wine cake-slice ham citrus grape nut popsicle baby bath spray-can dog cat pill shirt'.split(
    ' ',
  );
const symbols = icons
  .map((name) => {
    const file = 'node_modules/lucide-static/icons/' + name + '.svg';
    if (!existsSync(file)) {
      console.log('Icono ausente', name);
      return '';
    }
    return (
      '<symbol id="' +
      name +
      '" viewBox="0 0 24 24">' +
      readFileSync(file, 'utf8')
        .split(/<svg[^>]*>/)[1]
        .split('</svg>')[0] +
      '</symbol>'
    );
  })
  .join('');
writeFileSync(out + '/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols + '</svg>');
let licenses =
  'Cesta Ahorro · Componentes de terceros\n\nModelos PP-OCRv5 de PaddleOCR (Apache-2.0), redistribuidos en el paquete pdfmarkdown-ppocrv5-models. ONNX Runtime Web (MIT). ZXing-C++ y zxing-wasm (Apache-2.0 / MIT).\n';
for (const path of [
  'pdfmarkdown-ppocrv5-models/LICENSE',
  'onnxruntime-web/LICENSE',
  'zxing-wasm/LICENSE',
  'lucide-static/LICENSE',
  '@fontsource-variable/manrope/LICENSE',
  'idb-keyval/LICENCE',
  'zlibjs/LICENSE',
]) {
  const file = 'node_modules/' + path;
  if (existsSync(file)) licenses += '\n\n' + path + '\n' + readFileSync(file, 'utf8');
}
writeFileSync(out + '/licencias.txt', licenses);
writeFileSync(out + '/.nojekyll', '');

import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
function signature(dir, files) {
  const hash = createHash('sha256');
  for (const f of files.sort()) hash.update(f).update(readFileSync(dir + '/' + f));
  return hash.digest('hex').slice(0, 16);
}
const shellHash = signature(
  out,
  readdirSync(out).filter((f) => f !== 'lector'),
);
const ocrHash = signature(
  out + '/lector',
  readdirSync(out + '/lector', { recursive: true }).filter((f) => !statSync(out + '/lector/' + f).isDirectory()),
);
writeFileSync(
  out + '/sw.js',
  readFileSync(out + '/sw.js', 'utf8')
    .replace('__SHELL_HASH__', shellHash)
    .replace('__READER_HASH__', ocrHash),
);
