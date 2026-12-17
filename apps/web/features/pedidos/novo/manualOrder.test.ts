import { describe, expect, it } from "vitest";
import type { Product } from "@/core/domain/catalog";
import { addSimpleLine, initialFields, isSimpleProduct, toManualInput } from "./manualOrder";

const refri = { id: "r", name: "Refri", priceCents: 600, active: true, featured: false, description: null, imageUrl: null, additionals: [] } as unknown as Product;
const burger = { ...refri, id: "b", name: "X-Burger", additionals: [{ id: "a1", name: "Bacon", priceCents: 300 }] } as unknown as Product;

describe("Novo pedido do balcão (FACIL)", () => {
  it("produto sem opções nem adicionais entra com um toque e soma na mesma linha", () => {
    expect(isSimpleProduct(refri)).toBe(true);
    expect(isSimpleProduct(burger)).toBe(false);
    let lines = addSimpleLine([], refri);
    lines = addSimpleLine(lines, refri);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
    // linha com observação não é somada: vira outra linha
    lines = addSimpleLine([{ ...lines[0], notes: "sem gelo" }], refri);
    expect(lines.map((line) => line.quantity)).toEqual([2, 1]);
  });

  it("na mesa: vai a mesa e os itens, sem cliente, canal nem pagamento (a conta é paga no fechamento)", () => {
    const input = toManualInput(addSimpleLine([], refri), { ...initialFields, type: "MESA", tableId: "m5", customerName: "Bia", method: "PIX", paid: true, tip: "5,00", notes: "sem pressa" }, false);
    expect(JSON.parse(JSON.stringify(input))).toEqual({ type: "MESA", tableId: "m5", notes: "sem pressa", items: [{ productId: "r", quantity: 1, expectedUnitPriceCents: 600 }] });
  });

  it("troco e gorjeta vêm do campo de R$ (\"50,00\"); vazio ou zero não vai", () => {
    const input = toManualInput(addSimpleLine([], refri), { ...initialFields, method: "DINHEIRO", change: "50,00", tip: "0,00" }, false);
    expect(input.changeForCents).toBe(5000);
    expect(input.tipCents).toBeUndefined();
    expect(toManualInput([], { ...initialFields, tip: "1.234,56" }, false).tipCents).toBe(123456);
  });
});
