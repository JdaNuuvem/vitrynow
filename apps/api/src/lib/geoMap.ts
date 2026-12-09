import { distanceKm, type GeoPoint } from "@meucardapio/shared-types";
import { getJson } from "./httpJson";
import { zoneNameKey } from "./deliveryZones";

// MAPA ABERTO (OpenStreetMap), gratuito e sem chave: Nominatim acha a loja pelo endereço; Overpass lista os bairros em
// volta. Os dois são servidores públicos com regra de uso: no máximo ~1 consulta por segundo, app identificado no
// User-Agent e uso humano (o dono aperta "buscar"), nunca em lote. Por isso a localização da loja fica guardada na
// Store e só a lista de bairros é consultada a cada busca. Em produção dá para apontar para um servidor próprio
// (GEOCODE_URL / OVERPASS_URL) sem mudar nada aqui.

const GEOCODE_URL = () => process.env.GEOCODE_URL ?? "https://nominatim.openstreetmap.org";
/**
 * Servidores da lista de bairros, em ordem (separados por vírgula). O principal vive lotado ("at capacity"): quando ele
 * falha, a busca passa para o próximo da lista pública de espelhos do Overpass.
 */
const OVERPASS_URLS = () => (process.env.OVERPASS_URL ?? "https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter")
  .split(",").map((url) => url.trim()).filter(Boolean);
/** Identificação exigida pelo OpenStreetMap. Em produção, coloque um contato da empresa (site ou e-mail de suporte). */
const USER_AGENT = () => process.env.GEO_USER_AGENT ?? "VitryNow/1.0 (cardapio digital)";
/** Pausa entre consultas seguidas ao mesmo servidor (regra de uso: 1 por segundo). Testes usam 0. */
const PAUSE_MS = () => Number(process.env.GEO_PAUSE_MS ?? 1100);
const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS()));
const headers = () => ({ "user-agent": USER_AGENT(), "accept-language": "pt-BR" });

export type StoreAddressParts = { street: string | null; number: string | null; district: string | null; city: string | null; state: string | null; cep: string | null };
export type GeocodeResult = { ok: true; point: GeoPoint; label: string; approximate: boolean } | { ok: false; reason: "NOT_FOUND" | "UNAVAILABLE" };

type NominatimHit = { lat?: string; lon?: string; display_name?: string };
const isUnavailable = (status: number) => status === 429 || status >= 500;

/** "Edifício X, 1, Avenida Rio Branco, Centro, Rio de Janeiro, Região..., Brasil" → só o começo, que o dono reconhece. */
function shortLabel(displayName: string): string {
  return displayName.split(", ").filter((part) => !/^(Brasil|Região|Microrregião|Mesorregião|Região Geográfica)/.test(part) && !/^\d{5}-?\d{3}$/.test(part)).slice(0, 5).join(", ");
}

/** Do mais preciso ao mais aproximado: rua + número, só a rua, só o bairro. Para no primeiro que o mapa achar. */
export async function geocodeStore(address: StoreAddressParts): Promise<GeocodeResult> {
  if (!address.city || !address.state) return { ok: false, reason: "NOT_FOUND" };
  const base = { format: "jsonv2", limit: "1", countrycodes: "br" };
  const attempts: { params: Record<string, string>; approximate: boolean }[] = [];
  if (address.street && address.number) attempts.push({ approximate: false, params: { street: `${address.number} ${address.street}`, city: address.city, state: address.state, ...(address.cep ? { postalcode: address.cep } : {}) } });
  if (address.street) attempts.push({ approximate: true, params: { street: address.street, city: address.city, state: address.state } });
  if (address.district) attempts.push({ approximate: true, params: { q: `${address.district}, ${address.city}, ${address.state}` } });

  let unavailable = false;
  for (const [index, attempt] of attempts.entries()) {
    if (index > 0) await pause();
    const url = `${GEOCODE_URL()}/search?${new URLSearchParams({ ...base, ...attempt.params })}`;
    try {
      const { status, body } = await getJson(url, 8000, { headers: headers() });
      if (isUnavailable(status)) { unavailable = true; continue; }
      const hit = Array.isArray(body) ? (body[0] as NominatimHit | undefined) : undefined;
      const lat = Number(hit?.lat), lng = Number(hit?.lon);
      if (hit && Number.isFinite(lat) && Number.isFinite(lng)) {
        return { ok: true, point: { lat, lng }, label: shortLabel(hit.display_name ?? ""), approximate: attempt.approximate };
      }
    } catch {
      unavailable = true;
    }
  }
  return { ok: false, reason: unavailable ? "UNAVAILABLE" : "NOT_FOUND" };
}

/** Nome do lugar onde o aparelho está (consulta reversa). Falhou ou não achou: null (a busca segue sem o nome). */
export async function reverseGeocode(point: GeoPoint): Promise<string | null> {
  const url = `${GEOCODE_URL()}/reverse?${new URLSearchParams({ format: "jsonv2", lat: String(point.lat), lon: String(point.lng), zoom: "18" })}`;
  try {
    const { status, body } = await getJson(url, 8000, { headers: headers() });
    if (status !== 200) return null;
    const name = (body as NominatimHit | null)?.display_name;
    return name ? shortLabel(name) || null : null;
  } catch {
    return null;
  }
}

type OverpassElement = { type?: string; lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };
export type FoundPlace = { name: string; distanceKm: number };
export type NearbyResult = { ok: true; places: FoundPlace[] } | { ok: false; reason: "UNAVAILABLE" };

/**
 * Bairros com nome até `radiusKm` da loja: pontos marcados como bairro (place=suburb/neighbourhood/quarter) e limites
 * oficiais de bairro (admin_level=10). Distância do centro do bairro, em linha reta; nome repetido fica o mais perto.
 */
export async function findNearbyPlaces(origin: GeoPoint, radiusKm: number): Promise<NearbyResult> {
  const meters = Math.round(radiusKm * 1000);
  const around = `around:${meters},${origin.lat},${origin.lng}`;
  const query = `[out:json][timeout:20];(nwr(${around})[place~"^(suburb|neighbourhood|quarter)$"][name];relation(${around})[boundary=administrative][admin_level=10][name];);out center;`;
  const servers = OVERPASS_URLS();
  // cada servidor uma vez; com um servidor só, ele tem duas chances
  const attempts = servers.length > 1 ? servers : [servers[0], servers[0]];

  for (const [index, server] of attempts.entries()) {
    if (index > 0) await pause();
    try {
      const { status, body } = await getJson(`${server}?${new URLSearchParams({ data: query })}`, 25_000, { headers: headers(), maxBytes: 4 * 1024 * 1024 });
      if (isUnavailable(status)) continue; // servidor cheio: próximo
      const elements = (body as { elements?: OverpassElement[] } | null)?.elements;
      if (!Array.isArray(elements)) continue; // espelho com defeito responde 200 com página de erro: próximo
      return { ok: true, places: toPlaces(elements, origin, radiusKm) };
    } catch {
      // rede lenta ou servidor fora: próximo
    }
  }
  return { ok: false, reason: "UNAVAILABLE" };
}

function toPlaces(elements: OverpassElement[], origin: GeoPoint, radiusKm: number): FoundPlace[] {
  const nearest = new Map<string, FoundPlace>();
  for (const element of elements) {
    const name = element.tags?.name?.trim();
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    if (!name || lat === undefined || lng === undefined) continue;
    const km = Math.round(distanceKm(origin, { lat, lng }) * 10) / 10;
    if (km > radiusKm) continue;
    const key = zoneNameKey(name);
    const current = nearest.get(key);
    if (!current || km < current.distanceKm) nearest.set(key, { name, distanceKm: km });
  }
  return [...nearest.values()].sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name, "pt-BR"));
}
