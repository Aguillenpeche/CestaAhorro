import test from 'node:test';
import assert from 'node:assert/strict';

test('La PWA busca versiones al volver y respeta los cambios sin guardar', async (t) => {
  let checks = 0, reloads = 0, modal = false, query = '';
  const registration = { update: async () => { checks++; } };
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: null,
    ready: Promise.resolve(registration),
    register: async () => registration,
  });
  const window = Object.assign(new EventTarget(), {
    isSecureContext: true,
    location: { reload: () => { reloads++; } },
  });
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: (selector) => selector === '#query' ? { value: query } : modal,
  });
  for (const [key, value] of Object.entries({
    window, document, navigator: { serviceWorker, onLine: true },
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  await import('../dist/pwa.js');
  const activate = () => {
    serviceWorker.controller = {};
    serviceWorker.dispatchEvent(new Event('controllerchange'));
  };
  const resume = () => {
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    document.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  activate();
  assert.equal(reloads, 0, 'primer arranque');
  resume();
  assert.equal(checks, 1);
  window.dispatchEvent(new Event('online'));
  assert.equal(checks, 2);
  window.dispatchEvent(new Event('pointerdown'));
  activate();
  assert.equal(reloads, 0, 'no interrumpir mientras se usa la app');
  modal = true;
  resume();
  assert.equal(reloads, 0, 'formulario o cámara en uso');
  modal = false;
  query = 'leche';
  resume();
  assert.equal(reloads, 0, 'búsqueda en curso');
  query = '';
  resume();
  assert.equal(reloads, 1, 'activar la actualización pendiente');
  resume();
  assert.equal(reloads, 1, 'no recargar dos veces');
  activate();
  assert.equal(reloads, 2, 'nueva versión y pantalla sin actividad');
});
