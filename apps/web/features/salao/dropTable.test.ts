import { describe, expect, it } from "vitest";
import { footprint, resolveDrop } from "./dropTable";
import type { SalaoTable } from "./types";

const mesa = (id: string, posX: number, posZ = 0, extra: Partial<SalaoTable> = {}, rotation = 0): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX, posZ, rotation, shape: "SQUARE", seats: 4, area: null }, ...extra,
});

describe("salão: soltar mesa perto de outra", () => {
  it("longe: não faz nada", () => {
    expect(resolveDrop([mesa("01", 0), mesa("02", 3)], "02")).toEqual({ kind: "none" });
  });
  it("em cima de outra: gruda do lado e junta", () => {
    expect(resolveDrop([mesa("01", 0), mesa("02", 0.3)], "02")).toEqual({ kind: "join", leaderId: "01", posX: 0.85, posZ: 0 });
  });
  it("quase encostada (pelo eixo z): gruda e junta", () => {
    expect(resolveDrop([mesa("01", 0), mesa("02", 0, -1)], "02")).toEqual({ kind: "join", leaderId: "01", posX: 0, posZ: -0.85 });
  });
  it("perto de uma mesa juntada: junta na principal do grupo", () => {
    const r = resolveDrop([mesa("01", 0), mesa("02", 0.85, 0, { joinedToId: "01" }), mesa("03", 1.8)], "03");
    expect(r).toMatchObject({ kind: "join", leaderId: "01", posX: 1.7 });
  });
  it("mesa que já está junta com outra: é empurrada e explica", () => {
    const r = resolveDrop([mesa("01", 0), mesa("02", 5, 0, { joinedToId: "03" }), mesa("03", 6)], "02");
    expect(r).toEqual({ kind: "push", posX: 5.15, posZ: 0, reason: "" }); // perto da própria principal: só alinha
    const r2 = resolveDrop([mesa("01", 0), mesa("02", 0.4, 0, { joinedToId: "03" }), mesa("03", 6)], "02");
    expect(r2).toMatchObject({ kind: "push", posX: 1.45, reason: expect.stringContaining("separe") });
  });
  it("inativa: empurra", () => {
    expect(resolveDrop([mesa("01", 0, 0, { active: false }), mesa("02", 0.2)], "02")).toMatchObject({ kind: "push", reason: expect.stringContaining("inativa") });
  });
  it("grupo cheio (8): empurra", () => {
    const grupo = [mesa("01", 0), ...Array.from({ length: 7 }, (_, i) => mesa(`m${i}`, 0.85 * (i + 1), 0, { joinedToId: "01" }))];
    expect(resolveDrop([...grupo, mesa("09", 0, 0.5)], "09")).toMatchObject({ kind: "push", reason: expect.stringContaining("8") });
  });
  it("girada 90°: troca largura e profundidade", () => {
    const rect = mesa("r", 0, 0, { layout: { posX: 0, posZ: 0, rotation: 90, shape: "RECT", seats: 6, area: null } });
    const f = footprint(rect);
    expect(f.w).toBeCloseTo(0.85);
    expect(f.d).toBeCloseTo(1.95);
  });
});
