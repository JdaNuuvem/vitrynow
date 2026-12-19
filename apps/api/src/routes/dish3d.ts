import multipart from "@fastify/multipart";
import type { FastifyPluginAsync } from "fastify";
import { creditPurchaseSchema, DISH3D_MAX_PHOTO_BYTES, DISH3D_MAX_PHOTOS, dish3dSizeSchema } from "@meucardapio/shared-types";
import { creditShop, getCreditPurchase, startCreditPurchase } from "../lib/creditPurchase";
import { getDish3d, listDish3d, removeDish3d, setDish3dPublished, setDish3dSize, startDish3d } from "../lib/dish3d";
import { requireDish3dEnabled } from "../lib/dish3dSwitch";
import { requireVerifiedEmail } from "../lib/emailVerification";
import { requireFeature } from "../lib/subscription";
import { CodedError, useDomainErrors } from "../shared/errors";

// PRATO 3D (painel). Só o DONO: gerar gasta créditos e publicar muda o cardápio. Recurso do plano: `dish_3d`.
const dish3dRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);
  await app.register(multipart, { limits: { fileSize: DISH3D_MAX_PHOTO_BYTES, files: DISH3D_MAX_PHOTOS, fields: 1, parts: DISH3D_MAX_PHOTOS + 1 } });
  // Stand-by (DISH3D_ENABLED): com a chave desligada TODAS as rotas daqui (inclusive a compra de créditos) respondem 503.
  const owner = { preHandler: [app.requirePanelAuth, app.requireOwner, requireDish3dEnabled, requireFeature("dish_3d")] };
  const actorOf = (user: { storeId: string; userId: string }) => ({ storeId: user.storeId, id: user.userId });

  // A lista leva junto o que a loja precisa para COMPRAR créditos: teto, quanto ainda cabe e os pacotes à venda (vazio = sem venda).
  app.get("/api/dish3d", owner, async (request) => {
    const [list, shop] = await Promise.all([listDish3d(request.user.storeId), creditShop(request.user.storeId)]);
    return { ...list, credits: { ...list.credits, ...shop } };
  });

  // COMPRA DE CRÉDITOS: o dono escolhe um pacote e recebe o Pix (conta da plataforma); o webhook confirma e lança os créditos.
  app.post(
    "/api/store/credits/purchase",
    { preHandler: [...owner.preHandler, requireVerifiedEmail], config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const parsed = creditPurchaseSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "Escolha um pacote de créditos.", code: "VALIDATION_ERROR" });
      const purchase = await startCreditPurchase(request.user, parsed.data.credits, (err) => app.log.error({ err }, "falha ao gerar o Pix da compra de créditos"));
      return reply.code(201).send({ purchase });
    },
  );

  // Consultado pela tela enquanto espera o Pix.
  app.get("/api/store/credits/purchases/:id", owner, async (request) => {
    const { id } = request.params as { id: string };
    return getCreditPurchase(request.user.storeId, id);
  });

  app.get("/api/products/:id/3d", owner, async (request) => {
    const { id } = request.params as { id: string };
    return getDish3d(request.user.storeId, id);
  });

  // multipart com 1 a DISH3D_MAX_PHOTOS (5) fotos (campo "photos") e a largura real do prato (campo "widthCm", em cm; o painel sempre manda).
  // 202: a geração continua em segundo plano e o modelo pronto já sai no tamanho real.
  app.post("/api/products/:id/3d", { ...owner, config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!request.isMultipart()) throw new CodedError(415, "UNSUPPORTED_TYPE", "Envie o arquivo pelo formulário de envio.");
    const files: Buffer[] = [];
    let widthMm: number | undefined;
    for await (const part of request.parts()) {
      if (part.type === "field") {
        const parsed = part.fieldname === "widthCm" ? dish3dSizeSchema.safeParse({ widthCm: Number(String(part.value).replace(",", ".")) }) : null;
        if (!parsed?.success) return reply.code(400).send({ error: parsed?.error.issues[0]?.message ?? "Informe a largura do prato em cm.", code: "VALIDATION_ERROR" });
        widthMm = Math.round(parsed.data.widthCm * 10);
        continue;
      }
      const body = await part.toBuffer();
      if (part.file.truncated) throw new CodedError(413, "FILE_TOO_LARGE", "O arquivo passa de 8 MB. Envie um arquivo menor.");
      files.push(body);
    }
    const result = await startDish3d(actorOf(request.user), id, files, widthMm);
    return reply.code(202).send(result);
  });

  app.post("/api/products/:id/3d/publish", owner, async (request) => {
    const { id } = request.params as { id: string };
    return setDish3dPublished(actorOf(request.user), id, true);
  });

  app.post("/api/products/:id/3d/unpublish", owner, async (request) => {
    const { id } = request.params as { id: string };
    return setDish3dPublished(actorOf(request.user), id, false);
  });

  // TAMANHO REAL: a largura do prato em cm; o modelo é reescrito nessa medida (o AR mostra o prato do tamanho de verdade)
  app.post("/api/products/:id/3d/size", owner, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = dish3dSizeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Informe a largura do prato em cm.", code: "VALIDATION_ERROR" });
    return setDish3dSize(actorOf(request.user), id, Math.round(parsed.data.widthCm * 10));
  });

  app.post("/api/products/:id/3d/remove", owner, async (request) => {
    const { id } = request.params as { id: string };
    return removeDish3d(actorOf(request.user), id);
  });
};

export default dish3dRoutes;
