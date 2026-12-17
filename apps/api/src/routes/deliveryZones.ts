import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import {
  DELIVERY_ZONE_LIMIT,
  DEVICE_ACCURACY_APPROX_M,
  addNearbyZonesSchema,
  createDeliveryZoneSchema,
  deliveryZonesConfigSchema,
  errorMessages,
  feeForDistance,
  importDeliveryZonesSchema,
  nearbyRadiusKm,
  nearbySearchSchema,
  updateDeliveryZoneSchema,
  type AddNearbyZonesView,
  type GeoPoint,
  type NearbyZonesView,
} from "@meucardapio/shared-types";
import { logAudit } from "../lib/audit";
import { parseZonePaste, zoneNameKey } from "../lib/deliveryZones";
import { findNearbyPlaces, geocodeStore, reverseGeocode } from "../lib/geoMap";

// Público: o que o cliente vê (sem observação interna). Painel: tudo.
const publicZoneSelect = { id: true, name: true, city: true, state: true, feeCents: true, etaMinMinutes: true, etaMaxMinutes: true, freeFromCents: true, minOrderCents: true, active: true } as const;
const zoneSelect = { ...publicZoneSelect, region: true, notes: true, pausedUntil: true, updatedAt: true } as const;
/** Aberto para pedidos agora: ativo e sem pausa em curso. */
const openZoneWhere = (storeId: string) => ({ storeId, active: true, OR: [{ pausedUntil: null }, { pausedUntil: { lte: new Date() } }] });
/** Campos do formulário para o banco: cidade vira chave (bairro igual em outra cidade pode), pausa vira data. */
function zoneData<T extends { name?: string; city?: string | null; pausedUntil?: string | null }>(input: T) {
  const { pausedUntil, ...rest } = input;
  return {
    ...rest,
    ...(input.name !== undefined ? { nameKey: zoneNameKey(input.name) } : {}),
    ...(input.city !== undefined ? { city: input.city || null, cityKey: zoneNameKey(input.city ?? "") } : {}),
    ...(pausedUntil !== undefined ? { pausedUntil: pausedUntil ? new Date(pausedUntil) : null } : {}),
  };
}
const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
const DUPLICATE = { error: "Já existe um bairro com esse nome nesta cidade.", code: "ZONE_DUPLICATE" };
const LIMIT = { error: `Limite de ${DELIVERY_ZONE_LIMIT} bairros por loja.`, code: "ZONE_LIMIT" };
const geoError = (code: "GEO_ADDRESS_MISSING" | "GEO_NOT_FOUND" | "GEO_UNAVAILABLE") => ({ error: errorMessages[code].message, code });

// Taxa de entrega por bairro (B9). Leitura: painel (OWNER e STAFF). Escrita: só OWNER, sempre auditada (RN-B9-11).
const deliveryZoneRoutes: FastifyPluginAsync = async (app) => {
  const read = { preHandler: app.requirePanelAuth };
  const write = { preHandler: [app.requirePanelAuth, app.requireOwner] };

  app.get("/api/delivery-zones", read, async (request) => {
    const { storeId } = request.user;
    const [zones, store] = await Promise.all([
      prisma.deliveryZone.findMany({ where: { storeId }, orderBy: { name: "asc" }, select: zoneSelect }),
      prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { deliveryOutsideMode: true, freeShippingFromCents: true, deliveryFeeCents: true } }),
    ]);
    return { zones, config: { outsideMode: store.deliveryOutsideMode, freeShippingFromCents: store.freeShippingFromCents, defaultFeeCents: store.deliveryFeeCents } };
  });

  app.post("/api/delivery-zones", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = createDeliveryZoneSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if ((await prisma.deliveryZone.count({ where: { storeId } })) >= DELIVERY_ZONE_LIMIT) return reply.code(409).send(LIMIT);
    try {
      const zone = await prisma.deliveryZone.create({ data: { ...zoneData(parsed.data), name: parsed.data.name, nameKey: zoneNameKey(parsed.data.name), storeId }, select: zoneSelect });
      logAudit({ storeId, userId, action: "delivery_zone.create", targetType: "DeliveryZone", targetId: zone.id, metadata: parsed.data });
      return reply.code(201).send({ zone });
    } catch (error) {
      if (isUniqueViolation(error)) return reply.code(409).send(DUPLICATE);
      throw error;
    }
  });

  app.post("/api/delivery-zones/:id", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const parsed = updateDeliveryZoneSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const current = await prisma.deliveryZone.findFirst({ where: { id, storeId } });
    if (!current) return reply.code(404).send({ error: "Bairro não encontrado." });
    const min = parsed.data.etaMinMinutes === undefined ? current.etaMinMinutes : parsed.data.etaMinMinutes;
    const max = parsed.data.etaMaxMinutes === undefined ? current.etaMaxMinutes : parsed.data.etaMaxMinutes;
    if (min != null && max != null && min > max) return reply.code(400).send({ error: "o prazo mínimo não pode passar do máximo" });
    try {
      const zone = await prisma.deliveryZone.update({
        where: { id },
        data: zoneData(parsed.data),
        select: zoneSelect,
      });
      logAudit({ storeId, userId, action: "delivery_zone.update", targetType: "DeliveryZone", targetId: id, metadata: { before: { name: current.name, city: current.city, feeCents: current.feeCents, etaMinMinutes: current.etaMinMinutes, etaMaxMinutes: current.etaMaxMinutes, minOrderCents: current.minOrderCents, freeFromCents: current.freeFromCents, active: current.active, pausedUntil: current.pausedUntil }, after: parsed.data } });
      return { zone };
    } catch (error) {
      if (isUniqueViolation(error)) return reply.code(409).send(DUPLICATE);
      throw error;
    }
  });

  app.post("/api/delivery-zones/:id/delete", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const { id } = request.params as { id: string };
    const current = await prisma.deliveryZone.findFirst({ where: { id, storeId } });
    if (!current) return reply.code(404).send({ error: "Bairro não encontrado." });
    await prisma.deliveryZone.delete({ where: { id } });
    logAudit({ storeId, userId, action: "delivery_zone.delete", targetType: "DeliveryZone", targetId: id, metadata: { name: current.name, feeCents: current.feeCents } });
    return { ok: true };
  });

  // Colar "nome; taxa" (uma por linha). dryRun=true só mostra o que entraria e os erros por linha (CA-B9-08).
  app.post("/api/delivery-zones/import", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = importDeliveryZonesSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const existing = await prisma.deliveryZone.findMany({ where: { storeId, cityKey: "" }, select: { nameKey: true } });
    const { valid, errors } = parseZonePaste(parsed.data.text, new Set(existing.map((z) => z.nameKey)));
    const room = DELIVERY_ZONE_LIMIT - (await prisma.deliveryZone.count({ where: { storeId } }));
    const accepted = valid.slice(0, Math.max(room, 0));
    for (const over of valid.slice(accepted.length)) errors.push({ line: over.line, text: `${over.name}; ${over.feeCents}`, reason: `Limite de ${DELIVERY_ZONE_LIMIT} bairros por loja` });
    errors.sort((a, b) => a.line - b.line);
    if (!parsed.data.dryRun && accepted.length > 0) {
      await prisma.deliveryZone.createMany({ data: accepted.map((z) => ({ storeId, name: z.name, nameKey: zoneNameKey(z.name), feeCents: z.feeCents })), skipDuplicates: true });
      logAudit({ storeId, userId, action: "delivery_zone.import", targetType: "Store", targetId: storeId, metadata: { imported: accepted.length, rejected: errors.length } });
    }
    return { dryRun: parsed.data.dryRun === true, accepted: accepted.map(({ line, name, feeCents }) => ({ line, name, feeCents })), errors };
  });

  // "Outros bairros" (recusar | taxa padrão) e frete grátis geral.
  app.post("/api/delivery-zones/config", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = deliveryZonesConfigSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const store = await prisma.store.update({
      where: { id: storeId },
      data: { deliveryOutsideMode: parsed.data.outsideMode, freeShippingFromCents: parsed.data.freeShippingFromCents },
      select: { deliveryOutsideMode: true, freeShippingFromCents: true, deliveryFeeCents: true },
    });
    logAudit({ storeId, userId, action: "delivery_zone.config", targetType: "Store", targetId: storeId, metadata: parsed.data });
    return { config: { outsideMode: store.deliveryOutsideMode, freeShippingFromCents: store.freeShippingFromCents, defaultFeeCents: store.deliveryFeeCents } };
  });

  // BAIRROS AO REDOR: acha os bairros em volta da loja (mapa aberto) e diz a taxa de cada um pelas faixas de km do dono.
  // Não grava bairro nenhum (o dono confere a lista e escolhe); só guarda onde o mapa achou a loja, para a próxima busca.
  app.post("/api/delivery-zones/nearby", { ...write, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { storeId } = request.user;
    const parsed = nearbySearchSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { bands } = parsed.data;
    let origin: GeoPoint;
    let label: string;
    let approximate: boolean;
    let source: "STORE" | "DEVICE" = "STORE";
    if (parsed.data.origin) {
      // Localização do aparelho (o dono está na loja ou escolheu partir de onde está): vale só para esta busca, não muda o cadastro.
      const { lat, lng, accuracyM } = parsed.data.origin;
      origin = { lat, lng };
      label = (await reverseGeocode(origin)) ?? "sua localização atual";
      approximate = accuracyM !== undefined && accuracyM > DEVICE_ACCURACY_APPROX_M;
      source = "DEVICE";
    } else {
      const store = await prisma.store.findUniqueOrThrow({
        where: { id: storeId },
        select: {
          latitude: true, longitude: true, geoLabel: true, geoApproximate: true,
          addressStreet: true, addressNumber: true, addressDistrict: true, addressCity: true, addressState: true, addressCep: true,
        },
      });
      label = store.geoLabel ?? "";
      approximate = store.geoApproximate;
      if (store.latitude !== null && store.longitude !== null) {
        origin = { lat: store.latitude, lng: store.longitude };
      } else {
        if (!store.addressCity || !store.addressState) return reply.code(409).send(geoError("GEO_ADDRESS_MISSING"));
        const geo = await geocodeStore({
          street: store.addressStreet, number: store.addressNumber, district: store.addressDistrict,
          city: store.addressCity, state: store.addressState, cep: store.addressCep,
        });
        if (!geo.ok) return reply.code(geo.reason === "NOT_FOUND" ? 404 : 503).send(geoError(geo.reason === "NOT_FOUND" ? "GEO_NOT_FOUND" : "GEO_UNAVAILABLE"));
        origin = geo.point;
        label = geo.label;
        approximate = geo.approximate;
        await prisma.store.update({ where: { id: storeId }, data: { latitude: geo.point.lat, longitude: geo.point.lng, geoLabel: geo.label, geoApproximate: geo.approximate } });
      }
    }
    const radiusKm = nearbyRadiusKm(bands);
    const found = await findNearbyPlaces(origin, radiusKm);
    if (!found.ok) return reply.code(503).send(geoError("GEO_UNAVAILABLE"));
    const existing = new Set((await prisma.deliveryZone.findMany({ where: { storeId, cityKey: "" }, select: { nameKey: true } })).map((z) => z.nameKey));
    const view: NearbyZonesView = {
      origin: { label, approximate, source },
      radiusKm,
      places: found.places.map((place) => ({ ...place, feeCents: feeForDistance(bands, place.distanceKm) ?? 0, exists: existing.has(zoneNameKey(place.name)) })),
    };
    return view;
  });

  // Os bairros que o dono marcou na busca acima entram de uma vez (nome repetido fica de fora; respeita o limite).
  app.post("/api/delivery-zones/bulk", write, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = addNearbyZonesSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const existing = new Set((await prisma.deliveryZone.findMany({ where: { storeId, cityKey: "" }, select: { nameKey: true } })).map((z) => z.nameKey));
    const fresh = new Map<string, { name: string; feeCents: number }>();
    for (const zone of parsed.data.zones) {
      const key = zoneNameKey(zone.name);
      if (!existing.has(key) && !fresh.has(key)) fresh.set(key, zone);
    }
    const room = Math.max(DELIVERY_ZONE_LIMIT - (await prisma.deliveryZone.count({ where: { storeId } })), 0);
    if (fresh.size > 0 && room === 0) return reply.code(409).send(LIMIT);
    const accepted = [...fresh.entries()].slice(0, room);
    if (accepted.length > 0) {
      await prisma.deliveryZone.createMany({ data: accepted.map(([nameKey, zone]) => ({ storeId, name: zone.name, nameKey, feeCents: zone.feeCents })), skipDuplicates: true });
      logAudit({ storeId, userId, action: "delivery_zone.import", targetType: "Store", targetId: storeId, metadata: { imported: accepted.length, source: "nearby" } });
    }
    const view: AddNearbyZonesView = { created: accepted.length, skipped: parsed.data.zones.length - accepted.length };
    return reply.code(201).send(view);
  });

  // Público: bairros abertos agora (ativos e sem pausa) para o cliente escolher (só campos de exibição, só desta loja).
  app.get("/stores/:slug/delivery-zones", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const store = await prisma.store.findUnique({ where: { slug }, select: { id: true, deliveryOutsideMode: true, freeShippingFromCents: true, deliveryFeeCents: true } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    const zones = await prisma.deliveryZone.findMany({ where: openZoneWhere(store.id), orderBy: [{ name: "asc" }, { city: "asc" }], select: publicZoneSelect });
    return { zones, outsideMode: store.deliveryOutsideMode, freeShippingFromCents: store.freeShippingFromCents, defaultFeeCents: store.deliveryFeeCents };
  });
};

export default deliveryZoneRoutes;
