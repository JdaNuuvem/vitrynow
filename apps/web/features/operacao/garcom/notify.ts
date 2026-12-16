import type { WaiterMessage } from "./waiter";

// MODO GARÇOM: avisos fora do som. Vibração em todo celular que suporta. Notificação do navegador quando o garçom deixou a
// tela em segundo plano (outra aba, outro app): no Android ela só existe pelo service worker (`new Notification` não vale
// ali), por isso o arquivo /garcom-sw.js, que só abre esta tela ao tocar na notificação (sem cache e sem push).
// Com o navegador fechado ou o celular sem a tela aberta não há aviso: isso pediria push de verdade (servidor + chaves).

export const WAITER_SW_PATH = "/garcom-sw.js";
export const WAITER_SW_SCOPE = "/dashboard/mesas/garcom";
export const WAITER_VIBRATION = [200, 100, 200];

export type NotifyPermission = "unsupported" | "default" | "granted" | "denied";

export function notifyPermission(): NotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) return "unsupported";
  return window.Notification.permission;
}

/** Registra o service worker desta tela (sem efeito em outras páginas: o escopo é só o Modo garçom). */
export async function registerWaiterWorker(): Promise<ServiceWorkerRegistration | null> {
  if (notifyPermission() === "unsupported") return null;
  return navigator.serviceWorker.register(WAITER_SW_PATH, { scope: WAITER_SW_SCOPE }).catch(() => null);
}

/** Pede a permissão (precisa vir de um toque do garçom) e, se ele aceitar, deixa o service worker pronto. */
export async function askNotifyPermission(): Promise<NotifyPermission> {
  if (notifyPermission() === "unsupported") return "unsupported";
  const answer = await window.Notification.requestPermission().catch(() => "denied" as const);
  if (answer === "granted") await registerWaiterWorker();
  return answer;
}

export function vibrate(): void {
  try {
    navigator.vibrate?.(WAITER_VIBRATION);
  } catch {
    /* sem vibração (iPhone, computador): o som e a tela seguem valendo */
  }
}

export async function showWaiterNotifications(messages: WaiterMessage[]): Promise<void> {
  if (messages.length === 0 || notifyPermission() !== "granted") return;
  const registration = (await navigator.serviceWorker.getRegistration(WAITER_SW_SCOPE).catch(() => undefined)) ?? (await registerWaiterWorker());
  for (const message of messages) {
    const options = { body: message.body, tag: message.tag };
    try {
      if (registration) await registration.showNotification(message.title, options);
      else new window.Notification(message.title, options); // computador sem service worker
    } catch {
      /* o navegador recusou: a tela e o som seguem valendo */
    }
  }
}
