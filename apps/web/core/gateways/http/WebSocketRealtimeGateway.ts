import { API_URL } from "@/lib/api";
import { RESYNC_EVENT, type RealtimeEvent, type RealtimeGateway, type Unsubscribe } from "../RealtimeGateway";

// C1 (auditoria de pedidos): o socket cai em todo deploy, queda de Wi-Fi, tablet dormindo e no fim da sessão (o servidor fecha com 4401).
// Sem reconexão, o quadro parava de receber pedidos novos até alguém recarregar a página. Agora: reconecta com espera crescente
// (1 s → 30 s, com sorteio), tenta na hora quando a aba volta a ficar visível ou a rede volta, e avisa quem ouve (RESYNC_EVENT) ao
// reconectar e a cada 30 s enquanto estiver fora, para as telas recarregarem pelo HTTP o que pode ter mudado.
export const RETRY_MIN_MS = 1_000;
export const RETRY_MAX_MS = 30_000;
export const OFFLINE_RESYNC_MS = 30_000;

export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** attempt);
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

export class WebSocketRealtimeGateway implements RealtimeGateway {
  subscribe(onEvent: (event?: RealtimeEvent) => void): Unsubscribe {
    const url = `${API_URL.replace(/^http/, "ws")}/ws/panel`;
    let socket: WebSocket | null = null; // conectado ou conectando; null = esperando a próxima tentativa
    let stopped = false;
    let attempt = 0;
    let dropped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let offlineTimer: ReturnType<typeof setInterval> | undefined;

    const stopOfflineResync = () => {
      if (offlineTimer !== undefined) clearInterval(offlineTimer);
      offlineTimer = undefined;
    };

    const connect = () => {
      if (stopped) return;
      const ws = new WebSocket(url);
      socket = ws;
      ws.onopen = () => {
        attempt = 0;
        stopOfflineResync();
        if (dropped) onEvent(RESYNC_EVENT); // pode ter perdido eventos enquanto esteve fora
      };
      ws.onmessage = ({ data }) => {
        let event: RealtimeEvent | undefined;
        try { event = JSON.parse(data); } catch { /* Still tell listeners that a message arrived. */ }
        onEvent(event);
      };
      // `error` sempre vem seguido de `close`: a reconexão fica só no close.
      ws.onclose = () => {
        if (stopped || socket !== ws) return;
        socket = null;
        dropped = true;
        if (offlineTimer === undefined) offlineTimer = setInterval(() => onEvent(RESYNC_EVENT), OFFLINE_RESYNC_MS);
        retryTimer = setTimeout(connect, retryDelayMs(attempt));
        attempt += 1;
      };
    };

    // Aba visível de novo / rede voltou: não espera o recuo.
    const wake = () => {
      if (stopped || socket !== null) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      clearTimeout(retryTimer);
      attempt = 0;
      connect();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      stopOfflineResync();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", wake);
      }
      socket?.close();
      socket = null;
    };
  }
}
