import { findPath, type Point } from "./navGrid";
import { MAX_WAITERS, type Desired, type GuestPose, type World } from "./crowd";

// SALÃO 3D — as figuras em cena e o movimento delas (lógica pura, sem three.js; testada em agents.test.ts).
//  - reconcile: compara quem está em cena com o que a operação pede (crowd.ts) e dá destino a cada um. Na PRIMEIRA carga
//    todo mundo já aparece no lugar (sem chegada inventada); depois, cliente novo entra pela porta e senta, cliente da mesa
//    recebida levanta e sai, garçom vai do balcão até a mesa que chamou/pediu a conta/tem prato pronto (passa no balcão
//    para pegar o prato) e volta.
//  - step: anda com o tempo real do quadro (delta-time), pelo caminho do A* (ninguém atravessa móvel).

export type AgentKind = "guest" | "waiter";
export type Leg = { to: Point; facing: number; sit: boolean; carry: boolean };
export type Agent = {
  id: string;
  kind: AgentKind;
  x: number;
  z: number;
  ry: number;
  /** Pontos que faltam até o destino da perna atual. */
  path: Point[];
  /** Destino atual (perna) e a próxima com o caminho já calculado (garçom: balcão → mesa). */
  leg: Leg | null;
  next: { leg: Leg; path: Point[] } | null;
  /** 0 em pé, 1 sentado (transição suave). */
  sit: number;
  pose: GuestPose;
  carry: boolean;
  /** Ciclo do passo (radianos). */
  phase: number;
  /** 0 invisível, 1 visível (entra/sai com esmaecer). */
  fade: number;
  leaving: boolean;
  /** Variação de aparência estável (cor de roupa, cabelo, altura). */
  seed: number;
  tableId: string | null;
  task: string | null;
  name: string | null;
  speed: number;
};

const SIT_RATE = 2.2; // sentar/levantar em ~0,45 s
const FADE_RATE = 2.5;
const TURN_RATE = 9; // rad/s
const ARRIVE = 0.03;

export function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function make(id: string, kind: AgentKind, at: Point, ry: number): Agent {
  const seed = hashSeed(id);
  return {
    id, kind, x: at.x, z: at.z, ry, path: [], leg: null, next: null, sit: 0, pose: "idle", carry: false, phase: seed * 6.28,
    fade: 0, leaving: false, seed, tableId: null, task: null, name: null, speed: kind === "waiter" ? 1.35 : 1.05 + seed * 0.2,
  };
}

/** Põe o agente direto no fim da perna (primeira carga, sem caminho possível, ou movimento reduzido). */
function snap(a: Agent, leg: Leg) {
  a.x = leg.to.x;
  a.z = leg.to.z;
  a.ry = leg.facing;
  a.sit = leg.sit ? 1 : 0;
  a.carry = leg.carry;
  a.path = [];
  a.leg = null;
  a.next = null;
}

function send(a: Agent, world: World, leg: Leg, next: Leg | null = null) {
  const path = findPath(world.nav, a, leg.to);
  const after = next ? findPath(world.nav, leg.to, next.to) : null;
  if (!path || (next && !after)) {
    snap(a, next ?? leg);
    return;
  }
  a.path = path;
  a.leg = leg;
  a.next = next && after ? { leg: next, path: after } : null;
}

/** Lugar de cada garçom parado no balcão: lado a lado ao longo do balcão. */
export function stationSpot(world: World, i: number, n: number): Point {
  const off = (i - (n - 1) / 2) * 0.7;
  return { x: world.station.x + world.stationDir.x * off, z: world.station.z + world.stationDir.z * off };
}

const atRest = (a: Agent, p: Point) => !a.path.length && !a.leg && Math.hypot(a.x - p.x, a.z - p.z) < 0.05;

export function reconcile(prev: readonly Agent[], desired: Desired, world: World, opts: { instant: boolean }): Agent[] {
  const { instant } = opts;
  const out: Agent[] = [];
  const byId = new Map(prev.map((a) => [a.id, a]));

  // ---------- clientes ----------
  const want = new Set(desired.guests.map((g) => g.id));
  for (const g of desired.guests) {
    const leg: Leg = { to: { x: g.seat.x, z: g.seat.z }, facing: g.seat.ry, sit: true, carry: false };
    let a = byId.get(g.id);
    if (a && a.leaving) {
      // a mesa voltou a ter gente antes de a pessoa sair de cena (status oscilou): ela volta ao lugar
      a.leaving = false;
      send(a, world, leg);
    } else if (!a) {
      if (instant) {
        a = make(g.id, "guest", leg.to, leg.facing);
        snap(a, leg);
        a.fade = 1;
      } else {
        a = make(g.id, "guest", world.entrance, 0);
        send(a, world, leg);
      }
    } else if (Math.hypot((a.leg?.to ?? a).x - leg.to.x, (a.leg?.to ?? a).z - leg.to.z) > 0.05) {
      snap(a, leg); // a mesa mudou de lugar (planta salva): sem caminhada inventada
    }
    a.pose = g.pose;
    a.tableId = g.tableId;
    out.push(a);
  }
  for (const a of prev) {
    if (a.kind !== "guest" || want.has(a.id)) continue;
    if (instant) continue; // primeira carga/recarga: some sem cena
    if (!a.leaving) {
      a.leaving = true;
      a.pose = "idle";
      send(a, world, { to: world.entrance, facing: a.ry, sit: false, carry: false });
    }
    out.push(a);
  }

  // ---------- garçons ----------
  const waiters = prev.filter((a) => a.kind === "waiter" && !a.leaving);
  const taskKeys = new Set(desired.tasks.map((t) => `${t.tableId}:${t.kind}`));
  // tarefa que acabou: garçom fica livre
  for (const w of waiters) if (w.task && !taskKeys.has(w.task)) { w.task = null; w.tableId = null; w.carry = false; }
  const total = Math.min(MAX_WAITERS, Math.max(desired.tasks.length, desired.waiterNames.length));
  let serial = prev.reduce((m, a) => (a.kind === "waiter" ? Math.max(m, Number(a.id.slice(2)) + 1) : m), 0);
  const busy = new Set<Agent>();
  for (const t of desired.tasks) {
    const key = `${t.tableId}:${t.kind}`;
    const goal: Leg = { to: t.spot, facing: t.facing, sit: false, carry: t.carry };
    let w = waiters.find((x) => x.task === key);
    if (w) { busy.add(w); continue; }
    w = waiters.find((x) => !x.task && !busy.has(x) && t.waiter && x.name === t.waiter) ?? waiters.find((x) => !x.task && !busy.has(x));
    if (!w) {
      w = make(`w:${serial++}`, "waiter", instant ? t.spot : world.station, world.stationFacing);
      w.name = t.waiter;
      waiters.push(w);
      if (!instant) w.fade = 0;
    }
    w.task = key;
    w.tableId = t.tableId;
    busy.add(w);
    if (instant) {
      snap(w, goal);
      w.fade = 1;
    } else if (t.carry) {
      // prato pronto: passa no balcão para pegar o prato e leva à mesa
      w.carry = false;
      send(w, world, { to: world.station, facing: world.stationFacing, sit: false, carry: false }, goal);
    } else {
      send(w, world, goal);
    }
  }
  // garçons sem tarefa: os nomes atribuídos às mesas esperam no balcão; os que sobram saem de cena pelo balcão
  const idle = waiters.filter((w) => !w.task);
  const keepIdle = Math.max(0, total - busy.size);
  const names = desired.waiterNames.filter((n) => !waiters.some((w) => w.task && w.name === n));
  idle.forEach((w, i) => {
    const spot = stationSpot(world, i, Math.max(1, Math.min(idle.length, keepIdle)));
    const leg: Leg = { to: spot, facing: world.stationFacing, sit: false, carry: false };
    if (i >= keepIdle) w.leaving = true;
    else if (!w.name) w.name = names[i] ?? null;
    if (instant) {
      if (w.leaving) return;
      snap(w, leg);
      w.fade = 1;
    } else if (!atRest(w, spot) && (w.leg?.to.x !== spot.x || w.leg?.to.z !== spot.z)) {
      send(w, world, leg);
    }
  });
  for (let i = idle.length; i < keepIdle; i++) {
    // garçom atribuído a mesa e ainda sem figura: aparece no balcão
    const spot = stationSpot(world, i, keepIdle);
    const w = make(`w:${serial++}`, "waiter", spot, world.stationFacing);
    w.name = names[i] ?? null;
    w.fade = instant ? 1 : 0;
    waiters.push(w);
  }
  for (const w of waiters) if (!(instant && w.leaving)) out.push(w);
  for (const a of prev) if (a.kind === "waiter" && a.leaving && !instant) out.push(a);
  return out;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function turn(a: Agent, target: number, dt: number): boolean {
  const d = wrap(target - a.ry);
  if (Math.abs(d) < 0.01) {
    a.ry = target;
    return false;
  }
  a.ry += Math.sign(d) * Math.min(Math.abs(d), TURN_RATE * dt);
  return true;
}

/**
 * Um passo de simulação (dt em segundos, limitado para não "teleportar" depois de aba em segundo plano). Devolve os
 * agentes que continuam em cena e se algo se mexeu (a cena só redesenha enquanto há movimento).
 */
export function step(agents: readonly Agent[], dtRaw: number): { agents: Agent[]; moving: boolean } {
  const dt = Math.min(dtRaw, 0.1);
  let moving = false;
  const out: Agent[] = [];
  for (const a of agents) {
    if (a.path.length && a.sit > 0) {
      // levanta antes de andar
      a.sit = Math.max(0, a.sit - SIT_RATE * dt);
      moving = true;
    } else if (a.path.length) {
      const p = a.path[0];
      const dx = p.x - a.x;
      const dz = p.z - a.z;
      const dist = Math.hypot(dx, dz);
      const stepLen = a.speed * dt;
      if (dist <= Math.max(ARRIVE, stepLen)) {
        a.x = p.x;
        a.z = p.z;
        a.path.shift();
      } else {
        a.x += (dx / dist) * stepLen;
        a.z += (dz / dist) * stepLen;
        turn(a, Math.atan2(dx, dz), dt);
      }
      a.phase += dt * a.speed * 7;
      moving = true;
    } else if (a.leg) {
      const leg = a.leg;
      const turning = turn(a, leg.facing, dt);
      const target = leg.sit ? 1 : 0;
      if (!turning || leg.sit) a.sit = target > a.sit ? Math.min(1, a.sit + SIT_RATE * dt) : Math.max(0, a.sit - SIT_RATE * dt);
      if (!turning && a.sit === target) {
        a.carry = leg.carry;
        a.leg = null;
        if (a.next) {
          // garçom no balcão: pega o prato e segue para a mesa
          a.leg = a.next.leg;
          a.path = a.next.path;
          a.carry = a.next.leg.carry;
          a.next = null;
        }
      }
      moving = true;
    }
    if (a.leaving) {
      if (!a.path.length && !a.leg) a.fade = Math.max(0, a.fade - FADE_RATE * dt);
      moving = true;
      if (a.fade <= 0) continue;
    } else if (a.fade < 1) {
      a.fade = Math.min(1, a.fade + FADE_RATE * dt);
      moving = true;
    }
    out.push(a);
  }
  return { agents: out, moving };
}
