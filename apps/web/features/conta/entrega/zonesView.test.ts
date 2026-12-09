import { describe, expect, it } from "vitest";
import type { DeliveryZone } from "@/core/gateways/DeliveryZonesGateway";
import { countZones, etaLabel, filterZones, groupByRegion, pauseOptions, regionsOf } from "./zonesView";

const now = new Date("2026-12-10T15:00:00Z");
const zone = (name: string, extra: Partial<DeliveryZone> = {}): DeliveryZone =>
  ({ id: name, name, feeCents: 500, etaMinMinutes: null, etaMaxMinutes: null, freeFromCents: null, active: true, ...extra });
const zones = [
  zone("Centro", { city: "Niterói", region: "Zona Sul" }),
  zone("Icaraí", { region: "Zona Sul", pausedUntil: "2026-12-10T16:00:00Z" }),
  zone("Fonseca", { active: false, region: "Zona Norte" }),
  zone("Jardim América"),
];

describe("zonesView", () => {
  it("conta atendidos, pausados (até o horário) e desativados", () => {
    expect(countZones(zones, now)).toEqual({ TODOS: 4, ATIVO: 2, PAUSADO: 1, INATIVO: 1 });
    expect(countZones(zones, new Date("2026-12-10T17:00:00Z")).PAUSADO).toBe(0); // pausa acabou sozinha
  });

  it("busca sem acento por nome, cidade e região, com filtro de situação e região", () => {
    expect(filterZones(zones, "icarai", "TODOS", "", now).map((z) => z.name)).toEqual(["Icaraí"]);
    expect(filterZones(zones, "niteroi", "TODOS", "", now).map((z) => z.name)).toEqual(["Centro"]);
    expect(filterZones(zones, "", "PAUSADO", "", now).map((z) => z.name)).toEqual(["Icaraí"]);
    expect(filterZones(zones, "", "TODOS", "Zona Norte", now).map((z) => z.name)).toEqual(["Fonseca"]);
  });

  it("agrupa por região, com 'Sem região' por último; sem regiões, um grupo só", () => {
    expect(regionsOf(zones)).toEqual(["Zona Norte", "Zona Sul"]);
    expect(groupByRegion(zones).map((g) => [g.region, g.zones.map((z) => z.name)])).toEqual([
      ["Zona Norte", ["Fonseca"]], ["Zona Sul", ["Centro", "Icaraí"]], ["Sem região", ["Jardim América"]],
    ]);
    expect(groupByRegion([zone("B"), zone("A")])).toEqual([{ region: null, zones: [zone("A"), zone("B")] }]);
  });

  it("texto do prazo e pausas rápidas", () => {
    expect(etaLabel(20, 30)).toBe("20 a 30 min");
    expect(etaLabel(null, 40)).toBe("até 40 min");
    expect(etaLabel(null, null)).toBeNull();
    const [hour, day] = pauseOptions(now);
    expect(new Date(hour.until).getTime() - now.getTime()).toBe(3_600_000);
    expect(new Date(day.until).getHours()).toBe(23);
  });
});
