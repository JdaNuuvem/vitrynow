import { ROOM_SIZE_MAX_METERS, ROOM_SIZE_MIN_METERS, type RoomShape, type RoomSize } from "@meucardapio/shared-types";

// Planta do AMBIENTE em volta das mesas, por formato. Função pura (testável sem 3D): devolve os retângulos de piso e as
// paredes com a normal virada para DENTRO do salão (o Room usa a normal para girar a parede "casa de bonecas").
//  - RECT: a caixa que cerca as mesas.
//  - SQUARE: a mesma caixa, esticada no lado menor até virar quadrado (centro mantido).
//  - U: a caixa com um vão no meio da frente (lado da câmera): dois braços e o fundo.

export type RoomBox = { x0: number; x1: number; z0: number; z1: number };
export type RoomRect = RoomBox;
export type RoomWall = { ax: number; az: number; bx: number; bz: number; nx: number; nz: number };
export type RoomPlan = { box: RoomBox; floors: RoomRect[]; walls: RoomWall[]; notch: RoomRect | null };

/** Fração da largura e da profundidade que o vão do U ocupa. */
export const U_NOTCH = { width: 0.34, depth: 0.45 } as const;

export function shapeBox(box: RoomBox, shape: RoomShape): RoomBox {
  if (shape !== "SQUARE") return box;
  const side = Math.max(box.x1 - box.x0, box.z1 - box.z0);
  const cx = (box.x0 + box.x1) / 2;
  const cz = (box.z0 + box.z1) / 2;
  return { x0: cx - side / 2, x1: cx + side / 2, z0: cz - side / 2, z1: cz + side / 2 };
}

const wall = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number): RoomWall => ({ ax, az, bx, bz, nx, nz });

export function roomPlan(input: RoomBox, shape: RoomShape): RoomPlan {
  const box = shapeBox(input, shape);
  const { x0, x1, z0, z1 } = box;
  if (shape !== "U") {
    return {
      box,
      floors: [box],
      notch: null,
      // fundo, esquerda, direita, frente (a ordem alterna quadros e janelas no Room)
      walls: [wall(x0, z0, x1, z0, 0, 1), wall(x0, z0, x0, z1, 1, 0), wall(x1, z0, x1, z1, -1, 0), wall(x0, z1, x1, z1, 0, -1)],
    };
  }
  const cx = (x0 + x1) / 2;
  const nw = (x1 - x0) * U_NOTCH.width;
  const [nx0, nx1, nz] = [cx - nw / 2, cx + nw / 2, z1 - (z1 - z0) * U_NOTCH.depth];
  return {
    box,
    notch: { x0: nx0, x1: nx1, z0: nz, z1 },
    floors: [{ x0, x1, z0, z1: nz }, { x0, x1: nx0, z0: nz, z1 }, { x0: nx1, x1, z0: nz, z1 }],
    walls: [
      wall(x0, z0, x1, z0, 0, 1), // fundo
      wall(x0, z0, x0, z1, 1, 0), // esquerda
      wall(x1, z0, x1, z1, -1, 0), // direita
      wall(x0, z1, nx0, z1, 0, -1), // frente do braço esquerdo
      wall(nx1, z1, x1, z1, 0, -1), // frente do braço direito
      wall(nx0, nz, nx0, z1, -1, 0), // lado de dentro do braço esquerdo
      wall(nx1, nz, nx1, z1, 1, 0), // lado de dentro do braço direito
      wall(nx0, nz, nx1, nz, 0, -1), // fundo do vão
    ],
  };
}

/**
 * Caixa AUTOMÁTICA (salão sem tamanho): o que está ocupado + 2,2 m de cada lado (mínimo 8 m), arredondado ao meio metro.
 * `cx`/`cz` = centro do que está ocupado; `span` = maior lado ocupado + 4 m (distância da câmera).
 */
export function autoRoomBox(points: readonly { x: number; z: number }[]): { box: RoomBox; cx: number; cz: number; span: number } {
  if (!points.length) return { box: { x0: -4, x1: 4, z0: -4, z1: 4 }, cx: 0, cz: 0, span: 8 };
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const half = (span: number) => Math.ceil(Math.max(8, span + 4.4) / 2 / 0.5) * 0.5;
  return {
    box: { x0: cx - half(maxX - minX), x1: cx + half(maxX - minX), z0: cz - half(maxZ - minZ), z1: cz + half(maxZ - minZ) },
    cx, cz, span: Math.max(8, maxX - minX + 4, maxZ - minZ + 4),
  };
}

/** Salão COM TAMANHO: paredes fixas centradas na origem da planta. Quadrado usa a largura nos dois lados. */
export function sizedRoomBox(size: RoomSize, shape: RoomShape): RoomBox {
  const w = size.width;
  const d = shape === "SQUARE" ? size.width : size.depth;
  return { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2 };
}

const side = (v: number) => Math.min(ROOM_SIZE_MAX_METERS, Math.max(ROOM_SIZE_MIN_METERS, Math.round(v * 2) / 2));

/**
 * Passar de automático para um tamanho: o salão começa do tamanho das paredes automáticas de agora e a planta é
 * deslocada (`dx`, `dz`, no passo da grade) para o centro dela cair na origem, onde as paredes fixas ficam.
 */
export function fitRoomSize(points: readonly { x: number; z: number }[]): { size: RoomSize; dx: number; dz: number } {
  const { box } = autoRoomBox(points);
  const step = (v: number) => Math.round(v / 0.25) * 0.25;
  return {
    size: { width: side(box.x1 - box.x0), depth: side(box.z1 - box.z0) },
    dx: -step((box.x0 + box.x1) / 2),
    dz: -step((box.z0 + box.z1) / 2),
  };
}

/** Lado digitado no campo do tamanho (aceita vírgula), dentro dos limites. */
export function roomSide(input: string, fallback: number): number {
  const v = Number(input.replace(",", "."));
  return Number.isFinite(v) && v > 0 ? side(v) : fallback;
}

/** Ponto está no piso do salão? (no U, o vão é fora) */
export function insideRoom(plan: RoomPlan, x: number, z: number) {
  return plan.floors.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
}
