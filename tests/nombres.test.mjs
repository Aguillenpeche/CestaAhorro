import test from 'node:test';
import assert from 'node:assert/strict';
import { readLabel } from '../web/domain.js';
import { needsReview } from '../web/scanner.js';
import { initialRegion, moveRegion } from '../web/recorte.js';

test('La marca nunca suplanta al producto aunque esté al lado del formato', () => {
  for (const name of ['HACENDADO', 'Hacendado', 'HACENDAD0', 'HACEN DADO']) {
    const r = readLabel('MERCADONA\nLECHE DESNATADA\n' + name + ' BRIK 1 L\n0,97 €');
    assert.deepEqual([r.name, r.brand, r.pack, r.price], ['Leche desnatada', 'Hacendado', '1 l', 97]);
    assert.ok(!r.choices.some((c) => /hacendado/i.test(c.name)));
  }
  assert.equal(readLabel('HACENDADO\nPAQUETE 1 KG\n1,30 €').name, '');
  assert.equal(readLabel('LECHE DESNATADA HACENDADO 1 L').name, 'Leche desnatada');
  assert.equal(readLabel('YOGUR NATURAL\nHACENDADO 6 x 125 g').name, 'Yogur natural');
});
test('Une el título y la variedad, no el origen, el supermercado ni el peso escurrido', () => {
  const texts = [
    ['LECHE\nSEMIDESNATADA\nHACENDADO\nORIGEN DE LA LECHE: ESPAÑA', 'Leche semidesnatada'],
    [
      'ALCAMPO\nATÚN CLARO\nEN ACEITE DE OLIVA\n3 x 80 g\nPESO ESCURRIDO 156 G',
      'Atún claro en aceite de oliva',
    ],
    ['FRUTAS Y VERDURAS\nTOMATE RAMA\nORIGEN ESPAÑA\nCALIBRE 23', 'Tomate rama'],
    ['SUPERMERCADOS DIA\nYOGUR GRIEGO\nNATURAL 4 x 125 g\n1,39 €', 'Yogur griego natural'],
    ['MERCADONA\nCAFÉ MOLIDO\nNATURAL 250 G\n3,75 €', 'Café molido natural'],
    ['OFERTA\nZUMO DE NARANJA\nSIN PULPA\nPRECIO POR LITRO', 'Zumo de naranja sin pulpa'],
    ['LECHE\nDESNATADA\nSIN LACTOSA\nHACENDADO 1 L', 'Leche desnatada sin lactosa'],
    ['QUESO FRESCO BATIDO\n0% M.G.\nHACENDADO 500 G', 'Queso fresco batido 0%'],
  ];
  for (const [label, name] of texts) assert.equal(readLabel(label).name, name, label);
});
test('La línea grande gana frente a un texto pequeño más largo, con coordenadas de la foto', () => {
  const tsv = [
    '5\t1\t1\t1\t1\t1\t10\t50\t200\t64\t91\tLECHE',
    '5\t1\t1\t1\t1\t2\t240\t50\t350\t64\t93\tDESNATADA',
    '5\t1\t2\t1\t1\t1\t10\t145\t350\t17\t96\tSELECCIÓN ESPECIAL DE LA CASA',
    '5\t1\t3\t1\t1\t1\t10\t180\t350\t22\t96\tHACENDADO',
  ].join('\n');
  const label = readLabel('', tsv);
  assert.equal(label.name, 'Leche desnatada');
  assert.deepEqual(label.choices[0].box, { left: 10, top: 50, right: 590, bottom: 114 });
  assert.equal(label.brand, 'Hacendado');
});
test('Dos columnas no se convierten en un solo nombre', () => {
  const tsv = [
    '5\t1\t1\t1\t1\t1\t12\t40\t200\t50\t94\tMANZANA',
    '5\t1\t1\t1\t1\t2\t560\t42\t160\t20\t92\tGARBANZOS',
  ].join('\n');
  assert.deepEqual(
    readLabel('', tsv).choices.map((c) => c.name),
    ['Manzana', 'Garbanzos'],
  );
});
test('Una etiqueta con solo la marca pide revisión. Las discrepancias de precio se detectan', () => {
  const a = { ...readLabel('HACENDADO 1 L\n0,97 €'), text: 'HACENDADO' };
  assert.ok(needsReview(a));
  assert.equal(readLabel('MANTEQUILLA 250 G\n2,09 € 10,76 €/kg').price, null);
  assert.equal(readLabel('MANTEQUILLA 250 G\n2,69 € 10,76 €/kg').price, 269);
});
test('Distingue los céntimos en alto y el precio por 100 g', () => {
  for (const text of ['1\n39 €', '1€\n39', '1³⁹ €', '1 y 3 9 €', '1, 39 €'])
    assert.equal(readLabel('PAN\n' + text).price, 139);
  const r = readLabel('PAN 500 g\n1,50 €\nPrecio por 100 g 0,30 €');
  assert.deepEqual([r.name, r.pack, r.prices], ['Pan', '500 g', [150]]);
  assert.equal(readLabel('LECHE DESNATADA 1 L\n0,95 €\n0,95\n€/l').price, 95);
});
test('El recuadro no puede salirse de la foto ni invertir sus lados', () => {
  const rect = initialRegion({ width: 500, height: 300 }, { left: 0, top: 0, right: 499, bottom: 299 });
  assert.deepEqual(rect, { l: 0, t: 0, r: 1, b: 1 });
  assert.deepEqual(moveRegion(rect, 'move', -1, 2), rect);
  for (const corner of ['tl', 'tr', 'bl', 'br'])
    for (const delta of [-2, 2]) {
      const { l, r, t, b } = moveRegion(rect, corner, delta, delta);
      assert.ok(l >= 0 && l < r && r <= 1 && t >= 0 && t < b && b <= 1);
    }
});
