import { describe, expect, it } from "vitest";
import { groupOf, groupTables, joinCandidates } from "./groups";
import type { SalaoTable } from "./types";

const mesa = (id: string, extra: Partial<SalaoTable> = {}, posX = 0): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX, posZ: 0, rotation: 0, shape: "SQUARE", seats: 4, area: null }, ...extra,
});

describe("salão: mesas juntas", () => {
  it("2 mesas de 4 = 6 lugares; 3 = 8; conta somada; principal primeiro e as juntadas pelo número", () => {
    const groups = groupTables([mesa("03", { joinedToId: "01", accountCents: 500 }), mesa("01", { accountCents: 1000 }), mesa("02", { joinedToId: "01" }), mesa("04")]);
    expect(groups.map((g) => g.label)).toEqual(["01 + 02 + 03", "04"]);
    expect(groups[0]).toMatchObject({ seats: 8, accountCents: 1500 });
    expect(groups[1].seats).toBe(4);
    expect(groupTables([mesa("01"), mesa("02", { joinedToId: "01" })])[0].seats).toBe(6);
    expect(groupOf(groups, "02")?.leader.id).toBe("01");
  });

  it("juntada sem a principal na lista (outro setor) aparece sozinha", () => {
    expect(groupTables([mesa("02", { joinedToId: "01" })]).map((g) => g.label)).toEqual(["02"]);
  });

  it("para juntar: só mesas ativas e sozinhas, da mais perto para a mais longe", () => {
    const groups = groupTables([mesa("01"), mesa("02", { joinedToId: "05" }, 1), mesa("05", {}, 9), mesa("03", {}, 6), mesa("04", { active: false }, 2), mesa("06", {}, 3)]);
    expect(joinCandidates(groups, groupOf(groups, "01")!).map((t) => t.id)).toEqual(["06", "03"]);
  });
});
