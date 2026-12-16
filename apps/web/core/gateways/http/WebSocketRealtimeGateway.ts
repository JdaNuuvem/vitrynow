import { API_URL } from "@/lib/api";
import { RESYNC_EVENT, type ConnectionListener, type RealtimeEvent, type RealtimeGateway, type Unsubscribe } from "../RealtimeGateway";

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

type Listener = (event?: RealtimeEvent) => void;
const deviceOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

// A17: UMA conexão por aba (por instância do gateway; o painel cria uma só em createHttpPanelServices). Cada tela que assina entra
// na lista de quem ouve (fan-out); a conexão abre com o primeiro e fecha quando o último sai. A interface não mudou.
export class WebSocketRealtimeGateway implements RealtimeGateway {
  private readonly listeners = new Set<Listener>();
  private stopConnection: (() => void) | null = null;
  // P14: a conexão compartilhada caiu e ainda não voltou? Fora do ar = caiu ou o aparelho está sem rede.
  private down = false;
  private readonly connectionListeners = new Set<ConnectionListener>();
  private lastOnline = true;

  private isOnline(): boolean {
    return !this.down && !deviceOffline();
  }

  private announceConnection(): void {
    const online = this.isOnline();
    if (online === this.lastOnline) return;
    this.lastOnline = online;
    for (const listener of this.connectionListeners) listener(online);
  }

  private markDown(isDown: boolean): void {
    if (this.down === isDown) return;
    this.down = isDown;
    this.announceConnection();
  }

  watchConnection(onChange: ConnectionListener): Unsubscribe {
    this.connectionListeners.add(onChange);
    this.lastOnline = this.isOnline();
    onChange(this.lastOnline);
    const sync = () => this.announceConnection();
    if (typeof window !== "undefined") {
      window.addEventListener("online", sync);
      window.addEventListener("offline", sync);
    }
    return () => {
      this.connectionListeners.delete(onChange);
      if (typeof window !== "undefined") {
        window.removeEventListener("online", sync);
        window.removeEventListener("offline", sync);
      }
    };
  }

  subscribe(onEvent: Listener): Unsubscribe {
    // Cada assinatura é uma entrada própria (a mesma função assinada duas vezes recebe duas vezes, como antes).
    const entry: Listener = (event) => onEvent(event);
    this.listeners.add(entry);
    if (!this.stopConnection) this.stopConnection = this.connectShared();
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.listeners.delete(entry);
      if (this.listeners.size === 0 && this.stopConnection) {
        const stop = this.stopConnection;
        this.stopConnection = null;
        stop();
      }
    };
  }

  // Uma tela com erro ao tratar o evento não pode calar as outras.
  private emit(event?: RealtimeEvent) {
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch { /* falha de uma tela não para o repasse */ }
    }
  }

  private connectShared(): () => void {
    const onEvent = (event?: RealtimeEvent) => this.emit(event);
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
        this.markDown(false);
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
        this.markDown(true);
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
      this.markDown(false); // ninguém mais assina: a conexão não conta como caída
    };
  }
}
