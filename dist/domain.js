import { clean, fold, labelRows, separateBrand, identify } from './nombres.js';
export { clean, fold };

// Todos los importes del modelo se guardan en céntimos.
export const money = (n) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n / 100);
export const id = () => globalThis.crypto.randomUUID();
export function today(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function displayDate(s) {
  if (s === today()) return 'Hoy';
  return new Date(s + 'T12:00:00').toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: s.slice(0, 4) !== today().slice(0, 4) ? 'numeric' : undefined,
  });
}
export const stale = (s) => Date.parse(today()) - Date.parse(s) > 30 * 86400000;
export function cents(raw) {
  const txt = String(raw).replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(txt)) return null;
  const [whole, dec = ''] = txt.split('.');
  const val = Number(whole) * 100 + Number(dec.padEnd(2, '0'));
  return val > 0 ? val : null;
}
export function packInfo(raw) {
  const x = clean(raw)
    .toLowerCase()
    .replace(/,/g, '.')
    .match(
      /^(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|kilos?|gr?|grs|gramos?|ml|cl|l|lt|litros?|ud|u|uds|unidades?)\.?$/i,
    );
  if (!x || !Number(x[2]) || x[1] === '0') return null;
  const unit = x[3];
  const base = /^(k|g)/.test(unit) ? 'kg' : /^u/.test(unit) ? 'ud' : 'l';
  const scale = /^(g|ml)/.test(unit) ? 1000 : unit === 'cl' ? 100 : 1;
  const howMany = +(x[1] || 1);
  const each = Number((+x[2] / scale).toFixed(6));
  if (!each || !Number.isFinite(each * howMany)) return null;
  return { base, amount: each * howMany, key: howMany + 'x' + each + base };
}
export function productKey(name, pack) {
  return (
    fold(name) + '|' + (packInfo(pack)?.key ?? clean(pack).toLowerCase().replace(',', '.').replace(/\s/g, ''))
  );
}
export function byUnit(item, price) {
  const p = packInfo(item.pack);
  if (!p || !price) return null;
  return { base: p.base, cost: price.cents / p.amount };
}
export function recent(item) {
  const last = new Map();
  for (const entry of item.prices) {
    const key = fold(entry.shop);
    if (!last.has(key) || last.get(key).date <= entry.date) last.set(key, entry);
  }
  return [...last.values()].sort(
    (a, b) => a.cents - b.cents || b.date.localeCompare(a.date) || a.shop.localeCompare(b.shop, 'es'),
  );
}
export function record(item, price) {
  // Conservar días anteriores, corregir la última observación del mismo día.
  item.prices = item.prices.filter(
    (p) => p.id !== price.id && !(fold(p.shop) === fold(price.shop) && p.date === price.date),
  );
  item.prices.push(price);
}
function* combos(list, size, from = 0, chosen = []) {
  if (chosen.length === size) {
    yield chosen;
    return;
  }
  for (let i = from; i < list.length; i++) yield* combos(list, size, i + 1, [...chosen, list[i]]);
}
// Plan de compra. Con un límite de tiendas (1 o 2) se elige la combinación que cubre más
// productos y, a igualdad, la más barata: ahorrar céntimos no compensa ir a muchas tiendas.
export function listPlan(state, limit = state.maxShops || 0) {
  const items = state.items.filter((it) => it.onList);
  const options = items.map((it) => recent(it));
  const names = new Map();
  for (const p of options.flat()) names.set(fold(p.shop), p.shop);
  const shopsAll = [...names.values()];
  let allowed = null;
  if (limit && shopsAll.length > limit) {
    let best = null;
    for (const combo of combos(shopsAll, limit)) {
      const keys = new Set(combo.map(fold));
      let covered = 0,
        cost = 0;
      options.forEach((opts, i) => {
        const p = opts.find((v) => keys.has(fold(v.shop)));
        if (p) {
          covered++;
          cost += p.cents * items[i].qty;
        }
      });
      if (!best || covered > best.covered || (covered === best.covered && cost < best.cost))
        best = { combo, covered, cost };
    }
    allowed = new Set(best.combo.map(fold));
  }
  const groups = new Map();
  let total = 0,
    missing = 0,
    bought = 0,
    freeTotal = 0,
    elsewhere = 0;
  let cheapestSingle = null;
  items.forEach((it, i) => {
    const cheapest = options[i][0];
    const price = allowed ? options[i].find((v) => allowed.has(fold(v.shop))) : cheapest;
    const key = price ? fold(price.shop) : '';
    const value = (price?.cents ?? 0) * it.qty;
    if (!groups.has(key)) groups.set(key, { shop: price?.shop || '', lines: [], total: 0 });
    const group = groups.get(key);
    const outside = !price && cheapest ? cheapest : null;
    group.lines.push({ it, price, alternatives: options[i].length, outside });
    group.total += value;
    total += value;
    if (price && cheapest) freeTotal += cheapest.cents * it.qty;
    if (!price) missing++;
    if (outside) elsewhere++;
    if (it.bought) bought++;
  });
  // Solo tiendas que permiten valorar la cesta entera sirven de referencia.
  for (const shop of shopsAll) {
    const match = options.map((prices) => prices.find((v) => fold(v.shop) === fold(shop)));
    if (match.some((v) => !v)) continue;
    const cost = match.reduce((t, v, i) => t + v.cents * items[i].qty, 0);
    if (!cheapestSingle || cost < cheapestSingle.cost) cheapestSingle = { shop, cost };
  }
  return {
    groups: [...groups.values()].sort(
      (a, b) => Number(!a.shop) - Number(!b.shop) || a.shop.localeCompare(b.shop, 'es'),
    ),
    total,
    missing,
    elsewhere,
    bought,
    count: items.length,
    cheapestSingle,
    limit: allowed ? limit : 0,
    shopCount: shopsAll.length,
    // Lo que se deja de ahorrar por limitar las tiendas (solo productos con precio en el plan).
    extra: allowed ? total - freeTotal : 0,
  };
}
export const daysAgo = (s) => Math.round((Date.parse(today()) - Date.parse(s)) / 86400000);
export function ageText(s) {
  const d = daysAgo(s);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d < 60 ? 'hace ' + d + ' días' : 'hace ' + Math.round(d / 30) + ' meses';
}
// Une los precios que comparte otra persona sin borrar los propios.
// Los productos se emparejan por código de barras y, si no hay, por nombre y formato.
export function mergeData(state, other) {
  let added = 0,
    created = 0;
  for (const s of other.shops) if (!state.shops.some((t) => fold(t) === fold(s))) state.shops.push(s);
  const shopName = (s) => state.shops.find((t) => fold(t) === fold(s)) || s;
  for (const [k, v] of Object.entries(other.places || {})) state.places[k] ||= v;
  for (const it of other.items) {
    let target =
      (it.ean && state.items.find((x) => x.ean === it.ean)) ||
      state.items.find((x) => productKey(x.name, x.pack) === productKey(it.name, it.pack));
    if (!target) {
      target = { name: it.name, pack: it.pack, ean: it.ean || '', id: id(), onList: false, qty: 1, bought: false, prices: [] };
      state.items.push(target);
      created++;
    }
    if (!target.ean && it.ean) target.ean = it.ean;
    for (const p of it.prices) {
      const shop = shopName(p.shop);
      if (target.prices.some((q) => fold(q.shop) === fold(shop) && q.date >= p.date)) continue;
      target.prices.push({ ...p, id: id(), shop, shared: true });
      added++;
    }
  }
  return { added, created };
}
export function distance(a, b) {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return 6371000 * Math.hypot(x, (b.lat - a.lat) * r);
}
const RXPACK =
  /(?<![\d.,])(?:\d+\s*[x×]\s*)?\d+(?:[,.]\d+)?\s*(?:kg|kilos?|grs?|g|gramos?|ml|cl|lt|litros?|l|uds?|u|unidades?)\b/i;
const OFFER =
  /\b(tarjeta|club|socio|antes|ahora|oferta|descuento|promocion|ahorro|segunda|llevate|2a|dto|[23]\s*x\s*[12])\b/;
const amount = /(?<![\d.,])(?:(\d{1,4})\s*[,\.·]\s*(\d{2})|(\d{1,4})\s+(\d{2})\s*€|(\d{1,4})\s*€)(?!\d)/g;
const rateBefore =
  /(?:\/\s*(?:kg|g|l|ml|uds?)|p\.?\s*n\.?\s*e\.?|(?:kilo(?:gramo)?|kg|litro|precio por unidad|(?:por|cada|\/)\s*100\s*(?:g|ml))\s*(?:sale\s+)?a?)\s*[:=]?\s*$/i;

function joinAmounts(rows) {
  const result = [];
  for (const row of rows) {
    const prev = result.at(-1);
    // Algunos carteles imprimen los céntimos en alto y el OCR los lee aparte.
    if (
      prev &&
      /^\d{1,3}\s*[,€.]?$/.test(prev.raw) &&
      /^\d{2}\s*€?(?:\s*\/.*)?$/.test(row.raw) &&
      (prev.raw.endsWith('€') || /[,.]$/.test(prev.raw) || row.raw.includes('€'))
    ) {
      prev.raw =
        prev.raw.match(/\d+/)[0] + ',' + row.raw.slice(0, 2) + ' €' + row.raw.slice(2).replace('€', '');
    } else if (prev && /^(?:€\s*)?\/\s*(?:kg|l|ud|litro|100)/i.test(row.raw) && /\d\s*€?$/.test(prev.raw)) {
      prev.raw += ' ' + row.raw.replace(/^€/, '');
    } else result.push({ ...row });
  }
  return result;
}
export function readLabel(text, tsv) {
  const rows = joinAmounts(labelRows(text, tsv));
  const prices = [],
    rates = [],
    heights = new Map(),
    codes = [];
  let pack = '',
    promo = false,
    perUnit = false;
  rows.forEach((row, index) => {
    const str = row.raw
      .replace(/€\s*\/\s*\|/g, '€/l')
      .replace(/[|]/g, ' ')
      .replace(/(\d)[’'](?=\d)/g, '$1,')
      .replace(/€\s*[lIi1]\s*(?=kg\b|litro\b|l\b|uds?\b)/gi, '€/')
      .replace(/(\d)\s*€\s*(\d{2})(?![\d.,])/g, '$1,$2 €')
      .replace(/\b[Oo](?=[,.]\d\d\b)/g, '0')
      .replace(/(\d)([⁰¹²³⁴⁵⁶⁷⁸⁹]{2})/g, (_, n, d) => n + ',' + d.normalize('NFKC'))
      .replace(/\b[Oo](?=\s+y\s*\d)/g, '0')
      .replace(/\b[lI](?=\s+y\s*\d)/g, '1')
      .replace(/(\d)\s+y\s*(\d)\s*(\d)(?=\s*€)/gi, '$1,$2$3')
      .replace(/(\d)\s*mi\b/gi, '$1 ml')
      .replace(/\b(BRIC?K|BRIC)\s*(?:I|1)\s*L\b/gi, '$1 1 L')
      .replace(/(\d)g9\b/gi, '$1g');
    if (OFFER.test(fold(str)) || /(?:[1-9]\d*|-\s*\d+)\s*%/.test(str.replace(/\b\d+[.,]\d+\s*%/g, '')))
      promo = true;
    const matched = str.match(RXPACK);
    const packed =
      !!matched &&
      !/^\s*(?:\.?\s*p\.?\s*n\.?\s*e\.?)?\s*:/i.test(str.slice(matched.index + matched[0].length)) &&
      !/(?:€\s*\/|\/|\bpor\b|cada|kilo a|litro a|^\s*€|peso escurrido)/i.test(str.slice(0, matched.index));
    if (!pack && packed)
      pack = clean(
        matched[0]
          .toLowerCase()
          .replace(/\s*[x×]\s*/i, ' x ')
          .replace(/(\d)([a-wyz])/i, '$1 $2')
          .replace('.', ','),
      );
    row.afterPrice = prices.length > 0;
    row.packed = packed;
    row.title = str
      .replace(RXPACK, ' ')
      .replace(amount, ' ')
      .replace(/(?:€|\/\s*(?:kg|l|ud)\b).*$/i, '');
    for (const m of str.matchAll(amount)) {
      const after = str.slice(m.index + m[0].length);
      const before = str.slice(0, m.index);
      const val = cents((m[1] || m[3] || m[5]) + '.' + (m[2] || m[4] || '00'));
      if (!val || /\d\s+y\s*[oOe. ]*$/i.test(before)) continue;
      const measured = after.match(/^\s*(?:€|eur(?:os?)?)?\s*\/\s*(kg|l|litro|ud)\b/i);
      if (measured) rates.push({ cents: val, base: measured[1].toLowerCase().replace('litro', 'l') });
      if (
        /^\s*(?:(?:€|eur(?:os?)?)\s*)?(?:\/|por\b|al\s+(?:kilo|litro)|el\s+(?:kilo|litro)|kg\b|g\b|l\b|ml\b|cl\b|uds?\b|%)/i.test(
          after,
        )
      )
        continue;
      if (rateBefore.test(before) && !/\d\s*(?:kg|l)\s*$/i.test(before)) {
        if (!/\/\s*(?:g|ml|uds?)|100|unidad/i.test(before))
          rates.push({
            cents: val,
            base: /litro|\/\s*l\b/i.test(before) ? 'l' : 'kg',
            drained: /p\.?\s*n\.?\s*e|escurrido/i.test(before),
          });
        continue;
      }
      if (
        index &&
        !before.trim() &&
        rateBefore.test(rows[index - 1].raw) &&
        !/\d\s*(?:kg|l)\s*$/i.test(rows[index - 1].raw)
      )
        continue;
      if (!prices.includes(val)) prices.push(val);
      heights.set(val, Math.max(heights.get(val) || 0, row.height || 0));
    }
    // Precio por kilo o litro con tres decimales ("1 KILO: 10,625 €").
    const fine = str.match(/(?:kilo|kg|litro|\bl\b)[^\d]{0,14}(\d{1,4})[,.](\d{3})\s*(?:€|e\b|eur)/i);
    if (fine) rates.push({ cents: Number(fine[1]) * 100 + Number(fine[2]) / 10, base: /litro|\bl\b/i.test(str) ? 'l' : 'kg' });
    for (const m of row.raw.matchAll(/(?<!\d)(\d{13}|\d{8})(?!\d)/g)) if (validEan(m[1])) codes.push(m[1]);
  });
  // Si hay varios importes, el precio del envase es el de letra claramente más grande
  // (el tachado de "antes" y el precio por kilo van en letra pequeña).
  if (prices.length > 1) {
    const sorted = [...prices].sort((a, b) => (heights.get(b) || 0) - (heights.get(a) || 0));
    const [big, next] = sorted.map((v) => heights.get(v) || 0);
    if (big && big >= next * 1.4) prices.splice(0, prices.length, sorted[0]);
  }
  const brand = separateBrand(rows);
  const choices = identify(rows);
  const name = choices[0]?.name || '';
  if (name && !pack && !prices.length && rates.length === 1) {
    perUnit = true;
    pack = '1 ' + rates[0].base;
    prices.push(rates[0].cents);
  }
  const unit = packInfo(pack);
  const mismatch =
    !!unit &&
    prices.length === 1 &&
    rates.some(
      (rate) =>
        !rate.drained &&
        rate.base === unit.base && Math.abs(rate.cents * unit.amount - prices[0]) > Math.max(1, unit.amount),
    );
  const rate = rates.find((r) => !unit || r.base === unit.base) || rates[0] || null;
  return {
    ean: codes[0] || '',
    rate,
    perUnit,
    name,
    brand,
    choices,
    mismatch,
    pack: pack.slice(0, 30),
    prices,
    promo,
    price: prices.length === 1 && !promo && !mismatch ? prices[0] : null,
  };
}
export function validEan(code) {
  if (!/^(?:\d{8}|\d{12,13})$/.test(code) || /^0+$/.test(code)) return false;
  const digits = code.padStart(13, '0').split('').map(Number);
  const sum = digits.slice(0, 12).reduce((t, d, i) => t + d * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}
export const empty = () => ({ version: 2, items: [], shops: [], preferred: '', maxShops: 2, gps: false, places: {} });
export function shoppingText(state) {
  const plan = listPlan(state);
  return [
    'Mi lista de la compra',
    ...plan.groups.flatMap((g) => [
      '',
      g.shop ? g.shop + ' · ' + money(g.total) : 'Sin precio',
      ...g.lines.map(
        ({ it, price }) =>
          (it.bought ? '✓ ' : '☐ ') +
          it.qty +
          ' × ' +
          it.name +
          (it.pack ? ' (' + it.pack + ')' : '') +
          (price ? ' · ' + money(price.cents * it.qty) : ''),
      ),
    ]),
    '',
    (plan.missing ? 'Subtotal' : 'Total estimado') + ' · ' + money(plan.total),
    plan.missing ? plan.missing + ' sin precio' : '',
  ]
    .join('\n')
    .trim();
}
