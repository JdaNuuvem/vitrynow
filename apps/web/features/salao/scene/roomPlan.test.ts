import { describe, expect, it } from "vitest";
import { insideRoom, roomPlan } from "./roomPlan";

const box = { x0: -6, x1: 6, z0: -4, z1: 4 };
const area = (p: ReturnType<typeof roomPlan>) => p.floors.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
const len = (w: { ax: number; az: number; bx: number; bz: number }) => Math.hypot(w.bx - w.ax, w.bz - w.az);

describe("formato do salão", () => {
  it("retangular: a caixa das mesas, 4 paredes", () => {
    const p = roomPlan(box, "RECT");
    expect(p.box).toEqual(box);
    expect(p.walls).toHaveLength(4);
    expect(area(p)).toBe(96);
  });

  it("quadrado: estica o lado menor mantendo o centro", () => {
    const p = roomPlan(box, "SQUARE");
    expect(p.box).toEqual({ x0: -6, x1: 6, z0: -6, z1: 6 });
    expect(p.walls).toHaveLength(4);
  });

  it("U: vão no meio da frente; 8 paredes fechando o contorno; piso sem o vão", () => {
    const p = roomPlan(box, "U");
    expect(p.walls).toHaveLength(8);
    expect(p.notch).not.toBeNull();
    const n = p.notch!;
    expect(area(p)).toBeCloseTo(96 - (n.x1 - n.x0) * (n.z1 - n.z0));
    // perímetro do U = perímetro da caixa + 2 × profundidade do vão
    expect(p.walls.reduce((s, w) => s + len(w), 0)).toBeCloseTo(40 + 2 * (n.z1 - n.z0));
    expect(insideRoom(p, 0, 3)).toBe(false); // no vão
    expect(insideRoom(p, 0, -3)).toBe(true); // no fundo
    expect(insideRoom(p, -5, 3)).toBe(true); // braço esquerdo
  });

  it("toda parede tem a normal virada para dentro do piso", () => {
    for (const shape of ["RECT", "SQUARE", "U"] as const) {
      const p = roomPlan(box, shape);
      for (const w of p.walls) {
        const mx = (w.ax + w.bx) / 2 + w.nx * 0.1;
        const mz = (w.az + w.bz) / 2 + w.nz * 0.1;
        expect(insideRoom(p, mx, mz), `${shape} ${JSON.stringify(w)}`).toBe(true);
      }
    }
  });
});
