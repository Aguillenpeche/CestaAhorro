// Conservamos las palabras y su posición, nunca buscamos un producto en un catálogo externo.
export const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export const clean = (s) =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ');

// El TSV del lector permite separar columnas y reconocer un título partido en dos o tres líneas.
export function labelRows(text, tsv) {
  const groups = [];
  let row;
  for (const record of (tsv || '').split('\n')) {
    if (!record.startsWith('5\t')) continue;
    const c = record.split('\t');
    const word = clean(c[11]);
    if (!word) continue;
    const key = c.slice(1, 5).join('.');
    const left = +c[6],
      top = +c[7],
      w = +c[8],
      h = +c[9];
    if (!(w > 0 && h > 0)) continue;
    if (row?.key !== key || left - row.right > 2.8 * Math.max(h, row.bottom - row.top)) {
      row = { key, words: [], left, top, right: left + w, bottom: top + h };
      groups.push(row);
    }
    row.words.push({ word, confidence: +c[10], h });
    row.top = Math.min(row.top, top);
    row.left = Math.min(row.left, left);
    row.right = Math.max(row.right, left + w);
    row.bottom = Math.max(row.bottom, top + h);
  }
  if (!groups.length)
    return String(text || '')
      .split(/\r?\n/)
      .map((raw) => ({ raw: clean(raw) }))
      .filter((r) => r.raw);
  return groups.map(({ words, left, top, right, bottom }) => {
    const letters = words.filter((w) => /\p{L}{2}/u.test(w.word));
    const sizes = letters.map((w) => w.h).sort((a, b) => a - b);
    return {
      raw: words.map((w) => w.word).join(' '),
      confidence: letters.length ? letters.reduce((sum, w) => sum + w.confidence, 0) / letters.length : 0,
      height: sizes[Math.floor(sizes.length / 2)] || bottom - top,
      box: { left, top, right, bottom },
    };
  });
}
// La marca puede estar sola debajo del título y llevar a su lado el formato.
// Se ofrece por separado y nunca es suficiente para identificar el producto.
const hacendado = /\b[hn][aá]c[eé]n[\s-]*d[aá]d[oó0q]\b|\bhac[\s-]+endado\b|\bhacenda[\s-]+do\b/i;
export function separateBrand(rows) {
  let brand = '';
  // Etiquetas de estante: debajo del producto, en letra más pequeña, va "MARCA 480 g".
  // Esa línea es la marca y no debe confundirse con el nombre.
  for (let i = 1; i < rows.length && i < 4; i++) {
    const row = rows[i],
      prev = rows[i - 1];
    if (!row.packed || prev.packed || row.afterPrice || !row.height || !prev.height) continue;
    const code = fold(row.title);
    if (row.height > prev.height * (i === 1 && code.split(' ').length <= 3 ? 1.08 : 0.88)) continue;
    if (descriptor.test(code)) continue;
    if (!/[a-z]{3}/.test(code) || metadata.test(code) || /\b(?:peso|escurrido|neto|contenido)\b/.test(code)) continue;
    if (!productText(prev.title)) continue;
    brand = pretty(clean(row.title.replace(/[^\p{L}\d&'.\- ]/gu, ' ')));
    row.title = '';
    row.brandLine = true;
    break;
  }
  for (const row of rows) {
    if (!hacendado.test(row.title)) continue;
    brand = 'Hacendado';
    row.title = row.title.replace(hacendado, ' ').replace(/\bmarca\b/i, ' ');
  }
  return brand;
}
const chain =
  /^(?:(?:hipermercados?|supermercados?|super)\s+)?(?:mercadona|carrefour(?: market| express)?|lidl|aldi|eroski|alcampo|ahorra ?mas|dia(?: market| maxi)?|el corte ingles|hipercor|caprabo|consum|coviran|gadis|bonpreu|bonarea|condis|simply|bm|mas y mas|froiz|familia|supeco)$/;
const metadata =
  /^(?:origen|pais de origen|procedencia|producid[oa]|producto de|categoria|cat|tamano|clase|calibre|variedad|peso|contenido|cantidad|neto|escurrido|formato|envasado|envasador|fecha|consumir|consumo preferente|caducidad|validez|conserva(?:r|cion)|mantener|elaborado|fabricado|fabricante|comercializado|distribuido|ingredientes|contiene|alergenos|informacion nutricional|valor (?:energetico|nutricional)|puede contener|codigo|ean|lote|ref|referencia|articulo n|iva|con iva|sin iva|importe|total|precio|precios|pvp|unidad de medida|por (?:kg|litro|kilo|unidad|100)|el (?:kilo|kg|litro)|sale a|kilogramo|kilo|litro|euros?|espana|el kg sale|www|tel|cif|nif)\b/;
const ad =
  /^(?:(?:gran|super|en) )?(?:bajada(?: de precio)?|precio rebajado|rebajado|ofertas?|promocion|ahorras?|ahorro|antes|ahora|descuentos?|rebaja|dto|novedad|nuevo precio|valido|valida|vigencia|club|cupon|tarjeta|socios?|con (?:tu )?tarjeta|con (?:tu )?club|solo (?:con|para|hoy)|llevate|compra (?:mas|dos)|tu ahorro|la compra mas|siempre (?:precios|bajo)|segunda unidad|unidad gratis|hasta fin|frutas y verduras|supermercados?|hipermercados?)\b/;
const unit =
  /^(?:eur|kg|kgs?|kilos?|kilogramos?|g|grs?|gramos?|lt|l|ml|cl|litros?|ud|uds|unidades?|pack|bolsa|bote|bandeja|envase|botella|caja|paquete|paqs?|bric?k(?:il)?|bric|tarrina|tarro|lata|botellin|precio por unidad)(?: \d+)?$/;
const descriptor =
  /^(?:sin|con|de|del|al|en|y|a la|para|sabor|virgen|extra|natural(?:es)?|integral(?:es)?|desnatad[ao]|semi ?desnatad[ao]|entera|fresca?|zero|light|original|dulce|salado|suave|intenso|molido|tostado|frito|cocido|redondo|ecologic[oa]|bio|blanc[oa]|negro|negra|rulo|familiar|liquido|griego|troceado|laminado|filetes|entero|normal|clasico|clasica|congelad[oa]s?|0)\b/;
const endsInJoiner = /\b(?:a|con|sin|en|de|del|para|y|al|la|las|los|el)$/;
const pretty = (s) => {
  const t = clean(s).slice(0, 90);
  // El lector a veces mezcla una minúscula en un título en mayúsculas ("ATUn CLARO").
  const letters = t.match(/\p{L}/gu) || [];
  const upper = letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length;
  return t && upper >= letters.length * 0.7 ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t;
};
function productText(raw) {
  if (/^0\s*%\s*(?:m\.?\s*g\.?)?$/i.test(raw.trim())) return '0%';
  const title = clean(
    raw
      .replace(/\b(?:bric?k|bric|tarrina|paquete|botella|bandeja|envase|pa[qk]|pack)\s*$/i, '')
      .replace(/\b(?:https?:\/\/|www\.).*$/i, '')
      .replace(
        /\b(?:origen|procedencia|categor[ií]a|precio|pais de origen|peso (?:neto|escurrido)|lote|cod(?:igo)?|pvp|validez|oferta|antes|ahora|con tarjeta|iva incl(?:uido)?)\b.*$/i,
        '',
      )
      .replace(/\b(?:producto|nombre|descripci[oó]n)\s*:\s*/i, '')
      .replace(/(?:^|\s)\d{5,}\b/g, ' ')
      .replace(/\b(?:kg|g|kilos?|litros?|l|grs?|ud|uds|ml|euros?|eur)\s*\.?\s*$/i, '')
      .replace(/[^\p{L}\d%&'.+\-ºª/ ]/gu, ' ')
      .replace(/^[\s.:;º_*+,\-/]+|[\s.;,*_+\-/]+$/g, '')
      .replace(/^(?:\d{2,}\s+)+/, '')
      .replace(/(\p{Lu})0(?=\p{Lu})/gu, '$1O')
      .replace(/(\p{Lu})1(?=\p{Lu})/gu, '$1I'),
  );
  const code = fold(title);
  const count = title.match(/\p{L}/gu)?.length || 0;
  if (
    count < 3 ||
    count < title.length * 0.48 ||
    chain.test(code) ||
    metadata.test(code) ||
    ad.test(code) ||
    unit.test(code)
  )
    return '';
  if (
    /^(?:por|cada|el|las|los|del|del al|para|con|sin|iva|eco|cta|codigo de barras|unidad|hoy|tus|www|esp|net|incluido)$/.test(
      code,
    )
  )
    return '';
  return title;
}
function adjacent(a, b) {
  if (b.index !== a.index + 1 || a.packed || a.afterPrice !== b.afterPrice) return false;
  const joining = descriptor.test(b.code) || endsInJoiner.test(a.code) || a.title.endsWith('-');
  if (!a.box || !b.box)
    return joining || (a.code.split(' ').length <= 2 && b.code.split(' ').length <= 2 && !a.afterPrice);
  const taller = Math.max(a.height, b.height);
  const dy = b.box.top - a.box.bottom;
  const aligned = Math.min(
    Math.abs(a.box.left - b.box.left),
    Math.abs((a.box.left + a.box.right - b.box.left - b.box.right) / 2),
  );
  if (dy < -0.42 * taller || dy > 1.55 * taller || aligned > taller * 2.7) return false;
  const ratio = Math.min(a.height, b.height) / taller;
  return ratio >= (joining ? 0.5 : 0.73) && (joining || (a.confidence > 50 && b.confidence > 50));
}
function combine(a, b) {
  const title = a.title.endsWith('-') ? a.title.slice(0, -1) + b.title : a.title + ' ' + b.title;
  const box =
    a.box && b.box
      ? {
          left: Math.min(a.box.left, b.box.left),
          right: Math.max(a.box.right, b.box.right),
          top: a.box.top,
          bottom: b.box.bottom,
        }
      : null;
  return {
    ...a,
    title,
    box,
    score: Math.max(a.score, b.score) + (descriptor.test(b.code) || endsInJoiner.test(a.code) ? 14 : 7),
    confidence: Math.min(a.confidence, b.confidence),
  };
}
export function identify(rows) {
  const lines = [];
  for (const [index, row] of rows.entries()) {
    const title = productText(row.title);
    if (!title) continue;
    lines.push({ ...row, title, index, code: fold(title) });
  }
  const maxH = Math.max(1, ...lines.map((x) => x.height || 1));
  for (const line of lines) {
    const words = line.code.split(' ').length;
    line.score =
      25 +
      Math.min(words, 4) * 2 +
      (line.packed ? 4 : 0) -
      Math.min(line.index, 12) -
      (line.afterPrice ? 12 : 0) +
      (line.height ? Math.round((25 * line.height) / maxH) : 0) +
      Math.round(((line.confidence ?? 80) - 65) / 4) -
      (descriptor.test(line.code) ? 10 : 0) -
      (endsInJoiner.test(line.code) ? 8 : 0) -
      (words > 7 ? 8 : 0) -
      (/\d{3,}/.test(line.title) ? 9 : 0);
  }
  const ranks = lines.filter((x) => x.title !== '0%');
  for (let i = 1; i < lines.length; i++) {
    if (!adjacent(lines[i - 1], lines[i])) continue;
    const pair = combine(lines[i - 1], lines[i]);
    if (pair.title.length <= 90) ranks.push(pair);
    if (
      i > 1 &&
      adjacent(lines[i - 2], lines[i - 1]) &&
      (endsInJoiner.test(lines[i - 2].code) ||
        descriptor.test(lines[i].code) ||
        descriptor.test(lines[i - 1].code))
    ) {
      const triple = combine(lines[i - 2], pair);
      if (triple.title.length <= 90) ranks.push({ ...triple, score: Math.max(triple.score, pair.score + 5) });
    }
  }
  const choices = [];
  for (const x of ranks.sort((a, b) => b.score - a.score)) {
    const name = pretty(x.title);
    if (choices.some((t) => fold(t.name) === fold(name))) continue;
    choices.push({ name, score: x.score, box: x.box, confidence: x.confidence });
    if (choices.length >= 5) break;
  }
  return choices;
}
