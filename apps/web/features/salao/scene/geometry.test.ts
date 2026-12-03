// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CLOTH_DROP, TABLE_HEIGHT, chairSpots, clothGeometry, roundedOutline, tableGeometries, tableSize } from "./geometry";

const box = (geo: ReturnType<typeof clothGeometry>) => {
  geo.computeBoundingBox();
  return geo.boundingBox!;
};

describe("salão 3D: formas da maquete", () => {
  it("contorno da mesa redonda é um círculo fechado, sem ponto repetido", () => {
    const pts = roundedOutline(0.9, 0.9, 0.45);
    for (const p of pts) expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.45, 5);
    const keys = new Set(pts.map((p) => `${p.x.toFixed(5)}:${p.z.toFixed(5)}`));
    expect(keys.size).toBe(pts.length);
  });

  it("toalha cobre o tampo, cai pela borda e deixa o pé da mesa aparecer embaixo", () => {
    const top = TABLE_HEIGHT;
    const b = box(clothGeometry(1.4, 0.85, 0.06, top));
    expect(b.max.y).toBeCloseTo(top, 5);
    expect(b.min.y).toBeLessThan(top - CLOTH_DROP + 0.01);
    expect(b.min.y).toBeGreaterThan(0.3); // não arrasta no chão
    expect(b.max.x).toBeGreaterThan(0.7); // passa da borda
    expect(b.max.x).toBeLessThan(0.7 + 0.15); // sem virar saia rodada
  });

  it("uma cadeira por lugar, de frente para a mesa", () => {
    for (const [shape, seats] of [["ROUND", 6], ["RECT", 6], ["SQUARE", 4], ["SQUARE", 8]] as const) {
      const spots = chairSpots({ shape, seats });
      expect(spots).toHaveLength(seats);
      for (const s of spots) {
        // a frente da cadeira (+z girado por ry) aponta para o centro da mesa
        const toTable = { x: Math.sin(s.ry), z: Math.cos(s.ry) };
        expect(toTable.x * -s.x + toTable.z * -s.z).toBeGreaterThan(0);
      }
    }
  });

  it("cadeiras não se encavalam: uma cadeira (44 cm) por vaga em todo formato", () => {
    for (const shape of ["ROUND", "RECT", "SQUARE"] as const) {
      for (let seats = 1; seats <= 12; seats++) {
        const spots = chairSpots({ shape, seats });
        for (let i = 0; i < spots.length; i++) {
          for (let j = i + 1; j < spots.length; j++) {
            const gap = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z);
            expect(gap, `${shape} ${seats} lugares: cadeiras ${i} e ${j}`).toBeGreaterThanOrEqual(0.44);
          }
        }
      }
    }
  });

  it("mesas iguais reaproveitam a geometria; mais lugares = mais peças", () => {
    const four = tableGeometries({ shape: "SQUARE", seats: 4 });
    expect(tableGeometries({ shape: "SQUARE", seats: 4 })).toBe(four);
    const eight = tableGeometries({ shape: "SQUARE", seats: 8 });
    expect(eight.wood.attributes.position.count).toBeGreaterThan(four.wood.attributes.position.count);
    expect(tableSize({ shape: "SQUARE", seats: 8 }).w).toBeGreaterThan(tableSize({ shape: "SQUARE", seats: 4 }).w);
  });
});
