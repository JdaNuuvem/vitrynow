import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import { isStoreTimezone, serviceModesOf, storeAvailabilitySchema, updateStoreSettingsSchema, type ServiceModeSwitches } from "@meucardapio/shared-types";
import { logAudit } from "../lib/audit";
import { storeHoursService } from "../modules/storeHours/storeHours.module";
import { parseStoredSchedule } from "../modules/storeHours/storeHours.domain";
import { bannerStateOf, getSubscriptionView } from "../lib/subscription";

// Conta/personalização da loja (nome, logo, cor, domínio) — autenticado pelo painel.
// Horário (SSOT D2): `Store.schedule` é a ÚNICA fonte; aqui o painel recebe os derivados e `openingHours` já como o texto gerado quando a loja tem grade.
// MODALIDADES: `serviceModes` é a lista pronta (o painel não recalcula a partir das chaves).
async function settingsView<T extends { openingHours: string | null } & ServiceModeSwitches>(storeId: string, store: T) {
  const derived = await storeHoursService.derivedFor(storeId);
  return { ...store, openingHours: derived.openNow !== null ? derived.hoursText : store.openingHours, ...derived, serviceModes: serviceModesOf(store) };
}

const storeRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/store/settings", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId } = request.user;
    const store = await prisma.store.findUnique({
      where: { id: storeId },
      select: {
        id: true,
        name: true,
        slug: true,
        code: true,
        logoUrl: true,
        coverImageUrl: true,
        primaryColor: true,
        customDomain: true,
        address: true,
        whatsapp: true,
        instagramUrl: true,
        facebookUrl: true,
        tiktokUrl: true,
        websiteUrl: true,
        openingHours: true,
        minOrderCents: true,
        deliveryEnabled: true,
        pickupEnabled: true,
        tableEnabled: true,
        acceptingOrders: true,
        hideSoldOutProducts: true,
        menuLayout: true,
        deliveryFeeCents: true,
        timezone: true,
      },
    });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    return { store: await settingsView(storeId, store) };
  });

  // Estado do período de teste/assinatura no formato do banner do painel; o detalhe completo
  // (plano, recursos, vencimento) fica em GET /api/store/subscription.
  app.get("/api/store/plan", { preHandler: app.requirePanelAuth }, async (request) => {
    const view = await getSubscriptionView(request.user.storeId);
    return { plan: { trialEndsAt: view.trialEndsAt, daysLeft: view.daysLeft, state: bannerStateOf(view) } };
  });

  // Interruptor "Disponível" do painel: com acceptingOrders=false o cardápio público recusa pedidos.
  app.post("/api/store/availability", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = storeAvailabilitySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const store = await prisma.store.update({
      where: { id: storeId },
      data: { acceptingOrders: parsed.data.acceptingOrders },
      select: { acceptingOrders: true },
    });
    logAudit({ storeId, userId, action: "store.availability", targetType: "Store", targetId: storeId, metadata: parsed.data });
    return { store };
  });

  app.post("/api/store/settings", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId } = request.user;
    // SSOT D1: fuso fora da lista fechada tem código próprio (o painel mostra a frase do catálogo de erros).
    const asked = (request.body as { timezone?: unknown } | null)?.timezone;
    if (asked !== undefined && !isStoreTimezone(asked)) return reply.code(400).send({ error: "Fuso horário inválido. Escolha um da lista.", code: "TIMEZONE_INVALID" });
    const parsed = updateStoreSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    // O fuso muda só o "dia" daqui para a frente (relatório, hoje, cupom, esgotado); pedidos gravados ficam em UTC. Auditoria guarda antes/depois.
    const timezoneBefore = parsed.data.timezone ? (await prisma.store.findUnique({ where: { id: storeId }, select: { timezone: true } }))?.timezone : undefined;

    const { logoUrl, coverImageUrl, primaryColor, customDomain, address, whatsapp, instagramUrl, facebookUrl, tiktokUrl, websiteUrl, openingHours: openingHoursInput, ...rest } = parsed.data;
    // `openingHours` (texto livre) só vale para loja SEM grade. Com grade ele é derivado: a escrita é IGNORADA (o painel atual segue salvando o resto sem erro) e a resposta avisa.
    const current = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { schedule: true, openingHours: true } });
    const hasGrid = parseStoredSchedule(current.schedule) !== null;
    const openingHours = hasGrid ? undefined : openingHoursInput;
    // Só avisa quando o texto recebido é DIFERENTE do que o painel mostrou (o texto GERADO da grade) e do legado: o formulário reenvia o que carregou (P2-1 do Deming).
    const generated = hasGrid ? (await storeHoursService.derivedFor(storeId)).hoursText : null;
    const received = openingHoursInput === "" ? null : openingHoursInput;
    const ignoredHours = hasGrid && openingHoursInput !== undefined && received !== generated && received !== current.openingHours;
    // SEC-14 (ST-18): o domínio é ÚNICO no banco; quem decide é o índice (sem "consultar e depois gravar"), então duas lojas simultâneas não passam as duas.
    const store = await prisma.store.update({
      where: { id: storeId },
      data: {
        ...rest,
        logoUrl: logoUrl === "" ? null : logoUrl,
        coverImageUrl: coverImageUrl === "" ? null : coverImageUrl,
        primaryColor: primaryColor === "" ? null : primaryColor,
        customDomain: customDomain === "" ? null : customDomain,
        address: address === "" ? null : address,
        whatsapp: whatsapp === "" ? null : whatsapp,
        instagramUrl: instagramUrl === "" ? null : instagramUrl,
        facebookUrl: facebookUrl === "" ? null : facebookUrl,
        tiktokUrl: tiktokUrl === "" ? null : tiktokUrl,
        websiteUrl: websiteUrl === "" ? null : websiteUrl,
        openingHours: openingHours === "" ? null : openingHours,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        code: true,
        logoUrl: true,
        coverImageUrl: true,
        primaryColor: true,
        customDomain: true,
        address: true,
        whatsapp: true,
        instagramUrl: true,
        facebookUrl: true,
        tiktokUrl: true,
        websiteUrl: true,
        openingHours: true,
        minOrderCents: true,
        deliveryEnabled: true,
        pickupEnabled: true,
        tableEnabled: true,
        acceptingOrders: true,
        hideSoldOutProducts: true,
        menuLayout: true,
        deliveryFeeCents: true,
        timezone: true,
      },
    }).catch((error: unknown) => {
      const known = error as { code?: string; meta?: { target?: string[] | string } };
      const target = Array.isArray(known.meta?.target) ? known.meta.target.join(",") : String(known.meta?.target ?? "");
      if (known.code === "P2002" && target.includes("customDomain")) return null;
      throw error;
    });
    if (!store) return reply.code(409).send({ error: "Este domínio já está ligado a outra loja.", code: "CUSTOM_DOMAIN_TAKEN" });
    logAudit({ storeId, userId: request.user.userId, action: "store.settings_update", targetType: "Store", targetId: storeId, metadata: { fields: Object.keys(parsed.data).filter((key) => !(hasGrid && key === "openingHours")), ...(parsed.data.timezone && timezoneBefore !== parsed.data.timezone ? { timezone: { from: timezoneBefore ?? null, to: parsed.data.timezone } } : {}) } }); // só QUAIS campos mudaram, nunca os valores (endereço, telefone, textos; ADR-0014 §3.4)
    return {
      store: await settingsView(storeId, store),
      ...(ignoredHours ? { warnings: [{ code: "OPENING_HOURS_DERIVED", message: "O horário vem da grade de funcionamento; o texto livre foi ignorado. Edite em Horário de funcionamento." }] } : {}),
    };
  });
};

export default storeRoutes;
