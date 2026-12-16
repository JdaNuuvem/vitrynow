import type { AutoAssignResult, DeliveriesOverview, DelivererDetail, DelivererEvent, DelivererInput, DelivererProfile, Delivery, DeliveryReport, Payout, PayoutInput, PayoutPreview } from "../../domain/deliveries";
import type { HttpClient, RequestOptions } from "../../http/HttpClient";
import type { CancelBody, CancelResult, DeliverersGateway, OrdersGateway, OrdersListResponse, PaymentCheck, PendingPixList } from "../OrdersGateway";
import type { Deliverer, Order, OrderStatus, ScheduledOrder } from "../../domain/orders";
import type { HistoryQuery, HistoryResponse } from "../../domain/orderHistory";
import type { OrderDetail } from "../../domain/orderDetail";
import type { ManualOrderInput, ManualOrderResult } from "../../domain/manualOrder";
import type { CancelRequestKitchenAnswer } from "@meucardapio/shared-types";

export class HttpOrdersGateway implements OrdersGateway {
  constructor(private readonly http: HttpClient) {}

  createManual(input: ManualOrderInput, openingKey: string) {
    return this.http.post<ManualOrderResult>("/api/orders", input, { headers: { "Idempotency-Key": openingKey } });
  }

  list() {
    return this.http.get<OrdersListResponse>("/api/orders");
  }

  scheduled() {
    return this.http.get<{ orders: ScheduledOrder[] }>("/api/orders/scheduled");
  }

  awaitingPayments() {
    return this.http.get<PendingPixList>("/api/orders/awaiting-payment");
  }

  checkPayment(id: string) {
    return this.http.post<{ result: PaymentCheck }>(`/api/orders/${encodeURIComponent(id)}/payment/check`);
  }

  history(query: HistoryQuery) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    const text = params.toString();
    return this.http.get<HistoryResponse>(`/api/orders/history${text ? `?${text}` : ""}`);
  }

  get(orderId: string) {
    return this.http.get<{ order: OrderDetail }>(`/api/orders/${encodeURIComponent(orderId)}`);
  }

  transition(orderId: string, to: OrderStatus) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/transition`, { to });
  }

  cancel(orderId: string, body: CancelBody, options?: RequestOptions) {
    return this.http.post<CancelResult>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, body, options);
  }

  undo(orderId: string, reason?: { code: string; text?: string }) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/undo`, reason ? { reason } : undefined);
  }

  retryRefund(orderId: string, options?: RequestOptions) {
    return this.http.post<CancelResult>(`/api/orders/${encodeURIComponent(orderId)}/refund/retry`, undefined, options);
  }

  requestCancel(orderId: string, reason: { code: string; text?: string }) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/cancel-request`, { reason });
  }

  answerCancelRequest(orderId: string, answer: CancelRequestKitchenAnswer) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/cancel-request/kitchen`, { answer });
  }

  rejectCancelRequest(orderId: string, text: string) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/cancel-request/reject`, { text });
  }

  cancelItem(orderId: string, itemId: string, body: { reason: { code: string; text?: string }; stockWasted?: boolean }) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/cancel`, body);
  }

  addItems(orderId: string, items: ManualOrderInput["items"], confirmSoldOut?: boolean) {
    return this.http.post<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/items`, { items, ...(confirmSoldOut ? { confirmSoldOut: true } : {}) });
  }

  assignDeliverer(orderId: string, delivererId: string | null) {
    return this.http.post(`/api/orders/${encodeURIComponent(orderId)}/deliverer`, { delivererId });
  }

}

export class HttpDeliverersGateway implements DeliverersGateway {
  constructor(private readonly http: HttpClient) {}

  list() {
    return this.http.get<{ deliverers: Deliverer[] }>("/api/deliverers");
  }

  create(input: DelivererInput) {
    return this.http.post("/api/deliverers", input);
  }

  update(id: string, input: Partial<DelivererInput>) {
    return this.http.post(`/api/deliverers/${encodeURIComponent(id)}`, input);
  }

  setActive(id: string, active: boolean) {
    return this.http.post(`/api/deliverers/${encodeURIComponent(id)}`, { active });
  }

  remove(id: string) {
    return this.http.post(`/api/deliverers/${encodeURIComponent(id)}/delete`);
  }

  profiles() {
    return this.http.get<{ deliverers: DelivererProfile[] }>("/api/deliverers");
  }
  detail(id: string) {
    return this.http.get<DelivererDetail>(`/api/deliverers/${encodeURIComponent(id)}`);
  }
  board(query: { state?: string; q?: string; from?: string; to?: string } = {}) {
    const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString();
    return this.http.get<{ deliveries: Delivery[] }>(`/api/deliveries${qs ? `?${qs}` : ""}`);
  }
  overview() {
    return this.http.get<DeliveriesOverview>("/api/deliveries/overview");
  }
  autoAssign(orderIds?: string[]) {
    return this.http.post<AutoAssignResult>("/api/deliveries/auto-assign", orderIds ? { orderIds } : {});
  }
  reportIssue(orderId: string, issue: string) {
    return this.http.post(`/api/orders/${encodeURIComponent(orderId)}/delivery-issue`, { issue });
  }
  resolveIssue(orderId: string) {
    return this.http.post(`/api/orders/${encodeURIComponent(orderId)}/delivery-issue/resolve`, {});
  }
  saveRules(input: { deliveryMaxPerDeliverer?: number; deliveryLateMinutes?: number }) {
    return this.http.put("/api/deliveries/rules", input);
  }
  payoutPreview(id: string, from: string, to: string) {
    return this.http.get<PayoutPreview>(`/api/deliverers/${encodeURIComponent(id)}/payout-preview?${new URLSearchParams({ from, to })}`);
  }
  createPayout(id: string, input: PayoutInput) {
    return this.http.post<{ payout: Payout }>(`/api/deliverers/${encodeURIComponent(id)}/payouts`, input);
  }
  cancelPayout(payoutId: string) {
    return this.http.post(`/api/deliverer-payouts/${encodeURIComponent(payoutId)}/cancel`, {});
  }
  payouts(delivererId?: string) {
    return this.http.get<{ payouts: Payout[] }>(`/api/deliverer-payouts${delivererId ? `?${new URLSearchParams({ delivererId })}` : ""}`);
  }
  events(query: { delivererId?: string; cursor?: string } = {}) {
    const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString();
    return this.http.get<{ events: DelivererEvent[]; nextCursor: string | null }>(`/api/deliverer-events${qs ? `?${qs}` : ""}`);
  }
  report(query: { from: string; to: string; delivererId?: string }) {
    const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1])).toString();
    return this.http.get<DeliveryReport>(`/api/deliveries/report?${qs}`);
  }
}
