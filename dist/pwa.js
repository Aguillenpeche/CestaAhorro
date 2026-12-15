let installation = null;
const sw = 'serviceWorker' in navigator && window.isSecureContext;
async function connect() {
  const service = navigator.serviceWorker;
  let controlled = !!service.controller;
  let pending = false;
  let active = false;
  let rest;
  // Tras unos segundos sin tocar la pantalla se puede aplicar la nueva versión.
  const markActive = () => {
    active = true;
    clearTimeout(rest);
    rest = setTimeout(() => { active = false; applyUpdate(); }, 4000);
  };
  for (const type of ['pointerdown', 'keydown', 'input']) {
    window.addEventListener(type, markActive, true);
  }
  // No interrumpir una foto, un formulario o una búsqueda al cambiar de versión.
  function applyUpdate() {
    if (!pending || active || document.hidden) return;
    if (document.querySelector('dialog[open]') || document.querySelector('#query')?.value) return;
    pending = false;
    window.location.reload();
  }
  service.addEventListener('controllerchange', () => {
    if (!service.controller) return;
    pending = controlled; // La primera instalación no necesita recargar.
    controlled = true;
    applyUpdate();
  });
  const registration = await service.register('./sw.js', { scope: './', updateViaCache: 'none' });
  // Una app de la pantalla de inicio puede reanudarse sin navegar.
  const check = () => {
    if (!document.hidden && navigator.onLine && !registration.installing) {
      registration.update().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    active = false;
    if (pending) applyUpdate();
    else check();
  });
  window.addEventListener('online', check);
  return service.ready;
}
const canRun = sw ? connect().catch(() => null) : Promise.resolve(null);
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installation = event;
  document.getElementById('install-app')?.removeAttribute('hidden');
});
window.addEventListener('appinstalled', () => {
  installation = null;
  document.getElementById('install-app')?.setAttribute('hidden', '');
});
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
export const hasPrompt = () => !!installation;
export async function promptInstall() {
  if (!installation) return false;
  const event = installation;
  installation = null;
  await event.prompt();
  return (await event.userChoice).outcome === 'accepted';
}
export async function offline(prepare = false) {
  let timeout, port;
  const ask = async () => {
    const registration = await canRun;
    if (!registration?.active) return { error: true };
    const channel = new MessageChannel();
    port = channel.port1;
    return new Promise((resolve) => {
      port.onmessage = (e) => resolve(e.data);
      registration.active.postMessage(prepare ? 'prepare' : 'status', [channel.port2]);
    });
  };
  try {
    return await Promise.race([
      ask(),
      new Promise(
        (resolve) => (timeout = setTimeout(() => resolve({ error: true }), prepare ? 90000 : 10000)),
      ),
    ]);
  } catch {
    return { error: true };
  } finally {
    clearTimeout(timeout);
    port?.close();
  }
}
