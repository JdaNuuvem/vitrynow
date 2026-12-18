import { describe, expect, it } from "vitest";
import type { Dish3dProductRow } from "@/core/domain/dish3d";
import { STAGE_INFO, countByFilter, dishesAffordable, failureNext, filterProducts, finishedSince, sameNameHints, stageOf } from "./stages";

const row = (o: Partial<Dish3dProductRow> & { id: string }): Dish3dProductRow => ({
  name: o.id, category: null, imageUrl: null, model3dUrl: null, published: false, widthMm: null, heightMm: null, generating: false, lastError: null, ...o,
});

describe("etapas do prato 3D", () => {
  it("falha da plataforma (sem saldo, chave recusada) pede para avisar o suporte; as outras, tentar com outras fotos", () => {
    expect(failureNext("PROVIDER_NO_BALANCE")).toContain("avise o suporte da Vitry");
    expect(failureNext("PROVIDER_AUTH")).toContain("avise o suporte da Vitry");
    expect(failureNext("PROVIDER_FAILED")).toBe(STAGE_INFO.failed.next);
    expect(failureNext(null)).toBe(STAGE_INFO.failed.next);
  });

  it("cada combinação vira uma etapa com próximo passo", () => {
    expect(stageOf(row({ id: "a" }))).toBe("none");
    expect(stageOf(row({ id: "a", generating: true, model3dUrl: "x" }))).toBe("generating");
    expect(stageOf(row({ id: "a", lastError: "TIMEOUT" }))).toBe("failed");
    expect(stageOf(row({ id: "a", model3dUrl: "x" }))).toBe("needsSize");
    expect(stageOf(row({ id: "a", model3dUrl: "x", widthMm: 180 }))).toBe("draft");
    expect(stageOf(row({ id: "a", model3dUrl: "x", widthMm: 180, published: true }))).toBe("published");
    // erro antigo não esconde um 3D que existe
    expect(stageOf(row({ id: "a", model3dUrl: "x", widthMm: 180, lastError: "TIMEOUT" }))).toBe("draft");
  });

  it("filtros contam e filtram; busca ignora acento e maiúscula", () => {
    const list = [
      row({ id: "1", name: "Lámen", category: "Ramen" }),
      row({ id: "2", model3dUrl: "x" }),
      row({ id: "3", model3dUrl: "x", widthMm: 1, published: true }),
      row({ id: "4", generating: true }),
      row({ id: "5", lastError: "TIMEOUT" }),
    ];
    expect(countByFilter(list)).toEqual({ all: 5, todo: 1, running: 1, review: 1, published: 1, failed: 1 });
    expect(filterProducts(list, "review", "").map((p) => p.id)).toEqual(["2"]);
    expect(filterProducts(list, "all", "LAMEN").map((p) => p.id)).toEqual(["1"]);
    expect(filterProducts(list, "all", "ramen").map((p) => p.id)).toEqual(["1"]);
  });

  it("nomes repetidos mostram a categoria do outro", () => {
    const hints = sameNameHints([row({ id: "1", name: "Gyoza da casa", category: "Acompanhamentos" }), row({ id: "2", name: "gyoza da casa ", category: "Teste" }), row({ id: "3", name: "Missô" })]);
    expect(hints.get("1")).toEqual(["Teste"]);
    expect(hints.get("2")).toEqual(["Acompanhamentos"]);
    expect(hints.has("3")).toBe(false);
  });

  it("avisa só quem estava montando e terminou; conta pratos que o saldo paga", () => {
    const before = [row({ id: "1", generating: true }), row({ id: "2" })];
    const after = [row({ id: "1", model3dUrl: "x" }), row({ id: "2", model3dUrl: "y" })];
    expect(finishedSince(before, after).map((p) => p.id)).toEqual(["1"]);
    expect(dishesAffordable(400, 300)).toBe(1);
    expect(dishesAffordable(100, 300)).toBe(0);
  });
});
