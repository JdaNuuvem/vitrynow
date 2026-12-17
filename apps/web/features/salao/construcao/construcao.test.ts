import { describe, expect, it } from "vitest";
import type { FloorElement, SalaoTable } from "../types";
import { collision, elementKey, elementRect, freeSpot, overlaps, pieces, tableBlocker, tableKey, tableRect } from "./collision";
import { applyLayouts, emptyHistory, record, redo, snapshotOf, undo } from "./history";
import { buildCommand, nudgeVector, typingTarget } from "./shortcuts";

const mesa = (id: string, posX = 0, posZ = 0, rotation = 0): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX, posZ, rotation, shape: "SQUARE", seats: 4, area: null },
});
const el = (kind: FloorElement["kind"], posX: number, posZ: number, width = 2, depth = 0.6, rotation = 0): FloorElement => ({ kind, posX, posZ, width, depth, rotation });

describe("organizar salão: colisão", () => {
  it("retângulos girados: sobrepõe, encosta sem contar, e o giro muda o resultado", () => {
    const a = { x: 0, z: 0, hw: 1, hd: 0.2, rot: 0 };
    expect(overlaps(a, { x: 1.3, z: 0, hw: 0.4, hd: 0.4, rot: 0 })).toBe(true);
    expect(overlaps(a, { x: 1.4, z: 0, hw: 0.4, hd: 0.4, rot: 0 })).toBe(false); // só encosta
    expect(overlaps(a, { x: 1.4, z: 0, hw: 0.4, hd: 0.4, rot: 0 }, 0.1)).toBe(true); // com folga, conta
    // barra comprida girada 90°: agora ocupa o eixo z
    expect(overlaps({ ...a, rot: Math.PI / 2 }, { x: 0, z: 0.9, hw: 0.1, hd: 0.1, rot: 0 })).toBe(true);
    expect(overlaps(a, { x: 0, z: 0.9, hw: 0.1, hd: 0.1, rot: 0 })).toBe(false);
    // losango (45°) perto do canto de um quadrado: não encosta
    expect(overlaps({ x: 0, z: 0, hw: 0.5, hd: 0.5, rot: 0 }, { x: 1.2, z: 1.2, hw: 0.5, hd: 0.5, rot: Math.PI / 4 })).toBe(false);
  });

  it("mesa conta as cadeiras; porta pode ficar na parede; mesa com mesa fica com o juntar/afastar", () => {
    expect(tableRect(mesa("1")).hw).toBeGreaterThan(0.9);
    const all = pieces([mesa("1"), mesa("2", 1.5)], [el("WALL", 0, -3, 6, 0.15), el("DOOR", 0, -3, 1, 0.12), el("COUNTER", 0, 1.1)]);
    expect(collision("DOOR", elementRect(el("DOOR", 0, -3, 1, 0.12)), all, elementKey(1))).toBeNull();
    expect(collision("TABLE", tableRect(mesa("1")), all, tableKey("1"))?.kind).toBe("COUNTER");
    expect(collision("PLANT", elementRect(el("PLANT", 0, -3, 0.8)), all, "novo")?.kind).toBe("WALL");
  });

  it("escada ocupa o comprimento todo: mesa não fica em cima nem no pé dela; porta não entra na escada", () => {
    const stairs = el("STAIRS", 0, 0, 1.2, 3.6);
    const all = pieces([], [stairs]);
    expect(collision("TABLE", tableRect(mesa("1", 0, 1.5)), all, tableKey("1"))?.kind).toBe("STAIRS");
    expect(collision("TABLE", tableRect(mesa("1", 0, 3)), all, tableKey("1"))).toBeNull();
    expect(collision("DOOR", elementRect(el("DOOR", 0, 0, 1, 0.12)), all, "novo")?.kind).toBe("STAIRS");
  });

  it("cadeira não invade cadeira de outra mesa; mesas do mesmo grupo podem encostar", () => {
    const tables = [mesa("1"), mesa("2", 1.6), { ...mesa("3", -0.9), joinedToId: "1" }];
    expect(tableBlocker(tables, [], "2")?.key).toBe(tableKey("1"));
    expect(tableBlocker(tables, [], "2", { posX: 3, posZ: 0 })).toBeNull();
    expect(tableBlocker(tables, [], "3")).toBeNull(); // juntada à 1
    expect(tableBlocker(tables, [el("PLANT", -0.9, 0.9, 0.6)], "3")?.kind).toBe("PLANT");
  });

  it("lugar livre mais perto, no grid de 25 cm, longe das outras mesas", () => {
    const all = pieces([mesa("1"), mesa("2", 3)], [el("COUNTER", 0, 1.6, 3, 0.7)]);
    const rect = tableRect(mesa("2", 0.25, 0));
    const spot = freeSpot("TABLE", rect, all, tableKey("2"))!;
    expect(spot).not.toBeNull();
    expect(Number.isInteger(spot.x / 0.25) && Number.isInteger(spot.z / 0.25)).toBe(true);
    const placed = { ...rect, x: spot.x, z: spot.z };
    expect(overlaps(placed, tableRect(mesa("1")), 0.3)).toBe(false);
    expect(collision("TABLE", placed, all, tableKey("2"))).toBeNull();
  });
});

describe("organizar salão: desfazer/refazer", () => {
  const t = [mesa("1"), mesa("2", 3)];
  const snap = (tables: SalaoTable[], elements: FloorElement[] = []) => snapshotOf(tables, elements, "RECT");

  it("desfaz e refaz cada passo; digitar no mesmo campo vira um passo só; clique sem mudança não vira passo", () => {
    let h = emptyHistory();
    const s0 = snap(t);
    h = record(h, s0, "drag:1", 1000);
    const moved = applyLayouts(t, { ...s0, layouts: { ...s0.layouts, 1: { ...t[0].layout, posX: 1 } } });
    const s1 = snap(moved);
    h = record(h, s1, "seats:1", 5000);
    h = record(h, { ...s1, layouts: { ...s1.layouts, 1: { ...s1.layouts[1], seats: 5 } } }, "seats:1", 5300); // mesmo campo, logo em seguida
    h = record(h, s1, "click", 9000); // nada mudou desde a última foto
    expect(h.past).toHaveLength(2);
    const s2 = snap(applyLayouts(moved, { ...s1, layouts: { ...s1.layouts, 1: { ...s1.layouts[1], seats: 6 } } }));

    const u1 = undo(h, s2)!;
    expect(u1.snapshot.layouts[1]).toMatchObject({ posX: 1, seats: 4 });
    const u2 = undo(u1.history, u1.snapshot)!;
    expect(u2.snapshot.layouts[1].posX).toBe(0);
    expect(undo(u2.history, u2.snapshot)).toBeNull();
    const r1 = redo(u2.history, u2.snapshot)!;
    expect(r1.snapshot.layouts[1].posX).toBe(1);
    // mudança nova depois de desfazer apaga o "refazer"
    expect(record(u1.history, u1.snapshot, "x", 20000).future).toHaveLength(0);
  });

  it("aplicar a foto mantém a mesma mesa (referência) quando nada mudou e devolve elementos e formato", () => {
    const s = snapshotOf(t, [el("PLANT", 1, 1, 0.8)], "U");
    const back = applyLayouts(t, s);
    expect(back[0]).toBe(t[0]);
    expect(s.roomShape).toBe("U");
    expect(s.elements[0]).not.toBe(undefined);
  });

  it("a foto guarda tamanho e andares: desfazer volta o salão a automático e a um andar", () => {
    const before = snapshotOf(t, [], "RECT");
    expect(before).toMatchObject({ roomSize: null, floorCount: 1 });
    const h = record(emptyHistory(), before, "size", 1000);
    const now = snapshotOf(t, [], "RECT", { width: 20, depth: 10 }, 2);
    const back = undo(h, now)!;
    expect(back.snapshot).toMatchObject({ roomSize: null, floorCount: 1 });
    expect(redo(back.history, back.snapshot)!.snapshot).toMatchObject({ roomSize: { width: 20, depth: 10 }, floorCount: 2 });
  });
});

describe("organizar salão: atalhos", () => {
  const ISO = Math.PI / 4;
  it("setas seguem a tela e ficam no grid; no isométrico cima/lado não caem no mesmo eixo", () => {
    expect(nudgeVector("ArrowUp", 0, 0.25)).toEqual({ dx: 0, dz: -0.25 });
    expect(nudgeVector("ArrowRight", 0, 0.25)).toEqual({ dx: 0.25, dz: 0 });
    expect(nudgeVector("ArrowUp", Math.PI / 2, 1)).toEqual({ dx: -1, dz: 0 }); // câmera olhando de +x
    const up = nudgeVector("ArrowUp", ISO, 0.25)!;
    const right = nudgeVector("ArrowRight", ISO, 0.25)!;
    expect(up.dx * right.dx + up.dz * right.dz).toBe(0);
  });

  it("teclas viram comandos; com Ctrl/⌘; nada ao digitar", () => {
    expect(buildCommand({ key: "r" }, 0)).toEqual({ kind: "rotate", degrees: 45 });
    expect(buildCommand({ key: "R", shiftKey: true }, 0)).toEqual({ kind: "rotate", degrees: -45 });
    expect(buildCommand({ key: "Delete" }, 0)).toEqual({ kind: "remove" });
    expect(buildCommand({ key: "d", ctrlKey: true }, 0)).toEqual({ kind: "duplicate" });
    expect(buildCommand({ key: "z", metaKey: true }, 0)).toEqual({ kind: "undo" });
    expect(buildCommand({ key: "Z", ctrlKey: true, shiftKey: true }, 0)).toEqual({ kind: "redo" });
    expect(buildCommand({ key: "y", ctrlKey: true }, 0)).toEqual({ kind: "redo" });
    expect(buildCommand({ key: "ArrowLeft", shiftKey: true }, 0)).toEqual({ kind: "nudge", dx: -1, dz: 0 });
    expect(buildCommand({ key: "Escape" }, 0)).toEqual({ kind: "deselect" });
    expect(buildCommand({ key: "s", ctrlKey: true }, 0)).toBeNull();
    expect(typingTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(typingTarget({ tagName: "CANVAS" } as unknown as EventTarget)).toBe(false);
  });
});
