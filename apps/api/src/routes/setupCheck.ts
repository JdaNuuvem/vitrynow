import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@meucardapio/db";
import { panelRoleSchema, type HiddenProductReason, type SetupCheckId } from "@meucardapio/shared-types";
import { dish3dEnabled } from "../lib/dish3dSwitch";
import { getEntitlements } from "../lib/subscription";

// ONB-AVISOS: "Por que não aparece?" — confere a configuração da loja e diz o que impede o cliente de ver ou pedir.
// Só leitura e só o estado: os textos (o que aconteceu, por que e como resolver) ficam em shared-types/setupChecks.
// Nada aqui bloqueia: é diagnóstico para avisar ANTES de virar erro na frente do cliente.
const HIDDEN_LIST_LIMIT = 100;

export type SetupIssue = { id: SetupCheckId; count: number };
export type HiddenProduct = { id: string; name: string; categoryName: string | null; reasons: HiddenProductReason[] };

export async function runSetupCheck(storeId: string, userId: string | null = null, now: Date = new Date()) {
  const [store, categories, products, requiredGroups, unlinkedGroups, ingredients, ingredientsNoCost, productsNoRecipe, account, zones, activeZones, tables, activeTables, deviceSeen, dish3dNoSize, domainsPending, cashTotal, cashOpen, printerRegistered] =
    await Promise.all([
      prisma.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { acceptingOrders: true, deliveryEnabled: true, pickupEnabled: true, tableEnabled: true, hideSoldOutProducts: true, deliveryOutsideMode: true, qrOrderingEnabled: true, printMode: true, prepMinutesDelivery: true, prepMinutesPickup: true, taxId: true, addressCep: true, pixKey: true },
      }),
      prisma.category.findMany({ where: { storeId }, select: { id: true, name: true } }),
      prisma.product.findMany({
        where: { storeId, sellAlone: true },
        select: { id: true, name: true, active: true, soldOut: true, soldOutUntil: true, categoryId: true },
      }),
      // escolha obrigatória ligada a produto: se nenhuma opção estiver ativa, o produto não pode ser pedido
      prisma.optionGroup.findMany({
        where: { storeId, minSelect: { gte: 1 }, products: { some: {} } },
        select: { options: { where: { active: true }, select: { id: true }, take: 1 }, products: { select: { productId: true } } },
      }),
      prisma.optionGroup.count({ where: { storeId, source: "MANUAL", products: { none: {} } } }),
      prisma.ingredient.count({ where: { storeId, active: true } }),
      prisma.ingredient.count({ where: { storeId, active: true, unitCostMillicents: 0 } }),
      prisma.product.count({ where: { storeId, active: true, sellAlone: true, recipeItems: { none: {} } } }),
      prisma.paymentAccount.findFirst({ where: { storeId, status: { not: "DISCONNECTED" } }, select: { status: true } }),
      prisma.deliveryZone.count({ where: { storeId } }),
      prisma.deliveryZone.count({ where: { storeId, active: true } }),
      prisma.table.count({ where: { storeId } }),
      prisma.table.count({ where: { storeId, active: true } }),
      prisma.deviceToken.findFirst({ where: { storeId, revokedAt: null, lastSeenAt: { not: null } }, select: { id: true } }),
      prisma.product.count({ where: { storeId, model3dUrl: { not: null }, model3dPublished: false, model3dWidthMm: null } }),
      prisma.storeDomain.count({ where: { storeId, status: "PENDING" } }),
      prisma.cashSession.count({ where: { storeId } }),
      prisma.cashSession.count({ where: { storeId, closedAt: null } }),
      prisma.deviceToken.findFirst({ where: { storeId, revokedAt: null }, select: { id: true } }),
    ]);
  const [entitlements, user, freeProducts, negativeStock, reelsReady] = await Promise.all([
    getEntitlements(storeId, now),
    userId ? prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true, role: true, twoFactorMethod: true } }) : null,
    // preço R$ 0 de propósito: produto com grupo de PREÇO-BASE (pizza P/M/G) tem o preço nas opções
    prisma.product.count({ where: { storeId, active: true, sellAlone: true, priceCents: 0, optionGroups: { none: { group: { priceMode: "BASE" } } } } }),
    prisma.ingredient.count({ where: { storeId, active: true, stockQty: { lt: 0 } } }),
    prisma.reel.count({ where: { storeId, status: "READY" } }),
  ]);

  const soldOutNow = (p: { soldOut: boolean; soldOutUntil: Date | null }) => p.soldOut && (!p.soldOutUntil || p.soldOutUntil > now);
  const blockedByOptions = new Set(requiredGroups.filter((g) => g.options.length === 0).flatMap((g) => g.products.map((link) => link.productId)));

  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const hidden: HiddenProduct[] = [];
  let visible = 0;
  let paused = 0;
  let soldOutHidden = 0;
  let unorderable = 0;
  const visibleByCategory = new Map<string, number>();
  for (const product of products) {
    const reasons: HiddenProductReason[] = [];
    if (!product.active) { reasons.push("PAUSED"); paused++; }
    if (product.active && store.hideSoldOutProducts && soldOutNow(product)) { reasons.push("SOLD_OUT_HIDDEN"); soldOutHidden++; }
    if (product.active && blockedByOptions.has(product.id)) { reasons.push("REQUIRED_OPTIONS_OFF"); unorderable++; }
    if (reasons.length > 0) {
      if (hidden.length < HIDDEN_LIST_LIMIT) hidden.push({ id: product.id, name: product.name, categoryName: product.categoryId ? (categoryName.get(product.categoryId) ?? null) : null, reasons });
      continue;
    }
    visible++;
    if (product.categoryId) visibleByCategory.set(product.categoryId, (visibleByCategory.get(product.categoryId) ?? 0) + 1);
  }
  const emptyCategories = categories.filter((c) => !visibleByCategory.has(c.id)).length;

  const issues: SetupIssue[] = [];
  const add = (id: SetupCheckId, when: boolean, count = 1) => { if (when) issues.push({ id, count }); };
  add("PLAN_READ_ONLY", entitlements.phase === "READ_ONLY");
  add("EMAIL_NOT_VERIFIED", Boolean(user && !user.emailVerifiedAt));
  // convite (opcional): só o dono, que é quem perde a loja se a senha vazar
  add("TWO_FACTOR_OFF", user?.role === panelRoleSchema.enum.OWNER && !user.twoFactorMethod);
  // assistente da 1a entrada: o essencial para vender (documento, endereço e como recebe o Pix). Só o dono consegue resolver.
  add("STORE_PROFILE_INCOMPLETE", user?.role === panelRoleSchema.enum.OWNER && !(store.taxId && store.addressCep && (store.pixKey || account?.status === "CONNECTED")));
  add("NOT_ACCEPTING_ORDERS", !store.acceptingOrders);
  // loja só de salão é válida: conta a Mesa ligada que tem ao menos uma mesa ativa para atender
  add("NO_ORDER_TYPE", !store.deliveryEnabled && !store.pickupEnabled && !(store.tableEnabled && activeTables > 0));
  add("NO_CATEGORY", categories.length === 0);
  add("NO_VISIBLE_PRODUCTS", categories.length > 0 && visible === 0);
  add("REQUIRED_GROUP_EMPTY", unorderable > 0, unorderable);
  add("PRODUCTS_PAUSED", paused > 0, paused);
  add("SOLD_OUT_HIDDEN", soldOutHidden > 0, soldOutHidden);
  add("EMPTY_CATEGORIES", visible > 0 && emptyCategories > 0, emptyCategories);
  add("OPTION_GROUP_UNLINKED", unlinkedGroups > 0, unlinkedGroups);
  // receita e custo só importam para quem usa o estoque (tem ingrediente cadastrado)
  add("PRODUCTS_WITHOUT_RECIPE", ingredients > 0 && productsNoRecipe > 0, productsNoRecipe);
  add("INGREDIENTS_WITHOUT_COST", ingredientsNoCost > 0, ingredientsNoCost);
  add("STOCK_NEGATIVE", negativeStock > 0, negativeStock);
  add("PRODUCTS_FREE", freeProducts > 0, freeProducts);
  add("REELS_READY_UNPUBLISHED", reelsReady > 0, reelsReady);
  add("PIX_NEEDS_RECONNECT", account?.status === "NEEDS_RECONNECT");
  add("PIX_NOT_CONNECTED", !account && !store.pixKey); // com a chave Pix da loja o cliente já vê o Pix (a equipe confirma)
  const refusesOutside = store.deliveryOutsideMode === "REFUSE";
  add("DELIVERY_ZONES_ALL_OFF", store.deliveryEnabled && zones > 0 && activeZones === 0 && refusesOutside);
  add("DELIVERY_ONLY_LISTED", store.deliveryEnabled && activeZones > 0 && refusesOutside, activeZones);
  add("QR_ORDERING_OFF", store.tableEnabled && tables > 0 && !store.qrOrderingEnabled);
  // D3: loja nova já nasce na fila. Sem impressora cadastrada a loja usa só a tela (não é defeito); o aviso é para a
  // impressora cadastrada que nunca conectou (mesma regra do alerta de fila parada em jobs/queueWatch.ts).
  add("PRINT_QUEUE_NO_PRINTER", store.printMode === "QUEUE" && Boolean(printerRegistered) && !deviceSeen);
  add("DISH3D_NO_SIZE", dish3dEnabled() && dish3dNoSize > 0, dish3dNoSize); // stand-by (DISH3D_ENABLED): não cobra medida de um recurso desligado
  add("DOMAIN_PENDING", domainsPending > 0, domainsPending);
  // só avisa do caixa a quem já usa o caixa (abriu ao menos uma vez)
  add("CASH_NOT_OPEN", cashTotal > 0 && cashOpen === 0);
  // agendado sai para a cozinha em (hora marcada − preparo): sem preparo, sai em cima da hora
  add("SCHEDULED_NO_PREP_TIME", entitlements.features.includes("scheduled_orders") && store.prepMinutesDelivery == null && store.prepMinutesPickup == null);

  return { issues, hiddenProducts: hidden, visibleProducts: visible };
}

const setupCheckRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/setup-check", { preHandler: app.requirePanelAuth }, async (request) => runSetupCheck(request.user.storeId, request.user.userId));
};

export default setupCheckRoutes;
