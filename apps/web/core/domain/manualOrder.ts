import type { OrderPaymentMethod } from "./orderDetail";
import type { OptionSelection } from "./storefront";

export type DiscountReason = "CORTESIA" | "ERRO_DO_PEDIDO" | "CLIENTE_FREQUENTE" | "PROMOCAO_DO_DIA" | "OUTRO";
// Rótulos do motivo de desconto (lista fechada MANUAL_DISCOUNT_REASONS): pedido manual e fechamento da mesa (P2) usam os mesmos.
export const DISCOUNT_REASON_LABELS: Record<DiscountReason, string> = {
  CORTESIA: "Cortesia", ERRO_DO_PEDIDO: "Erro no pedido", CLIENTE_FREQUENTE: "Cliente frequente",
  PROMOCAO_DO_DIA: "Promoção do dia", OUTRO: "Outro",
};
export type ManualOrderInput = {
  type: "BALCAO" | "DELIVERY" | "MESA"; // MESA: entra na conta da mesa e é paga no fechamento
  tableId?: string;
  customerName?: string;
  customerPhone?: string;
  address?: string;
  notes?: string;
  items: { productId: string; quantity: number; additionalIds?: string[]; optionSelections?: OptionSelection[]; expectedUnitPriceCents?: number; notes?: string }[];
  couponCode?: string;
  forceCoupon?: boolean;
  discount?: { percent: number; reason: DiscountReason };
  paymentMethod?: OrderPaymentMethod;
  alreadyPaid?: boolean;
  changeForCents?: number;
  tipCents?: number;
  channel?: "BALCAO" | "TELEFONE" | "WHATSAPP" | "OUTRO";
  // P12 (D4): o funcionário viu o aviso de produto esgotado e confirmou lançar mesmo assim.
  confirmSoldOut?: boolean;
};
export type ManualOrderResult = { orderId: string; code: string; replay?: boolean };
