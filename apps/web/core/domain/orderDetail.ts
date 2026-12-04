import type { PanelRole } from "@meucardapio/shared-types/constants";
import type { Order, PaymentStatus } from "./orders";
import type { OrderOptionSnapshot } from "./storefront";

// Detalhe do pedido no painel (GET /api/orders/:id, API-54a, PRD-15). O SERVIDOR já aplicou a máscara por papel e por
// idade do pedido: quando `contactMasked` é verdadeiro, `customerPhone` vem mascarado e `address` vem nulo.
// A tela mostra o que chegou; nunca decide o que o papel pode ver.

export type OrderPaymentMethod = "DINHEIRO" | "PIX" | "CREDITO" | "DEBITO" | "VR" | "VA";

export type DetailItem = {
  id: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  additionals?: { name: string; priceCents: number }[];
  options?: OrderOptionSnapshot[];
  notes: string | null;
};

export function detailItemTotal(item: Pick<DetailItem, "quantity" | "unitPriceCents" | "additionals" | "options">) {
  const legacy = (item.additionals ?? []).reduce((sum, entry) => sum + entry.priceCents, 0);
  // Convenção da API (RN-B8-03): `unitPriceCents` JÁ traz a variação e as opções SUM; só os adicionais LEGADOS ficam fora do unitário.
  // `options` serve para exibir (grupo, nome, quantidade): somar de novo aqui cobraria o extra em dobro.
  return (item.unitPriceCents + legacy) * item.quantity;
}

export type DetailPayment = {
  status: PaymentStatus;
  amountCents: number;
  expiresAt: string | null;
  refundPending: boolean;
  reconcileRequired: boolean;
  refundManual?: boolean;
  /** API-69: estorno que passou do teto de tentativas automáticas (só o dono encerra). */
  refundStuck?: boolean;
  refundAbandoned?: boolean;
};

// Quem cancelou e por quê (só em pedido cancelado). `by` é o PAPEL (nunca o e-mail).
export type DetailCancel = {
  reasonCode: string | null;
  reasonText: string | null;
  customerMessage: string | null;
  at: string;
  by: PanelRole | "CUSTOMER" | "SYSTEM" | string;
};

export type OrderDetail = Omit<Order, "items" | "payment"> & {
  items: DetailItem[];
  customerPhone: string | null;
  hasPhone: boolean;
  address: string | null;
  hasAddress: boolean;
  contactMasked: boolean;
  // Só no detalhe, nunca na lista (API-54b): o servidor não conseguiu registrar o acesso ao contato e, por segurança
  // (falha fechada), devolveu o telefone e o endereço mascarados. Não é questão de papel: tentar de novo pode resolver.
  contactUnavailable?: "AUDIT_UNAVAILABLE";
  notes: string | null;
  /** Observação INTERNA da equipe (o cliente nunca vê; não sai na lista nem no histórico). */
  internalNote?: string | null;
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  paymentMethod: OrderPaymentMethod | null;
  /** Quando o dinheiro entrou (dinheiro concluído, mesa recebida, "Pix recebido" da chave da loja). */
  paidAt?: string | null;
  changeForCents: number | null;
  deliverer: { id: string; name: string } | null;
  printedAt: string | null;
  updatedAt: string;
  canceledAt: string | null;
  payment: DetailPayment | null;
  cancel: DetailCancel | null;
};
