import { describe, expect, it } from "vitest";
import type { OrderTimelineEntry } from "@meucardapio/shared-types";
import { cancelRequestCardText, cancelRequestKitchenText, cancelRequestReason, draftFromCancelRequest, validateReject } from "./cancelRequest";
import { timelineLines } from "./detail/OrderTimeline";

// P7 (auditoria de exceções, fase 2): pedido de cancelamento.
const request = { id: "r1", at: "2026-12-15T12:00:00Z", by: "Ana", reasonCode: "CLIENTE_DESISTIU", reasonText: null, kitchenAnswer: null, kitchenAnsweredAt: null };

describe("pedido de cancelamento: textos", () => {
  it("faixa do cartão com e sem a resposta da cozinha", () => {
    expect(cancelRequestCardText(request)).toBe("Cancelamento pedido");
    expect(cancelRequestCardText({ ...request, kitchenAnswer: "PREPARADO" })).toBe("Cancelamento pedido · Cozinha: Já preparado");
    expect(cancelRequestKitchenText(request)).toBe("A cozinha ainda não respondeu.");
    expect(cancelRequestKitchenText({ ...request, kitchenAnswer: "NAO_COMECEI" })).toBe("Ainda não começou");
  });

  it("motivo: rótulo da lista e, em Outro, a nota", () => {
    expect(cancelRequestReason(request)).toBe("Cliente desistiu");
    expect(cancelRequestReason({ ...request, reasonCode: "OUTRO", reasonText: "Foi embora" })).toBe("Outro · Foi embora");
  });
});

describe("draftFromCancelRequest: quem decide abre a folha de cancelar já preenchida", () => {
  it("sem pedido de cancelamento: folha vazia", () => {
    expect(draftFromCancelRequest({ cancelRequest: null })).toEqual({ code: null, text: "" });
  });
  it("motivo pedido; nota só em Outro; desperdício quando a cozinha disse que preparou (D6)", () => {
    expect(draftFromCancelRequest({ cancelRequest: request })).toEqual({ code: "CLIENTE_DESISTIU", text: "" });
    expect(draftFromCancelRequest({ cancelRequest: { ...request, reasonCode: "OUTRO", reasonText: "Foi embora", kitchenAnswer: "PREPARADO" } })).toEqual({
      code: "OUTRO",
      text: "Foi embora",
      stockWasted: true,
    });
    expect(draftFromCancelRequest({ cancelRequest: { ...request, kitchenAnswer: "NAO_COMECEI" } })).not.toHaveProperty("stockWasted");
  });
  it("código que a tela não conhece: a pessoa escolhe o motivo", () => {
    expect(draftFromCancelRequest({ cancelRequest: { ...request, reasonCode: "NOVO" } }).code).toBeNull();
  });
});

describe("validateReject: recusar exige o motivo", () => {
  it("vazio, só espaços e longo demais", () => {
    expect(validateReject("  ")).toEqual({ ok: false, hint: "Escreva o motivo da recusa para continuar" });
    expect(validateReject("x".repeat(201)).ok).toBe(false);
    expect(validateReject("Já saiu para entrega")).toEqual({ ok: true });
  });
});

describe("linha do tempo: pedido de cancelamento", () => {
  const at = (iso: string) => iso.slice(11, 16);
  const entry = (over: Partial<OrderTimelineEntry>): OrderTimelineEntry => ({ at: "2026-12-15T12:00:00Z", status: "", kind: "CANCEL_REQUEST", source: "PANEL", by: "Ana", byRole: "STAFF", reasonCode: null, reasonText: null, ...over });
  it("pediu, cozinha respondeu e recusado, com quem e o motivo", () => {
    const lines = timelineLines(
      [
        entry({ at: "2026-12-15T12:00:00Z", status: "PENDENTE", kind: "ADVANCE" }),
        entry({ at: "2026-12-15T12:05:00Z", reasonCode: "CLIENTE_DESISTIU" }),
        entry({ at: "2026-12-15T12:06:00Z", kind: "CANCEL_REQUEST_KITCHEN", by: "Beto", reasonCode: "PREPARADO" }),
        entry({ at: "2026-12-15T12:07:00Z", kind: "CANCEL_REQUEST_REJECTED", by: null, byRole: "OWNER", reasonText: "Já está saindo" }),
      ],
      (iso) => at(iso),
    );
    expect(lines.slice(1).map((l) => [l.what, l.who, l.reason])).toEqual([
      ["Pediu o cancelamento", "Ana (equipe)", "Cliente desistiu"],
      ["Cozinha respondeu: Já preparado", "Beto (equipe)", null],
      ["Pedido de cancelamento recusado", "Dono", "Já está saindo"],
    ]);
  });
});
