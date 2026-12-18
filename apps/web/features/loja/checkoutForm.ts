import type { CartLine, DeliveryType, PaymentMethod, PlaceOrderInput, Product } from "@/core/domain/storefront";
import { digitsToCents } from "@/shared/format/money";
import { isValidBrPhone } from "@/shared/format/phone";
import { choiceLabels } from "./productOptions";
import { quoteOrder } from "@meucardapio/shared-types/quote";

export type CheckoutForm = {
  deliveryType: DeliveryType;
  neighborhoodId?: string;
  expectedDeliveryFeeCents?: number;
  customerName: string;
  customerPhone: string;
  address: string;
  couponCode: string;
  paymentMethod: PaymentMethod;
  /** Com CREDITO: true = pagar agora pelo site (Mercado Pago); ausente/false = cartão na entrega. */
  payOnline?: boolean;
  // Texto mascarado do campo "Troco para" (ex.: "50,00"); só vale com DINHEIRO.
  changeFor: string;
  tipCents: number;
  /** API-40: instante ISO escolhido em "Agendar"; ausente = pedido para agora. */
  scheduledFor?: string;
};

export const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "DINHEIRO", label: "Pagar na entrega/retirada — dinheiro" },
  { value: "CREDITO", label: "Pagar na entrega/retirada — crédito" },
  { value: "DEBITO", label: "Pagar na entrega/retirada — débito" },
  { value: "VR", label: "Pagar na entrega/retirada — vale-refeição (VR)" },
  { value: "VA", label: "Pagar na entrega/retirada — vale-alimentação (VA)" },
  { value: "PIX", label: "Pagar agora — PIX" },
];

// Spec 09 §10.2: pagamento em dois blocos, com rótulos curtos (o bloco já diz "na entrega ou retirada").
// Cartão de crédito aparece nos DOIS blocos: na entrega (maquininha) e agora (pelo site, `payOnline`). A opção do bloco é que decide.
export type PaymentOption = { value: PaymentMethod; label: string; payOnline?: true };
export const PAYMENT_GROUPS: { legend: string; online: boolean; options: PaymentOption[] }[] = [
  {
    legend: "Pagar na entrega ou retirada",
    online: false,
    options: [
      { value: "DINHEIRO", label: "Dinheiro" },
      { value: "CREDITO", label: "Cartão de crédito" },
      { value: "DEBITO", label: "Cartão de débito" },
      { value: "VR", label: "Vale-refeição (VR)" },
      { value: "VA", label: "Vale-alimentação (VA)" },
    ],
  },
  {
    legend: "Pagar agora",
    online: true,
    options: [
      { value: "PIX", label: "PIX" },
      { value: "CREDITO", label: "Cartão de crédito pelo site", payOnline: true },
    ],
  },
];

export const TIP_OPTIONS_CENTS = [0, 200, 500, 1000];

export const CHANGE_TOO_LOW_MESSAGE = "o valor do troco precisa cobrir o total";
// Texto oficial T-09 (ogilvypy-textos-verdadeiros.md; spec 09 §2.4). Sem ponto final aqui: quem mostra acrescenta.
export const STORE_CLOSED_MESSAGE = "Esta loja não está recebendo pedidos agora";

export type CheckoutTotals = {
  subtotalCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  totalCents: number;
};

// SSOT D5: a MESMA função de cotação do servidor (shared-types/quote), menos o cupom (que só ele conhece):
// taxa de entrega só em DELIVERY. O servidor recalcula e, se divergir, responde 409 com o valor certo.
export function checkoutTotals(input: {
  subtotalCents: number;
  deliveryType: DeliveryType;
  deliveryFeeCents: number;
  tipCents: number;
}): CheckoutTotals {
  const quote = quoteOrder({
    lineTotalsCents: [input.subtotalCents],
    delivery: input.deliveryType === "DELIVERY" ? { baseFeeCents: input.deliveryFeeCents } : null,
    tipCents: input.tipCents,
  });
  return { subtotalCents: quote.subtotalCents, deliveryFeeCents: quote.deliveryFeeCents, tipCents: quote.tipCents, totalCents: quote.totalCents };
}

export function changeForCents(form: CheckoutForm): number | undefined {
  if (form.paymentMethod !== "DINHEIRO") return undefined;
  const cents = digitsToCents(form.changeFor);
  return cents > 0 ? cents : undefined;
}

// Com cupom o total final só o servidor sabe; nesse caso não bloqueamos aqui pra não recusar
// um troco que na verdade cobre o total com desconto — o servidor valida de qualquer jeito.
export function validateChange(form: CheckoutForm, totalCents: number): string | null {
  const cents = changeForCents(form);
  if (cents === undefined || form.couponCode.trim()) return null;
  return cents < totalCents ? CHANGE_TOO_LOW_MESSAGE : null;
}

export function toPlaceOrderInput(form: CheckoutForm, cart: PlaceOrderInput["cart"]): PlaceOrderInput {
  return {
    type: form.deliveryType,
    ...(form.deliveryType === "DELIVERY" ? { neighborhoodId: form.neighborhoodId, expectedDeliveryFeeCents: form.expectedDeliveryFeeCents } : {}),
    customerName: form.customerName,
    customerPhone: form.customerPhone,
    address: form.address,
    couponCode: form.couponCode,
    paymentMethod: form.paymentMethod,
    ...(form.payOnline && form.paymentMethod === "CREDITO" ? { payOnline: true as const } : {}),
    changeForCents: changeForCents(form),
    tipCents: form.tipCents > 0 ? form.tipCents : undefined,
    ...(form.scheduledFor ? { scheduledFor: form.scheduledFor } : {}),
    cart,
  };
}

// ---------- validação por campo (espelha o que o servidor já recusa: createOrderSchema) ----------
export type CheckoutField = "customerName" | "customerPhone" | "address" | "changeFor";
export type CheckoutErrors = Partial<Record<CheckoutField, string>>;

// Ordem em que os campos aparecem na tela: o foco vai ao primeiro com erro.
export const CHECKOUT_FIELD_ORDER: readonly CheckoutField[] = ["customerName", "customerPhone", "address", "changeFor"];

export const NAME_REQUIRED_MESSAGE = "Informe seu nome.";
export const PHONE_INVALID_MESSAGE = "Informe um telefone com DDD.";
export const ADDRESS_REQUIRED_MESSAGE = "Informe o endereço de entrega.";

// Limites do servidor (createOrderSchema): nome 1–80, endereço até 280, cupom até 50. Telefone: a regra única do
// Brasil (DDD + 10/11 dígitos, `isValidBrPhone`, a mesma do `phoneSchema` da API).
export const CHECKOUT_LIMITS = { customerName: 80, address: 280, couponCode: 50 } as const;
export const NAME_TOO_LONG_MESSAGE = `Use no máximo ${CHECKOUT_LIMITS.customerName} caracteres.`;
export const ADDRESS_TOO_LONG_MESSAGE = `Use no máximo ${CHECKOUT_LIMITS.address} caracteres.`;
export function validateCheckout(form: CheckoutForm, totalCents: number): CheckoutErrors {
  const errors: CheckoutErrors = {};
  const name = form.customerName.trim();
  if (name.length === 0) errors.customerName = NAME_REQUIRED_MESSAGE;
  else if (Array.from(name).length > CHECKOUT_LIMITS.customerName) errors.customerName = NAME_TOO_LONG_MESSAGE;
  if (!isValidBrPhone(form.customerPhone)) errors.customerPhone = PHONE_INVALID_MESSAGE;
  const address = form.address.trim();
  if (form.deliveryType === "DELIVERY" && address.length === 0) errors.address = ADDRESS_REQUIRED_MESSAGE;
  else if (form.deliveryType === "DELIVERY" && Array.from(address).length > CHECKOUT_LIMITS.address) errors.address = ADDRESS_TOO_LONG_MESSAGE;
  const change = validateChange(form, totalCents);
  if (change) errors.changeFor = change;
  return errors;
}

export function firstInvalidField(errors: CheckoutErrors): CheckoutField | null {
  return CHECKOUT_FIELD_ORDER.find((field) => errors[field] !== undefined) ?? null;
}

// ---------- resumo mostrado na tela de resultado (spec 09 §10.2) ----------
export type OrderSummary = {
  lines: string[];
  totalCents: number | null;
  discountCents?: number;
  paymentLabel: string;
  deliveryLabel: string;
  address: string | null;
};

export const isOptionSelected = (form: Pick<CheckoutForm, "paymentMethod" | "payOnline">, option: PaymentOption) =>
  form.paymentMethod === option.value && Boolean(form.payOnline && form.paymentMethod === "CREDITO") === Boolean(option.payOnline);

export function paymentLabel(method: PaymentMethod, payOnline = false): string {
  for (const group of PAYMENT_GROUPS) {
    const found = group.options.find((option) => isOptionSelected({ paymentMethod: method, payOnline }, option));
    if (found) return found.label;
  }
  return method;
}

// "2× Pizza + Bacon, Queijo" por linha do carrinho. Produto que sumiu do menu aparece como item genérico.
export function buildOrderSummary(form: CheckoutForm, cart: CartLine[], products: Map<string, Product>, totalCents: number): OrderSummary {
  const lines = cart.map((line) => {
    const product = products.get(line.productId);
    const extras = product ? choiceLabels(product, line) : [];
    return `${line.quantity}× ${product?.name ?? "Item"}${extras.length > 0 ? ` + ${extras.join(", ")}` : ""}`;
  });
  const delivery = form.deliveryType === "DELIVERY";
  return {
    lines,
    totalCents,
    paymentLabel: paymentLabel(form.paymentMethod, form.payOnline),
    deliveryLabel: delivery ? "Entrega" : "Retirada no local",
    address: delivery && form.address.trim() ? form.address.trim() : null,
  };
}
