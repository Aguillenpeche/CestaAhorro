// La página se desplaza con un dedo, también dentro de los diálogos.
export function configurarGestos(destino) {
  const documento = destino.document || destino;
  const opciones = { capture: true, passive: false };
  function cancelar(evento) {
    if (evento.cancelable) evento.preventDefault();
  }
  function variosDedos(evento) {
    if (evento.touches.length > 1 || (evento.scale > 0 && evento.scale !== 1)) cancelar(evento);
  }

  function editable(nodo) {
    const campo = nodo?.nodeType === 3 ? nodo.parentElement : nodo;
    return campo?.isContentEditable ||
      ((campo?.tagName === 'INPUT' || campo?.tagName === 'TEXTAREA') &&
        !campo.readOnly && !campo.disabled);
  }
  function protegerTexto(evento) {
    if (!editable(evento.target)) cancelar(evento);
  }

  destino.addEventListener('selectstart', protegerTexto, opciones);
  destino.addEventListener('contextmenu', (evento) => {
    if (evento.pointerType !== 'mouse') protegerTexto(evento);
  }, opciones);
  // Algunos teclados y pulsaciones largas generan selección sin emitir selectstart.
  documento.addEventListener('selectionchange', () => {
    const seleccion = documento.getSelection();
    if (!seleccion || seleccion.isCollapsed || editable(seleccion.anchorNode)) return;
    seleccion.removeAllRanges();
  });
  // Safari emite sus propios eventos de gesto, también en las apps instaladas.
  destino.addEventListener('gesturestart', cancelar, opciones);
  destino.addEventListener('gesturechange', cancelar, opciones);
  destino.addEventListener('gestureend', cancelar, opciones);
  destino.addEventListener('touchstart', variosDedos, opciones);
  destino.addEventListener('touchmove', variosDedos, opciones);
}

// Independiente de la carga del lector, del catálogo y del servicio sin conexión.
if (typeof window !== 'undefined') configurarGestos(window);
