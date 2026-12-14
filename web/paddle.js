// Lector PaddleOCR (PP-OCRv5 móvil) en el propio dispositivo.
// El mismo código funciona con onnxruntime-web (navegador) y onnxruntime-node (pruebas).
// La imagen de entrada es { data: Uint8ClampedArray RGBA, width, height }.

const DET_MAX = 960; // lado máximo para detectar líneas
const DET_MIN = 640; // las fotos pequeñas se amplían un poco
const REC_H = 48;
const REC_MAX_W = 1280;

function resize(src, w, h) {
  // Bilineal sobre RGBA. Suficiente para reducir fotos del móvil y escalar recortes.
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = src.width / w,
    sy = src.height / h;
  const sw = src.width,
    sh = src.height,
    d = src.data;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy),
      y1 = Math.min(sh - 1, y0 + 1),
      wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx),
        x1 = Math.min(sw - 1, x0 + 1),
        wx = fx - x0;
      const a = (y0 * sw + x0) * 4,
        b = (y0 * sw + x1) * 4,
        c = (y1 * sw + x0) * 4,
        e = (y1 * sw + x1) * 4,
        o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = d[a + k] + (d[b + k] - d[a + k]) * wx;
        const bot = d[c + k] + (d[e + k] - d[c + k]) * wx;
        out[o + k] = top + (bot - top) * wy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

// Recorte girado: muestrea la línea a lo largo de su eje directamente a la altura del lector.
function rotatedCrop(src, cx, cy, len, thick, angle, outH) {
  const outW = Math.min(REC_MAX_W, Math.max(16, Math.round((len * outH) / thick)));
  const out = new Uint8ClampedArray(outW * outH * 4);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const sw = src.width,
    sh = src.height,
    d = src.data;
  for (let y = 0; y < outH; y++) {
    const v = ((y + 0.5) / outH - 0.5) * thick;
    for (let x = 0; x < outW; x++) {
      const u = ((x + 0.5) / outW - 0.5) * len;
      const fx = Math.min(sw - 1, Math.max(0, cx + u * cos - v * sin - 0.5));
      const fy = Math.min(sh - 1, Math.max(0, cy + u * sin + v * cos - 0.5));
      const x0 = fx | 0,
        y0 = fy | 0,
        x1 = Math.min(sw - 1, x0 + 1),
        y1 = Math.min(sh - 1, y0 + 1),
        wx = fx - x0,
        wy = fy - y0;
      const a = (y0 * sw + x0) * 4,
        b = (y0 * sw + x1) * 4,
        c = (y1 * sw + x0) * 4,
        e = (y1 * sw + x1) * 4,
        o = (y * outW + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = d[a + k] + (d[b + k] - d[a + k]) * wx;
        out[o + k] = top + (d[c + k] + (d[e + k] - d[c + k]) * wx - top) * wy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: outW, height: outH };
}

function crop(src, left, top, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((top + y) * src.width + left) * 4;
    out.set(src.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { data: out, width: w, height: h };
}

// Paddle entrena con imágenes BGR.
function detTensor(ort, img) {
  const { width: w, height: h, data } = img;
  const plane = w * h,
    t = new Float32Array(3 * plane);
  const mean = [0.406, 0.456, 0.485],
    std = [0.225, 0.224, 0.229];
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    t[i] = (data[p + 2] / 255 - mean[0]) / std[0];
    t[plane + i] = (data[p + 1] / 255 - mean[1]) / std[1];
    t[2 * plane + i] = (data[p] / 255 - mean[2]) / std[2];
  }
  return new ort.Tensor('float32', t, [1, 3, h, w]);
}
function recTensor(ort, img) {
  const { width: w, height: h, data } = img;
  const plane = w * h,
    t = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    t[i] = data[p + 2] / 127.5 - 1;
    t[plane + i] = data[p + 1] / 127.5 - 1;
    t[2 * plane + i] = data[p] / 127.5 - 1;
  }
  return new ort.Tensor('float32', t, [1, 3, h, w]);
}

// Componentes conexos del mapa de probabilidad → cajas de línea (algoritmo DB simplificado).
function boxes(prob, w, h, scaleX, scaleY, maxW, maxH) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const found = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start] < 0.3) continue;
    let n = 0,
      sp = 0,
      sum = 0,
      sx = 0,
      sy = 0,
      sxx = 0,
      syy = 0,
      sxy = 0,
      minX = w,
      minY = h,
      maxX = 0,
      maxY = 0;
    stack[sp++] = start;
    seen[start] = 1;
    while (sp) {
      const i = stack[--sp];
      const x = i % w,
        y = (i / w) | 0;
      n++;
      sum += prob[i];
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of near)
        if (j >= 0 && !seen[j] && prob[j] >= 0.3) {
          seen[j] = 1;
          stack[sp++] = j;
        }
    }
    const bw = maxX - minX + 1,
      bh = maxY - minY + 1;
    if (Math.min(bw, bh) < 3 || n < 10 || sum / n < 0.55) continue;
    // Ampliación del polígono como en DBNet: distancia = área · 1,5 / perímetro.
    const grow = (bw * bh * 1.5) / (2 * (bw + bh));
    const left = Math.max(0, Math.floor((minX - grow) * scaleX));
    const top = Math.max(0, Math.floor((minY - grow) * scaleY));
    const right = Math.min(maxW, Math.ceil((maxX + 1 + grow) * scaleX));
    const bottom = Math.min(maxH, Math.ceil((maxY + 1 + grow) * scaleY));
    // Orientación de la línea (análisis de componentes principales), para fotos algo torcidas.
    const mx = sx / n,
      my = sy / n;
    const cxx = sxx / n - mx * mx,
      cyy = syy / n - my * my,
      cxy = sxy / n - mx * my;
    let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    if (Math.abs(angle) > 0.35) angle = 0; // más de 20°: no es una línea horizontal fiable
    // Largo y alto reales de la línea a lo largo de su eje.
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const corners = [
      [minX, minY],
      [maxX + 1, minY],
      [minX, maxY + 1],
      [maxX + 1, maxY + 1],
    ];
    let len = bw,
      thick = bh;
    if (angle) {
      thick = Math.max(2, bh * Math.cos(angle) - bw * Math.abs(Math.sin(angle)));
      len = Math.max(bw, Math.hypot(bw, bh) * Math.cos(Math.abs(angle) - Math.atan2(bh, bw)));
      thick = Math.max(thick, Math.min(bh, 4 * Math.sqrt(Math.max(1, cyy * cos * cos + cxx * sin * sin - 2 * cxy * sin * cos))));
    }
    const g2 = (len * thick * 1.5) / (2 * (len + thick));
    void corners;
    if (right - left >= 4 && bottom - top >= 4)
      found.push({
        left,
        top,
        right,
        bottom,
        score: sum / n,
        angle,
        cx: (mx + 0.5) * scaleX,
        cy: (my + 0.5) * scaleY,
        len: (len + 2 * g2) * scaleX,
        thick: (thick + 2 * g2) * scaleY,
      });
  }
  return found;
}

function decode(output, dict) {
  const [, steps, classes] = output.dims;
  const v = output.data;
  let text = '',
    last = 0,
    conf = 0,
    count = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0,
      bp = -1;
    const o = t * classes;
    for (let c = 0; c < classes; c++)
      if (v[o + c] > bp) {
        bp = v[o + c];
        best = c;
      }
    if (best && best !== last) {
      text += dict[best] ?? ' ';
      conf += bp;
      count++;
    }
    last = best;
  }
  return { text: text.replace(/\s+/g, ' ').trim(), confidence: count ? conf / count : 0 };
}

export async function createReader(ort, det, rec, dictText, options = {}) {
  const opts = options.session || {};
  const [detSession, recSession] = await Promise.all([
    ort.InferenceSession.create(det, opts),
    ort.InferenceSession.create(rec, opts),
  ]);
  const dict = dictText.split(/\r?\n/);
  if (dict.at(-1) === '') dict.pop();
  dict.push(' ');

  async function detect(img) {
    const long = Math.max(img.width, img.height);
    let ratio = long > DET_MAX ? DET_MAX / long : long < DET_MIN ? DET_MIN / long : 1;
    const dw = Math.max(32, Math.round((img.width * ratio) / 32) * 32);
    const dh = Math.max(32, Math.round((img.height * ratio) / 32) * 32);
    const small = resize(img, dw, dh);
    const out = await detSession.run({ [detSession.inputNames[0]]: detTensor(ort, small) });
    const map = out[detSession.outputNames[0]];
    return boxes(map.data, dw, dh, img.width / dw, img.height / dh, img.width, img.height);
  }

  async function lines(img, progress = () => {}) {
    let found = await detect(img);
    // Si la etiqueta ocupa poco de la foto (estantería de lejos), se recorta la zona con texto
    // y se vuelve a detectar con más detalle: así no se juntan líneas distintas.
    if (found.length) {
      const l = Math.min(...found.map((b) => b.left)),
        t = Math.min(...found.map((b) => b.top)),
        r = Math.max(...found.map((b) => b.right)),
        bt = Math.max(...found.map((b) => b.bottom));
      const long = Math.max(img.width, img.height);
      if (Math.max(r - l, bt - t) < long * 0.6 && long > DET_MAX) {
        const pad = Math.round(0.08 * Math.max(r - l, bt - t)) + 8;
        const x = Math.max(0, l - pad),
          y = Math.max(0, t - pad);
        const w = Math.min(img.width, r + pad) - x,
          h = Math.min(img.height, bt + pad) - y;
        img = crop(img, x, y, w, h);
        found = await detect(img);
        // Las coordenadas vuelven al marco de la foto completa al final.
        img.offset = { x, y };
      }
    }
    found.sort((a, b) => a.top - b.top || a.left - b.left);
    const result = [];
    for (let k = 0; k < found.length; k++) {
      progress(k / found.length);
      const b = found[k];
      const w = b.right - b.left,
        h = b.bottom - b.top;
      // Texto vertical (lateral de la etiqueta): se omite, no aporta nombre ni precio.
      if (h > w * 1.6 && h > 40) continue;
      let piece;
      if (Math.abs(b.angle) > 0.02) piece = rotatedCrop(img, b.cx, b.cy, b.len, b.thick, b.angle, REC_H);
      else {
        const rw = Math.min(REC_MAX_W, Math.max(16, Math.round((w * REC_H) / h)));
        piece = resize(crop(img, b.left, b.top, w, h), rw, REC_H);
      }
      const r = await recSession.run({ [recSession.inputNames[0]]: recTensor(ort, piece) });
      const read = decode(r[recSession.outputNames[0]], dict);
      const text = latin(read.text);
      if (text && read.confidence > 0.5) result.push({ text, confidence: read.confidence, ...b });
    }
    // Se endereza el conjunto: las cajas pasan al marco de la etiqueta girada.
    const angles = result.filter((l) => l.len > 3 * l.thick).map((l) => l.angle).sort((a, b) => a - b);
    const tilt = angles.length ? angles[angles.length >> 1] : 0;
    if (Math.abs(tilt) > 0.02) {
      const c = Math.cos(-tilt),
        s = Math.sin(-tilt),
        ox = img.width / 2,
        oy = img.height / 2;
      for (const l of result) {
        const x = ox + (l.cx - ox) * c - (l.cy - oy) * s;
        const y = oy + (l.cx - ox) * s + (l.cy - oy) * c;
        Object.assign(l, {
          left: Math.round(x - l.len / 2),
          right: Math.round(x + l.len / 2),
          top: Math.round(y - l.thick / 2),
          bottom: Math.round(y + l.thick / 2),
        });
      }
    }
    progress(1);
    if (img.offset)
      for (const l of result) {
        l.left += img.offset.x;
        l.right += img.offset.x;
        l.top += img.offset.y;
        l.bottom += img.offset.y;
      }
    return mergeRows(result);
  }
  return { lines };
}

// El modelo es multilingüe: en una etiqueta española solo valen letras latinas, cifras y signos.
// Un "€" grande a veces se lee como un ideograma; se recupera si va junto a un importe.
function latin(text) {
  return text
    .normalize('NFKC')
    .replace(/[^\p{Script=Latin}\p{N}\p{P}\p{Zs}€$%+=<>×/°ºª]/gu, (c) => (/\p{Script=Han}/u.test(c) ? '€' : ''))
    .replace(/\s+/g, ' ')
    .trim();
}

// Une las cajas que están en la misma línea (palabras separadas por espacios grandes).
export function mergeRows(lines) {
  const rows = [];
  for (const l of [...lines].sort((a, b) => a.left - b.left)) {
    const h = l.bottom - l.top;
    const row = rows.find((r) => {
      const rh = r.bottom - r.top;
      const overlap = Math.min(r.bottom, l.bottom) - Math.max(r.top, l.top);
      const gap = l.left - r.right;
      return overlap > 0.6 * Math.min(h, rh) && Math.max(h, rh) < 1.35 * Math.min(h, rh) && gap < 1.6 * Math.max(h, rh) && gap > -1.2 * Math.max(h, rh);
    });
    if (row) {
      row.text += ' ' + l.text;
      row.confidence = Math.min(row.confidence, l.confidence);
      row.right = Math.max(row.right, l.right);
      row.top = Math.min(row.top, l.top);
      row.bottom = Math.max(row.bottom, l.bottom);
    } else rows.push({ ...l });
  }
  return rows.sort((a, b) => a.top - b.top || a.left - b.left);
}

// Convierte las líneas al formato TSV de Tesseract que ya interpreta nombres.js:
// cada línea es una "palabra" con su caja y su altura de letra.
export function toTsv(lines) {
  const records = ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'];
  lines.forEach((l, i) => {
    // La caja ampliada añade márgenes; la altura real de la letra es ~60 % de la caja.
    const h = Math.max(1, Math.round((l.bottom - l.top) * 0.62));
    const top = Math.round(l.top + (l.bottom - l.top - h) / 2);
    records.push(
      [5, 1, i + 1, 1, 1, 1, l.left, top, l.right - l.left, h, Math.round(l.confidence * 100), l.text].join('\t'),
    );
  });
  return records.join('\n');
}
export const toText = (lines) => lines.map((l) => l.text).join('\n');
