import type { RoomShape } from "@meucardapio/shared-types";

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

/** Ponto está no piso do salão? (no U, o vão é fora) */
export function insideRoom(plan: RoomPlan, x: number, z: number) {
  return plan.floors.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
}
