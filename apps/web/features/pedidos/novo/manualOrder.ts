import type { Product } from "@/core/domain/catalog";
import type { DiscountReason, ManualOrderInput } from "@/core/domain/manualOrder";
import type { OrderPaymentMethod } from "@/core/domain/orderDetail";
import type { OptionSelection } from "@/core/domain/storefront";
import { unitPriceWithChoices } from "@/features/loja/productOptions";
import { digitsToCents } from "@/shared/format/money";

export type DraftLine = { product: Product; quantity: number; additionalIds: string[]; optionSelections?: OptionSelection[]; notes: string };
export type ManualFields = {
  type: ManualOrderInput["type"]; channel: NonNullable<ManualOrderInput["channel"]>;
  customerName: string; customerPhone: string; address: string; notes: string;
  couponCode: string; forceCoupon: boolean; percent: string; reason: DiscountReason;
  method: OrderPaymentMethod | ""; paid: boolean; change: string; tip: string;
  tableId: string;
};
export const initialFields: ManualFields = {
  type: "BALCAO", channel: "BALCAO", customerName: "", customerPhone: "", address: "", notes: "",
  couponCode: "", forceCoupon: false, percent: "", reason: "CORTESIA", method: "", paid: false, change: "", tip: "", tableId: "",
};

export function lineCents(line: DraftLine) {
  return unitPriceWithChoices(line.product, line) * line.quantity;
}

/** Valor do campo de R$ (MoneyInput, ex.: "10,50"); vazio ou zero = não informado. */
function moneyCents(value: string): number | undefined {
  const cents = digitsToCents(value);
  return cents > 0 ? cents : undefined;
}

/** FACIL: produto sem opções nem adicionais entra no pedido com UM toque (sem abrir janela). */
export function isSimpleProduct(product: Product): boolean {
  return !product.optionGroups?.length && !product.additionals.some((additional) => additional.id);
}

/** Soma 1 na linha "pura" do mesmo produto (sem observação nem escolhas) ou cria a linha. Máximo de 100 linhas/unidades. */
export function addSimpleLine(lines: DraftLine[], product: Product): DraftLine[] {
  const index = lines.findIndex((line) => line.product.id === product.id && !line.notes && !line.additionalIds.length && !line.optionSelections?.length);
  if (index >= 0) return lines.map((line, i) => (i === index && line.quantity < 100 ? { ...line, quantity: line.quantity + 1 } : line));
  return lines.length < 100 ? [...lines, { product, quantity: 1, additionalIds: [], notes: "" }] : lines;
}

export function toManualInput(lines: DraftLine[], fields: ManualFields, owner: boolean): ManualOrderInput {
  const optional = (s: string) => s.trim() || undefined;
  if (fields.type === "MESA") {
    // Sem cliente, entrega nem pagamento: a conta da mesa é paga no fechamento (a API recusa esses campos aqui).
    const { items, notes, couponCode, forceCoupon, discount } = toManualInput(lines, { ...fields, type: "BALCAO" }, owner);
    return { type: "MESA", tableId: fields.tableId, items, notes, couponCode, forceCoupon, discount };
  }
  return {
    type: fields.type, channel: fields.channel,
    customerName: optional(fields.customerName), customerPhone: optional(fields.customerPhone),
    address: fields.type === "DELIVERY" ? optional(fields.address) : undefined,
    notes: optional(fields.notes), couponCode: optional(fields.couponCode),
    forceCoupon: owner && !!fields.couponCode.trim() && fields.forceCoupon || undefined,
    discount: Number(fields.percent) > 0 ? { percent: Number(fields.percent), reason: fields.reason } : undefined,
    paymentMethod: fields.method || undefined, alreadyPaid: fields.paid || undefined,
    tipCents: moneyCents(fields.tip),
    changeForCents: fields.method === "DINHEIRO" ? moneyCents(fields.change) : undefined,
    items: lines.map((line) => ({
      productId: line.product.id, quantity: line.quantity,
      additionalIds: line.additionalIds.length ? line.additionalIds : undefined, notes: optional(line.notes),
      ...(line.optionSelections?.length ? { optionSelections: line.optionSelections } : {}),
      expectedUnitPriceCents: unitPriceWithChoices(line.product, line),
    })),
  };
}

// Somente a chave opaca sobrevive a uma resposta perdida. Contato, endereço e itens ficam em memória.
export function openingKey(storeId: string) {
  const name = "panel.manual.pending." + storeId;
  let key: string | null = null;
  try { key = sessionStorage.getItem(name); } catch {}
  if (!key) key = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");
  try { sessionStorage.setItem(name, key); } catch {}
  return key;
}

export function clearOpening(storeId: string, key: string) {
  try {
    const name = "panel.manual.pending." + storeId;
    if (sessionStorage.getItem(name) === key) sessionStorage.removeItem(name);
  } catch {}
}
