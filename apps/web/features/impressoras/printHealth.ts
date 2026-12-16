import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { HttpClient, HttpResult } from "@/core/http/HttpClient";
import type { PrintMode } from "@/core/gateways/PrintQueueGateway";
import { isResync, type RealtimeEvent } from "@/core/gateways/RealtimeGateway";

// P13: a cozinha recebeu o papel? Cliente de GET /api/print-jobs/health (a API decide; aqui só se escolhe o texto).
// NO_PRINTER = loja sem chave de impressora: nunca vira aviso. OFFLINE = nenhuma impressora deu sinal nos últimos minutos.
// FAILING = há tíquete da cozinha que falhou, parou ou espera demais. `problemOrderIds` (até 50) são os pedidos abertos sem papel.
export type PrintHealthStatus = "NO_PRINTER" | "OK" | "OFFLINE" | "FAILING";
export type PrintHealth = {
  mode: PrintMode;
  printers: number;
  printersOnline: number;
  failed: number;
  stale: number;
  waiting: number;
  problemOrderIds: string[];
  status: PrintHealthStatus;
};
export type PrintHealthNotice = { tone: "warning" | "danger"; text: string };

export const PRINT_HEALTH_PATH = "/api/print-jobs/health";
// Telas que resolvem: a fila (Imprimir de novo/agora) vale para o dono e para a equipe de Pedidos; a de impressoras é só do dono.
export const PRINT_QUEUE_HREF = "/dashboard/impressoras/fila";
export const PRINTERS_HREF = "/dashboard/impressoras";

const http = new FetchHttpClient();

export function loadPrintHealth(client: HttpClient = http): Promise<HttpResult<PrintHealth>> {
  return client.get<PrintHealth>(PRINT_HEALTH_PATH);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Aviso curto para a cozinha/balcão, ou `null` quando não há nada a dizer (inclusive loja sem impressora). */
export function printHealthNotice(health: PrintHealth | null | undefined): PrintHealthNotice | null {
  if (!health) return null;
  const orders = Array.isArray(health.problemOrderIds) ? health.problemOrderIds.length : 0;
  if (health.status === "OFFLINE") {
    const pending = orders > 0 ? ` ${orders} ${plural(orders, "pedido ainda não foi impresso.", "pedidos ainda não foram impressos.")}` : "";
    return { tone: "danger", text: `A impressora não responde. Os pedidos aparecem só aqui na tela.${pending}` };
  }
  if (health.status === "FAILING") {
    const what = orders > 0
      ? `${orders} ${plural(orders, "pedido não foi impresso.", "pedidos não foram impressos.")}`
      : "Há tíquetes que não foram impressos.";
    // Falha definitiva pede ação (Imprimir de novo); parado ou esperando ainda pode sair sozinho quando a impressora voltar.
    return { tone: health.failed > 0 ? "danger" : "warning", text: `${what} Confira na fila de impressão.` };
  }
  return null;
}

/** Eventos que mudam a saúde da impressão (tíquete novo, impresso, falhou, parou; alerta do programa; conexão que voltou). */
export function affectsPrintHealth(event?: RealtimeEvent): boolean {
  const type = event?.type;
  if (!type) return false;
  return isResync(event) || type.startsWith("print.") || type.startsWith("device.");
}

/** O pedido está entre os que a cozinha não recebeu (marca "não impresso" do cartão). */
export function isUnprinted(orderId: string, health: PrintHealth | null | undefined): boolean {
  return Boolean(health && Array.isArray(health.problemOrderIds) && health.problemOrderIds.includes(orderId));
}

/** Para onde a faixa leva: impressora sem resposta ⇒ Impressoras (só o dono); o resto ⇒ Fila de impressão. */
export function printHealthLink(health: PrintHealth | null | undefined, owner = false): { href: string; label: string } {
  return health?.status === "OFFLINE" && owner
    ? { href: PRINTERS_HREF, label: "Ver impressoras" }
    : { href: PRINT_QUEUE_HREF, label: "Ver fila de impressão" };
}
