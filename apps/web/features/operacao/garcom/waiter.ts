import type { ServeOrderView, WaiterBoardView, WaiterCallView } from "@meucardapio/shared-types";

// MODO GARÇOM: regras puras da tela (o que mostrar, o que é novo e o texto dos avisos). Os avisos fora do som (vibração e
// notificação do navegador) ficam em `notify.ts`.

export const WAITER_PREF_FILTER = "vitrynow.garcom.filtro";
export const WAITER_PREF_NOTIFY = "vitrynow.garcom.notificacao";
// Mais frequente que a faixa do Salão (30 s): esta tela fica aberta no bolso do garçom e é o único aviso dele.
export const WAITER_POLL_MS = 20_000;

export type WaiterFilter = "all" | "mine";

export const CALL_TEXT: Record<WaiterCallView["kind"], string> = {
  CALL_WAITER: "chamou o garçom",
  ASK_BILL: "pediu a conta",
};

export function callKey(call: WaiterCallView): string {
  // O mesmo chamado repetido (cliente tocou de novo) mantém a hora original no servidor: não é aviso novo. Um chamado novo
  // depois de atendido tem outra hora, então avisa de novo.
  return `call:${call.tableId}:${call.kind}:${call.since}`;
}

export function visibleBoard(board: WaiterBoardView | null, filter: WaiterFilter) {
  if (!board) return null;
  const keep = <T extends { mine: boolean }>(rows: T[]) => (filter === "mine" ? rows.filter((row) => row.mine) : rows);
  return { calls: keep(board.calls), orders: keep(board.orders) };
}

/** Chaves do que está na tela agora: entra em `useArrivalChime`, que separa o que é novo. */
export function arrivalKeys(view: { calls: WaiterCallView[]; orders: ServeOrderView[] } | null): string[] | null {
  if (!view) return null;
  return [...view.calls.map(callKey), ...view.orders.map((order) => order.id)];
}

export type WaiterMessage = { tag: string; title: string; body: string };

/** Texto da notificação de cada chegada. Só a mesa e os itens: sem telefone, valores nem nome do cliente. */
export function arrivalMessages(view: { calls: WaiterCallView[]; orders: ServeOrderView[] }, keys: string[]): WaiterMessage[] {
  const wanted = new Set(keys);
  const messages: WaiterMessage[] = [];
  for (const call of view.calls) {
    const tag = callKey(call);
    if (wanted.has(tag)) messages.push({ tag, title: `${call.tableLabel} ${CALL_TEXT[call.kind]}`, body: "Toque para abrir o Modo garçom." });
  }
  for (const order of view.orders) {
    if (wanted.has(order.id)) {
      messages.push({ tag: order.id, title: `${order.tableLabel}: prato pronto`, body: order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ") });
    }
  }
  // Muitas chegadas juntas (tela reaberta, rede que voltou) viram UMA notificação, para não encher a tela do celular.
  if (messages.length > 3) return [{ tag: "garcom-varios", title: `${messages.length} avisos novos`, body: "Toque para abrir o Modo garçom." }];
  return messages;
}

export function readFilter(): WaiterFilter {
  try {
    return window.localStorage.getItem(WAITER_PREF_FILTER) === "mine" ? "mine" : "all";
  } catch {
    return "all";
  }
}

export function saveFilter(filter: WaiterFilter): void {
  try {
    window.localStorage.setItem(WAITER_PREF_FILTER, filter);
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
}
