import { z } from "zod";
import { textField } from "./text";

// BAIRROS AO REDOR: a loja define faixas de distância ("até 2 km R$ 5, até 4 km R$ 8") e o sistema acha os bairros em
// volta do endereço dela (mapa aberto, OpenStreetMap), já com a taxa de cada um. Fonte ÚNICA das regras: a API calcula
// com estas funções e o painel recalcula com as mesmas quando o dono mexe nas faixas (sem buscar de novo).

/** Raio máximo da busca (a última faixa): acima disso a lista vira a cidade inteira e o mapa público demora demais. */
export const NEARBY_RADIUS_MAX_KM = 15;
export const NEARBY_BANDS_MAX = 6;
/** Sugestão inicial (o dono ajusta): é o que a maioria dos deliveries pequenos cobra. */
export const DEFAULT_NEARBY_BANDS: readonly NearbyBand[] = [
  { upToKm: 2, feeCents: 500 },
  { upToKm: 4, feeCents: 800 },
  { upToKm: 6, feeCents: 1200 },
];

export const nearbyBandSchema = z.object({
  upToKm: z.number().positive().max(NEARBY_RADIUS_MAX_KM),
  feeCents: z.number().int().min(0).max(100_000),
});
export type NearbyBand = z.infer<typeof nearbyBandSchema>;

export const NEARBY_BANDS_ORDER_MESSAGE = "Cada faixa precisa ir mais longe que a anterior (ex.: até 2 km, até 4 km, até 6 km).";
/** Ponto de partida vindo do aparelho (API de geolocalização do navegador); sem ele, a busca parte do endereço da loja. */
export const deviceOriginSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Precisão informada pelo navegador, em metros. */
  accuracyM: z.number().nonnegative().max(1_000_000).optional(),
});
export type DeviceOrigin = z.infer<typeof deviceOriginSchema>;
/** Acima disso a localização do aparelho é tratada como aproximada (Wi-Fi/rede em vez de GPS). */
export const DEVICE_ACCURACY_APPROX_M = 150;

export const nearbySearchSchema = z.object({
  bands: z.array(nearbyBandSchema).min(1).max(NEARBY_BANDS_MAX)
    .refine((bands) => bands.every((band, i) => i === 0 || band.upToKm > bands[i - 1].upToKm), { message: NEARBY_BANDS_ORDER_MESSAGE }),
  origin: deviceOriginSchema.optional(),
});
export type NearbySearchInput = z.infer<typeof nearbySearchSchema>;

/** Até onde a busca vai: a última faixa. */
export const nearbyRadiusKm = (bands: readonly NearbyBand[]) => bands[bands.length - 1]?.upToKm ?? 0;

/** Taxa da primeira faixa que alcança a distância; fora de todas = não entrega (null). */
export function feeForDistance(bands: readonly NearbyBand[], distanceKm: number): number | null {
  return bands.find((band) => distanceKm <= band.upToKm)?.feeCents ?? null;
}

export type GeoPoint = { lat: number; lng: number };
/** Distância em linha reta (fórmula de haversine), em km. O caminho de rua costuma ser ~30% maior: as faixas já contam com isso. */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Um bairro achado em volta da loja. `exists` = já está na lista de bairros (não entra de novo). */
export type NearbyPlace = { name: string; distanceKm: number; feeCents: number; exists: boolean };
export type NearbyZonesView = {
  /** Onde o mapa achou a loja, em palavras; `approximate` = achou só a rua ou o bairro (não o número). */
  origin: { label: string; approximate: boolean; source?: "STORE" | "DEVICE" };
  radiusKm: number;
  places: NearbyPlace[];
};

/** Os bairros que o dono marcou na lista para entrar de uma vez. */
export const addNearbyZonesSchema = z.object({
  zones: z.array(z.object({ name: textField({ max: 100, min: 1 }), feeCents: z.number().int().min(0).max(100_000) })).min(1).max(300),
});
export type AddNearbyZonesInput = z.infer<typeof addNearbyZonesSchema>;
export type AddNearbyZonesView = { created: number; skipped: number };

/** "1.25" → "1,3 km" (uma casa, vírgula). */
export const formatKm = (km: number) => `${(Math.round(km * 10) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "")} km`;

/** O que o dono digita no campo de km ("2", "2,5", "2.5") vira número; texto que não é número vira null. */
export function parseKm(raw: string): number | null {
  const value = Number(raw.trim().replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(value) && value > 0 ? value : null;
}
