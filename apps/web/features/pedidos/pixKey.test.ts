import { describe, expect, it } from "vitest";
import type { Order } from "@/core/domain/orders";
import { paymentBadges } from "./components/OrderCard";
import { paymentView } from "./detail/detailFormat";
import { needsPixCheck } from "./detail/PixReceivedAction";

// Pix pela CHAVE da loja (sem Mercado Pago): o pedido não tem cobrança no provedor; a equipe confere no banco e confirma.
const base = { id: "o1", code: "A1", type: "BALCAO", status: "PENDENTE", customerName: null, totalCents: 4719, items: [], delivererId: null } as unknown as Order;

describe("Pix pela chave da loja no painel", () => {
  it("selo: 'Pix a conferir' até a equipe confirmar; depois 'Pix recebido'", () => {
    expect(paymentBadges({ ...base, payment: null, paymentMethod: "PIX", paidAt: null })).toEqual([{ text: "Pix a conferir", tone: "warn" }]);
    expect(paymentBadges({ ...base, payment: null, paymentMethod: "PIX", paidAt: "2026-12-03T20:00:00Z" })).toEqual([{ text: "Pix recebido ✓", tone: "ok" }]);
    expect(paymentBadges({ ...base, payment: null, paymentMethod: "DINHEIRO", paidAt: null })).toEqual([]);
    expect(paymentBadges({ ...base, payment: { status: "APROVADO" }, paymentMethod: "PIX" })).toEqual([{ text: "PIX pago ✓", tone: "ok" }]);
    expect(paymentBadges({ ...base, status: "CANCELADO", payment: null, paymentMethod: "PIX", paidAt: null })).toEqual([]);
  });

  it("texto do pagamento e quando aparece o botão 'Pix recebido'", () => {
    const pending = { paymentMethod: "PIX" as const, payment: null, totalCents: 4719, changeForCents: null, paidAt: null, status: "EM_PREPARO" as const };
    expect(paymentView(pending).lines).toEqual(["PIX (conferir na hora)"]);
    expect(paymentView({ ...pending, paidAt: "2026-12-03T20:00:00Z" }).lines).toEqual(["Pix recebido (chave da loja)"]);
    expect(needsPixCheck(pending)).toBe(true);
    expect(needsPixCheck({ ...pending, paidAt: "2026-12-03T20:00:00Z" })).toBe(false);
    expect(needsPixCheck({ ...pending, status: "CANCELADO" })).toBe(false);
    expect(needsPixCheck({ ...pending, payment: { status: "PENDENTE" } as never })).toBe(false); // Mercado Pago confirma sozinho
  });
});
