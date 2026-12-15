// Las firmas de contenido se insertan durante la compilación.
const root = self.registration.scope;
const prefix = 'cesta-ahorro:' + root + ':';
const version = '05d4f179b0785247';
const shell = prefix + 'app-' + version;
const reader = prefix + 'lector-aa4e4686cfe6dce8';
const addr = (file) => new URL(file, root).href;
const mainFiles = [
  'index.html',
  'app.js',
  'nombres.js',
  'recorte.js',
  'ui.js',
  'domain.js',
  'scanner.js',
  'paddle.js',
  'pwa.js',
  'gestos.js',
  'style.css',
  'app.webmanifest',
  'manrope.woff2',
  'icons.svg',
  'marca.svg',
  'basket.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable.png',
  'licencias.txt',
].map(addr);
const ocrFiles = [
  'lector/ort.wasm.min.mjs',
  'lector/ort-wasm-simd-threaded.mjs',
  'lector/ort-wasm-simd-threaded.wasm',
  'lector/det.ort',
  'lector/rec.onnx',
  'lector/dict.txt',
  'lector/zxing/share.js',
  'lector/zxing/reader/index.js',
  'lector/zxing/zxing_reader.wasm',
].map(addr);
async function fetchFile(url, cache) {
  // En algunos alojamientos /index.html redirige al directorio de la aplicación.
  // El navegador necesita una respuesta directa para arrancar sin conexión.
  const source = new URL(url === addr('index.html') ? root : url);
  // Distinguir las versiones en la red, manteniendo las rutas locales sin cambios.
  if (mainFiles.includes(url)) source.searchParams.set('v', version);
  const res = await fetch(source.href, { cache: 'reload' });
  if (
    !res.ok ||
    res.redirected ||
    (url !== addr('index.html') && res.headers.get('content-type')?.includes('text/html'))
  )
    throw Error('Recurso no disponible');
  await cache.put(url, res.clone());
  return res;
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell);
      await Promise.all(mainFiles.map((url) => fetchFile(url, cache)));
      // Solo sustituir la versión anterior cuando esté completa la nueva.
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith(prefix) && k !== shell && k !== reader).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  // Solo las rutas exactas de la app. Sin fotos, datos personales ni peticiones ajenas.
  if (url.search && request.mode !== 'navigate') return;
  const page = url.origin + url.pathname;
  const key = page === root ? addr('index.html') : page;
  const name = mainFiles.includes(key) ? shell : ocrFiles.includes(key) ? reader : null;
  if (!name) return;
  event.respondWith(
    (async () => {
      try {
        const cache = await caches.open(name);
        return (await cache.match(key)) || (await fetchFile(key, cache));
      } catch {
        return fetch(request);
      }
    })(),
  );
});
async function complete(name, files, download) {
  const cache = await caches.open(name);
  for (const url of files) {
    if (await cache.match(url)) continue;
    if (!download) return false;
    await fetchFile(url, cache);
  }
  return true;
}
self.addEventListener('message', (e) => {
  if (!e.ports[0] || !['status', 'prepare'].includes(e.data)) return;
  e.waitUntil(
    (async () => {
      try {
        const download = e.data === 'prepare';
        const app = await complete(shell, mainFiles, download);
        const ocr = await complete(reader, ocrFiles, download);
        e.ports[0].postMessage({ app, ocr });
      } catch {
        e.ports[0].postMessage({ error: true });
      }
    })(),
  );
});
