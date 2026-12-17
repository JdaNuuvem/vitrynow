import { describe, expect, it } from "vitest";
import { autoRoomBox, fitRoomSize, insideRoom, roomPlan, roomSide, sizedRoomBox } from "./roomPlan";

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

describe("tamanho do salão", () => {
  it("automático: o ocupado + 2,2 m de cada lado, mínimo 8 m, ao meio metro", () => {
    expect(autoRoomBox([])).toMatchObject({ box: { x0: -4, x1: 4, z0: -4, z1: 4 }, cx: 0, cz: 0 });
    const r = autoRoomBox([{ x: 0, z: 0 }, { x: 12.5, z: 2.5 }]);
    expect(r.box).toEqual({ x0: -2.25, x1: 14.75, z0: -2.75, z1: 5.25 }); // 12,5 + 4,4 = 16,9 → 17 m; 2,5 + 4,4 → mínimo 8 m
    expect([r.cx, r.cz]).toEqual([6.25, 1.25]);
  });

  it("em metros: paredes fixas na origem; quadrado usa a largura nos dois lados", () => {
    expect(sizedRoomBox({ width: 20, depth: 10 }, "RECT")).toEqual({ x0: -10, x1: 10, z0: -5, z1: 5 });
    expect(sizedRoomBox({ width: 12, depth: 30 }, "SQUARE")).toEqual({ x0: -6, x1: 6, z0: -6, z1: 6 });
  });

  it("passar para metros: começa do tamanho automático e desloca a planta para o centro cair na origem", () => {
    const pts = [{ x: 0, z: 0 }, { x: 12.5, z: 2.5 }];
    const fit = fitRoomSize(pts);
    expect(fit.size).toEqual({ width: 17, depth: 8 });
    const box = sizedRoomBox(fit.size, "RECT");
    const plan = roomPlan(box, "RECT");
    for (const p of pts) expect(insideRoom(plan, p.x + fit.dx, p.z + fit.dz)).toBe(true);
    expect(Math.abs(fit.dx * 4 - Math.round(fit.dx * 4))).toBe(0); // no passo da grade (0,25 m)
  });

  it("campo de metros: aceita vírgula, arredonda ao meio metro e respeita os limites", () => {
    expect(roomSide("12,3", 10)).toBe(12.5);
    expect(roomSide("2", 10)).toBe(4);
    expect(roomSide("500", 10)).toBe(100);
    expect(roomSide("abc", 10)).toBe(10);
    expect(roomSide("", 10)).toBe(10);
  });
});
