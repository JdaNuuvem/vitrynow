import type { Order } from "@/core/domain/orders";

// O que o detalhe precisa saber que mudou no pedido: ao mudar, ele recarrega sozinho (tempo real, outra aba, outra ação).
// Vale para o quadro e para o histórico (os dois abrem o MESMO detalhe). P7: pedir, responder ou recusar o cancelamento não muda o
// status do pedido, então o pedido de cancelamento (e a resposta da cozinha) também entra na chave.
export const detailRefreshKey = (order: Order | undefined) =>
  order
    ? [order.status, order.payment?.status, order.payment?.refundPending, order.delivererId, order.canUndo, order.cancelRequest?.id, order.cancelRequest?.kitchenAnswer].join("|")
    : "";
