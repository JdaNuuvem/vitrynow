import { describe, expect, it } from "vitest";
import { durationLabel, hudNumbers } from "./SalaoHud";
import type { SalaoTable } from "./types";

const mesa = (id: string, extra: Partial<SalaoTable> = {}): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX: 0, posZ: 0, rotation: 0, shape: "SQUARE", seats: 4, area: null }, ...extra,
});
const k = (CONFIRMADO: number, EM_PREPARO: number, PRONTO: number) => ({ CONFIRMADO, EM_PREPARO, PRONTO });

describe("salão 3D: indicadores (HUD)", () => {
  it("ocupação das mesas ativas, pessoas informadas, cozinha, prontos e quem está chamando", () => {
    const n = hudNumbers([
      mesa("01", { status: "OCCUPIED", guests: 3, kitchen: k(1, 1, 0) }),
      mesa("02", { status: "CALL_WAITER", guests: 2, kitchen: k(0, 0, 2) }),
      mesa("03", { status: "ASK_BILL" }),
      mesa("04", { status: "RESERVED", guests: 5 }),
      mesa("05"),
      mesa("06", { status: "INACTIVE", active: false }),
    ]);
    expect(n).toEqual({ busy: 3, total: 5, occupancy: 60, people: 5, cooking: 2, ready: 2, alerts: 2 });
  });

  it("tempo: sem dado, traço; menos de 1 minuto; minutos; horas", () => {
    expect([durationLabel(null), durationLabel(20), durationLabel(14 * 60 + 20), durationLabel(95 * 60)]).toEqual(["—", "< 1 min", "14 min", "1 h 35 min"]);
  });
});
