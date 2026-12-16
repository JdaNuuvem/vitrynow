// Modo garçom (/dashboard/mesas/garcom): só mostra a notificação de "prato pronto" ou "mesa chamou" e, ao tocar nela, abre
// a tela. Não guarda cache, não intercepta requisições e não recebe push. Escopo: só o Modo garçom.
const WAITER_PATH = "/dashboard/mesas/garcom";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).pathname.startsWith(WAITER_PATH));
      return open ? open.focus() : self.clients.openWindow(WAITER_PATH);
    }),
  );
});
