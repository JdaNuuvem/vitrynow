// BAIRROS AO REDOR: faixas de km + mapa aberto (OpenStreetMap). O mapa é trocado por respostas prontas (sem internet).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@meucardapio/db";
import { DEFAULT_NEARBY_BANDS, distanceKm, feeForDistance, nearbySearchSchema } from "@meucardapio/shared-types";
import { makeApp, registerStore, resetDb } from "./helpers";

const getJson = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/httpJson", () => ({ getJson }));

const json = (r: { body: string }) => JSON.parse(r.body);
// Loja no centro de Niterói; bairros a ~1 km, ~3 km, ~5 km e um fora do raio (~9 km)
const STORE = { lat: -22.8969, lng: -43.1236 };
const kmNorth = (km: number) => ({ lat: STORE.lat + km / 111.2, lon: STORE.lng });
const OVERPASS = {
  elements: [
    { type: "node", ...kmNorth(1), tags: { name: "Ingá", place: "suburb" } },
    { type: "relation", center: kmNorth(3), tags: { name: "Icaraí", boundary: "administrative" } },
    { type: "node", ...kmNorth(3.2), tags: { name: "icarai", place: "neighbourhood" } }, // repetido: fica o mais perto
    { type: "node", ...kmNorth(5), tags: { name: "Santa Rosa", place: "suburb" } },
    { type: "node", ...kmNorth(9), tags: { name: "Longe Demais", place: "suburb" } },
    { type: "node", ...kmNorth(2), tags: { place: "suburb" } }, // sem nome: fora
  ],
};
const NOMINATIM_HIT = [{ lat: String(STORE.lat), lon: String(STORE.lng), display_name: "100, Rua da Conceição, Centro, Niterói, Região Metropolitana do Rio de Janeiro, Rio de Janeiro, Brasil" }];

type Reply = { status: number; body: unknown };
function mapServer(opts: { geocode?: Reply[]; overpass?: Reply[] } = {}) {
  const geocode = [...(opts.geocode ?? [{ status: 200, body: NOMINATIM_HIT }])];
  const overpass = [...(opts.overpass ?? [{ status: 200, body: OVERPASS }])];
  getJson.mockImplementation(async (url: string) => {
    const queue = url.includes("/search?") ? geocode : overpass;
    return queue.length > 1 ? queue.shift()! : queue[0];
  });
}

describe("bairros ao redor: regras (shared-types)", () => {
  it("taxa pela primeira faixa que alcança a distância; fora de todas = não entrega", () => {
    expect(feeForDistance(DEFAULT_NEARBY_BANDS, 0.4)).toBe(500);
    expect(feeForDistance(DEFAULT_NEARBY_BANDS, 2)).toBe(500);
    expect(feeForDistance(DEFAULT_NEARBY_BANDS, 2.1)).toBe(800);
    expect(feeForDistance(DEFAULT_NEARBY_BANDS, 6)).toBe(1200);
    expect(feeForDistance(DEFAULT_NEARBY_BANDS, 6.1)).toBeNull();
  });
  it("distância em linha reta (haversine)", () => {
    expect(distanceKm(STORE, { lat: kmNorth(3).lat, lng: STORE.lng })).toBeCloseTo(3, 1);
  });
  it("faixas precisam ir crescendo e no máximo 15 km", () => {
    expect(nearbySearchSchema.safeParse({ bands: [{ upToKm: 4, feeCents: 500 }, { upToKm: 2, feeCents: 800 }] }).success).toBe(false);
    expect(nearbySearchSchema.safeParse({ bands: [{ upToKm: 16, feeCents: 500 }] }).success).toBe(false);
    expect(nearbySearchSchema.safeParse({ bands: [] }).success).toBe(false);
    expect(nearbySearchSchema.safeParse({ bands: DEFAULT_NEARBY_BANDS }).success).toBe(true);
  });
});

describe("bairros ao redor: rotas", () => {
  let app: ReturnType<typeof makeApp>;
  beforeAll(() => {
    process.env.GEO_PAUSE_MS = "0";
  });
  beforeEach(async () => {
    getJson.mockReset();
    app = makeApp();
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await resetDb();
  });
  afterAll(async () => {
    delete process.env.GEO_PAUSE_MS;
    await prisma.$disconnect();
  });

  const setup = async (address = true) => {
    const r = await registerStore(app, { pix: false });
    const storeId = json(r.response).store.id as string;
    if (address) {
      await prisma.store.update({
        where: { id: storeId },
        data: { addressCep: "24020005", addressStreet: "Rua da Conceição", addressNumber: "100", addressDistrict: "Centro", addressCity: "Niterói", addressState: "RJ" },
      });
    }
    return { cookie: r.cookie!, storeId };
  };
  const nearby = (cookie: string, bands: unknown = DEFAULT_NEARBY_BANDS) =>
    app.inject({ method: "POST", url: "/api/delivery-zones/nearby", headers: { cookie }, payload: { bands } });
  const bulk = (cookie: string, zones: unknown) => app.inject({ method: "POST", url: "/api/delivery-zones/bulk", headers: { cookie }, payload: { zones } });

  it("sem endereço da loja: pede o endereço antes (não consulta o mapa)", async () => {
    const { cookie } = await setup(false);
    const r = await nearby(cookie);
    expect(r.statusCode).toBe(409);
    expect(json(r).code).toBe("GEO_ADDRESS_MISSING");
    expect(getJson).not.toHaveBeenCalled();
  });

  it("acha a loja, lista os bairros até a última faixa com a taxa de cada um e guarda a localização", async () => {
    const { cookie, storeId } = await setup();
    await prisma.deliveryZone.create({ data: { storeId, name: "Santa Rosa", nameKey: "santa rosa", feeCents: 999 } });
    mapServer();
    const r = await nearby(cookie);
    expect(r.statusCode).toBe(200);
    const view = json(r);
    expect(view.radiusKm).toBe(6);
    expect(view.origin).toEqual({ label: "100, Rua da Conceição, Centro, Niterói, Rio de Janeiro", approximate: false, source: "STORE" });
    expect(view.places.map((p: { name: string; feeCents: number; exists: boolean }) => [p.name, p.feeCents, p.exists])).toEqual([
      ["Ingá", 500, false],
      ["Icaraí", 800, false],
      ["Santa Rosa", 1200, true],
    ]);
    // o app se identifica para o mapa (regra de uso do OpenStreetMap)
    expect(getJson.mock.calls[0][2].headers["user-agent"]).toMatch(/VitryNow/);
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(store.latitude).toBeCloseTo(STORE.lat, 4);
    expect(store.geoApproximate).toBe(false);

    // segunda busca (faixas novas): não localiza a loja de novo, só lista os bairros
    getJson.mockClear();
    const again = json(await nearby(cookie, [{ upToKm: 1.5, feeCents: 300 }]));
    expect(getJson).toHaveBeenCalledTimes(1);
    expect(again.places.map((p: { name: string }) => p.name)).toEqual(["Ingá"]);
  });

  it("número não achado no mapa: usa a rua e avisa que é aproximado", async () => {
    const { cookie } = await setup();
    mapServer({ geocode: [{ status: 200, body: [] }, { status: 200, body: NOMINATIM_HIT }] });
    const view = json(await nearby(cookie));
    expect(view.origin.approximate).toBe(true);
  });

  it("endereço que o mapa não conhece = 404; mapa fora do ar = 503 (tenta de novo antes)", async () => {
    const { cookie } = await setup();
    mapServer({ geocode: [{ status: 200, body: [] }] });
    const notFound = await nearby(cookie);
    expect(notFound.statusCode).toBe(404);
    expect(json(notFound).code).toBe("GEO_NOT_FOUND");

    mapServer({ overpass: [{ status: 504, body: null }] });
    getJson.mockClear();
    const down = await nearby(cookie);
    expect(down.statusCode).toBe(503);
    expect(json(down).code).toBe("GEO_UNAVAILABLE");
    expect(getJson.mock.calls.filter(([url]) => !String(url).includes("/search?"))).toHaveLength(2);
  });

  it("adiciona os bairros marcados de uma vez; repetidos ficam de fora; a etapa de bairros do assistente fica feita", async () => {
    const { cookie, storeId } = await setup();
    await prisma.deliveryZone.create({ data: { storeId, name: "Centro", nameKey: "centro", feeCents: 400 } });
    const r = await bulk(cookie, [{ name: "Ingá", feeCents: 500 }, { name: "inga", feeCents: 600 }, { name: "Centro", feeCents: 500 }, { name: "Icaraí", feeCents: 800 }]);
    expect(r.statusCode).toBe(201);
    expect(json(r)).toEqual({ created: 2, skipped: 2 });
    const names = (await prisma.deliveryZone.findMany({ where: { storeId }, orderBy: { name: "asc" } })).map((z) => z.name);
    expect(names).toEqual(["Centro", "Icaraí", "Ingá"]);
    const profile = json(await app.inject({ method: "GET", url: "/api/store/profile", headers: { cookie } }));
    expect(profile.wizard.steps.AREA).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { storeId, action: "delivery_zone.import" } });
    expect(audit?.metadata).toMatchObject({ imported: 2, source: "nearby" });
  });

  it("trocar o endereço apaga a localização guardada (a próxima busca localiza de novo)", async () => {
    const { cookie, storeId } = await setup();
    await prisma.store.update({ where: { id: storeId }, data: { latitude: 1, longitude: 2, geoLabel: "x", geoApproximate: true } });
    const address = { cep: "24020-005", street: "Rua Nova", number: "5", district: "Centro", city: "Niterói", state: "RJ" };
    const r = await app.inject({ method: "POST", url: "/api/store/profile", headers: { cookie }, payload: { address } });
    expect(r.statusCode).toBe(200);
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect([store.latitude, store.longitude, store.geoLabel, store.geoApproximate]).toEqual([null, null, null, false]);
  });
  it("Minha localização atual: parte do ponto do aparelho, mesmo sem endereço; nome pela consulta reversa; não muda o cadastro", async () => {
    const { cookie, storeId } = await setup(false);
    getJson.mockImplementation(async (url: string) =>
      url.includes("/reverse?") ? { status: 200, body: { display_name: "Rua da Conceição, Centro, Niterói, Rio de Janeiro, Brasil" } } : { status: 200, body: OVERPASS });
    const r = await app.inject({ method: "POST", url: "/api/delivery-zones/nearby", headers: { cookie }, payload: { bands: DEFAULT_NEARBY_BANDS, origin: { ...STORE, accuracyM: 400 } } });
    expect(r.statusCode).toBe(200);
    const view = json(r);
    expect(view.origin).toEqual({ label: "Rua da Conceição, Centro, Niterói, Rio de Janeiro", approximate: true, source: "DEVICE" });
    expect(view.places.map((p: { name: string; feeCents: number }) => [p.name, p.feeCents])).toEqual([["Ingá", 500], ["Icaraí", 800], ["Santa Rosa", 1200]]);
    expect(getJson.mock.calls.some(([url]) => String(url).includes("/search?"))).toBe(false); // endereço da loja não é consultado
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect([store.latitude, store.longitude]).toEqual([null, null]);
  });

  it("Minha localização atual: precisa boa = não aproximada; consulta reversa falhou = nome genérico; coordenada inválida = 400", async () => {
    const { cookie } = await setup(false);
    getJson.mockImplementation(async (url: string) => (url.includes("/reverse?") ? { status: 503, body: null } : { status: 200, body: OVERPASS }));
    const ok = await app.inject({ method: "POST", url: "/api/delivery-zones/nearby", headers: { cookie }, payload: { bands: DEFAULT_NEARBY_BANDS, origin: { ...STORE, accuracyM: 20 } } });
    expect(json(ok).origin).toEqual({ label: "sua localização atual", approximate: false, source: "DEVICE" });
    const bad = await app.inject({ method: "POST", url: "/api/delivery-zones/nearby", headers: { cookie }, payload: { bands: DEFAULT_NEARBY_BANDS, origin: { lat: 123, lng: 0 } } });
    expect(bad.statusCode).toBe(400);
  });
});
