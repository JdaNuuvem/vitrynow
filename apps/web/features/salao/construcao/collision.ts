import type { FloorElement, FloorElementKind, SalaoTable } from "../types";
import { tableSize } from "../scene/geometry";
import type { Obstacle as Rect } from "../sim/navGrid";

// ORGANIZAR SALÃO — colisão do modo construção: nada fica em cima de nada. Cada coisa ocupa um retângulo girado no piso
// (mesa = tampo + cadeiras). Porta pode ficar NA parede (é onde ela vai). Mesa encostando em mesa é outra regra
// (dropTable.ts: junta ou afasta). Lógica pura, testada em build.test.ts.

export type { Rect };
export type PieceKind = "TABLE" | FloorElementKind;
export type Piece = { key: string; kind: PieceKind; rect: Rect };

const CHAIRS = 0.5; // borda do tampo até atrás da cadeira (cadeira a 35 cm da borda + encosto)
const deg = (d: number) => (d * Math.PI) / 180;

export const tableKey = (id: string) => `t:${id}`;
export const elementKey = (index: number) => `e:${index}`;

export function tableRect(t: Pick<SalaoTable, "layout">): Rect {
  const { w, d } = tableSize(t.layout);
  return { x: t.layout.posX, z: t.layout.posZ, hw: w / 2 + CHAIRS, hd: d / 2 + CHAIRS, rot: deg(t.layout.rotation) };
}

/** Só o tampo (sem cadeiras): mesas juntas encostam tampo com tampo. */
export function tableTop(t: Pick<SalaoTable, "layout">): Rect {
  const { w, d } = tableSize(t.layout);
  return { x: t.layout.posX, z: t.layout.posZ, hw: w / 2, hd: d / 2, rot: deg(t.layout.rotation) };
}

export function elementRect(e: FloorElement): Rect {
  const depth = e.kind === "PLANT" ? e.width : e.depth;
  return { x: e.posX, z: e.posZ, hw: e.width / 2, hd: depth / 2, rot: deg(e.rotation) };
}

/** Tudo que está no piso (mesas e elementos), cada um com a sua chave. */
export function pieces(tables: readonly SalaoTable[], elements: readonly FloorElement[]): Piece[] {
  return [
    ...tables.map((t) => ({ key: tableKey(t.id), kind: "TABLE" as const, rect: tableRect(t) })),
    ...elements.map((e, i) => ({ key: elementKey(i), kind: e.kind, rect: elementRect(e) })),
  ];
}

function axes(r: Rect): [number, number][] {
  // eixos locais x e z no piso (mesma rotação do three em y)
  const c = Math.cos(r.rot);
  const s = Math.sin(r.rot);
  return [[c, -s], [s, c]];
}

function project(r: Rect, ax: [number, number]): [number, number] {
  const [ux, uz] = axes(r)[0];
  const [vx, vz] = axes(r)[1];
  const center = r.x * ax[0] + r.z * ax[1];
  const extent = r.hw * Math.abs(ux * ax[0] + uz * ax[1]) + r.hd * Math.abs(vx * ax[0] + vz * ax[1]);
  return [center - extent, center + extent];
}

/** Dois retângulos girados se sobrepõem? (separação por eixos; encostar não conta) */
export function overlaps(a: Rect, b: Rect, gap = 0): boolean {
  for (const ax of [...axes(a), ...axes(b)]) {
    const [a0, a1] = project(a, ax);
    const [b0, b1] = project(b, ax);
    if (a1 + gap <= b0 + 1e-6 || b1 + gap <= a0 + 1e-6) return false;
  }
  return true;
}

/** Pares que podem se sobrepor: porta na parede. Mesa com mesa: decide o dropTable (juntar ou afastar). */
function allowed(a: PieceKind, b: PieceKind) {
  if ((a === "DOOR" && b === "WALL") || (a === "WALL" && b === "DOOR")) return true;
  return a === "TABLE" && b === "TABLE";
}

/** Primeira peça em que `rect` bate (ignorando a própria `key`), ou null. */
export function collision(kind: PieceKind, rect: Rect, all: readonly Piece[], key: string): Piece | null {
  return all.find((p) => p.key !== key && !allowed(kind, p.kind) && overlaps(rect, p.rect)) ?? null;
}

/**
 * Lugar livre mais perto de `rect` (anéis de 25 cm em volta, até `maxR` metros), já no grid do arraste. Mesa também
 * fica longe das outras mesas (sem juntar sem querer). null se não houver lugar.
 */
export function freeSpot(kind: PieceKind, rect: Rect, all: readonly Piece[], key: string, step = 0.25, maxR = 8): { x: number; z: number } | null {
  const others = all.filter((p) => p.key !== key);
  const blocked = (r: Rect) => others.some((p) => (p.kind === "TABLE" && kind === "TABLE" ? overlaps(r, p.rect, 0.3) : !allowed(kind, p.kind) && overlaps(r, p.rect)));
  const sx = Math.round(rect.x / step) * step;
  const sz = Math.round(rect.z / step) * step;
  for (let ring = 0; ring * step <= maxR; ring++) {
    let best: { x: number; z: number; d: number } | null = null;
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const x = Math.round((sx + i * step) * 100) / 100;
        const z = Math.round((sz + j * step) * 100) / 100;
        const d = Math.hypot(x - rect.x, z - rect.z);
        if ((!best || d < best.d) && !blocked({ ...rect, x, z })) best = { x, z, d };
      }
    }
    if (best) return { x: best.x, z: best.z };
  }
  return null;
}

/**
 * O que impede a mesa `id` de ficar em `pos` (ou onde está): parede, balcão, planta, porta, ou as CADEIRAS de outra mesa
 * (mesas do mesmo grupo juntado podem encostar). null = lugar livre.
 */
export function tableBlocker(tables: readonly SalaoTable[], elements: readonly FloorElement[], id: string, pos?: { posX: number; posZ: number }): Piece | null {
  const me = tables.find((t) => t.id === id);
  if (!me) return null;
  const moved = pos ? { ...me, layout: { ...me.layout, posX: pos.posX, posZ: pos.posZ } } : me;
  const all = pieces(tables.map((t) => (t.id === id ? moved : t)), elements);
  const rect = tableRect(moved);
  const leader = me.joinedToId ?? me.id;
  const mates = new Set(tables.filter((t) => t.id === id || t.id === leader || t.joinedToId === leader).map((t) => tableKey(t.id)));
  return collision("TABLE", rect, all, tableKey(id)) ?? all.find((p) => p.kind === "TABLE" && !mates.has(p.key) && overlaps(rect, p.rect)) ?? null;
}
