import { isInstalled, hasPrompt, promptInstall, offline } from './pwa.js';
import {
  fold,
  clean,
  money,
  cents,
  displayDate,
  today,
  stale,
  validEan,
  productKey,
  byUnit,
  recent,
  ageText,
  daysAgo,
  mergeData,
  distance,
  record,
  listPlan,
  shoppingText,
  id,
  empty,
} from './domain.js';
import { esc, icon, button, circle, info, blank, options, market, food } from './ui.js';
import { initialRegion, selectName } from './recorte.js';
import { picture, scan, stopReading, needsReview, barcodes } from './scanner.js';

const $ = (sel) => document.querySelector(sel);
const main = $('#app'),
  modal = $('#modal');
document.querySelectorAll('[data-icon]').forEach((n) => (n.outerHTML = icon(n.dataset.icon)));
const KEY = 'cesta-ahorro-1:' + new URL('./', location.href).pathname;
let state = empty(),
  stored = true,
  tab = 'lista',
  query = '',
  filter = '',
  shopToOpen = '',
  toastTimer;
let job = 0,
  reading = false,
  nextId = '',
  photo = null,
  editor = null;
try {
  const raw = localStorage.getItem(KEY);
  if (raw) state = validate(JSON.parse(raw));
} catch {
  stored = false;
}
const lookup = (key) => state.items.find((x) => x.id === key);
const asCount = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const productTitle = (item) => item.name + (item.pack ? ' · ' + item.pack : '');
const unitText = (it, price) => {
  const u = byUnit(it, price);
  return u ? money(Math.round(u.cost)) + '/' + u.base : '';
};
const tag = (label) => `<span class="pill">${esc(label)}</span>`;
const listBtn = (text = 'Añadir a mano') => button('manual', text, 'plus', 'button light');
const scanBtn = () => button('scan', 'Escanear etiqueta', 'camera', 'button primary');
const tools = () => `<div class="actions">${scanBtn()}${listBtn()}</div>`;
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    stored = true;
  } catch {
    stored = false;
  }
  render();
}
function notify(text) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.textContent = text;
  t.classList.add('visible');
  toastTimer = setTimeout(() => t.classList.remove('visible'), 3100);
}
function cancelRead() {
  ++job;
  if (reading) stopReading();
  reading = false;
}
function close() {
  cancelRead();
  photo = null;
  editor = null;
  nextId = '';
  modal.close();
  modal.replaceChildren();
}
function sheet(heading, body) {
  modal.innerHTML = `<header class="sheethead"><h2 id="modal-title">${esc(heading)}</h2>${circle('close', 'Cerrar', 'x')}</header><div class="sheetbody">${body}</div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  modal.querySelector('.sheethead button').focus({ preventScroll: true });
}
modal.addEventListener('cancel', (e) => {
  e.preventDefault();
  close();
});
modal.addEventListener('click', (event) => {
  if (event.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      event.clientY < r.top ||
      event.clientY > r.bottom ||
      event.clientX < r.left ||
      event.clientX > r.right
    )
      close();
  }
});
function page() {
  if (modal.open) close();
  tab = ['precios', 'tiendas'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'lista';
  query = '';
  filter = shopToOpen;
  shopToOpen = '';
  document
    .querySelectorAll('[data-tab]')
    .forEach((a) =>
      a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
    );
  document.title = { lista: 'Mi lista', precios: 'Precios', tiendas: 'Tiendas' }[tab] + ' · Cesta Ahorro';
  render();
  window.scrollTo(0, 0);
}
function render() {
  main.innerHTML =
    (!stored
      ? info(
          'El navegador no ha podido guardar los cambios. Descarga una copia en Ajustes antes de cerrar.',
          'warn',
        )
      : '') + (tab === 'lista' ? home() : tab === 'precios' ? prices() : shops());
}
// Cesta Clara se publica en el mismo dominio: sus datos se pueden copiar sin archivos.
const claraKey = () => {
  try {
    return Object.keys(localStorage).find((k) => k.startsWith('cesta-clara-1:'));
  } catch {
    return '';
  }
};
function home() {
  const plan = listPlan(state);
  const installation = `<div class="installrow">${button('installation', isInstalled() ? 'Uso sin conexión' : 'Instalar en el móvil', 'smartphone', 'link')}</div>`;
  const banner = `<section class="banner">
    <div><h1>Mi lista de la compra</h1>
    <p>Escanea etiquetas y compara los precios que guardes de cada supermercado.</p></div>
    <img alt="" class="basket" src="./basket.svg" width="430" height="280">
    ${tools()}
  </section>`;
  if (!plan.count)
    return (
      banner +
      blank(
        'Tu lista está vacía',
        state.items.length
          ? 'Recupera productos guardados en Precios o añade uno nuevo.'
          : 'Los productos que añadas se agruparán por supermercado.',
        state.items.length
          ? button('catalog', 'Ver mis precios', 'tags', 'button light')
          : claraKey()
            ? button('import-clara', 'Traer mis datos de Cesta Clara', 'archive-restore', 'button light')
            : '',
      ) +
      installation
    );
  const saving = plan.cheapestSingle?.cost - plan.total;
  const limits = [
    [1, '1 tienda'],
    [2, '2 tiendas'],
    [0, 'Todas'],
  ];
  const chooser =
    plan.shopCount > 1
      ? `<div class="limits" role="group" aria-label="Número máximo de tiendas"><span>Máximo</span>${limits
          .map(([n, label]) =>
            button('limit', label, '', 'chip' + ((state.maxShops || 0) === n ? ' on' : ''), n, `aria-pressed="${(state.maxShops || 0) === n}"`),
          )
          .join('')}</div>`
      : '';
  const tradeoff = plan.limit
    ? plan.extra > 0
      ? `<p class="fieldhint tradeoff">${icon('route', 17)} Yendo a todas las tiendas ahorrarías ${money(plan.extra)} más${plan.elsewhere ? ' y tendrías ' + asCount(plan.elsewhere, 'producto', 'productos') + ' que aquí no hay' : ''}.</p>`
      : plan.elsewhere
        ? `<p class="fieldhint tradeoff">${icon('route', 17)} ${asCount(plan.elsewhere, 'producto solo tiene', 'productos solo tienen')} precio en otras tiendas.</p>`
        : `<p class="fieldhint tradeoff">${icon('check', 17)} Con ${plan.limit === 1 ? 'una tienda' : 'dos tiendas'} pagas lo mismo que recorriéndolas todas.</p>`
    : '';
  const recap = `<div class="summary">
    <div class="sleft"><span class="total-label">${plan.missing ? 'Subtotal' : 'Total estimado'}</span><b class="total">${money(plan.total)}</b></div>
    ${saving > 0 ? `<span class="saving">${icon('trending-down', 19)}<span><b>Ahorras ${money(saving)}</b> frente a comprarlo todo en ${esc(plan.cheapestSingle.shop)}</span></span>` : `<span class="muted">${plan.elsewhere ? asCount(plan.elsewhere, 'producto solo está', 'productos solo están') + ' en otras tiendas' : plan.missing ? asCount(plan.missing, 'producto sin precio', 'productos sin precio') : plan.cheapestSingle && state.shops.length > 1 ? 'Mejor precio registrado por producto' : 'Según los precios que has guardado'}</span>`}
    ${circle('share', 'Compartir lista', 'share-2', '', 'round outline')}
  </div>`;
  return (
    banner +
    `<div class="section-title">
    <div class="title-group"><h2>Por supermercado</h2>${tag(asCount(plan.count, 'producto', 'productos'))}</div>
    ${circle('list-menu', 'Opciones de la lista', 'ellipsis-vertical')}
  </div>
  ${chooser}${recap}${tradeoff}
  <section class="stores grid-${Math.min(3, plan.groups.length)}">${plan.groups.map(groupCard).join('')}</section>
  <div class="footnote"><span>${icon('check-check', 19)} ${plan.bought} de ${plan.count} en la cesta</span>${plan.bought ? button('remove-bought', 'Quitar comprados', '', 'link') : button('catalog', 'Ver todos los precios', '', 'link')}</div>` +
    installation
  );
}
function groupCard(g) {
  return `<article class="card storecard"><div class="storehead">${market(g.shop, state.shops.indexOf(g.shop))}<h3>${esc(g.shop || (g.lines.some((l) => l.outside) ? 'En otras tiendas' : 'Sin precio'))}</h3><b>${g.shop ? money(g.total) : '—'}</b></div>
  ${g.lines
    .map(({ it, price, alternatives, outside }) => {
      const foot = [
        it.qty > 1 ? it.qty + ' × ' + moneyOrUnit(price) : '',
        it.pack,
        unitText(it, price),
        outside ? 'Más barato en ' + outside.shop + ' · ' + money(outside.cents) : '',
        price && stale(price.date) ? 'Precio de ' + ageText(price.date) : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<div class="item ${it.bought ? 'bought' : ''}">
    <button class="tick" role="checkbox" aria-label="En la cesta, ${esc(it.name)}" aria-checked="${it.bought}" data-do="tick" data-id="${esc(it.id)}"><span>${icon('check', 15)}</span></button>
    <button class="line" data-do="detail" data-id="${esc(it.id)}">${food(it.name)}<span class="text"><strong>${esc(it.name)}</strong><small class="${price && stale(price.date) ? 'old' : ''}">${esc(foot || (!price ? 'Anotar precio' : asCount(alternatives, 'tienda', 'tiendas')))}</small></span><b>${price ? money(price.cents * it.qty) : icon('plus', 18)}</b></button></div>`;
    })
    .join('')}</article>`;
}
const moneyOrUnit = (price) => (price ? money(price.cents) : 'ud');
function prices() {
  return `<section class="section-title page-heading"><div><h1>Mis precios</h1><p>El último precio guardado de cada producto por tienda.</p></div>${tools()}</section>
  <div class="filters"><label class="search">${icon('search')}<input id="query" type="search" value="${esc(query)}" aria-label="Buscar producto" placeholder="Buscar producto"></label>
  <select id="shop-filter" aria-label="Filtrar por supermercado"><option value="">Todas las tiendas</option>${state.shops.map((s) => `<option ${filter === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
  <section id="results">${results()}</section>`;
}
function results() {
  const rows = state.items
    .filter(
      (it) =>
        fold(productTitle(it)).includes(fold(query)) && (!filter || it.prices.some((p) => p.shop === filter)),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (!rows.length)
    return blank(
      state.items.length ? 'Sin resultados' : 'Aún no has anotado precios',
      state.items.length
        ? 'Busca otro nombre o cambia la tienda.'
        : 'Escanea una etiqueta o añade a mano el primer precio.',
      state.items.length ? button('reset', 'Quitar filtros', '', 'button light') : '',
      'tags',
    );
  return `<div class="card catalog">${rows
    .map((it) => {
      const all = recent(it),
        best = all[0],
        p = filter ? all.find((v) => v.shop === filter) : best;
      return `<div class="item"><button class="line" data-do="detail" data-id="${esc(it.id)}">${food(it.name)}<span class="text">
    <strong>${esc(productTitle(it))}</strong><small class="${p && stale(p.date) ? 'old' : ''}">${p ? esc(p.shop + ' · ' + ageText(p.date)) : 'Pendiente de precio'}${p && stale(p.date) ? ' · Revisar' : ''}</small></span>
    <span class="right"><b>${p ? money(p.cents) : '—'}</b><small>${unitText(it, p)}</small></span></button>
    ${circle('on-list', it.onList ? 'Quitar de la lista' : 'Añadir a la lista', it.onList ? 'check' : 'plus', it.id, it.onList ? 'round active' : 'round outline')}</div>`;
    })
    .join('')}</div>`;
}
function shops() {
  return `<section class="section-title page-heading"><div><h1>Mis tiendas</h1><p>Elige tu tienda actual para las próximas etiquetas.</p></div>${button('add-shop', 'Nueva tienda', 'plus', 'button primary')}</section>
  ${
    !state.shops.length
      ? blank(
          'Añade tu primer supermercado',
          'Puedes distinguir dos tiendas de la misma cadena indicando el barrio o el municipio.',
          '',
          'store',
        )
      : `<div class="stores grid-3">${state.shops
          .map((s, i) => {
            const items = state.items.filter((it) => it.prices.some((p) => p.shop === s));
            const cheapest = items.filter((it) => {
              const a = recent(it);
              return a.length > 1 && a.some((v) => v.shop === s && v.cents === a[0].cents);
            }).length;
            return `<article class="card shop-card"><div class="storehead">${market(s, i)}<h3>${esc(s)}</h3>${circle('edit-shop', 'Editar tienda', 'pencil', i)}</div>
      <p>${asCount(items.length, 'producto', 'productos')} · ${cheapest} con el mejor precio entre varias tiendas</p>
      <div class="shop-actions">${state.preferred === s ? tag('Tienda actual') : button('prefer', 'Elegir tienda', '', 'link', i)}${items.length ? button('see-shop', 'Ver precios', '', 'link', i) : button('erase-shop', 'Eliminar', '', 'link danger', i)}</div></article>`;
          })
          .join('')}</div>`
  }`;
}
function detail(key) {
  const item = lookup(key);
  if (!item) return;
  const all = recent(item),
    first = all[0];
  const unit = byUnit(item, first);
  const more = unit
    ? state.items.filter(
        (other) =>
          other.id !== key &&
          fold(other.name) === fold(item.name) &&
          byUnit(other, recent(other)[0])?.base === unit.base,
      )
    : [];
  const previous = item.prices.filter((p) => !all.includes(p)).sort((a, b) => b.date.localeCompare(a.date));
  const priceLine = (p, old = false) => `<div class="price-row"><div class="grow">
    <strong>${esc(p.shop)}</strong><small class="${stale(p.date) ? 'old' : ''}">${displayDate(p.date)}${daysAgo(p.date) > 1 ? ' · ' + ageText(p.date) : ''}${p.shared ? ' · Compartido' : ''}${p.loc ? ' · ' + icon('map-pin', 12) : ''}</small></div>
    ${!old && all.length > 1 && p.cents === first.cents ? tag('Mejor precio') : ''}<div class="right"><b>${money(p.cents)}</b><small>${unitText(item, p)}</small></div>
    ${circle('edit-price', 'Editar precio de ' + p.shop, 'pencil', key, 'round').replace('data-do=', `data-price="${esc(p.id)}" data-do=`)}</div>`;
  sheet(
    'Comparar precios',
    `<div class="product-intro">${food(item.name)}<div class="grow"><h3>${esc(item.name)}</h3><small>${esc([item.pack || 'Sin formato', item.ean ? 'EAN ' + item.ean : ''].filter(Boolean).join(' · '))}</small></div>
    ${item.onList ? `<div class="stepper">${circle('less', 'Una unidad menos', 'minus', key)}<b>${item.qty}</b>${circle('more', 'Una unidad más', 'plus', key)}</div>` : ''}</div>
    ${all.length ? all.map((p) => priceLine(p)).join('') : '<p>Aún no hay precios guardados.</p>'}
    ${all.length === 1 ? info('Añade el precio de otra tienda para comparar.') : ''}
    ${
      more.length
        ? `<h3 class="subtitle">Otros formatos</h3>${more
            .map((it) => {
              const p = recent(it)[0];
              return `<button type="button" class="price-row full" data-do="detail" data-id="${esc(it.id)}"><span class="text"><strong>${esc(it.pack)}</strong><small>${esc(p.shop)} · ${money(p.cents)}</small></span><b>${unitText(it, p)}</b></button>`;
            })
            .join('')}`
        : ''
    }
    ${previous.length ? `<details><summary>Precios anteriores (${previous.length})</summary>${previous.map((p) => priceLine(p, true)).join('')}</details>` : ''}
    <div class="actions block">${button('scan', 'Escanear precio', 'camera', 'button primary', key)}${button('manual', 'Anotar precio', 'plus', 'button light', key)}</div><div class="actionstrip">${button('on-list', item.onList ? 'Quitar de la lista' : 'Añadir a la lista', item.onList ? 'minus' : 'plus', 'link', key)}${button('rename', 'Editar producto', 'pencil', 'link', key)}</div>`,
  );
}

function scanDialog(key) {
  nextId = key;
  const item = lookup(key);
  sheet(
    'Escanear etiqueta',
    `<p class="lead">${item ? 'Añade otro precio para ' + esc(productTitle(item)) + '. ' : ''}Encuadra una sola etiqueta de frente. Acércate hasta que se vean bien el nombre, el formato y el precio.</p>
  <div class="stack">${button('camera', 'Hacer una foto', 'camera', 'button primary')}${button('gallery', 'Elegir foto de la galería', 'image', 'button light')}
  ${button('barcode', 'Leer el código de barras del envase', 'scan-barcode', 'button light', key)}
  ${button('manual', 'Anotar a mano', 'pencil', 'link centered', key)}</div>
  <p class="privacy">${icon('lock-keyhole', 17)} La foto se lee en este dispositivo y la app no la guarda.</p>`,
  );
}
// Foto del código de barras del envase: identifica el producto aunque cada tienda lo llame distinto.
async function readCode(file) {
  const token = ++job;
  const key = nextId;
  sheet('Leyendo el código', `<p id="progress-text" role="status">Buscando el código de barras…</p><progress></progress>`);
  try {
    const canvas = await picture(file);
    const [code] = await barcodes(canvas);
    if (token !== job) return;
    if (!code) {
      sheet(
        'No se ve el código',
        info('Acerca el móvil hasta que el código de barras ocupe buena parte de la foto, sin reflejos.', 'warn') +
          `<div class="stack">${button('barcode', 'Probar otra vez', 'scan-barcode', 'button primary', key)}${button('manual', 'Anotar a mano', 'pencil', 'button light', key)}</div>`,
      );
      return;
    }
    const known = state.items.find((it) => it.ean === code);
    const current = lookup(key);
    if (current && !current.ean && !known) {
      current.ean = code;
      save();
      notify('Código ' + code + ' asociado a ' + current.name);
      detail(current.id);
    } else if (known) {
      notify('Producto encontrado por su código');
      detail(known.id);
    } else editForm('', '', { ean: code, choices: [], prices: [], fromCode: true });
  } catch (error) {
    if (token === job) sheet('No se pudo leer', info(error.message, 'warn'));
  }
}
async function readPhoto(file) {
  const token = ++job;
  reading = true;
  const key = nextId;
  sheet(
    'Leyendo etiqueta',
    `<div id="preview"></div><p id="progress-text" role="status">Abriendo la imagen…</p><progress max="100" value="0"></progress>
    <p class="muted">La primera vez se descarga el lector en español. Puede tardar unos segundos.</p>
    ${button('abort', 'Introducir precio a mano', 'pencil', 'button light full', key)}`,
  );
  function progress(msg, value) {
    if (token !== job) return;
    $('#progress-text').textContent = msg;
    $('progress').value = value;
  }
  let source;
  try {
    source = await picture(file);
    if (token !== job) return;
    photo = source;
    $('#preview').append(photo);
    const data = await scan(photo, progress);
    if (token !== job) return;
    reading = false;
    editForm(key, '', data);
  } catch (error) {
    if (token !== job) return;
    reading = false;
    editForm(key, '', {
      error: source
        ? 'No se ha podido leer la etiqueta. Comprueba la conexión o anota los datos a mano.'
        : error.message,
    });
  }
}
// Ajustar el nombre nunca modifica el precio, el formato ni la tienda.
function nameEditor(field, read) {
  const panel = $('#name-tools'),
    toggle = $('#toggle-brand'),
    mark = $('#mark-name');
  const area = initialRegion(photo, read.choices?.[0]?.box);
  const alternatives = $('#name-choices');
  let brand = read.brand;
  let choices = (read.choices || []).map((c) => c.name);
  const includesBrand = () => brand && fold(field.value).split(' ').includes(fold(brand));
  function refresh() {
    toggle.hidden = !brand || !fold(field.value);
    toggle.textContent = includesBrand() ? 'Quitar ' + brand : 'Añadir ' + brand;
    const other = choices.filter((n) => fold(n) !== fold(field.value)).slice(0, 3);
    alternatives.hidden = !other.length;
    alternatives.querySelector('.choices').innerHTML = other
      .map((n) => button('select-name', n, '', 'button choice', n))
      .join('');
  }
  function change(name) {
    if (!name || field.readOnly) return;
    const old = clean(field.value);
    if (old && !choices.includes(old)) choices.unshift(old);
    field.value = name;
    refresh();
    alternatives.open = false;
    $('#name-feedback').textContent = 'Nombre elegido · ' + name;
  }
  toggle.onclick = () => {
    if (!brand) return;
    const next = includesBrand()
      ? clean(field.value.replace(new RegExp('\\b' + brand + '\\b', 'i'), ''))
      : clean(field.value + ' ' + brand);
    if (next.length <= field.maxLength && next) change(next);
  };
  alternatives.onclick = (e) => {
    const pick = e.target.closest('button[data-do="select-name"]');
    if (pick) change(pick.dataset.id);
  };
  field.oninput = () => {
    $('#name-feedback').textContent = '';
    refresh();
  };
  const reread = async (image) => {
    const token = ++job;
    reading = true;
    try {
      const data = await scan(image, () => {}, true);
      if (token === job) return data;
    } finally {
      if (token === job) reading = false;
    }
  };
  mark.onclick = () =>
    selectName(modal, photo, area, reread, cancelRead, (data) => {
      brand ||= data.brand;
      choices = [...new Set([...data.choices.map((c) => c.name), ...choices])];
      change(data.name);
      panel.scrollIntoView({ block: 'center' });
    });
  refresh();
}

function editForm(key = '', priceId = '', read = null) {
  // Un código de barras ya guardado identifica el producto sin depender del nombre leído.
  if (!key && read?.ean) key = state.items.find((it) => it.ean === read.ean)?.id || '';
  const item = lookup(key),
    price = item?.prices.find((p) => p.id === priceId);
  if (read?.fromCode) read = { ...read, fromCode: false, code: true };
  editor = { key, priceId };
  const known = item ? [] : state.items;
  const inputPrice =
    price?.cents ??
    (item && read?.perUnit && productKey(item.name, item.pack) !== productKey(item.name, read.pack)
      ? null
      : read?.price);
  const valPrice = inputPrice ? (inputPrice / 100).toFixed(2).replace('.', ',') : '';
  let review = '';
  if (read?.error) review = info(read.error, 'warn');
  else if (read?.code) review = info('Código ' + read.ean + ' leído. Es un producto nuevo: escribe su nombre y su precio.');
  else if (read) {
    if (read.mismatch)
      review = info(
        'El importe no cuadra con el formato y el precio por unidad de medida. Comprueba el precio del envase.',
        'warn',
      );
    else if (read.perUnit)
      review = info(
        'Solo se ha leído un precio por unidad de medida. Revisa la cantidad y el importe antes de guardarlos.',
        'warn',
      );
    else if (read.promo || read.prices.length > 1)
      review = info(
        'Se han detectado varios importes o una promoción. Elige el precio del envase que te corresponde.',
        'warn',
      );
    else if (!read.price || !read.name)
      review = info('Lectura parcial. Completa o corrige los datos antes de guardar.');
    else review = info('Revisa el nombre, el formato y el precio antes de guardar.');
    if (item)
      review += `<p class="muted">Comprueba que corresponde a ${esc(productTitle(item))}. La etiqueta indica «${esc([read.name, read.brand, read.pack].filter(Boolean).join(' ') || 'Sin identificar')}».</p>`;
  }
  const helpName =
    !read?.error && read && needsReview(read)
      ? !read.name && read.brand
        ? 'Solo se reconoce la marca ' + read.brand + '. Señala el nombre en la foto o escríbelo.'
        : 'Comprueba el nombre. Puedes señalarlo en la foto o escribirlo.'
      : '';
  const allowPending = !read && !item;
  const selectedShop = price?.shop || state.preferred;
  sheet(
    price ? 'Editar precio' : read ? 'Revisar etiqueta' : item ? 'Anotar otro precio' : 'Añadir producto',
    `
    ${photo ? '<div id="preview"></div>' : ''}${review}
    <form id="offer">
    ${known.length ? `<label>Producto guardado<select id="choose"><option value="">Nuevo o detectado en la etiqueta</option>${known.map((it) => `<option value="${esc(it.id)}">${esc(productTitle(it))}</option>`).join('')}</select></label>` : ''}
    <label>Producto<input autocomplete="off" type="text" name="name" maxlength="90" value="${esc(item?.name || read?.name || '')}" placeholder="Nombre del producto" required ${item ? 'readonly' : ''}></label>
    ${
      photo && !item
        ? `<div id="name-tools">
      <small id="name-feedback" role="status">${esc(helpName)}</small>
      <div class="name-actions">
        <button id="mark-name" type="button" class="link">${icon('scan-text')}Señalar el nombre</button>
        <button id="toggle-brand" type="button" class="link" hidden></button>
      </div>
      <details id="name-choices" hidden><summary>Otras lecturas</summary><div class="choices"></div></details>
    </div>`
        : ''
    }
    <label class="ean">Código de barras (opcional)<input name="ean" inputmode="numeric" autocomplete="off" maxlength="13" pattern="\\d{8}|\\d{12,13}" value="${esc(item?.ean || read?.ean || '')}" placeholder="8 o 13 cifras" ${item?.ean ? 'readonly' : ''}></label>
    <div class="pair"><label>Formato<input name="pack" autocomplete="off" value="${esc(item?.pack ?? read?.pack ?? '')}" maxlength="30" placeholder="Cantidad y unidad" ${item ? 'readonly' : ''}></label>
    <label>Precio del envase (€)<input name="price" type="text" inputmode="decimal" maxlength="10" value="${esc(valPrice)}" placeholder="0,00" ${allowPending ? '' : 'required'}></label></div>
    ${read?.prices?.length > 1 || read?.promo ? `<div class="choices">${read.prices.map((p) => button('select-price', money(p), '', 'button choice', p)).join('')}</div>` : ''}
    <p class="fieldhint" id="cost-unit"></p>
    <label>Supermercado<input name="shop" type="text" autocomplete="off" maxlength="55" list="stores" value="${esc(selectedShop)}" placeholder="Nombre de la tienda" ${allowPending ? '' : 'required'}></label>
    <datalist id="stores">${options(state.shops)}</datalist>
    ${
      state.shops.length
        ? `<div class="choices">${state.shops
            .slice(0, 6)
            .map((s, i) => button('set-shop', s, '', 'button choice', i))
            .join('')}</div>`
        : ''
    }
    ${state.gps && !price ? '<p class="fieldhint" id="gps-state">' + icon('locate', 15) + ' Buscando tu ubicación…</p>' : ''}
    <label>Fecha del precio<input name="date" type="date" required value="${price?.date || today()}" max="${today()}" min="1990-01-01"></label>
    ${allowPending ? '<p class="fieldhint">Si aún no sabes el precio, deja ese campo en blanco.</p>' : ''}
    ${read?.text ? `<details><summary>Texto leído</summary><pre>${esc(read.text)}</pre></details>` : ''}
    ${!price ? `<label class="inline"><input name="add" type="checkbox" ${!item || item.onList ? 'checked' : ''}> Incluir en mi lista de la compra</label>` : ''}
    <p role="alert" class="error"></p>
    <button class="button primary full" type="submit">${icon('check')}${price ? 'Guardar cambios' : item ? 'Guardar precio' : 'Guardar producto'}</button>
    ${price ? button('delete-price', 'Eliminar este precio', 'trash-2', 'link centered danger', price.id) : read ? button('scan', 'Repetir foto', 'camera', 'link centered', key) : ''}</form>`,
  );
  if (photo) $('#preview').append(photo);
  const form = $('#offer'),
    fields = form.elements;
  function showUnit() {
    const val = cents(fields.price.value),
      u = unitText({ pack: fields.pack.value }, val ? { cents: val } : null);
    $('#cost-unit').textContent = u ? 'Precio por unidad de medida · ' + u : '';
  }
  if ($('#name-tools')) nameEditor(fields.name, read);
  let draft;
  if ($('#choose'))
    $('#choose').onchange = () => {
      const pick = lookup($('#choose').value);
      if (!fields.name.readOnly) draft = { name: fields.name.value, pack: fields.pack.value };
      fields.name.value = pick?.name ?? draft.name;
      fields.pack.value = pick?.pack ?? draft.pack;
      if (pick?.ean) fields.ean.value = pick.ean;
      if ($('#name-tools')) $('#name-tools').hidden = !!pick;
      fields.name.readOnly = fields.pack.readOnly = !!pick;
      showUnit();
    };
  form.addEventListener('input', showUnit);
  showUnit();
  // Ubicación opcional: se guarda con el precio y sugiere la tienda más cercana ya conocida.
  let here = null;
  if (state.gps && !price && navigator.geolocation)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        here = { lat: +pos.coords.latitude.toFixed(5), lon: +pos.coords.longitude.toFixed(5) };
        const near = Object.entries(state.places)
          .map(([k, v]) => ({ shop: state.shops.find((s) => fold(s) === k), d: distance(here, v) }))
          .filter((x) => x.shop && x.d < 400)
          .sort((a, b) => a.d - b.d)[0];
        const note = $('#gps-state');
        if (near && fields.shop.isConnected && !price) fields.shop.value = near.shop;
        if (note) note.innerHTML = icon('map-pin', 15) + ' ' + esc(near ? 'Estás en ' + near.shop + ' (a ' + Math.round(near.d) + ' m)' : 'Ubicación guardada con el precio');
      },
      () => {
        const note = $('#gps-state');
        if (note) note.textContent = 'Sin ubicación. Puedes guardar igualmente.';
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = clean(fields.name.value),
      pack = clean(fields.pack.value),
      value = fields.price.value.trim();
    const store = clean(fields.shop.value),
      date = fields.date.value;
    const fail = (msg) => (form.querySelector('.error').textContent = msg);
    const ean = fields.ean.value.replace(/\D/g, '');
    if (ean && !validEan(ean)) return fail('El código de barras no es válido. Revísalo o déjalo en blanco.');
    const owner = ean && state.items.find((i) => i.ean === ean);
    if (!fold(name)) return fail('Escribe el nombre del producto.');
    if ((!value && !allowPending) || (value && !cents(value)))
      return fail('Introduce un precio válido con dos decimales como máximo.');
    if (value && !fold(store)) return fail('Indica en qué supermercado has visto ese precio.');
    if (!date || date > today()) return fail('Revisa la fecha del precio.');
    if (!price && !fields.add.checked && !value)
      return fail('Incluye el producto en la lista o anota un precio.');
    if (owner && item && owner !== item) return fail('Ese código ya pertenece a ' + owner.name + '.');
    let target = item || owner || state.items.find((i) => productKey(i.name, i.pack) === productKey(name, pack));
    if (!target) {
      target = { name, pack, ean, id: id(), onList: false, qty: 1, bought: false, prices: [] };
      state.items.unshift(target);
    }
    if (ean && !target.ean) target.ean = ean;
    if (!price) {
      if (fields.add.checked) target.onList = true;
    }
    const previousBest = recent(target)[0];
    if (value) {
      const shop = state.shops.find((s) => fold(s) === fold(store)) || store;
      if (!state.shops.includes(shop)) state.shops.push(shop);
      if (!price) state.preferred = shop;
      const entry = { id: price?.id || id(), shop, date, cents: cents(value) };
      if (price?.loc) entry.loc = price.loc;
      if (here) {
        entry.loc = here;
        state.places[fold(shop)] ||= here;
      }
      record(target, entry);
    }
    const best = recent(target)[0];
    if (!price && !target.onList && tab === 'lista') location.hash = 'precios';
    close();
    save();
    if (price) {
      detail(target.id);
      return;
    }
    notify(
      best && previousBest
        ? 'Mejor precio en ' + best.shop + ' · ' + money(best.cents)
        : target.onList
          ? 'Producto guardado en tu lista'
          : 'Precio guardado',
    );
  };
}
function shopForm(index) {
  const prior = state.shops[index];
  sheet(
    prior ? 'Editar tienda' : 'Nueva tienda',
    `<form id="update">
    <label>Nombre del supermercado<input name="shop" required maxlength="55" placeholder="Cadena y localidad" value="${esc(prior)}"></label>
    <p class="fieldhint">Para distinguir dos sucursales, incluye el municipio o la calle.</p>
    <p class="error" role="alert"></p><button class="button primary full">Guardar tienda</button></form>`,
  );
  $('#update').onsubmit = (e) => {
    e.preventDefault();
    const s = clean(e.target.elements.shop.value);
    if (!fold(s) || state.shops.some((t) => t !== prior && fold(t) === fold(s))) {
      $('.error').textContent = 'Escribe un nombre nuevo para esta tienda.';
      return;
    }
    if (prior) {
      for (const it of state.items) for (const p of it.prices) if (p.shop === prior) p.shop = s;
      state.shops[index] = s;
      if (state.preferred === prior) state.preferred = s;
    } else {
      state.shops.push(s);
      state.preferred = s;
    }
    close();
    save();
  };
}
function rename(item) {
  sheet(
    'Editar producto',
    `<form id="edit"><label>Nombre del producto<input name="name" required maxlength="90" value="${esc(item.name)}"></label>
    <label>Formato<input name="pack" maxlength="30" value="${esc(item.pack)}"></label>
    <p class="fieldhint">El cambio se aplica a todos los precios guardados de este producto.</p><p class="error" role="alert"></p>
    <button class="button primary full">Guardar cambios</button>${button('delete', 'Eliminar producto y precios', 'trash-2', 'link danger centered', item.id)}</form>`,
  );
  $('#edit').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const name = clean(f.name.value),
      pack = clean(f.pack.value);
    if (
      !fold(name) ||
      state.items.some((p) => p !== item && productKey(p.name, p.pack) === productKey(name, pack))
    ) {
      $('.error').textContent = 'Comprueba que el nombre sea válido y que el producto no esté repetido.';
      return;
    }
    item.name = name;
    item.pack = pack;
    save();
    detail(item.id);
  };
}

function help() {
  sheet(
    'Cómo funciona',
    `<div class="guide">
    <article>${icon('camera')}<div><h3>Fotografía una etiqueta</h3><p>Elige Escanear etiqueta, toma una foto o abre una de la galería. Revisa el nombre, el formato, la tienda y el precio del envase antes de guardar.</p></div></article>
    <article>${icon('tags')}<div><h3>Compara el mismo producto</h3><p>Toca el producto y registra otro precio en una tienda distinta. Conserva la marca y el formato. Si cambian las cantidades, usa el mismo nombre con otro formato para comparar por kilo, litro o unidad.</p></div></article>
    <article>${icon('scan-barcode')}<div><h3>Usa el código de barras</h3><p>La app lee el código EAN de la etiqueta o del envase. Así reconoce el mismo producto en otra tienda aunque allí lo llamen distinto.</p></div></article>
    <article>${icon('shopping-basket')}<div><h3>Compra en pocas tiendas</h3><p>Elige ir como máximo a 1 o 2 tiendas. La app busca la combinación más barata y te dice cuánto ahorrarías si fueras a todas, para que decidas si compensa el viaje.</p></div></article>
    <article>${icon('users')}<div><h3>Comparte precios</h3><p>En Ajustes, envía tus precios a familiares o amigos y añade los suyos. Así la comparación se mantiene al día entre todos.</p></div></article>
    <article>${icon('clock')}<div><h3>Actualiza los precios</h3><p>Los supermercados no envían sus precios a la app. Indicamos cuándo se anotó cada importe. Revisa las promociones, los productos al peso y los precios de hace más de 30 días.</p></div></article>
    </div>`,
  );
}
function settings() {
  sheet(
    'Ajustes y datos',
    `<p class="lead">Tus productos, precios y tiendas se guardan solo en este móvil.</p>
    <h3 class="subtitle">Ubicación</h3>
    <label class="inline switch"><input type="checkbox" id="gps-toggle" ${state.gps ? 'checked' : ''}> Guardar la ubicación con cada precio</label>
    <p class="nota-ajuste">Sirve para reconocer la tienda en la que estás. La ubicación no sale de tu móvil salvo que compartas tus precios.</p>
    <h3 class="subtitle">Compartir precios</h3>
    <p class="nota-ajuste arriba">Los precios cambian a menudo. Si varias personas comparten lo que anotan, la comparación está al día.</p>
    <div class="stack">${button('share-prices', 'Enviar mis precios', 'users', 'button primary')}${button('merge-prices', 'Añadir precios recibidos', 'archive-restore', 'button light')}</div>
    <p class="nota-ajuste">Los precios recibidos se suman a los tuyos sin borrar nada. Cada producto se empareja por su código de barras o por nombre y formato.</p>
    <h3 class="subtitle">Copia de seguridad</h3>
    <p class="nota-ajuste arriba">Guarda una copia para no perder tus datos si cambias de móvil o borras los datos del navegador.</p>
    <div class="stack">${button('download', 'Descargar una copia', 'download', 'button light')}${button('upload', 'Restaurar una copia', 'upload', 'button light')}</div>
    <p class="nota-ajuste">Al restaurar una copia, sus datos sustituyen a los que tienes ahora en el móvil.</p>
    <h3 class="subtitle">Aplicación</h3>
    <div class="stack">${button('installation', 'Instalación y uso sin conexión', 'smartphone', 'button light')}${button('help', 'Cómo funciona', 'circle-help', 'button light')}</div>
    <p class="privacy">${icon('shield-check', 19)} La lectura es local. Las fotos no se envían a ningún servicio de reconocimiento.</p>
    <p class="muted">Cesta Ahorro · Versión 1.0.2 · <a target="_blank" rel="noopener" href="./licencias.txt">Licencias</a></p>`,
  );
}
function validate(raw) {
  const check = (cond) => {
    if (!cond) throw Error('Copia no válida');
  };
  const text = (s, n) => typeof s === 'string' && s.length <= n;
  const coord = (c) =>
    c &&
    typeof c === 'object' &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lon) &&
    Math.abs(c.lat) <= 90 &&
    Math.abs(c.lon) <= 180
      ? { lat: c.lat, lon: c.lon }
      : null;
  const ids = new Set();
  function validKey(k) {
    // Las copias compartidas pueden repetir identificadores: se renuevan.
    if (typeof k !== 'string' || !/^[a-f\d-]{36}$/i.test(k) || ids.has(k)) k = id();
    ids.add(k);
    return k;
  }
  check(
    (raw.version === 1 || raw.version === 2) &&
      Array.isArray(raw.shops) &&
      raw.shops.length <= 5000 &&
      Array.isArray(raw.items) &&
      raw.items.length <= 10000,
  );
  const shops = raw.shops.map((s) => {
    check(text(s, 55) && fold(s));
    return s;
  });
  check(shops.length === new Set(shops.map(fold)).size);
  const items = raw.items.map((it) => {
    check(
      text(it.name, 90) &&
        fold(it.name) &&
        text(it.pack, 30) &&
        Number.isSafeInteger(it.qty) &&
        it.qty > 0 &&
        it.qty <= 999 &&
        Array.isArray(it.prices),
    );
    const prices = it.prices.map((p) => {
      check(
        shops.includes(p.shop) &&
          Number.isSafeInteger(p.cents) &&
          p.cents > 0 &&
          p.cents < 10000000 &&
          typeof p.date === 'string' &&
          /^\d{4}-\d\d-\d\d$/.test(p.date) &&
          p.date <= today() &&
          today(new Date(p.date + 'T12:00:00')) === p.date,
      );
      const entry = { id: validKey(p.id), shop: p.shop, cents: p.cents, date: p.date };
      const loc = coord(p.loc);
      if (loc) entry.loc = loc;
      if (p.shared) entry.shared = true;
      return entry;
    });
    return {
      name: it.name,
      pack: it.pack,
      ean: typeof it.ean === 'string' && validEan(it.ean) ? it.ean : '',
      qty: it.qty,
      onList: !!it.onList,
      bought: !!it.bought,
      id: validKey(it.id),
      prices,
    };
  });
  const places = {};
  for (const [k, v] of Object.entries(raw.places || {})) {
    const loc = coord(v);
    if (loc && shops.some((s) => fold(s) === k)) places[k] = loc;
  }
  return {
    version: 2,
    items,
    shops,
    preferred: shops.includes(raw.preferred) ? raw.preferred : '',
    maxShops: [0, 1, 2].includes(raw.maxShops) ? raw.maxShops : 2,
    gps: !!raw.gps,
    places,
  };
}
function backup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cesta-ahorro-' + today() + '.json';
  modal.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function confirmAction(title, text, label, run) {
  sheet(
    title,
    `<p class="lead">${esc(text)}</p><div class="actions">${button('close', 'Cancelar', '', 'button light')}<button class="button caution" id="do-confirm">${esc(label)}</button></div>`,
  );
  $('#do-confirm').onclick = () => {
    close();
    run();
    save();
  };
}
// Solo productos y precios: la lista, las cantidades y lo comprado son personales.
async function sharePrices() {
  const data = {
    version: 2,
    shops: state.shops,
    places: state.places,
    items: state.items
      .filter((it) => it.prices.length)
      .map((it) => ({ name: it.name, pack: it.pack, ean: it.ean, qty: 1, prices: it.prices })),
  };
  if (!data.items.length) return notify('Aún no tienes precios que compartir');
  const name = 'precios-cesta-ahorro-' + today() + '.json';
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: 'Precios de Cesta Ahorro',
        text: 'Ábrelo en Cesta Ahorro → Ajustes → Añadir precios recibidos.',
      });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  modal.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  notify('Archivo descargado. Envíalo por WhatsApp o correo.');
}
async function share() {
  if (modal.open) close();
  const text = shoppingText(state);
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  sheet(
    'Compartir lista',
    `<textarea id="sharetext" readonly rows="10">${esc(text)}</textarea>${button('copy', 'Copiar lista', 'copy', 'button primary full')}<p role="status" id="shareinfo"></p>`,
  );
}
async function copyList() {
  const field = $('#sharetext');
  try {
    await navigator.clipboard.writeText(field.value);
    if (!field.isConnected) return;
    close();
    notify('Lista copiada');
  } catch {
    if (!field.isConnected) return;
    // Solo habilitar la copia manual si se ha pedido y el navegador la necesita.
    field.readOnly = false;
    field.select();
    $('#shareinfo').textContent = 'Pulsa Copiar para llevarte el texto de la lista.';
  }
}
function takeOff(it) {
  it.onList = false;
  it.bought = false;
  it.qty = 1;
}
function clearList(onlyBought) {
  const msg = onlyBought ? 'Quitar comprados' : 'Vaciar lista';
  confirmAction(msg, 'Se conservarán todos los productos y sus precios en la sección Precios.', msg, () =>
    state.items.filter((it) => it.onList && (!onlyBought || it.bought)).forEach(takeOff),
  );
}
function listMenu() {
  sheet(
    'Opciones de la lista',
    `<div class="stack">${button('share', 'Compartir lista', 'share-2', 'button light')}
    ${state.items.some((it) => it.bought && it.onList) ? button('untick', 'Desmarcar todo', 'rotate-ccw', 'button light') + button('remove-bought', 'Quitar comprados', 'check-check', 'button light') : ''}
    ${button('clear-list', 'Vaciar lista', 'trash-2', 'button light danger')}</div>`,
  );
}
$('#camera').onchange = $('#gallery').onchange = (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) readPhoto(file);
};
$('#barcode').onchange = (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) readCode(file);
};
$('#merge').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 7000000) throw Error();
    const other = validate(JSON.parse(await file.text()));
    const { added, created } = mergeData(state, other);
    close();
    save();
    notify(
      added
        ? asCount(added, 'precio añadido', 'precios añadidos') +
            (created ? ' · ' + asCount(created, 'producto nuevo', 'productos nuevos') : '')
        : 'No había precios nuevos',
    );
  } catch {
    sheet(
      'No se pueden añadir',
      info('Elige un archivo de precios de Cesta Ahorro o Cesta Clara. Tus datos no han cambiado.', 'warn'),
    );
  }
};
document.addEventListener('change', (e) => {
  if (e.target.id === 'gps-toggle') {
    state.gps = e.target.checked;
    if (state.gps && navigator.geolocation)
      navigator.geolocation.getCurrentPosition(
        () => {},
        () => notify('El navegador no ha dado permiso de ubicación'),
      );
    save();
    settings();
  }
});
$('#backup').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 7000000) throw Error();
    const db = validate(JSON.parse(await file.text()));
    confirmAction(
      'Restaurar copia',
      'Se reemplazarán los datos de este navegador por los de la copia (' +
        asCount(db.items.length, 'producto', 'productos') +
        ').',
      'Restaurar',
      () => {
        state = db;
        filter = '';
        query = '';
        notify('Copia restaurada');
      },
    );
  } catch {
    sheet(
      'No se puede restaurar',
      info('Selecciona una copia JSON de Cesta Ahorro de menos de 7 MB. Tus datos no han cambiado.', 'warn'),
    );
  }
};
document.addEventListener('input', (e) => {
  if (e.target.id === 'query') {
    query = e.target.value;
    $('#results').innerHTML = results();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'shop-filter') {
    filter = e.target.value;
    $('#results').innerHTML = results();
  }
});
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-do]');
  if (!btn) return;
  const act = btn.dataset.do,
    key = btn.dataset.id || '',
    item = lookup(key);
  switch (act) {
    case 'close':
      close();
      break;
    case 'help':
      help();
      break;
    case 'settings':
      settings();
      break;
    case 'installation':
      installationSheet();
      break;
    case 'prepare':
      checkOffline(true);
      break;
    case 'install':
      install();
      break;
    case 'download':
      backup();
      break;
    case 'upload':
      $('#backup').click();
      break;
    case 'scan':
      cancelRead();
      photo = null;
      scanDialog(key);
      break;
    case 'camera':
    case 'gallery':
      $('#' + act).click();
      break;
    case 'barcode':
      cancelRead();
      nextId = key;
      $('#barcode').click();
      break;
    case 'limit':
      state.maxShops = +key;
      save();
      break;
    case 'share-prices':
      sharePrices();
      break;
    case 'merge-prices':
      $('#merge').click();
      break;
    case 'import-clara':
      try {
        const { added, created } = mergeData(state, validate(JSON.parse(localStorage.getItem(claraKey()))));
        for (const it of state.items) it.prices.forEach((p) => delete p.shared);
        save();
        notify(asCount(created, 'producto', 'productos') + ' y ' + asCount(added, 'precio', 'precios') + ' de Cesta Clara');
      } catch {
        notify('No se han podido leer los datos de Cesta Clara');
      }
      break;
    case 'abort':
    case 'manual':
      cancelRead();
      photo = null;
      editForm(key);
      break;
    case 'select-price':
      $('#offer').elements.price.value = (+key / 100).toFixed(2).replace('.', ',');
      $('#offer').elements.price.dispatchEvent(new Event('input', { bubbles: true }));
      break;
    case 'set-shop':
      $('#offer').elements.shop.value = state.shops[+key];
      break;
    case 'tick':
      item.bought = !item.bought;
      save();
      break;
    case 'detail':
      detail(key);
      break;
    case 'less':
    case 'more':
      item.qty = Math.max(1, Math.min(999, item.qty + (act === 'less' ? -1 : 1)));
      save();
      detail(key);
      break;
    case 'on-list':
      if (item.onList) takeOff(item);
      else item.onList = true;
      close();
      save();
      notify(item.onList ? 'Producto añadido a tu lista' : 'Fuera de la lista. Precio conservado.');
      break;
    case 'edit-price':
      photo = null;
      editForm(key, btn.dataset.price);
      break;
    case 'rename':
      rename(item);
      break;
    case 'delete-price': {
      const target = lookup(editor.key);
      confirmAction(
        'Eliminar precio',
        'El precio anterior de esa tienda, si existe, volverá a usarse en la comparación.',
        'Eliminar',
        () => (target.prices = target.prices.filter((p) => p.id !== key)),
      );
      break;
    }
    case 'delete':
      confirmAction(
        'Eliminar producto',
        'Se eliminarán ' + item.name + ' y todos sus precios guardados.',
        'Eliminar',
        () => {
          state.items = state.items.filter((it) => it !== item);
        },
      );
      break;
    case 'list-menu':
      listMenu();
      break;
    case 'remove-bought':
      clearList(true);
      break;
    case 'clear-list':
      clearList(false);
      break;
    case 'untick':
      state.items.forEach((it) => (it.bought = false));
      close();
      save();
      break;
    case 'add-shop':
      shopForm(-1);
      break;
    case 'edit-shop':
      shopForm(+key);
      break;
    case 'erase-shop':
      if (!state.items.some((it) => it.prices.some((p) => p.shop === state.shops[+key]))) {
        if (state.preferred === state.shops[+key]) state.preferred = '';
        state.shops.splice(+key, 1);
        save();
      }
      break;
    case 'prefer':
      state.preferred = state.shops[+key];
      save();
      notify('Tienda actual actualizada');
      break;
    case 'see-shop':
      shopToOpen = state.shops[+key];
      location.hash = 'precios';
      break;
    case 'catalog':
      location.hash = 'precios';
      break;
    case 'reset':
      filter = query = '';
      render();
      break;
    case 'share':
      share();
      break;
    case 'copy':
      copyList();
      break;
  }
});
window.addEventListener('storage', (e) => {
  if (e.key === KEY && e.newValue && !modal.open) {
    try {
      state = validate(JSON.parse(e.newValue));
      render();
    } catch {}
  }
});
window.addEventListener('hashchange', page);
page();

function installationSheet() {
  sheet(
    'Instalar en el móvil',
    `
    ${
      isInstalled()
        ? info('Ya has abierto Cesta Ahorro como aplicación.')
        : `
    <div class="guide">
    <article>${icon('smartphone')}<div><h3>iPhone</h3><p>Abre el enlace en Safari y toca Compartir. Selecciona «Añadir a pantalla de inicio», activa «Abrir como app web» si aparece y toca «Añadir».</p></div></article>
    <article>${icon('smartphone')}<div><h3>Android</h3><p>Abre el enlace en Chrome. En el menú de los tres puntos, elige «Instalar y crear acceso directo» y después «Instalar». En algunas versiones aparece «Añadir a pantalla de inicio».</p></div></article></div>
    <button class="button primary full" type="button" id="install-app" data-do="install" ${hasPrompt() ? '' : 'hidden'}>${icon('download')}Instalar Cesta Ahorro</button>
    <p class="fieldhint installtip">Después, abre la app desde su icono. Guarda los precios siempre en la misma app o navegador.</p>`
    }
    <h3 class="subtitle">Compra sin cobertura</h3>
    <p class="lead">Descarga el lector con conexión desde el dispositivo en el que vayas a usarlo. Ocupa unos 37 MB.</p>
    <p class="notice" role="status" id="offline-state">Comprobando los archivos…</p>
    <button class="button primary full" data-do="prepare" id="prepare" type="button" hidden>${icon('download')}Preparar sin conexión</button>
    <p class="privacy">Si el navegador borra los archivos por falta de espacio, vuelve a descargarlos.</p>`,
  );
  checkOffline(false);
}
async function checkOffline(download) {
  const area = $('#offline-state'),
    btn = $('#prepare');
  if (!area) return;
  btn.hidden = true;
  if (download) area.textContent = 'Descargando el lector. Mantén abierta la app…';
  const data = await offline(download);
  if (!area.isConnected) return;
  if (data.error) {
    area.classList.add('warn');
    area.textContent =
      'No se ha podido preparar el modo sin conexión. Comprueba el espacio disponible, la conexión y abre el enlace en Safari o Chrome.';
  } else if (data.app && data.ocr) {
    area.classList.remove('warn');
    area.textContent = 'La lista y el lector están listos para usarse sin conexión.';
  } else area.textContent = 'La lista está disponible sin conexión. Falta descargar el lector de etiquetas.';
  btn.hidden = !!(data.app && data.ocr);
}
async function install() {
  const btn = $('#install-app');
  try {
    if (await promptInstall()) btn.textContent = 'Instalación solicitada';
    else btn.hidden = true;
  } catch {
    btn.hidden = true;
  }
}
