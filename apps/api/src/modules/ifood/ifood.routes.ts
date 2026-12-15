import { prisma } from "@meucardapio/db";
import type { FastifyPluginAsync } from "fastify";
import { ifoodActiveSchema as activeSchema, ifoodLinkSchema as linkSchema } from "@meucardapio/shared-types";
import { logAudit } from "../../lib/audit";
import { ifoodClient, IfoodHttpError } from "./ifood.client";
import { IFOOD_ORDER_LOST } from "./ifood.events";

// Vínculo da loja com o iFood (app CENTRALIZADO da Vitry). Passo a passo do dono:
// 1) no Portal do Parceiro do iFood, autoriza o app da Vitry; 2) aqui, informa o ID da loja no iFood (merchantId).
// Conferimos na API do iFood que o app tem acesso àquela loja antes de gravar.

const UNAVAILABLE = { error: "A integração com o iFood ainda não está disponível.", code: "IFOOD_UNAVAILABLE" } as const;

const ifoodRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/store/ifood", { preHandler: app.requirePanelAuth }, async (request) => {
    const { storeId } = request.user;
    const link = await prisma.ifoodMerchant.findUnique({ where: { storeId } });
    const failedActions = link ? await prisma.ifoodOutbox.count({ where: { storeId, status: "FAILED" } }) : 0;
    // A29: pedidos do iFood que NÃO entraram aqui (detalhes que nunca chegaram) nos últimos 7 dias. Conferir no Portal do Parceiro.
    const lostOrders = link ? await prisma.auditLog.count({ where: { storeId, action: IFOOD_ORDER_LOST, createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60_000) } } }) : 0;
    return {
      available: ifoodClient() !== null,
      link: link ? { merchantId: link.merchantId, name: link.name, active: link.active, lastPollAt: link.lastPollAt, lastError: link.lastError, linkedAt: link.createdAt } : null,
      failedActions,
      lostOrders,
    };
  });

  app.put("/api/store/ifood", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = linkSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Dados inválidos.", code: "VALIDATION_ERROR" });
    const client = ifoodClient();
    if (!client) return reply.code(503).send(UNAVAILABLE);
    const { merchantId } = parsed.data;
    const other = await prisma.ifoodMerchant.findUnique({ where: { merchantId }, select: { storeId: true } });
    if (other && other.storeId !== storeId) return reply.code(409).send({ error: "Esta loja do iFood já está ligada a outra loja da Vitry.", code: "IFOOD_MERCHANT_IN_USE" });
    let name: string | null = null;
    try {
      const merchant = (await client.merchants()).find((m) => m.id === merchantId);
      if (!merchant) return reply.code(409).send({ error: "O iFood ainda não liberou o acesso a esta loja. Autorize o app da Vitry no Portal do Parceiro e tente de novo em alguns minutos.", code: "IFOOD_MERCHANT_NOT_AUTHORIZED" });
      name = merchant.name;
    } catch (error) {
      request.log.error({ status: error instanceof IfoodHttpError ? error.status : undefined }, "ifood: falha ao listar lojas");
      return reply.code(502).send({ error: "Não foi possível falar com o iFood agora. Tente de novo em instantes.", code: "IFOOD_UPSTREAM_ERROR" });
    }
    const link = await prisma.ifoodMerchant.upsert({
      where: { storeId },
      create: { storeId, merchantId, name, active: true },
      update: { merchantId, name, active: true, lastError: null },
    });
    logAudit({ storeId, userId, action: "ifood.link", targetType: "IfoodMerchant", targetId: link.id, metadata: { merchantId } });
    return { link: { merchantId: link.merchantId, name: link.name, active: link.active, lastPollAt: link.lastPollAt, lastError: link.lastError, linkedAt: link.createdAt } };
  });

  // Pausar = parar o polling: a loja fica OFFLINE no iFood (não recebe pedidos de lá) sem perder o vínculo.
  app.patch("/api/store/ifood", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const parsed = activeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Dados inválidos.", code: "VALIDATION_ERROR" });
    const updated = await prisma.ifoodMerchant.updateMany({ where: { storeId }, data: { active: parsed.data.active } });
    if (updated.count === 0) return reply.code(404).send({ error: "A loja não está ligada ao iFood.", code: "IFOOD_NOT_LINKED" });
    logAudit({ storeId, userId, action: parsed.data.active ? "ifood.resume" : "ifood.pause", targetType: "Store", targetId: storeId, metadata: {} });
    return { active: parsed.data.active };
  });

  app.delete("/api/store/ifood", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const removed = await prisma.ifoodMerchant.deleteMany({ where: { storeId } });
    if (removed.count === 0) return reply.code(404).send({ error: "A loja não está ligada ao iFood.", code: "IFOOD_NOT_LINKED" });
    logAudit({ storeId, userId, action: "ifood.unlink", targetType: "Store", targetId: storeId, metadata: {} });
    return reply.code(204).send();
  });
};

export default ifoodRoutes;
