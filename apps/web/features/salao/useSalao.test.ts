import { describe, expect, it } from "vitest";
import { mergeTables } from "./useSalao";
import type { SalaoTable } from "./types";

const mesa = (id: string, posX: number, extra: Partial<SalaoTable> = {}): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX, posZ: 0, rotation: 0, shape: "SQUARE", seats: 4, area: null }, ...extra,
});

describe("salão: recarga das mesas", () => {
  it("fora da edição: vale o servidor; mesa que não mudou mantém a mesma referência", () => {
    const a = mesa("01", 0), b = mesa("02", 3);
    const out = mergeTables([a, b], [mesa("01", 0), mesa("02", 5)], false);
    expect(out[0]).toBe(a);
    expect(out[1].layout.posX).toBe(5);
  });
  it("organizando o salão: a posição da tela fica; status e junção vêm do servidor", () => {
    const tela = [mesa("01", 0), mesa("02", 0.85)]; // 02 arrastada e ainda não salva
    const servidor = [mesa("01", 0), mesa("02", 3, { joinedToId: "01", status: "OCCUPIED" })];
    const out = mergeTables(tela, servidor, true);
    expect(out[0]).toBe(tela[0]);
    expect(out[1]).toMatchObject({ joinedToId: "01", status: "OCCUPIED", layout: { posX: 0.85 } });
  });
  it("mesa nova criada em outra tela aparece com a posição do servidor", () => {
    const out = mergeTables([mesa("01", 0)], [mesa("01", 9), mesa("03", 6)], true);
    expect(out.map((t) => t.layout.posX)).toEqual([0, 6]);
  });
});
