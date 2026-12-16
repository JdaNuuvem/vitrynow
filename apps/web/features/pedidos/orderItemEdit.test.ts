import { describe, expect, it } from "vitest";
import type { OrderTimelineEntry } from "@meucardapio/shared-types";
import { errorMessages } from "@meucardapio/shared-types/errors";
import type { DetailItem, OrderDetail } from "@/core/domain/orderDetail";
import { activeItems, addItemsHref, canCancelItem, canceledItemText, cancelItemTarget, ITEM_CANCEL_REASON_CODES, itemEditNote } from "./orderItemEdit";
import { CANCEL_REASONS } from "./cancelReasons";
import { timelineLines } from "./detail/OrderTimeline";

// P6 (auditoria de exceções, D6): cancelar um item / acrescentar itens.
const item = (id: string, over: Partial<DetailItem> = {}): DetailItem => ({ id, productName: id, quantity: 1, unitPriceCents: 1000, notes: null, ...over });
const canceled = { at: "2026-12-15T12:30:00Z", by: "Ana", reasonCode: "ITEM_EM_FALTA", reasonText: null, stockWasted: false };
const order = (over: Partial<OrderDetail> = {}) =>
  ({ id: "o1", code: "0042", status: "CONFIRMADO", items: [item("a"), item("b"), item("c", { canceled })], itemEdit: { block: null, canCancel: true, canAdd: true }, ...over }) as OrderDetail;

describe("orderItemEdit", () => {
  it("só os motivos que cabem a um item, todos da lista única", () => {
    const known = CANCEL_REASONS.map((reason) => reason.code);
    expect(ITEM_CANCEL_REASON_CODES.every((code) => known.includes(code))).toBe(true);
    expect(ITEM_CANCEL_REASON_CODES).not.toContain("ENDERECO_INVALIDO");
  });

  it("Cancelar item: servidor deixa, item ativo e não o último ativo", () => {
    const o = order();
    expect(activeItems(o).map((i) => i.id)).toEqual(["a", "b"]);
    expect(canCancelItem(o, o.items[0])).toBe(true);
    expect(canCancelItem(o, o.items[2])).toBe(false); // já cancelado
    expect(canCancelItem(order({ items: [item("a"), item("c", { canceled })] }), item("a"))).toBe(false); // último ativo
    expect(canCancelItem(order({ itemEdit: { block: null, canCancel: false, canAdd: true } }), item("a"))).toBe(false);
    expect(canCancelItem(order({ itemEdit: undefined }), item("a"))).toBe(false); // API antiga: nada aparece
  });

  it("alvo da folha: linha com adicionais e 'já foi feito' só em preparo ou pronto", () => {
    const withExtra = item("a", { quantity: 2, unitPriceCents: 1000, additionals: [{ name: "Bacon", priceCents: 300 }] });
    expect(cancelItemTarget(order(), withExtra)).toMatchObject({ order: { id: "o1", code: "0042" }, lineCents: 2600, mayBeMade: false });
    expect(cancelItemTarget(order({ status: "EM_PREPARO" }), withExtra).mayBeMade).toBe(true);
    expect(cancelItemTarget(order({ status: "PRONTO" }), withExtra).mayBeMade).toBe(true);
  });

  it("aviso do bloqueio vem do catálogo de erros; encerrado não avisa", () => {
    expect(itemEditNote(order())).toBeNull();
    expect(itemEditNote(order({ itemEdit: { block: "ITEM_EDIT_PAID", canCancel: false, canAdd: false } }))).toBe(errorMessages.ITEM_EDIT_PAID.message);
    expect(itemEditNote(order({ itemEdit: { block: "ITEM_EDIT_CLOSED", canCancel: false, canAdd: false } }))).toBeNull();
  });

  it("texto do item cancelado: quem, hora, motivo (Outro = a nota) e desperdício", () => {
    const at = () => "09:30";
    const label = (code: string | null) => CANCEL_REASONS.find((reason) => reason.code === code)?.label ?? null;
    expect(canceledItemText(item("a"), at, label)).toBeNull();
    expect(canceledItemText(item("a", { canceled }), at, label)).toBe("Cancelado por Ana às 09:30 · Item em falta");
    expect(canceledItemText(item("a", { canceled: { ...canceled, by: null, reasonCode: "OUTRO", reasonText: "trocou", stockWasted: true } }), at, label)).toBe(
      "Cancelado às 09:30 · trocou · desperdício",
    );
  });

  it("link de acrescentar", () => {
    expect(addItemsHref("c1 x")).toBe("/dashboard/pedidos/novo?acrescentar=c1%20x");
  });

  it("linha do tempo: item cancelado (tom de cancelamento, com motivo) e acrescentado (sem motivo)", () => {
    const entry = (over: Partial<OrderTimelineEntry>): OrderTimelineEntry => ({ at: "2026-12-15T12:00:00Z", status: "EM_PREPARO", kind: "ITEM_CANCEL", source: "PANEL", by: "Ana", byRole: "STAFF", reasonCode: null, reasonText: null, ...over });
    const lines = timelineLines(
      [entry({ kind: "ADVANCE", status: "PENDENTE" }), entry({ item: "1× Coca", reasonCode: "CLIENTE_DESISTIU" }), entry({ kind: "ITEM_ADD", item: "2× Pizza", reasonCode: "x" })],
      (iso) => iso.slice(11, 16),
    );
    expect(lines.slice(1).map((l) => [l.what, l.who, l.reason, l.tone])).toEqual([
      ["Item cancelado: 1× Coca", "Ana (equipe)", "Cliente desistiu", "cancel"],
      ["Acrescentou: 2× Pizza", "Ana (equipe)", null, "normal"],
    ]);
  });
});
