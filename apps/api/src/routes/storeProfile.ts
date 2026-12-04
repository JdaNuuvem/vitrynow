import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import {
  BR_STATES, PIX_KEY_TYPES, STORE_SETUP_ESSENTIAL, cepSchema, formatStoreAddress, updateStoreProfileSchema,
  type PixKeyType, type StoreAddress, type StoreProfileView, type StoreSetupStep,
} from "@meucardapio/shared-types";
import { logAudit } from "../lib/audit";
import { lookupCep } from "../lib/cepLookup";
import { parseStoredSchedule } from "../modules/storeHours/storeHours.domain";

// PERFIL DA LOJA e assistente da primeira entrada: documento (CPF/CNPJ), endereço com CEP e a chave PIX de recebimento.
// Só o DONO vê e altera (documento e chave são dados dele). Nome, WhatsApp, aparência, horário e entrega continuam nas
// rotas de sempre (/api/store/settings e /api/store/hours); aqui só o que não existia.

const SELECT = {
  taxId: true, addressCep: true, addressStreet: true, addressNumber: true, addressComplement: true, addressDistrict: true, addressCity: true, addressState: true,
  pixKeyType: true, pixKey: true, pixReceiverName: true, pixCity: true, setupWizardSeenAt: true,
  logoUrl: true, coverImageUrl: true, primaryColor: true, schedule: true, openingHours: true, deliveryEnabled: true,
} as const;

const isState = (v: string | null): v is StoreAddress["state"] => v !== null && (BR_STATES as readonly string[]).includes(v);
const isPixType = (v: string | null): v is PixKeyType => v !== null && (PIX_KEY_TYPES as readonly string[]).includes(v);

export async function storeProfileView(storeId: string): Promise<StoreProfileView> {
  const [store, account, zoneCount] = await Promise.all([
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: SELECT }),
    prisma.paymentAccount.findFirst({ where: { storeId, status: "CONNECTED" }, select: { id: true } }),
    prisma.deliveryZone.count({ where: { storeId } }),
  ]);
  const address: StoreAddress | null =
    store.addressCep && store.addressStreet && store.addressNumber && store.addressDistrict && store.addressCity && isState(store.addressState)
      ? { cep: store.addressCep, street: store.addressStreet, number: store.addressNumber, ...(store.addressComplement ? { complement: store.addressComplement } : {}), district: store.addressDistrict, city: store.addressCity, state: store.addressState }
      : null;
  const pix = store.pixKey && isPixType(store.pixKeyType) && store.pixReceiverName && store.pixCity
    ? { type: store.pixKeyType, key: store.pixKey, receiverName: store.pixReceiverName, city: store.pixCity }
    : null;
  const steps: Record<StoreSetupStep, boolean> = {
    STORE: store.taxId !== null,
    ADDRESS: address !== null,
    AREA: !store.deliveryEnabled || zoneCount > 0, // sem entrega não há bairro a cadastrar
    PAYMENT: pix !== null || account !== null,
    APPEARANCE: Boolean(store.logoUrl || store.coverImageUrl || store.primaryColor),
    HOURS: Boolean(parseStoredSchedule(store.schedule) || store.openingHours?.trim()),
  };
  return {
    profile: { taxId: store.taxId, address, pix, mercadoPagoConnected: account !== null },
    wizard: { seenAt: store.setupWizardSeenAt?.toISOString() ?? null, steps, essentialsDone: STORE_SETUP_ESSENTIAL.every((s) => steps[s]) },
  };
}

const storeProfileRoutes: FastifyPluginAsync = async (app) => {
  const ownerOnly = { preHandler: [app.requirePanelAuth, app.requireOwner] };

  app.get("/api/store/profile", ownerOnly, async (request) => storeProfileView(request.user.storeId));

  app.post("/api/store/profile", ownerOnly, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = updateStoreProfileSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const { taxId, address, pix } = parsed.data;
    await prisma.store.update({
      where: { id: storeId },
      data: {
        ...(taxId !== undefined ? { taxId } : {}),
        ...(address
          ? {
              addressCep: address.cep, addressStreet: address.street, addressNumber: address.number, addressComplement: address.complement || null,
              addressDistrict: address.district, addressCity: address.city, addressState: address.state,
              address: formatStoreAddress(address), // o texto que o cardápio e o recibo já mostram
              // endereço novo = a loja pode estar em outro ponto do mapa: a próxima busca de bairros localiza de novo
              latitude: null, longitude: null, geoLabel: null, geoApproximate: false,
            }
          : {}),
        ...(pix === null ? { pixKeyType: null, pixKey: null, pixReceiverName: null, pixCity: null } : {}),
        ...(pix ? { pixKeyType: pix.type, pixKey: pix.key, pixReceiverName: pix.receiverName, pixCity: pix.city } : {}),
      },
    });
    // só QUAIS partes mudaram, nunca os valores (documento, endereço e chave são dados pessoais; ADR-0014 §3.4)
    logAudit({ storeId, userId, action: "store.profile_update", targetType: "Store", targetId: storeId, metadata: { fields: Object.keys(parsed.data), ...(pix ? { pixKeyType: pix.type } : {}) } });
    return storeProfileView(storeId);
  });

  // O dono passou pelo assistente (terminou ou deixou para depois): ele não abre mais sozinho; o lembrete segue no topo.
  app.post("/api/store/profile/wizard-seen", ownerOnly, async (request) => {
    const { storeId } = request.user;
    await prisma.store.updateMany({ where: { id: storeId, setupWizardSeenAt: null }, data: { setupWizardSeenAt: new Date() } });
    return storeProfileView(storeId);
  });

  app.get("/api/cep/:cep", { preHandler: app.requirePanelAuth, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = cepSchema.safeParse((request.params as { cep?: string }).cep ?? "");
    if (!parsed.success) return reply.code(400).send({ error: "O CEP tem 8 números.", code: "CEP_INVALID" });
    const result = await lookupCep(parsed.data);
    if (result.ok) return { address: result.address };
    if (result.reason === "NOT_FOUND") return reply.code(404).send({ error: "Não achamos esse CEP. Confira os números ou preencha o endereço à mão.", code: "CEP_NOT_FOUND" });
    return reply.code(503).send({ error: "A busca de CEP não respondeu agora. Preencha o endereço à mão.", code: "CEP_UNAVAILABLE" });
  });
};

export default storeProfileRoutes;
