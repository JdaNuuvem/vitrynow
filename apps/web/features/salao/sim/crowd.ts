import { emptyTableKitchen, type TableKitchen, type TableStatus } from "@meucardapio/shared-types";
import type { FloorElement } from "../types";
import type { TableGroup } from "../groups";
import { chairSpots, joinedFootprint, longTableSpots, tableSize, type Spot } from "../scene/geometry";
import type { RoomPlan } from "../scene/roomPlan";
import { buildNavGrid, nearestFreePoint, type NavGrid, type Obstacle, type Point } from "./navGrid";

// SALÃO 3D — o que a OPERAÇÃO REAL pede em cena (decisão do dono, 16/12/2026: nada de simulação inventada).
//  - Clientes: só em mesa com conta/pedido/pessoas (ocupada, aguardando, chamou garçom, pediu a conta). Quantos = as pessoas
//    informadas; sem número informado, 1 (alguém pediu dessa mesa). Comem quando já há prato ENTREGUE na conta; quem chamou o
//    garçom acena; quem pediu a conta levanta a mão. Saem quando a mesa é recebida (a mesa fica livre).
//  - Garçons: uma figura por TAREFA real (chamou garçom, pediu a conta, prato pronto para levar) e pelos garçons atribuídos às
//    mesas (esperam no balcão). Sem fila na entrada: a chegada de clientes não é registrada no sistema.
// Função pura: recebe os grupos de mesas (da API) e a planta; devolve alvos. Testada em crowd.test.ts.

export const MAX_GUESTS = 80;
export const MAX_WAITERS = 6;
const PRESENT: readonly TableStatus[] = ["OCCUPIED", "WAITING", "CALL_WAITER", "ASK_BILL"];

export type GuestPose = "idle" | "eat" | "wave" | "hand";
export type DesiredGuest = { id: string; tableId: string; seat: Spot; pose: GuestPose };
export type TaskKind = "CALL" | "BILL" | "SERVE";
export type WaiterTask = { tableId: string; kind: TaskKind; spot: Point; facing: number; carry: boolean; waiter: string | null };
export type Desired = { guests: DesiredGuest[]; tasks: WaiterTask[]; waiterNames: string[]; readyPlates: number };
export type World = { nav: NavGrid; entrance: Point; station: Point; stationFacing: number; stationDir: Point; counter: FloorElement | null };

const rotate = (x: number, z: number, rot: number): Point => ({ x: x * Math.cos(rot) + z * Math.sin(rot), z: -x * Math.sin(rot) + z * Math.cos(rot) });
const deg = (d: number) => (d * Math.PI) / 180;
export const faceTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);

/** Mesa do grupo no piso: centro, meias-medidas com as cadeiras e giro (mesma conta que o TableObject usa para desenhar). */
export function groupFootprint(group: TableGroup): Obstacle & { localSpots: Spot[] } {
  const leader = group.leader.layout;
  const rot = deg(leader.rotation);
  const sizes = group.tables.map((t) => tableSize(t.layout));
  let w = sizes[0].w;
  let d = sizes[0].d;
  let offsetX = 0;
  let localSpots: Spot[];
  if (group.tables.length > 1) {
    const foot = joinedFootprint(sizes);
    w = foot.length;
    d = foot.depth;
    offsetX = -sizes[0].w / 2 + foot.length / 2;
    localSpots = longTableSpots(foot.length, foot.depth, group.seats).map((s) => ({ ...s, x: s.x + offsetX }));
  } else {
    localSpots = chairSpots(leader);
  }
  const c = rotate(offsetX, 0, rot);
  const reach = 0.58; // borda da mesa até atrás do encosto da cadeira (centro da cadeira a 35 cm da borda)
  return { x: leader.posX + c.x, z: leader.posZ + c.z, hw: w / 2 + reach, hd: d / 2 + reach, rot, localSpots };
}

/** Lugares do grupo no piso (cadeiras), virados para a mesa. */
export function groupSeats(group: TableGroup): Spot[] {
  const { rot, localSpots } = groupFootprint(group);
  const { posX, posZ } = group.leader.layout;
  return localSpots.map((s) => {
    const p = rotate(s.x, s.z, rot);
    return { x: posX + p.x, z: posZ + p.z, ry: s.ry + rot };
  });
}

/** Ordem de ocupar as cadeiras: alterna os lados (2 pessoas sentam frente a frente, não lado a lado). */
export function seatOrder(n: number): number[] {
  const half = Math.ceil(n / 2);
  const out: number[] = [];
  for (let i = 0; i < half; i++) {
    out.push(i);
    if (half + i < n) out.push(half + i);
  }
  return out;
}

function sumKitchen(group: TableGroup): TableKitchen {
  const k = emptyTableKitchen();
  for (const t of group.tables) for (const s of Object.keys(k) as (keyof TableKitchen)[]) k[s] += t.kitchen?.[s] ?? 0;
  return k;
}

/** Quantas pessoas a mesa mostra: as informadas (até os lugares) ou 1 se há conta/pedido sem número informado. */
export function guestsAt(group: TableGroup): number {
  if (!PRESENT.includes(group.leader.status)) return 0;
  const informed = group.tables.reduce((sum, t) => sum + (t.guests ?? 0), 0);
  return Math.min(group.seats, informed > 0 ? informed : 1);
}

export function buildWorld(plan: RoomPlan, groups: readonly TableGroup[], elements: readonly FloorElement[]): World {
  const obstacles: Obstacle[] = groups.map(groupFootprint);
  for (const el of elements) {
    if (el.kind === "DOOR") continue; // porta é passagem
    const pad = el.kind === "PLANT" ? 0 : 0.02;
    obstacles.push({ x: el.posX, z: el.posZ, hw: el.width / 2 + pad, hd: (el.kind === "PLANT" ? el.width : el.depth) / 2 + pad, rot: deg(el.rotation) });
  }
  const nav = buildNavGrid(plan.box, obstacles, plan.notch ? [plan.notch] : []);
  const cx = (plan.box.x0 + plan.box.x1) / 2;
  const cz = (plan.box.z0 + plan.box.z1) / 2;
  const door = elements.find((e) => e.kind === "DOOR");
  // entrada: a porta da planta; sem porta, o meio da parede da frente (no U, a boca do vão)
  const entrance = door ? { x: door.posX, z: door.posZ } : plan.notch ? { x: cx, z: plan.notch.z0 - 0.4 } : { x: cx, z: plan.box.z1 - 0.4 };
  const counter = elements.find((e) => e.kind === "COUNTER") ?? null;
  let station: Point;
  let stationDir: Point = { x: 1, z: 0 };
  if (counter) {
    // frente do balcão: o lado virado para o meio do salão, a meio metro dele
    const rot = deg(counter.rotation);
    const off = counter.depth / 2 + 0.55;
    const a = rotate(0, off, rot);
    const b = rotate(0, -off, rot);
    const pa = { x: counter.posX + a.x, z: counter.posZ + a.z };
    const pb = { x: counter.posX + b.x, z: counter.posZ + b.z };
    station = Math.hypot(pa.x - cx, pa.z - cz) <= Math.hypot(pb.x - cx, pb.z - cz) ? pa : pb;
    stationDir = rotate(1, 0, rot);
  } else {
    station = { x: entrance.x + (cx - entrance.x) * 0.25, z: entrance.z + (cz - entrance.z) * 0.25 };
  }
  const stationFacing = counter ? faceTo(station, { x: counter.posX, z: counter.posZ }) : faceTo(station, { x: cx, z: cz });
  return { nav, entrance, station, stationFacing, stationDir, counter };
}

/** Lugar do garçom ao lado da mesa: na borda virada para o balcão (de onde ele vem), no piso livre mais perto. */
function waiterSpot(group: TableGroup, world: World): { spot: Point; facing: number } {
  const f = groupFootprint(group);
  // direção até o balcão no espaço local da mesa; sai pela borda da área da mesa nessa direção
  const dx = world.station.x - f.x;
  const dz = world.station.z - f.z;
  const lx = dx * Math.cos(f.rot) - dz * Math.sin(f.rot);
  const lz = dx * Math.sin(f.rot) + dz * Math.cos(f.rot);
  const len = Math.hypot(lx, lz) || 1;
  const t = Math.min(Math.abs(lx) > 1e-6 ? f.hw / Math.abs(lx / len) : Infinity, Math.abs(lz) > 1e-6 ? f.hd / Math.abs(lz / len) : Infinity);
  const edge = rotate((lx / len) * (t + 0.35), (lz / len) * (t + 0.35), f.rot);
  const want = { x: f.x + edge.x, z: f.z + edge.z };
  const spot = nearestFreePoint(world.nav, want) ?? want;
  return { spot, facing: faceTo(spot, f) };
}

export function desiredCrowd(groups: readonly TableGroup[], world: World): Desired {
  const guests: DesiredGuest[] = [];
  const tasks: WaiterTask[] = [];
  const names = new Set<string>();
  let readyPlates = 0;
  for (const g of groups) {
    const t = g.leader;
    const kitchen = sumKitchen(g);
    readyPlates += kitchen.PRONTO;
    for (const x of g.tables) if (x.waiter?.name) names.add(x.waiter.name);
    const n = guestsAt(g);
    if (n > 0 && guests.length < MAX_GUESTS) {
      const seats = groupSeats(g);
      const order = seatOrder(seats.length);
      const accountOrders = g.tables.reduce((sum, x) => sum + x.accountOrders, 0);
      const delivered = accountOrders - kitchen.CONFIRMADO - kitchen.EM_PREPARO - kitchen.PRONTO > 0;
      for (let i = 0; i < n && guests.length < MAX_GUESTS; i++) {
        const pose: GuestPose = i === 0 && t.status === "ASK_BILL" ? "hand" : i === 0 && t.status === "CALL_WAITER" ? "wave" : delivered ? "eat" : "idle";
        guests.push({ id: `${t.id}:${i}`, tableId: t.id, seat: seats[order[i]], pose });
      }
    }
    const kind: TaskKind | null = t.status === "ASK_BILL" ? "BILL" : t.status === "CALL_WAITER" ? "CALL" : kitchen.PRONTO > 0 ? "SERVE" : null;
    if (kind && tasks.length < MAX_WAITERS) {
      const { spot, facing } = waiterSpot(g, world);
      const waiter = g.tables.find((x) => x.waiter)?.waiter?.name ?? null;
      tasks.push({ tableId: t.id, kind, spot, facing, carry: kind === "SERVE", waiter });
    }
  }
  return { guests, tasks, waiterNames: [...names].sort(), readyPlates: Math.min(8, readyPlates) };
}
