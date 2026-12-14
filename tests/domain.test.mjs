import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listPlan,
  cents,
  productKey,
  byUnit,
  readLabel,
  empty,
  recent,
  record,
  shoppingText,
  mergeData,
  validEan,
} from '../web/domain.js';

test('La primera lista se abre vacía, sin tiendas ni precios', () => {
  const state = empty(),
    plan = listPlan(state);
  assert.deepEqual(state.items, []);
  assert.deepEqual(state.shops, []);
  assert.equal(plan.count, 0);
  assert.deepEqual(plan.groups, []);
  assert.equal(plan.total, 0);
});
test('La coma y el punto dan céntimos exactos', () => {
  assert.equal(cents('1,09 €'), 109);
  assert.equal(cents('1.9'), 190);
  assert.equal(cents('0.009'), null);
  assert.equal(cents('-4'), null);
});
test('Mismo envase en otras unidades, sin fusionar un lote ni otra marca', () => {
  assert.equal(productKey('Café Natural', '0,5 kg'), productKey('Cafe natural', '500g'));
  assert.notEqual(productKey('A', '2 x 500 g'), productKey('A', '1 kg'));
  assert.notEqual(productKey('A', '1 l'), productKey('B', '1 l'));
  assert.deepEqual(byUnit({ pack: '6 x 250 ml' }, { cents: 300 }), { base: 'l', cost: 200 });
});
test('La compra usa el menor precio vigente por tienda, no el mínimo histórico', () => {
  const item = { id: 'a', onList: true, qty: 3, prices: [] };
  const add = (shop, date, cents) => record(item, { id: shop + date + cents, shop, date, cents });
  add('Norte', '2026-01-02', 102);
  add('Sur', '2026-01-03', 120);
  add('norte', '2026-01-07', 130);
  add('Sur', '2026-01-01', 90);
  assert.equal(recent(item).length, 2);
  assert.equal(listPlan({ items: [item] }).total, 360);
  add('Sur', '2026-01-03', 180);
  assert.equal(item.prices.length, 4);
  assert.equal(listPlan({ items: [item] }).total, 390);
});
test('El ahorro se calcula frente a la cesta completa en una sola tienda', () => {
  const shops = ['Norte', 'Centro', 'Sur'];
  const items = [
    [96, 109, 102],
    [539, 575, 565],
    [199, 179, 192],
    [325, 299, 309],
    [165, 155, 135],
    [145, 152, 139],
  ].map((values, i) => ({
    id: 'p' + i,
    name: 'Producto ' + i,
    pack: '',
    qty: i === 0 ? 2 : 1,
    onList: true,
    bought: false,
    prices: values.map((cents, j) => ({ cents, shop: shops[j], date: '2026-01-01' })),
  }));
  const state = { ...empty(), maxShops: 0, shops, items };
  const plan = listPlan(state);
  assert.equal(plan.groups.length, 3);
  assert.equal(plan.total, 1483);
  assert.equal(plan.cheapestSingle.cost, 1544);
  assert.match(shoppingText(state), /14,83/);
  state.items.push({ id: 'm9', name: 'Otro', qty: 1, onList: true, prices: [] });
  assert.equal(listPlan(state).cheapestSingle, null);
  assert.equal(listPlan(state).missing, 1);
});
test('Reconoce el importe y el formato sin confundir €/kg con PVP', () => {
  const a = readLabel('ARROZ REDONDO 500 G\n1,29 €\n2,58 €/KG');
  assert.deepEqual([a.name, a.pack, a.price], ['Arroz redondo', '500 g', 129]);
  assert.equal(readLabel('1,45 €/l').price, null);
  assert.equal(readLabel('PAN INTEGRAL 500g\nPrecio por kg 2,50 €').price, null);
  assert.equal(readLabel('ACEITE VIRGEN EXTRA 0,75 L\n4,90 €').price, 490);
  assert.equal(readLabel('LECHE ENTERA 1L\n0 95 €').price, 95);
});
test('Con promociones o dos precios hace falta seleccionar uno', () => {
  assert.equal(readLabel('Leche 1L\n1,02 € \nClub 0,92 €').price, null);
  assert.equal(readLabel('CAFÉ 250g\n3,99 €\n2x1').price, null);
  assert.equal(readLabel('ARROZ 500 G\n1,49\n2,10').prices.length, 2);
});
test('Tolera errores comunes de la barra y el símbolo del euro', () => {
  const text = 'ARROZ REDONDO 500 G\n1,29 €\n2,58 €lkg';
  assert.equal(readLabel(text).price, 129);
  assert.equal(readLabel('HARINA 1 kg 1,05 €').price, 105);
  assert.equal(readLabel('AVENA 500 g 1€19').price, 119);
  assert.equal(readLabel('AVENA 750 g 2,10 € / kg').price, null);
});
test('Un precio por peso necesita confirmación de la unidad', () => {
  const r = readLabel('MANZANA GOLDEN\n2,10 €/kg');
  assert.equal(r.perUnit, true);
  assert.equal(r.pack, '1 kg');
  assert.equal(r.price, 210);
});

test('Con un límite de tiendas se elige la combinación que cubre más y cuesta menos', () => {
  const shops = ['Norte', 'Centro', 'Sur'];
  const rows = [
    [100, 90, 95],
    [200, 210, 150],
    [300, 280, null],
  ];
  const items = rows.map((values, i) => ({
    id: 'p' + i,
    name: 'P' + i,
    pack: '',
    qty: 1,
    onList: true,
    prices: values.flatMap((cents, j) => (cents ? [{ cents, shop: shops[j], date: '2026-01-01' }] : [])),
  }));
  const all = listPlan({ items, maxShops: 0 });
  assert.equal(all.total, 90 + 150 + 280);
  const one = listPlan({ items, maxShops: 1 });
  assert.deepEqual(one.groups.map((g) => g.shop), ['Centro']);
  assert.equal(one.total, 90 + 210 + 280);
  assert.equal(one.extra, 60);
  const two = listPlan({ items, maxShops: 2 });
  assert.equal(two.groups.length, 2);
  assert.equal(two.total, 90 + 150 + 280);
  assert.equal(two.extra, 0);
});
test('Los precios compartidos se suman sin borrar los propios y se emparejan por código', () => {
  const mine = {
    ...empty(),
    shops: ['Lidl Centro'],
    items: [{ id: 'a', name: 'Atún claro', pack: '3 x 80 g', ean: '8480000180551', qty: 1, onList: true, bought: false, prices: [{ id: 'x', shop: 'Lidl Centro', cents: 300, date: '2026-12-01' }] }],
  };
  const other = {
    shops: ['Mercadona Sur', 'lidl centro'],
    places: {},
    items: [
      { name: 'ATUN CLARO PK3', pack: '240 g', ean: '8480000180551', qty: 1, prices: [{ shop: 'Mercadona Sur', cents: 285, date: '2026-12-10' }, { shop: 'lidl centro', cents: 310, date: '2026-11-01' }] },
      { name: 'Leche', pack: '1 l', ean: '', qty: 1, prices: [{ shop: 'Mercadona Sur', cents: 97, date: '2026-12-10' }] },
    ],
  };
  const r = mergeData(mine, other);
  assert.deepEqual(r, { added: 2, created: 1 });
  assert.equal(mine.items[0].prices.length, 2);
  assert.equal(recent(mine.items[0])[0].shop, 'Mercadona Sur');
  assert.deepEqual(mine.shops, ['Lidl Centro', 'Mercadona Sur']);
});
test('Código EAN con dígito de control', () => {
  assert.ok(validEan('8480000180551'));
  assert.ok(!validEan('8480000180552'));
  assert.ok(validEan('96385074'));
});
test('Etiqueta de estante: marca debajo, precio tachado y precio por kilo escurrido', () => {
  const r = readLabel('ATUN CLARO GIRAS PK6\nHACENDADO 480 g\n4,50 €\n1 KILO P.N.E.: 12,50 €\n8480000180551 12');
  assert.equal(r.price, 450);
  assert.equal(r.ean, '8480000180551');
  assert.equal(r.rate.drained, true);
});
