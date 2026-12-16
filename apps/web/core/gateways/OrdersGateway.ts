import type { HttpResult, RequestOptions } from "../http/HttpClient";
import type { Deliverer, Order, OrderStatus, ScheduledOrder } from "../domain/orders";
import type { AutoAssignResult, DeliveriesOverview, DelivererDetail, DelivererEvent, DelivererInput, DelivererProfile, Delivery, DeliveryReport, Payout, PayoutInput, PayoutPreview } from "../domain/deliveries";
import type { OrderDetail } from "../domain/orderDetail";
import type { ManualOrderInput, ManualOrderResult } from "../domain/manualOrder";
import type { HistoryQuery, HistoryResponse } from "../domain/orderHistory";
import type { CancelRequestKitchenAnswer } from "@meucardapio/shared-types";

// Resposta de cancelar/estornar (contrato B3 §2.2): `refund` só vem quando havia dinheiro online.
// "DONE" = estorno aceito e pedido cancelado; "PENDING" (HTTP 202) = estorno ainda não aceito, o pedido NÃO mudou.
export type CancelResult = { order: Order; refund?: "DONE" | "PENDING"; ifoodCancelRequested?: true };

export type CancelBody = {
  reason: { code: string; text?: string; customerMessage?: string };
  acknowledgeClosedCash?: boolean;
  // D6: pedido já preparado; os insumos não voltam ao estoque (desperdício).
  stockWasted?: boolean;
};

// Resposta do kanban (GET /api/orders). Só `orders` é obrigatório: a API antiga não manda o resto. `openHidden` (API-70) é quantos
// abertos o teto deixou de fora; `openCapped` é o mesmo aviso em booleano (a tela usa só `openHidden`, que traz o número).
export type OrdersListResponse = { orders: Order[]; openCapped?: boolean; openHidden?: number };
export type PendingPixOrder = Pick<Order, "id" | "code" | "customerName" | "totalCents"> & {
  createdAt: string;
  expiresAt: string | null;
  secondsLeft: number | null;
};
export type PendingPixList = { count: number; orders: PendingPixOrder[] };
export type PaymentCheck = "PAID" | "NOT_PAID" | "UNVERIFIED";

export interface OrdersGateway {
  createManual(input: ManualOrderInput, openingKey: string): Promise<HttpResult<ManualOrderResult>>;
  list(): Promise<HttpResult<OrdersListResponse>>;
  /** API-40: pedidos agendados ainda RETIDOS (fora do kanban até a liberação). */
  scheduled(): Promise<HttpResult<{ orders: ScheduledOrder[] }>>;
  awaitingPayments(): Promise<HttpResult<PendingPixList>>;
  checkPayment(id: string): Promise<HttpResult<{ result: PaymentCheck }>>;
  // Histórico (API-54/API-70): lista paginada por cursor; o telefone vem sempre mascarado.
  history(query: HistoryQuery): Promise<HttpResult<HistoryResponse>>;
  // Detalhe de um pedido (contato já mascarado no servidor conforme papel e idade do pedido).
  get(orderId: string): Promise<HttpResult<{ order: OrderDetail }>>;
  // Rotas novas do contrato B3 (API-02). As legadas /status e /refund deixam de ser usadas pela tela.
  transition(orderId: string, to: OrderStatus): Promise<HttpResult<{ order: Order }>>;
  cancel(orderId: string, body: CancelBody, options?: RequestOptions): Promise<HttpResult<CancelResult>>;
  // P2: `reason` = motivo do desfazer (obrigatório na API só depois do prazo de desfazer).
  undo(orderId: string, reason?: { code: string; text?: string }): Promise<HttpResult<{ order: Order }>>;
  retryRefund(orderId: string, options?: RequestOptions): Promise<HttpResult<CancelResult>>;
  // P7 (auditoria de exceções): quem não pode cancelar PEDE; a cozinha responde; o dono ou o gerente recusa (aprovar = `cancel`).
  requestCancel(orderId: string, reason: { code: string; text?: string }): Promise<HttpResult<{ order: Order }>>;
  answerCancelRequest(orderId: string, answer: CancelRequestKitchenAnswer): Promise<HttpResult<{ order: Order }>>;
  rejectCancelRequest(orderId: string, text: string): Promise<HttpResult<{ order: Order }>>;
  // P6 (auditoria de exceções, D6): cancelar UM item (motivo; `stockWasted` = já foi feito) e acrescentar itens (mesmos itens do pedido manual).
  cancelItem(orderId: string, itemId: string, body: { reason: { code: string; text?: string }; stockWasted?: boolean }): Promise<HttpResult<{ order: Order }>>;
  addItems(orderId: string, items: ManualOrderInput["items"], confirmSoldOut?: boolean): Promise<HttpResult<{ order: Order }>>;
  assignDeliverer(orderId: string, delivererId: string | null): Promise<HttpResult<unknown>>;
}

export interface DeliverersGateway {
  list(): Promise<HttpResult<{ deliverers: Deliverer[] }>>;
  create(input: DelivererInput): Promise<HttpResult<unknown>>;
  update(id: string, input: Partial<DelivererInput>): Promise<HttpResult<unknown>>;
  setActive(id: string, active: boolean): Promise<HttpResult<unknown>>;
  remove(id: string): Promise<HttpResult<unknown>>;
  // Gestão de entregas
  profiles(): Promise<HttpResult<{ deliverers: DelivererProfile[] }>>;
  detail(id: string): Promise<HttpResult<DelivererDetail>>;
  board(query?: { state?: string; q?: string; from?: string; to?: string }): Promise<HttpResult<{ deliveries: Delivery[] }>>;
  overview(): Promise<HttpResult<DeliveriesOverview>>;
  autoAssign(orderIds?: string[]): Promise<HttpResult<AutoAssignResult>>;
  reportIssue(orderId: string, issue: string): Promise<HttpResult<unknown>>;
  resolveIssue(orderId: string): Promise<HttpResult<unknown>>;
  saveRules(input: { deliveryMaxPerDeliverer?: number; deliveryLateMinutes?: number }): Promise<HttpResult<unknown>>;
  payoutPreview(id: string, from: string, to: string): Promise<HttpResult<PayoutPreview>>;
  createPayout(id: string, input: PayoutInput): Promise<HttpResult<{ payout: Payout }>>;
  cancelPayout(payoutId: string): Promise<HttpResult<unknown>>;
  payouts(delivererId?: string): Promise<HttpResult<{ payouts: Payout[] }>>;
  events(query?: { delivererId?: string; cursor?: string }): Promise<HttpResult<{ events: DelivererEvent[]; nextCursor: string | null }>>;
  report(query: { from: string; to: string; delivererId?: string }): Promise<HttpResult<DeliveryReport>>;
}
