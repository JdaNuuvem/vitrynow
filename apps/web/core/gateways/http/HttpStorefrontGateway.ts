import type { HttpClient } from "../../http/HttpClient";
import type { StorefrontGateway } from "../StorefrontGateway";

export const CAPTCHA_HEADER = "x-captcha-token";
import { ORDER_TOKEN_HEADER, type CardPaymentRequest, type CardPaymentResult, type DeliveryZones, type Menu, type OrderTracking, type PaymentStatusResponse, type PlaceOrderInput, type PlacedOrderResponse } from "../../domain/storefront";

export class HttpStorefrontGateway implements StorefrontGateway {
  constructor(private readonly http: HttpClient) {}

  getMenu(slug: string) {
    return this.http.get<Menu>(`/stores/${slug}/menu`);
  }

  getOrderTracking(slug: string, orderId: string, token: string) {
    return this.http.get<OrderTracking>(`/stores/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/tracking`, {
      headers: { [ORDER_TOKEN_HEADER]: token },
    });
  }

  getDeliveryZones(slug: string) {
    return this.http.get<DeliveryZones>(`/stores/${slug}/delivery-zones`);
  }

  placeOrder(slug: string, input: PlaceOrderInput, options: { captchaToken?: string; idempotencyKey?: string } = {}) {
    // NG-08: com risco (cliente com pedidos pendentes) a API pede a prova do captcha neste cabeçalho.
    // S-05/C2: a chave da tentativa; reenviar depois de uma queda de rede devolve o MESMO pedido (features/loja/orderAttempt.ts).
    const extra = {
      ...(options.captchaToken ? { [CAPTCHA_HEADER]: options.captchaToken } : {}),
      ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    };
    const headers = Object.keys(extra).length > 0 ? { headers: extra } : undefined;
    return this.http.post<PlacedOrderResponse>(`/stores/${slug}/orders`, {
      type: input.type,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      address: input.type === "DELIVERY" ? input.address : undefined,
      ...(input.type === "DELIVERY" && input.neighborhoodId ? { neighborhoodId: input.neighborhoodId } : {}),
      ...(input.type === "DELIVERY" && input.expectedDeliveryFeeCents != null ? { expectedDeliveryFeeCents: input.expectedDeliveryFeeCents } : {}),
      couponCode: input.couponCode.trim() || undefined,
      paymentMethod: input.paymentMethod,
      ...(input.payOnline && input.paymentMethod === "CREDITO" ? { payOnline: true } : {}),
      changeForCents: input.changeForCents,
      tipCents: input.tipCents,
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
      items: input.cart.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        additionalIds: line.additionalIds.length > 0 ? line.additionalIds : undefined,
        ...(line.optionSelections?.length ? { optionSelections: line.optionSelections } : {}),
        ...(line.expectedUnitPriceCents !== undefined ? { expectedUnitPriceCents: line.expectedUnitPriceCents } : {}),
        notes: line.notes,
      })),
    }, headers);
  }

  cancelOrder(slug: string, orderId: string, token: string) {
    return this.http.post(`/stores/${slug}/orders/${orderId}/cancel`, undefined, { headers: { [ORDER_TOKEN_HEADER]: token } });
  }

  uploadPaymentProof(slug: string, orderId: string, token: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    return this.http.post<{ ok: true; released: boolean }>(`/stores/${slug}/orders/${orderId}/payment-proof`, form, { headers: { [ORDER_TOKEN_HEADER]: token } });
  }

  payOrderWithCard(slug: string, orderId: string, token: string, input: CardPaymentRequest) {
    return this.http.post<CardPaymentResult>(`/stores/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/card-payment`, input, {
      headers: { [ORDER_TOKEN_HEADER]: token },
    });
  }

  getPaymentStatus(slug: string, orderId: string, token: string) {
    return this.http.get<PaymentStatusResponse>(`/stores/${slug}/orders/${orderId}/payment-status`, { headers: { [ORDER_TOKEN_HEADER]: token } });
  }
}
