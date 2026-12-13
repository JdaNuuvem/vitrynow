import { randomUUID } from "node:crypto";
import multipart from "@fastify/multipart";
import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import { orderService } from "../modules/orders/orders.module";
import { getObjectStorage, paymentProofKey } from "../lib/objectStorage";
import { detectProofType, PAYMENT_PROOF_MAX_BYTES } from "../lib/paymentProof";
import { orderTokenMatches, ORDER_TOKEN_HEADER } from "../lib/orderToken";
import { useDomainErrors } from "../shared/errors";

// Comprovante do Pix pela chave fixa da loja (loja sem pagamento online).
// - Cliente: envia pelo link do pedido (token do pedido no cabeçalho, como no acompanhamento). O 1º envio libera o pedido para a loja.
// - Painel: vê o arquivo (a API serve; o arquivo é privado, fora da rota pública de mídia).
const paymentProofRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);
  await app.register(multipart, { limits: { fileSize: PAYMENT_PROOF_MAX_BYTES, files: 1, fields: 1, parts: 2 } });

  app.post("/stores/:slug/orders/:orderId/payment-proof", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { slug, orderId } = request.params as { slug: string; orderId: string };
    const store = await prisma.store.findUnique({ where: { slug }, select: { id: true } });
    const order = store ? await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { publicTokenHash: true, paymentProofRequired: true } }) : null;
    // NG-16: sem o token certo a resposta é igual à de pedido inexistente.
    if (!store || !order || !order.paymentProofRequired || !orderTokenMatches(request.headers[ORDER_TOKEN_HEADER], order.publicTokenHash)) {
      return reply.code(404).send({ error: "Pedido não encontrado.", code: "ORDER_NOT_FOUND" });
    }
    if (!request.isMultipart()) return reply.code(415).send({ error: "Envie o comprovante pelo botão de anexar.", code: "UNSUPPORTED_TYPE" });
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: "Escolha a foto ou o PDF do comprovante.", code: "FILE_REQUIRED" });
    const body = await file.toBuffer();
    if (file.file.truncated) return reply.code(413).send({ error: "O arquivo passa de 5 MB. Envie uma foto ou um PDF menor.", code: "FILE_TOO_LARGE" });
    const type = detectProofType(body);
    if (!type) return reply.code(400).send({ error: "Envie uma foto (JPG, PNG ou WEBP) ou um PDF do comprovante.", code: "PAYMENT_PROOF_INVALID_TYPE" });

    const storage = getObjectStorage();
    const key = paymentProofKey(store.id, randomUUID(), type.ext);
    await storage.put(key, body, { contentType: type.mime, cacheControl: "private, no-store" });
    try {
      const { released, previousKey } = await orderService.attachPaymentProof(store.id, orderId, { key, mime: type.mime });
      if (previousKey) void storage.delete(previousKey).catch(() => undefined);
      return reply.code(201).send({ ok: true, released });
    } catch (error) {
      void storage.delete(key).catch(() => undefined); // não grava arquivo órfão
      throw error;
    }
  });

  app.get("/api/orders/:id/payment-proof", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const order = await prisma.order.findFirst({ where: { id, storeId: request.user.storeId }, select: { paymentProofKey: true, paymentProofMime: true } });
    if (!order?.paymentProofKey || !order.paymentProofMime) return reply.code(404).send({ error: "Este pedido não tem comprovante.", code: "PAYMENT_PROOF_NOT_FOUND" });
    const body = await getObjectStorage().get(order.paymentProofKey);
    return reply
      .header("content-type", order.paymentProofMime)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .header("content-disposition", "inline")
      .send(body);
  });
};

export default paymentProofRoutes;
