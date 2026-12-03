import { describe, expect, it } from "vitest";
import { apportion, lastPaysRest, splitByItems, splitEqual } from "./splitBill";

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

describe("dividir a conta — cálculo automático", () => {
  it("dividir igual soma o total exato; o centavo que sobra vai para os primeiros", () => {
    expect(splitEqual(14157, 3)).toEqual([4719, 4719, 4719]);
    expect(splitEqual(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitEqual(101, 2)).toEqual([51, 50]);
    for (let n = 2; n <= 10; n++) expect(sum(splitEqual(14157, n))).toBe(14157);
  });

  it("por valor: a última pessoa paga o resto", () => {
    expect(lastPaysRest(14157, [5000, 4000])).toBe(5157);
    expect(lastPaysRest(14157, [10000, 5000])).toBe(-843);
  });

  it("pelo consumo: item de uma pessoa, item dividido, taxa e desconto na proporção, e nada se perde no arredondamento", () => {
    // conta 128,70 + 10% = 141,57; A comeu 42,90; B comeu 42,90; o terceiro prato foi dividido entre os dois
    const lines = [{ key: "a", cents: 4290 }, { key: "b", cents: 4290 }, { key: "c", cents: 4290 }];
    const r = splitByItems(14157, lines, { a: [0], b: [1], c: [0, 1] }, 2);
    expect(r.shares).toEqual([7079, 7078]);
    expect(r.unassignedCents).toBe(0);
    expect(sum(r.shares)).toBe(14157);
    const partial = splitByItems(14157, lines, { a: [0] }, 2);
    expect(partial.shares[0]).toBe(4719);
    expect(partial.shares[1]).toBe(0);
    expect(partial.unassignedCents).toBe(9438);
  });

  it("apportion: pesos zerados não quebram", () => {
    expect(apportion(100, [0, 0])).toEqual([0, 0]);
    expect(apportion(0, [1, 1])).toEqual([0, 0]);
    expect(sum(apportion(999, [1, 2, 3, 0.5]))).toBe(999);
  });
});
