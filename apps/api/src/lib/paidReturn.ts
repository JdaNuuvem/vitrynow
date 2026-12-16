import type { OrderPaymentMethod, OrderSource, OrderStatus, OrderType } from "@meucardapio/db";

// P16 (auditoria de exceções, E16): pedido pago "à mão" (dinheiro, maquininha, Pix pela chave da loja, vale) e depois cancelado.
// O dinheiro precisa voltar ao cliente e isso tem de ficar registrado:
//  - dinheiro recebido no caixa que está aberto: o cancelamento lança a DEVOLUCAO nesse caixa (`Order.cashRefundMovementId`); a
//    gaveta mostra "recebido" e "devolução" em vez de o pedido sumir do esperado sem rastro;
//  - dinheiro de caixa já fechado: o fluxo próprio (`cancelClosedCashOrder`) já lança a DEVOLUCAO no caixa atual;
//  - cartão, Pix pela chave e vale: não há o que lançar na gaveta; o pedido mostra "devolver ao cliente" e a auditoria guarda.
// Fora daqui: pagamento online (o estorno é a saga do provedor), mesa (o recebimento é que se estorna) e iFood (o iFood devolve).
// FONTE ÚNICA da regra: o cancelamento (orders.service) e a resposta do painel (cancel.paidReturn) usam esta função.

export type PaidReturn = {
  method: OrderPaymentMethod;
  amountCents: number;
  /** true = a devolução já está lançada no caixa (DEVOLUCAO); false = a loja devolve fora do caixa (maquininha, Pix, vale). */
  inCash: boolean;
};

type PaidReturnSource = {
  status: OrderStatus;
  type: OrderType;
  source: OrderSource;
  paymentMethod: OrderPaymentMethod | null;
  paidAt: Date | null;
  totalCents: number;
  receiptId: string | null;
  cashRefundMovementId: string | null;
  payment: unknown | null;
};

/** O que voltar ao cliente deste pedido cancelado (null = nada a devolver pela loja). */
export function paidReturnOf(order: PaidReturnSource): PaidReturn | null {
  if (order.status !== "CANCELADO" || !order.paidAt || !order.paymentMethod) return null;
  if (order.payment || order.receiptId || order.type === "MESA" || order.source === "IFOOD") return null;
  return { method: order.paymentMethod, amountCents: order.totalCents, inCash: !!order.cashRefundMovementId };
}
