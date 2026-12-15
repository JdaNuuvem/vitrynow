import type { RealtimeEvent } from "@/core/gateways/RealtimeGateway";

// A16: avisos que a API publica no tempo real (apps/api/src/realtime/hub.ts) e nenhuma tela mostrava. Cada um vira uma frase curta
// e o endereço onde resolver. Evento que não é aviso devolve null.
export type RealtimeNotice = { key: string; text: string; href: string; action: string };

const PRINT_FAILURE: Record<string, string> = {
  PRINTER_OFFLINE: "a impressora está desligada ou sem conexão",
  NO_PAPER: "acabou o papel",
  DRIVER_ERROR: "a impressora deu erro",
  PRINTER_NOT_FOUND: "a impressora não foi encontrada",
};

const QUEUE = "/dashboard/impressoras/fila";
const HISTORY = "/dashboard/pedidos/historico";

export function realtimeNotice(event?: RealtimeEvent): RealtimeNotice | null {
  switch (event?.type) {
    case "print.job_failed": {
      const why = event.code ? PRINT_FAILURE[event.code] : undefined;
      return { key: `print-failed:${event.jobId ?? ""}`, text: why ? `Um tíquete não imprimiu: ${why}` : "Um tíquete não imprimiu", href: QUEUE, action: "Ver fila" };
    }
    case "print.stale": {
      const count = typeof event.count === "number" && event.count > 0 ? event.count : 1;
      const text = count === 1 ? "1 tíquete está parado na fila de impressão" : `${count} tíquetes estão parados na fila de impressão`;
      return { key: "print-stale", text, href: QUEUE, action: "Ver fila" };
    }
    case "cashier.difference_over_tolerance":
      return { key: `cash:${event.sessionId ?? ""}`, text: "O caixa fechou com diferença acima da tolerância", href: "/dashboard/caixa", action: "Ver caixa" };
    case "payment.refund_stuck":
      return { key: `refund-stuck:${event.orderId ?? ""}`, text: "Um estorno travou e precisa da sua atenção", href: HISTORY, action: "Ver pedidos" };
    case "payment.reconcile_needed":
      return { key: `reconcile:${event.orderId ?? ""}`, text: "Um pagamento precisa ser conferido", href: HISTORY, action: "Ver pedidos" };
    default:
      return null;
  }
}
