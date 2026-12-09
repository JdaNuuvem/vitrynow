import { deliveryZoneStatus, type DeliveryZoneStatus } from "@meucardapio/shared-types";
import type { DeliveryZone } from "@/core/gateways/DeliveryZonesGateway";

export type ZoneFilter = "TODOS" | DeliveryZoneStatus;
export const ZONE_FILTERS: { value: ZoneFilter; label: string }[] = [
  { value: "TODOS", label: "Todos" },
  { value: "ATIVO", label: "Atendidos" },
  { value: "PAUSADO", label: "Pausados" },
  { value: "INATIVO", label: "Desativados" },
];

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

export function countZones(zones: DeliveryZone[], now = new Date()): Record<ZoneFilter, number> {
  const counts: Record<ZoneFilter, number> = { TODOS: zones.length, ATIVO: 0, PAUSADO: 0, INATIVO: 0 };
  for (const zone of zones) counts[deliveryZoneStatus(zone, now)] += 1;
  return counts;
}

/** Busca sem acento por nome, cidade ou região, mais o filtro de situação. */
export function filterZones(zones: DeliveryZone[], query: string, filter: ZoneFilter, region: string, now = new Date()) {
  const term = fold(query.trim());
  return zones.filter((zone) =>
    (filter === "TODOS" || deliveryZoneStatus(zone, now) === filter) &&
    (!region || (zone.region ?? "") === region) &&
    (!term || [zone.name, zone.city, zone.region].some((field) => field && fold(field).includes(term))));
}

export const regionsOf = (zones: DeliveryZone[]) =>
  [...new Set(zones.map((zone) => zone.region?.trim()).filter((region): region is string => Boolean(region)))].sort((a, b) => a.localeCompare(b, "pt-BR"));

/** Agrupa por região (sem região vai por último, como "Sem região"); sem nenhuma região cadastrada, um grupo só. */
export function groupByRegion(zones: DeliveryZone[]): { region: string | null; zones: DeliveryZone[] }[] {
  const sorted = [...zones].sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || (a.city ?? "").localeCompare(b.city ?? "", "pt-BR"));
  if (!sorted.some((zone) => zone.region)) return [{ region: null, zones: sorted }];
  const groups = new Map<string, DeliveryZone[]>();
  for (const zone of sorted) {
    const key = zone.region?.trim() || "";
    groups.set(key, [...(groups.get(key) ?? []), zone]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a ? (b ? a.localeCompare(b, "pt-BR") : -1) : 1))
    .map(([region, items]) => ({ region: region || "Sem região", zones: items }));
}

export function etaLabel(min?: number | null, max?: number | null): string | null {
  if (min && max) return min === max ? `${min} min` : `${min} a ${max} min`;
  if (max) return `até ${max} min`;
  if (min) return `a partir de ${min} min`;
  return null;
}

/** Pausas rápidas: daqui a 1 hora e até o fim do dia (23:59 no relógio de quem está usando o painel). */
export function pauseOptions(now = new Date()): { label: string; until: string }[] {
  const hour = new Date(now.getTime() + 60 * 60_000);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 0, 0);
  return [
    { label: "Pausar por 1 hora", until: hour.toISOString() },
    { label: "Pausar até o fim do dia", until: endOfDay.toISOString() },
  ];
}

export const pausedUntilLabel = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export const placeLabel = (zone: Pick<DeliveryZone, "city" | "state">) =>
  zone.city ? `${zone.city}${zone.state ? `/${zone.state}` : ""}` : null;
