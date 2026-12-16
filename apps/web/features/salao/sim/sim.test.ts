import { describe, expect, it } from "vitest";
import { groupTables } from "../groups";
import { roomPlan } from "../scene/roomPlan";
import type { FloorElement, SalaoTable } from "../types";
import { buildNavGrid, findPath, insideObstacle, isFree, lineOfSight, type Obstacle, type Point } from "./navGrid";
import { buildWorld, desiredCrowd, groupFootprint, groupSeats, guestsAt, seatOrder } from "./crowd";
import { reconcile, step, type Agent } from "./agents";

const mesa = (id: string, extra: Partial<SalaoTable> = {}, posX = 0, posZ = 0): SalaoTable => ({
  id, label: id, active: true, status: "FREE", pendingOrders: 0, accountOrders: 0, accountCents: 0, openedAt: null, callWaiterAt: null,
  askBillAt: null, guests: null, waiter: null, nextReservation: null, joinedToId: null,
  layout: { posX, posZ, rotation: 0, shape: "SQUARE", seats: 4, area: null }, ...extra,
});
const kitchen = (k: Partial<Record<"CONFIRMADO" | "EM_PREPARO" | "PRONTO", number>>) => ({ CONFIRMADO: 0, EM_PREPARO: 0, PRONTO: 0, ...k });
const room = { x0: -6, x1: 6, z0: -5, z1: 5 };
const counter: FloorElement = { kind: "COUNTER", posX: 0, posZ: -4.2, width: 3, depth: 0.7, rotation: 0 };
const door: FloorElement = { kind: "DOOR", posX: 0, posZ: 5, width: 1, depth: 0.1, rotation: 0 };

/** Caminho passa por dentro de algum obstáculo? (amostra a cada 5 cm, sem a última perna, que vai até a cadeira) */
function crosses(from: Point, path: Point[], obstacles: Obstacle[]): boolean {
  const pts = [from, ...path.slice(0, -1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
    for (let k = 0; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
      if (obstacles.some((o) => insideObstacle(o, p))) return true;
    }
  }
  return false;
}

function run(agents: Agent[], seconds: number) {
  let cur = agents;
  for (let t = 0; t < seconds; t += 1 / 30) cur = step(cur, 1 / 30).agents;
  return cur;
}

describe("salão 3D: caminho (navGrid)", () => {
  const table: Obstacle = { x: 0, z: 0, hw: 1, hd: 1, rot: 0 };

  it("obstáculo girado: ponto dentro/fora considera o giro", () => {
    const rotated: Obstacle = { x: 0, z: 0, hw: 2, hd: 0.2, rot: Math.PI / 2 };
    expect(insideObstacle(rotated, { x: 0, z: 1.5 })).toBe(true);
    expect(insideObstacle(rotated, { x: 1.5, z: 0 })).toBe(false);
  });

  it("desvia da mesa no meio do caminho e não corta quina", () => {
    const g = buildNavGrid({ x0: -4, x1: 4, z0: -4, z1: 4 }, [table]);
    expect(lineOfSight(g, { x: -3, z: 0 }, { x: 3, z: 0 })).toBe(false);
    const path = findPath(g, { x: -3, z: 0 }, { x: 3, z: 0 })!;
    expect(path).not.toBeNull();
    expect(path[path.length - 1]).toEqual({ x: 3, z: 0 });
    expect(crosses({ x: -3, z: 0 }, [...path, { x: 3, z: 0 }], [table])).toBe(false);
  });

  it("parede e vão do U são bloqueados; sem passagem, devolve null", () => {
    const g = buildNavGrid({ x0: 0, x1: 4, z0: 0, z1: 4 }, [], [{ x0: 1.5, x1: 2.5, z0: 0, z1: 4 }]);
    expect(isFree(g, { x: 0.05, z: 2 })).toBe(false);
    expect(isFree(g, { x: 2, z: 2 })).toBe(false);
    expect(findPath(g, { x: 0.6, z: 2 }, { x: 3.4, z: 2 })).toBeNull();
  });
});

describe("salão 3D: quem aparece (crowd)", () => {
  it("lugares: alterna os lados e fica em volta da mesa, fora do tampo", () => {
    expect(seatOrder(4)).toEqual([0, 2, 1, 3]);
    const [g] = groupTables([mesa("01", { layout: { posX: 2, posZ: 1, rotation: 90, shape: "RECT", seats: 4, area: null } })]);
    const seats = groupSeats(g);
    expect(seats).toHaveLength(4);
    const foot = groupFootprint(g);
    for (const s of seats) {
      expect(insideObstacle(foot, s)).toBe(true); // a cadeira está dentro da área reservada da mesa
      expect(Math.hypot(s.x - 2, s.z - 1)).toBeGreaterThan(0.6); // mas fora do tampo
    }
  });

  it("pessoas = informadas (até os lugares); sem número, 1; mesa livre ou reservada, ninguém", () => {
    const groups = groupTables([
      mesa("01", { status: "OCCUPIED", guests: 3 }),
      mesa("02", { status: "OCCUPIED", guests: 9 }, 4),
      mesa("03", { status: "WAITING" }, 8),
      mesa("04", { status: "RESERVED", guests: 2 }, 12),
      mesa("05", { status: "FREE" }, 16),
    ]);
    expect(groups.map(guestsAt)).toEqual([3, 4, 1, 0, 0]);
  });

  it("tarefas do garçom só de evento real: chamou, pediu a conta, prato pronto; pose de quem está à mesa", () => {
    const tables = [
      mesa("01", { status: "CALL_WAITER", guests: 2, callWaiterAt: "x" }, -3),
      mesa("02", { status: "ASK_BILL", guests: 2, askBillAt: "x", accountOrders: 1 }, 0),
      mesa("03", { status: "OCCUPIED", guests: 2, accountOrders: 2, kitchen: kitchen({ PRONTO: 1 }), waiter: { id: "w", name: "Ana" } }, 3),
      mesa("04", { status: "OCCUPIED", guests: 1, accountOrders: 1, kitchen: kitchen({ EM_PREPARO: 1 }) }, 3, 3),
    ];
    const groups = groupTables(tables);
    const world = buildWorld(roomPlan(room, "RECT"), groups, [counter, door]);
    const d = desiredCrowd(groups, world);
    expect(d.tasks.map((t) => [t.tableId, t.kind, t.carry, t.waiter])).toEqual([["01", "CALL", false, null], ["02", "BILL", false, null], ["03", "SERVE", true, "Ana"]]);
    const pose = (id: string) => d.guests.find((g) => g.id === id)?.pose;
    expect([pose("01:0"), pose("01:1"), pose("02:0"), pose("03:0"), pose("04:0")]).toEqual(["wave", "idle", "hand", "eat", "idle"]);
    expect(d.waiterNames).toEqual(["Ana"]);
    expect(d.readyPlates).toBe(1);
    // o garçom para do lado de fora da mesa, num ponto livre do piso
    for (const t of d.tasks) expect(isFree(world.nav, t.spot)).toBe(true);
  });

  it("entrada = a porta; posto do garçom = frente do balcão virada para o salão", () => {
    const world = buildWorld(roomPlan(room, "RECT"), [], [counter, door]);
    expect(world.entrance).toEqual({ x: 0, z: 5 });
    expect(world.station.z).toBeGreaterThan(counter.posZ);
    const noDoor = buildWorld(roomPlan(room, "U"), [], []);
    expect(isFree(noDoor.nav, { x: 0, z: 4.5 })).toBe(false); // vão do U fora do piso
  });
});

describe("salão 3D: figuras (agents)", () => {
  const plan = roomPlan(room, "RECT");

  it("primeira carga: todos já no lugar, sentados, sem caminhada inventada", () => {
    const groups = groupTables([mesa("01", { status: "OCCUPIED", guests: 2 }), mesa("02", { status: "CALL_WAITER", guests: 1, callWaiterAt: "x" }, 3)]);
    const world = buildWorld(plan, groups, [counter, door]);
    const agents = reconcile([], desiredCrowd(groups, world), world, { instant: true });
    const guests = agents.filter((a) => a.kind === "guest");
    expect(guests).toHaveLength(3);
    for (const a of guests) expect(a).toMatchObject({ sit: 1, fade: 1, path: [], leg: null });
    const waiter = agents.find((a) => a.kind === "waiter")!;
    expect(waiter).toMatchObject({ task: "02:CALL", fade: 1, path: [] });
    expect(step(agents, 1 / 30).moving).toBe(false); // nada se mexe: a cena não redesenha à toa
  });

  it("cliente novo entra pela porta, anda sem atravessar móvel e senta; mesa recebida: levanta, sai e some", () => {
    const blocker = mesa("09", { status: "FREE" }, 0, 2.2); // mesa entre a porta e o lugar
    const before = groupTables([mesa("01", { status: "FREE" }, 0, -1.5), blocker]);
    const world0 = buildWorld(plan, before, [counter, door]);
    let agents = reconcile([], desiredCrowd(before, world0), world0, { instant: true });
    expect(agents).toHaveLength(0);

    const after = groupTables([mesa("01", { status: "OCCUPIED", guests: 1 }, 0, -1.5), blocker]);
    const world = buildWorld(plan, after, [counter, door]);
    agents = reconcile(agents, desiredCrowd(after, world), world, { instant: false });
    const guest = agents[0];
    expect(guest).toMatchObject({ x: 0, z: 5, sit: 0, fade: 0 });
    expect(crosses(world.entrance, guest.path, after.map(groupFootprint))).toBe(false);
    agents = run(agents, 15);
    const seat = groupSeats(after[0])[0];
    expect(agents[0]).toMatchObject({ sit: 1, fade: 1, leg: null });
    expect(Math.hypot(agents[0].x - seat.x, agents[0].z - seat.z)).toBeLessThan(0.01);

    const paid = groupTables([mesa("01", { status: "FREE" }, 0, -1.5), blocker]);
    agents = reconcile(agents, desiredCrowd(paid, world), world, { instant: false });
    expect(agents[0].leaving).toBe(true);
    agents = run(agents, 20);
    expect(agents).toHaveLength(0);
  });

  it("prato pronto: o garçom passa no balcão, pega o prato e leva à mesa; entregue, volta ao balcão", () => {
    const base = { status: "OCCUPIED" as const, guests: 2, accountOrders: 1, waiter: { id: "w", name: "Ana" } };
    const cooking = groupTables([mesa("01", { ...base, kitchen: kitchen({ EM_PREPARO: 1 }) }, 2, 1)]);
    const world = buildWorld(plan, cooking, [counter, door]);
    let agents = reconcile([], desiredCrowd(cooking, world), world, { instant: true });
    const w0 = agents.find((a) => a.kind === "waiter")!;
    expect(w0).toMatchObject({ task: null, name: "Ana" }); // garçom da mesa espera no balcão
    expect(Math.hypot(w0.x - world.station.x, w0.z - world.station.z)).toBeLessThan(0.01);

    const ready = groupTables([mesa("01", { ...base, kitchen: kitchen({ PRONTO: 1 }) }, 2, 1)]);
    agents = reconcile(agents, desiredCrowd(ready, world), world, { instant: false });
    const w = agents.find((a) => a.kind === "waiter")!;
    expect(w).toMatchObject({ task: "01:SERVE", carry: false });
    agents = run(agents, 12);
    const served = agents.find((a) => a.kind === "waiter")!;
    const task = desiredCrowd(ready, world).tasks[0];
    expect(served.carry).toBe(true);
    expect(Math.hypot(served.x - task.spot.x, served.z - task.spot.z)).toBeLessThan(0.01);

    const delivered = groupTables([mesa("01", { ...base, kitchen: kitchen({}) }, 2, 1)]);
    agents = reconcile(agents, desiredCrowd(delivered, world), world, { instant: false });
    agents = run(agents, 12);
    const back = agents.find((a) => a.kind === "waiter")!;
    expect(back).toMatchObject({ task: null, carry: false });
    expect(Math.hypot(back.x - world.station.x, back.z - world.station.z)).toBeLessThan(0.01);
    // e quem está à mesa passou a comer (prato entregue)
    expect(agents.filter((a) => a.kind === "guest").every((a) => a.pose === "eat")).toBe(true);
  });
});
