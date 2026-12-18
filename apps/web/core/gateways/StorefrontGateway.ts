import type { HttpResult } from "../http/HttpClient";
import type { CardPaymentRequest, CardPaymentResult, DeliveryZones, Menu, OrderTracking, PaymentStatusResponse, PlaceOrderInput, PlacedOrderResponse } from "../domain/storefront";

export type ReadOrderTracking = () => Promise<HttpResult<OrderTracking>>;

// Rotas públicas da loja (sem login do painel): cardápio, pedido, cancelamento e pagamento.
export interface StorefrontGateway {
  getMenu(slug: string): Promise<HttpResult<Menu>>;
  getOrderTracking?(slug: string, orderId: string, token: string): Promise<HttpResult<OrderTracking>>;
  getDeliveryZones?(slug: string): Promise<HttpResult<DeliveryZones>>;
  /** `captchaToken`: prova do captcha quando a API pediu (CAPTCHA_REQUIRED). */
  placeOrder(slug: string, input: PlaceOrderInput, options?: { captchaToken?: string; idempotencyKey?: string }): Promise<HttpResult<PlacedOrderResponse>>;
  // NG-16: as duas rotas exigem o token do pedido (cabeçalho x-order-token); sem ele a API responde 404.
  cancelOrder(slug: string, orderId: string, token: string): Promise<HttpResult<unknown>>;
  getPaymentStatus(slug: string, orderId: string, token: string): Promise<HttpResult<PaymentStatusResponse>>;
  /** Comprovante do Pix pela chave da loja (foto ou PDF). O 1º envio leva o pedido para a loja. */
  uploadPaymentProof?(slug: string, orderId: string, token: string, file: File): Promise<HttpResult<{ ok: true; released: boolean }>>;
  /** Cartão pelo site: 200 = aprovado/em análise; 402 CARD_REJECTED = recusado (o pedido continua aguardando, pode tentar outro cartão). */
  payOrderWithCard?(slug: string, orderId: string, token: string, input: CardPaymentRequest): Promise<HttpResult<CardPaymentResult>>;
}
