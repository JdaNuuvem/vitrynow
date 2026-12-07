import { formatCents as brl } from "@meucardapio/shared-types";
import type { OrderPaymentMethod, OrderStatus, OrderType } from "@meucardapio/db";
import type { OrderLine } from "../../lib/orderItems";
import type { IfoodAction } from "./ifood.client";

// Tradução pura iFood ⇄ Vitry (sem banco, sem rede). Valores do iFood vêm em REAIS (double); aqui viram centavos.

const cents = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : 0);
const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => (value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {});
const arr = (value: unknown): Obj[] => (Array.isArray(value) ? value.map(obj) : []);

export const IFOOD_PAYMENT_METHOD: Record<string, OrderPaymentMethod> = {
  CASH: "DINHEIRO",
  PIX: "PIX",
  CREDIT: "CREDITO",
  DEBIT: "DEBITO",
  MEAL_VOUCHER: "VR",
  FOOD_VOUCHER: "VA",
};

const PAYMENT_LABEL: Record<string, string> = {
  CASH: "Dinheiro",
  PIX: "Pix",
  CREDIT: "Crédito",
  DEBIT: "Débito",
  MEAL_VOUCHER: "Vale-refeição",
  FOOD_VOUCHER: "Vale-alimentação",
  GIFT_CARD: "Vale-presente",
  DIGITAL_WALLET: "Carteira digital",
  OTHER: "Outro",
};

const SPONSOR_LABEL: Record<string, string> = { IFOOD: "iFood", MERCHANT: "Loja", EXTERNAL: "Parceiro", CHAIN: "Rede" };


/** O que o painel precisa mostrar e não tem coluna própria (critérios de homologação: bandeira, troco, cupom e quem paga, código de coleta). */
export type IfoodOrderExtra = {
  displayId: string | null;
  orderType: string;
  orderTiming: string;
  deliveredBy: "IFOOD" | "MERCHANT" | null;
  pickupCode: string | null;
  localizer: string | null;
  isTest: boolean;
  payments: Array<{ method: string; type: string; valueCents: number; brand: string | null; changeForCents: number | null }>;
  prepaidCents: number;
  pendingCents: number;
  benefits: Array<{ target: string; valueCents: number; sponsors: Array<{ name: string; valueCents: number }> }>;
  additionalFeesCents: number;
};

export type MappedIfoodOrder = {
  type: OrderType;
  lines: OrderLine[];
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  notes: string | null;
  internalNote: string | null;
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  paymentMethod: OrderPaymentMethod | null;
  changeForCents: number | null;
  scheduledFor: Date | null;
  externalDisplayId: string | null;
  extra: IfoodOrderExtra;
};

/** `skuToProductId`: liga o item do iFood ao produto da loja pelo código PDV (externalCode = Product.sku). */
export function mapIfoodOrder(details: unknown, skuToProductId: (sku: string) => string | null = () => null): MappedIfoodOrder {
  const d = obj(details);
  const orderType = String(d.orderType ?? "DELIVERY");
  const delivery = obj(d.delivery);
  const takeout = obj(d.takeout);
  const customer = obj(d.customer);
  const phone = obj(customer.phone);
  const total = obj(d.total);
  const payments = obj(d.payments);

  const lines: OrderLine[] = arr(d.items).map((item) => {
    const rawQty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
    const wholeUnits = Number.isInteger(rawQty);
    // Venda por peso/fração no iFood (unit g/kg): vira UMA linha com o valor total (mesma regra do nosso produto por peso).
    const quantity = wholeUnits ? rawQty : 1;
    const totalCents = cents(item.totalPrice ?? item.price);
    const unitName = !wholeUnits && str(item.unit) ? ` (${rawQty} ${String(item.unit)})` : "";
    const sku = str(item.externalCode);
    const optionCopies = arr(item.options).flatMap((option) => [
      {
        groupName: str(option.groupName) ?? "Complemento",
        name: str(option.name) ?? "",
        priceCents: cents(option.unitPrice) + cents(option.addition),
        quantity: typeof option.quantity === "number" && option.quantity > 0 ? Math.round(option.quantity) : 1,
        priceMode: "SUM" as const,
      },
      ...arr(option.customizations ?? option.customization).map((c) => ({
        groupName: str(c.groupName) ?? str(option.name) ?? "Complemento",
        name: str(c.name) ?? "",
        priceCents: cents(c.unitPrice) + cents(c.addition),
        quantity: typeof c.quantity === "number" && c.quantity > 0 ? Math.round(c.quantity) : 1,
        priceMode: "SUM" as const,
      })),
    ]);
    return {
      // Sem código PDV que bata com um produto da loja: o item entra só com o nome (o estoque não dá baixa dele).
      productId: (sku ? skuToProductId(sku) : null) as string,
      productName: (str(item.name) ?? "Item") + unitName,
      quantity,
      unitPriceCents: Math.round(totalCents / quantity),
      notes: str(item.observations),
      lineTotalCents: totalCents,
      additionals: [],
      optionCopies,
      listPriceCents: null,
      weightGrams: null,
      pricePerKgCents: null,
    };
  });

  const methods = arr(payments.methods).map((m) => ({
    method: String(m.method ?? "OTHER").trim(),
    type: String(m.type ?? "ONLINE"),
    valueCents: cents(m.value),
    brand: str(obj(m.card).brand) ?? str(obj(m.wallet).name),
    changeForCents: obj(m.cash).changeFor !== undefined ? cents(obj(m.cash).changeFor) : null,
  }));
  const main = [...methods].sort((a, b) => b.valueCents - a.valueCents)[0];
  const cash = methods.find((m) => m.method === "CASH" && m.type === "OFFLINE");

  const benefits = arr(d.benefits).map((b) => ({
    target: String(b.target ?? "CART"),
    valueCents: cents(b.value),
    sponsors: arr(b.sponsorshipValues)
      .map((s) => ({ name: String(s.name ?? ""), valueCents: cents(s.value) }))
      .filter((s) => s.valueCents > 0),
  }));

  const deliveredBy = delivery.deliveredBy === "IFOOD" || delivery.deliveredBy === "MERCHANT" ? delivery.deliveredBy : null;
  const pickupCode = str(delivery.pickupCode);

  // Observações que a cozinha e o entregador precisam ver (vão no tíquete).
  const notes = [
    str(delivery.observations) && `Entrega: ${str(delivery.observations)}`,
    str(takeout.observations) && `Retirada: ${str(takeout.observations)}`,
    str(d.extraInfo),
    pickupCode && `Código de coleta: ${pickupCode}`,
    ...methods.filter((m) => m.type === "OFFLINE").map((m) => `Cobrar na entrega: ${PAYMENT_LABEL[m.method] ?? m.method}${m.brand ? ` ${m.brand}` : ""} ${brl(m.valueCents)}${m.changeForCents ? ` (troco para ${brl(m.changeForCents)}: ${brl(Math.max(0, m.changeForCents - m.valueCents))})` : ""}`),
    ...benefits.map((b) => `Cupom ${brl(b.valueCents)}${b.sponsors.length ? ` pago por ${b.sponsors.map((s) => SPONSOR_LABEL[s.name] ?? s.name).join(" + ")}` : ""}`),
  ].filter(Boolean) as string[];

  // CPF/CNPJ da nota: só no detalhe do painel (nunca no tíquete que vai com o entregador).
  const document = str(customer.documentNumber);
  const address = obj(delivery.deliveryAddress);
  const addressText = orderType === "DELIVERY"
    ? [str(address.formattedAddress) ?? [str(address.streetName), str(address.streetNumber)].filter(Boolean).join(", "), str(address.complement), str(address.neighborhood), str(address.city) && `${str(address.city)}${str(address.state) ? `/${str(address.state)}` : ""}`, str(address.reference) && `Ref.: ${str(address.reference)}`]
        .filter(Boolean)
        .join(" · ") || null
    : null;

  const schedule = obj(d.schedule);
  const scheduledStart = d.orderTiming === "SCHEDULED" ? str(schedule.deliveryDateTimeStart) : null;

  return {
    type: orderType === "DELIVERY" ? "DELIVERY" : "BALCAO", // TAKEOUT e DINE_IN = retirada no balcão
    lines,
    customerName: str(customer.name),
    customerPhone: str(phone.number),
    address: addressText,
    notes: notes.length ? notes.join("\n").slice(0, 2000) : null,
    internalNote: document ? `CPF/CNPJ na nota: ${document}` : null,
    subtotalCents: cents(total.subTotal),
    discountCents: cents(total.benefits),
    deliveryFeeCents: cents(total.deliveryFee),
    totalCents: cents(total.orderAmount),
    paymentMethod: main ? (IFOOD_PAYMENT_METHOD[main.method] ?? null) : null,
    changeForCents: cash?.changeForCents ?? null,
    scheduledFor: scheduledStart ? new Date(scheduledStart) : null,
    externalDisplayId: str(d.displayId),
    extra: {
      displayId: str(d.displayId),
      orderType,
      orderTiming: String(d.orderTiming ?? "IMMEDIATE"),
      deliveredBy,
      pickupCode,
      localizer: str(phone.localizer),
      isTest: d.isTest === true,
      payments: methods,
      prepaidCents: cents(payments.prepaid),
      pendingCents: cents(payments.pending),
      benefits,
      additionalFeesCents: cents(total.additionalFees),
    },
  };
}

/** Evento do iFood ⇒ status que o pedido deve ter aqui. null = evento informativo (não muda o status). */
export function statusForEvent(fullCode: string, type: OrderType): OrderStatus | null {
  switch (fullCode) {
    case "CONFIRMED":
      return "CONFIRMADO";
    case "PREPARATION_STARTED":
    case "SEPARATION_STARTED":
      return "EM_PREPARO";
    case "READY_TO_PICKUP":
      return "PRONTO";
    case "DISPATCHED":
      return type === "DELIVERY" ? "SAIU_PARA_ENTREGA" : "PRONTO";
    case "CONCLUDED":
      return "CONCLUIDO";
    case "CANCELLED":
      return "CANCELADO";
    default:
      return null;
  }
}

/** Mudança feita no painel ⇒ ação no iFood. `dispatch` só na entrega PRÓPRIA (na do iFood quem despacha é o entregador). */
export function actionForStatus(to: OrderStatus, deliveredBy: "IFOOD" | "MERCHANT" | null): IfoodAction | null {
  switch (to) {
    case "CONFIRMADO":
      return "confirm";
    case "EM_PREPARO":
      return "startPreparation";
    case "PRONTO":
      return "readyToPickup";
    case "SAIU_PARA_ENTREGA":
      return deliveredBy === "MERCHANT" ? "dispatch" : null;
    default:
      return null;
  }
}

// Nosso motivo de cancelamento ⇒ código do iFood (GET /cancellationReasons devolve os válidos para CADA pedido; se o
// preferido não estiver na lista, usamos o primeiro válido). 501 problemas de sistema · 502 duplicado · 503 item
// indisponível · 504 sem entregador · 505 cardápio desatualizado · 506 fora da área · 507 golpe/trote · 508 fora do
// horário · 509 dificuldades internas · 511 área de risco · 512 abre mais tarde.
export const IFOOD_CANCEL_CODE: Record<string, string> = {
  ITEM_EM_FALTA: "503",
  FORA_DA_AREA: "506",
  LOJA_SEM_CAPACIDADE: "509",
  DUPLICADO_OU_ERRO: "502",
  NAO_ATENDEU_ENDERECO: "506",
  CLIENTE_DESISTIU: "509",
  AGENDAMENTO_NAO_ATENDIDO: "508",
  OUTRO: "509",
};

export function pickCancelCode(reasonCode: string, valid: ReadonlyArray<{ cancelCodeId: string }>): string | null {
  const preferred = IFOOD_CANCEL_CODE[reasonCode] ?? "509";
  if (valid.some((r) => r.cancelCodeId === preferred)) return preferred;
  return valid[0]?.cancelCodeId ?? null;
}
