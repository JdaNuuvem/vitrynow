import type { FloorLevel, RoomShape, RoomSize } from "@meucardapio/shared-types";
import type { FloorElement, SalaoTable } from "../types";

// ORGANIZAR SALÃO — desfazer/refazer. Guarda "fotos" da planta (posição/formato de cada mesa, elementos, formato,
// tamanho e andares do salão) ANTES de cada mudança. Digitar num campo ou ajustar a mesma coisa várias vezes seguidas vira um passo só.
// Juntar mesas é ação no servidor (na hora): o histórico recomeça depois dela. Lógica pura, testada em build.test.ts.

export type FloorSnapshot = { layouts: Record<string, SalaoTable["layout"]>; elements: FloorElement[]; roomShape: RoomShape; roomSize: RoomSize | null; floorCount: FloorLevel };
export type History = { past: FloorSnapshot[]; future: FloorSnapshot[]; lastKey: string | null; lastAt: number };

export const HISTORY_LIMIT = 60;
const COALESCE_MS = 900;

export const emptyHistory = (): History => ({ past: [], future: [], lastKey: null, lastAt: 0 });

export function snapshotOf(tables: readonly SalaoTable[], elements: readonly FloorElement[], roomShape: RoomShape, roomSize: RoomSize | null = null, floorCount: FloorLevel = 1): FloorSnapshot {
  return { layouts: Object.fromEntries(tables.map((t) => [t.id, t.layout])), elements: elements.map((e) => ({ ...e })), roomShape, roomSize, floorCount };
}

const same = (a: FloorSnapshot, b: FloorSnapshot) => JSON.stringify(a) === JSON.stringify(b);

/** Guarda a foto de ANTES de uma mudança. `key` igual em menos de 0,9 s (digitar, girar várias vezes) = um passo só. */
export function record(h: History, before: FloorSnapshot, key: string, now: number): History {
  if (h.lastKey === key && now - h.lastAt < COALESCE_MS) return { ...h, lastAt: now };
  const top = h.past[h.past.length - 1];
  if (top && same(top, before)) return { ...h, future: [], lastKey: key, lastAt: now };
  return { past: [...h.past, before].slice(-HISTORY_LIMIT), future: [], lastKey: key, lastAt: now };
}

/** Volta um passo: devolve a foto a aplicar (pula fotos iguais à planta atual, como um clique sem arrastar). */
export function undo(h: History, current: FloorSnapshot): { history: History; snapshot: FloorSnapshot } | null {
  const past = [...h.past];
  while (past.length && same(past[past.length - 1], current)) past.pop();
  const snapshot = past.pop();
  if (!snapshot) return null;
  return { history: { past, future: [...h.future, current], lastKey: null, lastAt: 0 }, snapshot };
}

export function redo(h: History, current: FloorSnapshot): { history: History; snapshot: FloorSnapshot } | null {
  const future = [...h.future];
  const snapshot = future.pop();
  if (!snapshot) return null;
  return { history: { past: [...h.past, current], future, lastKey: null, lastAt: 0 }, snapshot };
}

/** Aplica a foto nas mesas da tela (mesa que não estava na foto fica como está). */
export function applyLayouts(tables: readonly SalaoTable[], snap: FloorSnapshot): SalaoTable[] {
  return tables.map((t) => {
    const layout = snap.layouts[t.id];
    return layout && JSON.stringify(layout) !== JSON.stringify(t.layout) ? { ...t, layout } : t;
  });
}
