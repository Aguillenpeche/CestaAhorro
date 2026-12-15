// Las coordenadas se guardan como fracciones de la foto, incluso al girar el móvil.
const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export function initialRegion(photo, box) {
  if (!box) return { l: 0.04, t: 0.06, r: 0.96, b: 0.48 };
  const pad = Math.max(16, (box.bottom - box.top) * 0.18);
  return {
    l: clamp((box.left - pad) / photo.width),
    t: clamp((box.top - pad) / photo.height),
    r: clamp((box.right + pad) / photo.width),
    b: clamp((box.bottom + pad) / photo.height),
  };
}
export function moveRegion(start, handle, dx, dy) {
  const area = { ...start };
  if (handle === 'move') {
    dx = clamp(dx, -start.l, 1 - start.r);
    dy = clamp(dy, -start.t, 1 - start.b);
    return { l: start.l + dx, t: start.t + dy, r: start.r + dx, b: start.b + dy };
  }
  if (handle.includes('l')) area.l = clamp(start.l + dx, 0, Math.max(0, start.r - 0.08));
  if (handle.includes('r')) area.r = clamp(start.r + dx, Math.min(1, start.l + 0.08), 1);
  if (handle.includes('t')) area.t = clamp(start.t + dy, 0, Math.max(0, start.b - 0.04));
  if (handle.includes('b')) area.b = clamp(start.b + dy, Math.min(1, start.t + 0.04), 1);
  return area;
}

function fragment(photo, area) {
  const canvas = document.createElement('canvas');
  const w = (area.r - area.l) * photo.width,
    h = (area.b - area.t) * photo.height;
  const scale = Math.min(3, 1650 / Math.max(w, h));
  canvas.width = Math.round(w * scale) + 48;
  canvas.height = Math.round(h * scale) + 48;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    photo,
    area.l * photo.width,
    area.t * photo.height,
    w,
    h,
    24,
    24,
    canvas.width - 48,
    canvas.height - 48,
  );
  return canvas;
}

// La ficha se oculta sin recrearla, para conservar los cambios pendientes.
export function selectName(modal, photo, area, recognize, cancel, accept) {
  const title = modal.querySelector('#modal-title'),
    body = modal.querySelector('.sheetbody');
  const previous = title.textContent,
    scroll = modal.scrollTop;
  const panel = document.createElement('div');
  panel.className = 'sheetbody crop-panel';
  panel.innerHTML = `<p class="lead" id="crop-help">Deja solo el nombre dentro del recuadro. Arrástralo para moverlo y ajusta las esquinas.</p>
    <div class="crop-stage">
      <div class="crop-frame">
        <button type="button" data-handle="move" aria-label="Mover el recuadro con las flechas" aria-describedby="crop-help"></button>
        <button type="button" data-handle="tl" aria-label="Esquina superior izquierda"></button>
        <button type="button" data-handle="tr" aria-label="Esquina superior derecha"></button>
        <button type="button" data-handle="bl" aria-label="Esquina inferior izquierda"></button>
        <button type="button" data-handle="br" aria-label="Esquina inferior derecha"></button>
      </div>
    </div>
    <p role="status" class="muted"></p>
    <div class="stack"><button type="button" class="button primary">Leer selección</button>
    <button type="button" class="link centered">Volver sin cambiar</button></div>`;
  title.textContent = 'Señalar el nombre';
  body.hidden = true;
  modal.append(panel);
  const stage = panel.querySelector('.crop-stage'),
    frame = panel.querySelector('.crop-frame');
  const status = panel.querySelector('[role=status]'),
    read = panel.querySelector('.primary');
  stage.prepend(photo);
  modal.scrollTop = 0;
  panel.querySelector('[data-handle]').focus({ preventScroll: true });
  function draw(rect) {
    Object.assign(area, rect);
    frame.style.inset = [area.t, 1 - area.r, 1 - area.b, area.l].map((n) => 100 * n + '%').join(' ');
  }
  draw(area);
  let drag;
  stage.onpointerdown = (e) => {
    if (!e.isPrimary || read.disabled || e.button !== 0) return;
    const rect = photo.getBoundingClientRect();
    const handle = e.target.dataset.handle;
    drag = { rect, x: e.clientX, y: e.clientY, start: { ...area }, handle };
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove = (e) => {
    if (!drag || !e.isPrimary || read.disabled) return;
    const { rect, handle, x, y, start } = drag;
    const dx = (e.clientX - x) / rect.width,
      dy = (e.clientY - y) / rect.height;
    if (handle) draw(moveRegion(start, handle, dx, dy));
    else {
      const l = (x - rect.left) / rect.width,
        t = (y - rect.top) / rect.height;
      if (Math.abs(dx) >= 0.08 && Math.abs(dy) >= 0.04)
        draw({
          l: clamp(l + Math.min(0, dx)),
          r: clamp(l + Math.max(0, dx)),
          t: clamp(t + Math.min(0, dy)),
          b: clamp(t + Math.max(0, dy)),
        });
    }
  };
  stage.onlostpointercapture = () => {
    drag = null;
  };
  frame.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow') || read.disabled) return;
    e.preventDefault();
    draw(
      moveRegion(
        area,
        e.target.dataset.handle,
        e.key === 'ArrowRight' ? 0.01 : e.key === 'ArrowLeft' ? -0.01 : 0,
        e.key === 'ArrowDown' ? 0.01 : e.key === 'ArrowUp' ? -0.01 : 0,
      ),
    );
  };
  function restore() {
    body.querySelector('#preview').append(photo);
    title.textContent = previous;
    panel.remove();
    body.hidden = false;
    modal.scrollTop = scroll;
    body.querySelector('#mark-name').focus({ preventScroll: true });
  }
  panel.querySelector('.link').onclick = () => {
    cancel();
    restore();
  };
  read.onclick = async () => {
    read.disabled = true;
    status.textContent = 'Leyendo la selección…';
    try {
      const data = await recognize(fragment(photo, area));
      if (!panel.isConnected) return;
      if (data?.name) {
        restore();
        accept(data);
      } else
        status.textContent =
          'No he podido identificar el producto. Amplía el recuadro o vuelve a la ficha para escribirlo.';
    } catch {
      status.textContent =
        'No se ha podido leer la selección. Vuelve a intentarlo o escribe el nombre en la ficha.';
    } finally {
      read.disabled = false;
    }
  };
}
