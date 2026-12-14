import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { createReader, toTsv, toText } from '../dist/paddle.js';
import { readLabel } from '../dist/domain.js';

const reader = await createReader(
  ort,
  'dist/lector/det.ort',
  'dist/lector/rec.onnx',
  readFileSync('dist/lector/dict.txt', 'utf8'),
);
async function label(file, transform = (img) => img) {
  const { data, info } = await transform(sharp('tests/' + file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lines = await reader.lines({ data: new Uint8ClampedArray(data), width: info.width, height: info.height });
  return readLabel(toText(lines), toTsv(lines));
}
const pick = (r) => [r.name, r.brand, r.pack, r.price];

test('Etiquetas simuladas: producto, marca, formato y precio', async () => {
  assert.deepEqual(pick(await label('leche-desnatada.png')), ['Leche desnatada', 'Hacendado', '1 l', 97]);
  assert.deepEqual(pick(await label('atun.png')), ['Atun claro en aceite de oliva', '', '3 x 80 g', 325]);
  assert.deepEqual(pick(await label('etiqueta.png')), ['Pan integral', '', '750 g', 225]);
});

test('Fotos reales: la marca de la segunda línea no sustituye al producto', async () => {
  const roscon = await label('roscon.webp');
  assert.deepEqual(pick(roscon), ['Roscon relleno n', 'Tahona utiel', '800 g', 850]);
  assert.equal(roscon.rate.cents, 1062.5);
  const atun = await label('atun-giras.jpg');
  assert.deepEqual(pick(atun), ['Atun claro giras pk6', 'Hacendado', '480 g', 450]);
  // El precio tachado (4,60) y el precio por kilo escurrido no se confunden con el del envase.
  assert.deepEqual(atun.prices, [450]);
  assert.equal(atun.ean, '8480000180551');
});

test('Foto torcida, oscura o pequeña: se mantiene el precio y el nombre', async () => {
  const tilted = await label('atun-giras.jpg', (img) => img.rotate(4, { background: '#333' }));
  assert.deepEqual(pick(tilted), ['Atun claro giras pk6', 'Hacendado', '480 g', 450]);
  const dark = await label('atun-giras.jpg', (img) => img.modulate({ brightness: 0.5 }));
  assert.deepEqual(pick(dark), ['Atun claro giras pk6', 'Hacendado', '480 g', 450]);
  const small = await label('roscon.webp', (img) => img.resize(320));
  assert.equal(small.price, 850);
});

test('Etiqueta pequeña dentro de una foto grande de la estantería', async () => {
  const shelf = await label('atun-giras.jpg', (img) =>
    img.resize(864).extend({ top: 1000, bottom: 1000, left: 1000, right: 1136, background: '#463c37' }),
  );
  assert.equal(shelf.name, 'Atun claro giras pk6');
  assert.equal(shelf.price, 450);
});

