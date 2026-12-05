import { TABLE_JOIN_MAX } from "@meucardapio/shared-types";
import { tableSize } from "./scene/geometry";
import type { SalaoTable } from "./types";

// SOLTAR UMA MESA no modo edição: mesa nunca fica em cima de outra. Encostou (ou caiu por cima) de outra mesa →
// ela gruda do lado e as duas são JUNTADAS; se não dá para juntar, ela é empurrada para um lugar livre ao lado.

/** Distância (m) entre as bordas que já conta como "encostou". */
export const JOIN_GAP = 0.3;
/** Folga (m) deixada quando a mesa é empurrada para não ficar grudada sem estar junta. */
export const PUSH_GAP = 0.6;

export type DropResult =
  | { kind: "none" }
  | { kind: "join"; leaderId: string; posX: number; posZ: number }
  | { kind: "push"; posX: number; posZ: number; reason: string };

/** Tamanho no piso já girado (90°/270° troca largura e profundidade). */
export function footprint(t: SalaoTable) {
  const { w, d } = tableSize(t.layout);
  const turned = Math.round(((t.layout.rotation % 180) + 180) % 180) === 90;
  return turned ? { w: d, d: w } : { w, d };
}

function gaps(a: SalaoTable, ax: number, az: number, b: SalaoTable) {
  const fa = footprint(a), fb = footprint(b);
  return {
    gx: Math.abs(ax - b.layout.posX) - (fa.w + fb.w) / 2,
    gz: Math.abs(az - b.layout.posZ) - (fa.d + fb.d) / 2,
  };
}

/** Lado de `b` onde `a` encosta: o eixo em que os centros estão mais afastados. Folga `gap` entre as bordas. */
function beside(a: SalaoTable, ax: number, az: number, b: SalaoTable, gap: number) {
  const fa = footprint(a), fb = footprint(b);
  const dx = ax - b.layout.posX, dz = az - b.layout.posZ;
  const sign = (v: number) => (v < 0 ? -1 : 1);
  if (Math.abs(dx) / (fa.w + fb.w) >= Math.abs(dz) / (fa.d + fb.d)) return { posX: b.layout.posX + sign(dx) * ((fa.w + fb.w) / 2 + gap), posZ: b.layout.posZ };
  return { posX: b.layout.posX, posZ: b.layout.posZ + sign(dz) * ((fa.d + fb.d) / 2 + gap) };
}

const round = (v: number) => Math.round(v * 100) / 100;

export function resolveDrop(tables: readonly SalaoTable[], id: string): DropResult {
  const me = tables.find((t) => t.id === id);
  if (!me) return { kind: "none" };
  const others = tables.filter((t) => t.id !== id);
  const near = (x: number, z: number) => others
    .map((b) => ({ b, ...gaps(me, x, z, b) }))
    .filter(({ gx, gz }) => gx <= JOIN_GAP && gz <= JOIN_GAP)
    .sort((p, q) => Math.hypot(me.layout.posX - p.b.layout.posX, me.layout.posZ - p.b.layout.posZ) - Math.hypot(me.layout.posX - q.b.layout.posX, me.layout.posZ - q.b.layout.posZ));
  const hit = near(me.layout.posX, me.layout.posZ)[0]?.b;
  if (!hit) return { kind: "none" };

  const leaderId = hit.joinedToId ?? hit.id;
  const groupSize = tables.filter((t) => t.id === leaderId || t.joinedToId === leaderId).length;
  const alone = !me.joinedToId && !tables.some((t) => t.joinedToId === me.id);
  const sameGroup = me.joinedToId === leaderId || me.id === leaderId;
  const reason = sameGroup ? "" :
    !me.active || !hit.active ? "Mesa inativa não pode ser juntada." :
    !alone ? "Esta mesa já está junta com outra: separe antes de juntar de novo." :
    groupSize >= TABLE_JOIN_MAX ? `Um grupo junta no máximo ${TABLE_JOIN_MAX} mesas.` : "";

  if (!reason) {
    const spot = beside(me, me.layout.posX, me.layout.posZ, hit, 0);
    if (sameGroup) return { kind: "push", posX: round(spot.posX), posZ: round(spot.posZ), reason: "" };
    return { kind: "join", leaderId, posX: round(spot.posX), posZ: round(spot.posZ) };
  }
  // não junta: afasta (até 6 tentativas, caso o lugar ao lado também esteja ocupado)
  let spot = beside(me, me.layout.posX, me.layout.posZ, hit, PUSH_GAP);
  for (let i = 0; i < 6; i++) {
    const blocker = near(spot.posX, spot.posZ).find(({ gx, gz }) => gx < PUSH_GAP && gz < PUSH_GAP)?.b;
    if (!blocker) break;
    spot = beside(me, spot.posX, spot.posZ, blocker, PUSH_GAP);
  }
  return { kind: "push", posX: round(spot.posX), posZ: round(spot.posZ), reason };
}
