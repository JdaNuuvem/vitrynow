import type { KitchenBoardView, KitchenCanceledView, KitchenOrderView } from "@meucardapio/shared-types";
import { TYPE_LABELS } from "@/core/domain/orderLabels";
import { CANCEL_REASONS } from "../cancelReasons";
import { minutesInState } from "../orderAge";

// Regras puras do modo cozinha. O próximo passo vem do servidor (`allowedTransitions`, a mesma regra do quadro): a tela só
// escolhe ONDE o pedido aparece e quão atrasado ele está.

export type KitchenLane = { id: "fila" | "preparo"; label: string; status: KitchenOrderView["status"] };
export const KITCHEN_LANES: readonly KitchenLane[] = [
  { id: "fila", label: "A preparar", status: "CONFIRMADO" },
  { id: "preparo", label: "Em preparo", status: "EM_PREPARO" },
];

// Atraso na cozinha conta desde que o pedido entrou no estado atual (aceito ou em preparo). Padrão; configurável depois.
export const KITCHEN_WARN_MIN = 10;
export const KITCHEN_DANGER_MIN = 20;
export type KitchenLevel = "ok" | "warn" | "danger";

export function kitchenMinutes(order: Pick<KitchenOrderView, "statusChangedAt">, nowMs: number, skewMs = 0): number | null {
  return minutesInState(order.statusChangedAt, nowMs, skewMs);
}

export function kitchenLevel(minutes: number | null): KitchenLevel {
  if (minutes === null) return "ok";
  if (minutes >= KITCHEN_DANGER_MIN) return "danger";
  if (minutes >= KITCHEN_WARN_MIN) return "warn";
  return "ok";
}

/** Para quem é: a mesa (pedido de mesa) ou o tipo e o nome (retirada, entrega). */
export function kitchenWho(order: Pick<KitchenOrderView | KitchenCanceledView, "type" | "tableLabel" | "customerName">): string {
  if (order.tableLabel) return order.tableLabel;
  const type = TYPE_LABELS[order.type] ?? order.type;
  return order.customerName ? `${type} · ${order.customerName}` : type;
}

/** O botão grande do cartão: a próxima etapa que o servidor liberou. Sem ela (perfil sem permissão), nenhum botão. */
export function kitchenAdvance(order: Pick<KitchenOrderView, "allowedTransitions">) {
  return order.allowedTransitions.find((t) => t.kind === "ADVANCE" && t.primary) ?? null;
}

export function laneOf(orders: KitchenOrderView[], lane: KitchenLane): KitchenOrderView[] {
  return orders.filter((order) => order.status === lane.status);
}

export function waitingAcceptText(count: number): string {
  return count === 1 ? "1 pedido novo esperando o aceite no balcão" : `${count} pedidos novos esperando o aceite no balcão`;
}

// P4 (auditoria de exceções): pedido cancelado enquanto a cozinha fazia. Fica riscado na mesma coluna em que estava, no topo, até
// alguém tocar em "Ok, vi" (neste aparelho) ou passar o tempo que o servidor mantém (KITCHEN_CANCELED_WINDOW_MIN).
export function canceledInLane(board: Pick<KitchenBoardView, "canceled">, lane: KitchenLane, dismissed: ReadonlySet<string>): KitchenCanceledView[] {
  return (board.canceled ?? []).filter((order) => order.wasStatus === lane.status && !dismissed.has(order.id));
}

/** Motivo para a cozinha: o rótulo da lista de motivos da loja. Código do sistema (pagamento, iFood) ou desconhecido: sem motivo. */
export function canceledReasonText(code: string | null): string | null {
  return CANCEL_REASONS.find((reason) => reason.code === code)?.label ?? null;
}

/** O som de chegada também toca quando um pedido da cozinha é cancelado (ids com prefixo para não confundir com os ativos). */
export function kitchenChimeIds(board: Pick<KitchenBoardView, "orders" | "canceled">): string[] {
  return [...board.orders.map((order) => order.id), ...(board.canceled ?? []).map((order) => `cancelado:${order.id}`)];
}
