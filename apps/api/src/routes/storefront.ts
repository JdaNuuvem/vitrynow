import { soldOutNow } from "../lib/stockOut";
import { minOrderMessage, couponMinOrderMessage, deliveryZoneStatus, zoneMinOrderMessage } from "@meucardapio/shared-types";
import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { Prisma, prisma } from "@meucardapio/db";
import { cardPaymentSchema, createOrderSchema, errorMessages, pixBrCode } from "@meucardapio/shared-types";
import { storePixState } from "../lib/storePix";
import { PIX_EXPIRATION_MINUTES, proofPixExpiresAt } from "../lib/mercadopago";
import { payOrderWithCard, storeCardState } from "../modules/payments/cardPayment";
import { quoteOrder } from "../lib/quoteOrder";
import { gatewayForStore } from "../modules/storePayments/gateway";
import { PixUnavailableError } from "../modules/storePayments/storePayments.service";
import { orderService } from "../modules/orders/orders.module";
import { customerMessageFor, customerReasonCode, messageActorFor, moneyLineFor } from "../lib/cancelMessages";
import { DomainError, useDomainErrors } from "../shared/errors";
import { toOrderPaymentMethod } from "../lib/paymentMethod";
import { buildMenuView } from "../lib/menuView";
import { serviceModeOf, serviceModeRefusal } from "../lib/serviceModes";
import { limited, tooMany } from "../lib/slidingLimit";
import { CAPTCHA_HEADER, captchaVerifier } from "../lib/captcha";
import { clientIpOf } from "../lib/clientIp";
import { clientKey } from "../lib/clientKey";
import { newOrderToken, orderTokenMatches, ORDER_TOKEN_HEADER } from "../lib/orderToken";
import { assertOrderMoneyFits, buildOrderLines } from "../lib/orderItems";
import { getEntitlements } from "../lib/subscription";
import { checkScheduledFor, prepMinutesFor, releaseAtFor } from "../lib/scheduling";
import { parseStoredSchedule } from "../modules/storeHours/storeHours.domain";
import { notifyOrderStatus } from "../modules/whatsapp/notifications";
import { sealOrderToken } from "../lib/orderLink";
import { idempotencyKeyOf, orderBodyHash, storefrontOrderToken } from "../lib/orderIdempotency";

const COUPON_EXHAUSTED_MESSAGE = "Esse cupom acabou.";
class CouponExhaustedError extends Error {}

// Rotas públicas do cardápio (sem autenticação) — equivalente ao /online/{slug} do original.
// NG-08: tetos do pedido público (por loja e por telefone); ver o comentário no uso.
export const PUBLIC_ORDERS_PER_STORE_PER_MINUTE = 60;
export const MAX_PENDING_PER_PHONE = 3;
export const CAPTCHA_AT_PENDING = 2; // com captcha ligado, a partir do 2º pedido pendente do telefone
const PENDING_WINDOW_MS = 30 * 60 * 1000;

type Replay = { status: number; body: Record<string, unknown> };

// S-05/C2: repetição do MESMO pedido (a resposta se perdeu na rede e o cliente reenviou com a mesma chave). Devolve o pedido já gravado, com o mesmo
// token e o mesmo PIX; nunca cria outro. `null` = a chave ainda não foi usada nesta loja (segue a criação normal).
async function replayStorefrontOrder(storeId: string, key: string, rawBody: unknown): Promise<Replay | null> {
  const existing = await prisma.order.findUnique({
    where: { storeId_manualKey: { storeId, manualKey: key } },
    select: {
      id: true, code: true, status: true, source: true, manualBodyHash: true, totalCents: true, discountCents: true, scheduledFor: true, paymentMethod: true, createdAt: true, paymentProofRequired: true,
      payment: { select: { kind: true, providerPaymentId: true, pixQrCode: true, pixQrCodeBase64: true, expiresAt: true, amountCents: true } },
    },
  });
  if (!existing) return null;
  const parsed = createOrderSchema.safeParse(rawBody);
  // Corpo diferente com a mesma chave: não devolve nada do pedido (rota pública), só avisa.
  if (existing.source !== "CLIENTE" || !parsed.success || existing.manualBodyHash !== orderBodyHash("storefront-order-body-v1", parsed.data)) {
    return { status: 409, body: { error: "Este pedido já foi enviado. Atualize a página para fazer um novo.", code: "IDEMPOTENCY_KEY_REUSED" } };
  }
  if (existing.status === "CANCELADO") return { status: 409, body: { error: "Este pedido foi cancelado. Faça o pedido de novo.", code: "ORDER_CANCELED" } };
  const base0 = {
    orderId: existing.id, code: existing.code, token: storefrontOrderToken(storeId, key).token, totalCents: existing.totalCents, discountCents: existing.discountCents,
    ...(existing.scheduledFor ? { scheduledFor: existing.scheduledFor } : {}), replay: true,
  };
  // Cartão online: o pedido já existe aguardando o cartão; devolve de novo o que a tela precisa para mostrar o formulário.
  if (existing.payment?.kind === "CARD") {
    const card = await storeCardState({ id: storeId });
    if (!card) return { status: 409, body: { error: errorMessages.CARD_UNAVAILABLE.message, code: "CARD_UNAVAILABLE" } };
    return { status: 200, body: { ...base0, payment: { kind: "CARD", publicKey: card.publicKey, amountCents: existing.payment.amountCents, expiresAt: existing.payment.expiresAt } } };
  }
  // PIX ainda sendo gerado pela primeira tentativa (as duas chegaram juntas): o cliente tenta de novo em instantes.
  if (existing.payment && !existing.payment.providerPaymentId) {
    return { status: 409, body: { error: "Seu pedido ainda está sendo registrado. Aguarde alguns segundos.", code: "ORDER_IN_PROGRESS" } };
  }
  const base = base0;
  if (existing.payment) {
    return { status: 200, body: { ...base, payment: { pixQrCode: existing.payment.pixQrCode, pixQrCodeBase64: existing.payment.pixQrCodeBase64, expiresAt: existing.payment.expiresAt } } };
  }
  if (existing.paymentMethod === "PIX") {
    const pixState = await storePixState({ id: storeId });
    const pixKey = pixState?.mode === "KEY" ? pixState.key : null;
    if (pixKey) {
      const pixQrCode = pixBrCode({ key: pixKey.key, receiverName: pixKey.receiverName, city: pixKey.city, amountCents: existing.totalCents, txid: existing.code });
      return { status: 200, body: { ...base, payment: { kind: "PIX_KEY", pixQrCode, pixQrCodeBase64: null, expiresAt: proofPixExpiresAt(existing.createdAt), receiverName: pixKey.receiverName, proofRequired: existing.paymentProofRequired } } };
    }
  }
  return { status: 200, body: base };
}

/** Etapas que VALEM para o cliente: o que a loja desfez sai, e etapa refeita aparece uma vez só, com o horário mais novo. */
export function visibleTimeline<T extends { status: string; kind: string }>(history: T[]): T[] {
  const steps: T[] = [];
  for (const entry of history) {
    if (entry.kind === "UNDO") {
      const back = steps.findIndex((s) => s.status === entry.status);
      steps.splice(back + 1); // volta para a etapa anterior (se ela não está na lista, era o pedido recém-chegado)
      continue;
    }
    const repeated = steps.findIndex((s) => s.status === entry.status);
    if (repeated >= 0) steps.splice(repeated);
    steps.push(entry);
  }
  return steps;
}

const storefrontRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);
  app.get("/stores/:slug/menu", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const store = await prisma.store.findUnique({ where: { slug } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });

    return buildMenuView(store);
  });

  app.post(
    "/stores/:slug/orders",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const store = await prisma.store.findUnique({ where: { slug } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    // S-05/C2: repetição do mesmo pedido ANTES dos tetos e do "loja fechada": reenviar depois de uma queda de rede não é um pedido novo.
    const idempotencyKey = idempotencyKeyOf(request.headers);
    if (idempotencyKey === null) return reply.code(400).send({ error: "Idempotency-Key inválida.", code: "IDEMPOTENCY_KEY_INVALID" });
    if (idempotencyKey) {
      const replayed = await replayStorefrontOrder(store.id, idempotencyKey, request.body);
      if (replayed) return reply.code(replayed.status).send(replayed.body);
    }
    if (store.platformSuspendedAt) {
      return reply.code(409).send({ error: "A loja não está aceitando pedidos no momento.", code: "STORE_SUSPENDED" });
    }
    if (!store.acceptingOrders) {
      return reply.code(409).send({ error: "A loja não está aceitando pedidos no momento.", code: "STORE_CLOSED" });
    }

    const parsed = createOrderSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten(), code: "VALIDATION_ERROR" }); // A28: código estável; o detalhe por campo segue em `error`
    const input = parsed.data;

    // NG-08 (B19): anti-abuso do pedido público. Cada pedido pode imprimir um tíquete (papel físico) assim que chega, então o limite por IP (acima) não basta:
    // quem troca de IP (rede móvel, VPN) inundaria a cozinha. Dois tetos a mais, ANTES de qualquer escrita: (1) por LOJA, somando todos os IPs; (2) por TELEFONE,
    // pedidos ainda PENDENTES (não aceitos) na última meia hora. Cliente real raramente tem 3 pedidos não aceitos de uma vez. Por loja: 429 padrão; por telefone: 429 PENDING_ORDERS_LIMIT (o cliente precisa saber que esperar 1 min não resolve).
    if (limited(`public-order-store:${store.id}`, PUBLIC_ORDERS_PER_STORE_PER_MINUTE)) return tooMany(reply);
    if (input.customerPhone) {
      const pendingOfPhone = await prisma.order.count({
        where: { storeId: store.id, customerPhone: input.customerPhone, status: "PENDENTE", source: "CLIENTE", createdAt: { gte: new Date(Date.now() - PENDING_WINDOW_MS) } },
      });
      // Mensagem própria: "aguarde um minuto" enganava (esperar não libera; só a loja aceitar). Não diz quantos pedidos há nem o teto.
      if (pendingOfPhone >= MAX_PENDING_PER_PHONE) {
        return reply.code(429).send({ error: "Este telefone já tem pedidos aguardando a confirmação da loja. Aguarde a loja aceitar antes de fazer outro pedido.", code: "PENDING_ORDERS_LIMIT" });
      }
      // Captcha SÓ com risco (NG-08): o 2º pedido pendente do mesmo telefone já pede a prova; cliente normal nunca vê. Provedor desligado (`off`) = nada muda.
      const captcha = captchaVerifier();
      if (captcha.mode !== "off" && pendingOfPhone >= CAPTCHA_AT_PENDING) {
        const header = request.headers[CAPTCHA_HEADER];
        const token = typeof header === "string" && header.length <= 2000 ? header : undefined;
        const ip = clientIpOf(request);
        const ok = await captcha.verify(token, clientKey(ip), ip).catch(() => false); // erro do provedor = recusa (fail-closed)
        if (!ok) return reply.code(403).send({ error: "Confirme que você não é um robô para continuar.", code: "CAPTCHA_REQUIRED" });
      }
    }

    // API-40 (PRO): pedido agendado. O portão (publicOrderGate) deixa passar loja fechada AGORA quando há horário; quem valida o horário é aqui.
    // Sem o recurso no plano: resposta neutra, sem citar plano (RN-A-02).
    let scheduledFor: Date | null = null;
    let held = false;
    if (input.scheduledFor) {
      if (input.type === "MESA") return reply.code(400).send({ error: "Pedido de mesa não pode ser agendado.", code: "SCHEDULE_NOT_ALLOWED" });
      const { features } = await getEntitlements(store.id);
      if (!features.includes("scheduled_orders")) return reply.code(409).send({ error: "Esta loja não aceita pedidos agendados.", code: "SCHEDULING_UNAVAILABLE" });
      scheduledFor = new Date(input.scheduledFor);
      const now = new Date();
      const problem = checkScheduledFor({ scheduledFor, now, schedule: parseStoredSchedule(store.schedule), timeZone: store.timezone, closedUntil: store.closedUntil });
      if (problem) return reply.code(400).send({ error: problem.message, code: problem.code });
      held = releaseAtFor(scheduledFor, prepMinutesFor(input.type, store)) > now;
    }

    // Mesa só entra por QR/comanda (API-22). Esta rota genérica não tem mesa: recusa até lá (API-60).
    // MESA não depende de pickupEnabled/deliveryEnabled (loja só de salão é válida).
    if (input.type === "MESA") {
      return reply.code(400).send({ error: "Pedido de mesa só é feito pelo QR da mesa.", code: "TABLE_REQUIRED" });
    }

    // Regras de modalidade no servidor (B09): a interface esconde, mas quem decide é a API.
    const modeOff = serviceModeRefusal(store, serviceModeOf({ origin: "STOREFRONT", type: input.type }));
    if (modeOff) return reply.code(409).send(modeOff);
    if (input.type === "DELIVERY") {
      if (!input.address?.trim()) {
        return reply.code(400).send({ error: "Informe o endereço de entrega.", code: "ADDRESS_REQUIRED" });
      }
      if (!input.customerPhone) {
        return reply.code(400).send({ error: "Informe um telefone para contato da entrega.", code: "PHONE_REQUIRED" });
      }
    }

    const products = await prisma.product.findMany({
      where: { storeId: store.id, id: { in: input.items.map((i) => i.productId) } },
      include: { additionals: true },
    });
    if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
      return reply.code(400).send({ error: "Um ou mais produtos não estão mais no cardápio. Atualize a página.", code: "PRODUCT_NOT_FOUND" });
    }
    // Produto pausado some do cardápio e não pode ser pedido por chamada direta (B08).
    // API-17: esgotado hoje também é recusado (RN-B11-04), mesmo se escondido ou enviado direto à API.
    const orderNow = new Date();
    // P12 (D4): esgotado pelo estoque recusa igual ao manual (lib/stockOut.ts).
    const soldOutIds = new Set((await soldOutNow(prisma, store.id, products, orderNow)).map((p) => p.id));
    const unavailable = products.filter((p) => !p.active || soldOutIds.has(p.id));
    if (unavailable.length > 0) {
      // Mesmo código/forma para B11, QR de mesa e pedido manual (contrato B3 §8, item 3).
      return reply.code(400).send({
        error: `Item indisponível no momento: ${unavailable.map((p) => p.name).join(", ")}.`,
        code: "ITEM_UNAVAILABLE",
        details: { items: unavailable.map((p) => ({ id: p.id, name: p.name })) },
      });
    }

    // API-15: UMA regra de preço/opções para vitrine, mesa e balcão (`lib/orderItems.ts`): preço só do servidor, cópia imutável, mesma resposta para opção alheia/inexistente.
    const built = await buildOrderLines(store.id, products, input.items);
    if (!built.ok) return reply.code(built.status).send(built.body);
    const itemsData = built.lines;

    const subtotalCents = itemsData.reduce((sum, item) => sum + item.lineTotalCents, 0);

    if (store.minOrderCents !== null && subtotalCents < store.minOrderCents) {
      return reply.code(400).send({ error: minOrderMessage(store.minOrderCents), code: "MIN_ORDER" });
    }

    let coupon = null;
    if (input.couponCode) {
      coupon = await prisma.coupon.findUnique({
        where: { storeId_code: { storeId: store.id, code: input.couponCode.trim().toUpperCase() } },
      });
      if (!coupon || !coupon.active) {
        return reply.code(400).send({ error: "Este cupom não existe ou não vale nesta loja.", code: "COUPON_INVALID" });
      }
      if (coupon.expiresAt && coupon.expiresAt < new Date()) {
        return reply.code(400).send({ error: "Este cupom expirou.", code: "COUPON_EXPIRED" });
      }
      if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
        return reply.code(400).send({ error: COUPON_EXHAUSTED_MESSAGE, code: "COUPON_EXHAUSTED" });
      }
      if (coupon.minOrderCents !== null && subtotalCents < coupon.minOrderCents) {
        return reply.code(400).send({ error: couponMinOrderMessage(coupon.minOrderCents), code: "COUPON_MIN_ORDER" });
      }
    }

    // API-16 (B9): taxa por bairro, recalculada AQUI (o cliente só informa o bairro e a taxa que viu). Retirada nunca tem taxa.
    let baseFee = 0;
    let zoneFreeFrom: number | null = null;
    let zoneSnapshot: { name: string; etaMin: number | null; etaMax: number | null } | null = null;
    if (input.type === "DELIVERY") {
      const zoneCount = await prisma.deliveryZone.count({ where: { storeId: store.id } });
      baseFee = store.deliveryFeeCents; // sem bairros cadastrados: taxa única, como sempre (CA-B9-09)
      if (zoneCount > 0) {
        const activeZones = () => prisma.deliveryZone.findMany({ where: { storeId: store.id, active: true, OR: [{ pausedUntil: null }, { pausedUntil: { lte: new Date() } }] }, orderBy: { name: "asc" }, select: { id: true, name: true, city: true, feeCents: true } });
        if (input.neighborhoodId) {
          const zone = await prisma.deliveryZone.findFirst({ where: { id: input.neighborhoodId, storeId: store.id } });
          if (!zone) return reply.code(400).send({ error: "Bairro não atendido por esta loja.", code: "NEIGHBORHOOD_NOT_FOUND" });
          if (deliveryZoneStatus(zone) !== "ATIVO") {
            // bairro desativado enquanto o cliente montava o pedido: recusa com a lista atual, carrinho mantido
            return reply.code(400).send({ error: "Este bairro não está mais disponível para entrega.", code: "NEIGHBORHOOD_UNAVAILABLE", details: { zones: await activeZones() } });
          }
          // Pedido mínimo do bairro (além do mínimo geral da loja, já conferido acima).
          if (zone.minOrderCents !== null && subtotalCents < zone.minOrderCents) {
            return reply.code(400).send({ error: zoneMinOrderMessage(zone.minOrderCents), code: "ZONE_MIN_ORDER", details: { minOrderCents: zone.minOrderCents } });
          }
          baseFee = zone.feeCents;
          zoneFreeFrom = zone.freeFromCents;
          zoneSnapshot = { name: zone.name, etaMin: zone.etaMinMinutes, etaMax: zone.etaMaxMinutes };
        } else if (store.deliveryOutsideMode !== "DEFAULT_FEE") {
          return reply.code(400).send({ error: "Escolha o bairro da entrega.", code: "NEIGHBORHOOD_REQUIRED", details: { zones: await activeZones() } });
        }
      }
    }
    // D5: cálculo único (subtotal, cupom, frete grátis sobre o subtotal LÍQUIDO RN-B9-05, gorjeta, total) em lib/quoteOrder.
    const { discountCents, deliveryFeeCents, totalCents } = quoteOrder({
      lineTotalsCents: itemsData.map((item) => item.lineTotalCents),
      coupon,
      delivery: input.type === "DELIVERY" ? { baseFeeCents: baseFee, zoneFreeFromCents: zoneFreeFrom, storeFreeFromCents: store.freeShippingFromCents } : null,
      tipCents: input.tipCents,
    });
    const tipCents = input.tipCents ?? 0;
    assertOrderMoneyFits(totalCents);
    // RN-B9-03: a taxa mudou desde que o cliente viu (ou é outra): 409 com o novo valor; a tela pede confirmação.
    if (input.expectedDeliveryFeeCents !== undefined && input.expectedDeliveryFeeCents !== deliveryFeeCents) {
      return reply.code(409).send({ error: "A taxa de entrega mudou. Confira o novo total.", code: "DELIVERY_FEE_CHANGED", details: { deliveryFeeCents, totalCents } });
    }

    // Total ZERO (cupom cobriu todos os itens e não há taxa nem gorjeta): pedido normal, SEM cobrança. A forma de pagamento
    // informada (inclusive PIX e "troco para") é IGNORADA, não existe PIX de R$ 0,00 e o provedor nunca é chamado (RN-CP-10/11).
    const zeroTotal = totalCents === 0;
    const paymentMethod = zeroTotal ? null : toOrderPaymentMethod(input.paymentMethod);
    if (!zeroTotal && input.changeForCents !== undefined) {
      if (paymentMethod !== "DINHEIRO") {
        return reply.code(400).send({ error: "Troco só vale para pagamento em dinheiro.", code: "CHANGE_ONLY_CASH" });
      }
      if (input.changeForCents < totalCents) {
        return reply.code(400).send({ error: "O valor para troco precisa cobrir o total do pedido.", code: "CHANGE_TOO_LOW" });
      }
    }
    // Pix pela CHAVE da loja (sem pagamento online): o cliente recebe o "copia e cola" com o valor e ENVIA O COMPROVANTE; só então o
    // pedido vai para a loja (routes/paymentProof). A equipe ainda confere o dinheiro ("Pix recebido"). Com Mercado Pago, cobrança automática abaixo.
    const pixState = paymentMethod === "PIX" ? await storePixState({ id: store.id }) : null;
    const pixKey = pixState?.mode === "KEY" ? pixState.key : null;
    const usePix = paymentMethod === "PIX" && !pixKey;
    const proofRequired = !!pixKey;
    // Cartão de crédito PAGO AGORA (Mercado Pago da loja): o pedido espera o pagamento como o Pix; sem o pedido de pagar online, crédito = na entrega.
    if (input.payOnline && !zeroTotal && paymentMethod !== "CREDITO") {
      return reply.code(400).send({ error: "O pagamento online é só para cartão de crédito.", code: "VALIDATION_ERROR" });
    }
    const useCard = !!input.payOnline && paymentMethod === "CREDITO";
    const cardState = useCard ? await storeCardState({ id: store.id }) : null;
    if (useCard && !cardState) {
      return reply.code(409).send({ error: errorMessages.CARD_UNAVAILABLE.message, code: "CARD_UNAVAILABLE" });
    }
    // NG-16: o cliente recebe este token UMA vez; só o hash vai ao banco. Com chave de idempotência, o token é derivado dela (a repetição devolve o mesmo).
    const accessToken = idempotencyKey ? storefrontOrderToken(store.id, idempotencyKey) : newOrderToken();

    let order;
    try {
      order = await orderService.create({
        origin: "STOREFRONT",
        storeId: store.id,
        items: itemsData,
        coupon: coupon ? { id: coupon.id, ignoreLimit: false, exhaustedError: () => new CouponExhaustedError() } : null,
        release: !usePix && !useCard && !proofRequired && !held, // PIX/cartão online: tíquete e eventos só depois do pagamento aprovado; agendado: só quando o job soltar
        fields: () => ({
          type: input.type,
          customerName: input.customerName?.normalize("NFC"), // NFC na gravação: nome vindo de Apple (NFD) é achado pela busca (QA-28 H3)
          customerPhone: input.customerPhone,
          address: input.address,
          notes: input.notes,
          subtotalCents,
          discountCents,
          deliveryFeeCents,
          deliveryZoneName: zoneSnapshot?.name,
          deliveryEtaMinMinutes: zoneSnapshot?.etaMin,
          deliveryEtaMaxMinutes: zoneSnapshot?.etaMax,
          tipCents,
          totalCents,
          paymentMethod,
          changeForCents: zeroTotal ? undefined : input.changeForCents,
          couponId: coupon?.id,
          awaitingPayment: usePix || useCard || proofRequired,
          paymentProofRequired: proofRequired,
          scheduledFor,
          held,
          publicTokenHash: accessToken.hash,
          publicTokenEnc: sealOrderToken(store.id, accessToken.token), // link do pedido no WhatsApp (lib/orderLink)
          ...(idempotencyKey ? { manualKey: idempotencyKey, manualBodyHash: orderBodyHash("storefront-order-body-v1", input) } : {}),
          // PIX: o registro do pagamento nasce na MESMA transação do pedido, com a chave de idempotência, ANTES de
          // falar com o provedor — se algo cair no meio, a cobrança é encontrada (e a conciliação resolve), nunca órfã.
          ...(usePix ? { payment: { create: { amountCents: totalCents, idempotencyKey: randomUUID() } } } : {}),
          // Cartão: o registro nasce aqui com o prazo do Pix; cada tentativa tem a própria chave de idempotência (modules/payments/cardPayment).
          ...(useCard ? { payment: { create: { kind: "CARD", amountCents: totalCents, expiresAt: new Date(Date.now() + PIX_EXPIRATION_MINUTES * 60_000) } } } : {}),
          statusHistory: { create: { status: "PENDENTE" } },
        }),
      });
    } catch (error) {
      if (error instanceof CouponExhaustedError) return reply.code(400).send({ error: COUPON_EXHAUSTED_MESSAGE, code: "COUPON_EXHAUSTED" });
      // Duas tentativas com a mesma chave ao mesmo tempo: a segunda perde no índice único e recebe o pedido da primeira.
      if (idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replayed = await replayStorefrontOrder(store.id, idempotencyKey, request.body);
        if (replayed) return reply.code(replayed.status).send(replayed.body);
      }
      throw error;
    }
    // API-41: "recebemos seu pedido" no WhatsApp. PIX do provedor espera a aprovação (payments.service avisa nessa hora).
    // A4: agendado retido só avisa quando o job schedule.release soltar (a loja ainda não viu o pedido).
    if (!usePix && !useCard && !proofRequired && !held) void notifyOrderStatus({ storeId: store.id, orderId: order.id, status: "PENDENTE" }).catch(() => {});
    if (pixKey) {
      const pixQrCode = pixBrCode({ key: pixKey.key, receiverName: pixKey.receiverName, city: pixKey.city, amountCents: totalCents, txid: order.code });
      return reply.code(201).send({
        orderId: order.id, code: order.code, token: accessToken.token, totalCents, discountCents, ...(scheduledFor ? { scheduledFor } : {}),
        payment: { kind: "PIX_KEY", pixQrCode, pixQrCodeBase64: null, expiresAt: proofPixExpiresAt(order.createdAt), receiverName: pixKey.receiverName, proofRequired: true },
      });
    }
    if (useCard && cardState) {
      const cardPayment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id }, select: { amountCents: true, expiresAt: true } });
      return reply.code(201).send({
        orderId: order.id, code: order.code, token: accessToken.token, totalCents, discountCents, ...(scheduledFor ? { scheduledFor } : {}),
        payment: { kind: "CARD", publicKey: cardState.publicKey, amountCents: cardPayment.amountCents, expiresAt: cardPayment.expiresAt },
      });
    }
    if (!usePix) {
      return reply.code(201).send({ orderId: order.id, code: order.code, token: accessToken.token, totalCents, discountCents, ...(scheduledFor ? { scheduledFor } : {}) });
    }

    const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } });
    try {
      // PIX POR LOJA (ADR-0001, API-07): a cobrança sai na conta do Mercado Pago DA LOJA, nunca na da plataforma. O cliente não vê "reconecte".
      const gateway = await gatewayForStore(store.id);
      const pix = await gateway.createPixPayment({
        orderId: order.id,
        amountCents: totalCents,
        description: `Pedido #${order.code} — ${store.name}`,
        payerEmail: `cliente-${order.id}@checkout.meucardapio.local`,
        idempotencyKey: payment.idempotencyKey ?? undefined,
      });
      await prisma.payment.update({
        where: { id: payment.id },
        data: {
          paymentAccountId: gateway.accountId,
          providerPaymentId: pix.providerPaymentId,
          pixQrCode: pix.pixQrCode,
          pixQrCodeBase64: pix.pixQrCodeBase64,
          expiresAt: pix.expiresAt,
        },
      });
      return reply.code(201).send({
        orderId: order.id,
        code: order.code,
        token: accessToken.token,
        totalCents,
        discountCents,
        payment: { pixQrCode: pix.pixQrCode, pixQrCodeBase64: pix.pixQrCodeBase64, expiresAt: pix.expiresAt },
      });
    } catch (error) {
      // Conta desconectada entre a conferência do portão e a cobrança: o PIX simplesmente não existe (409), sem pedido solto.
      const unavailable = error instanceof PixUnavailableError;
      app.log.error({ err: error }, "falha ao gerar o pagamento PIX do pedido");
      // O pedido NÃO é apagado (auditoria): vira CANCELADO com motivo e o cupom volta pelo fluxo de cancelamento.
      // Se o provedor chegou a criar a cobrança, o webhook/conciliação a encontra pela referência e estorna.
      await orderService.cancelBySystem(store.id, order.id, "PAGAMENTO_NAO_APROVADO", "SYSTEM").catch((cancelError) => app.log.error({ err: cancelError }, "falha ao cancelar o pedido após erro no PIX"));
      if (unavailable) return reply.code(409).send({ error: "O PIX não está disponível nesta loja no momento.", code: "PIX_UNAVAILABLE" });
      return reply.code(502).send({ error: "não foi possível gerar o pagamento PIX, tente novamente" });
    }
    },
  );

  // CARTÃO ONLINE: o cliente envia o token do formulário do Mercado Pago (Card Payment Brick). Só quem tem o token do pedido paga (igual ao status).
  // Recusa = 402 com a frase para o cliente; o pedido continua aguardando e aceita outra tentativa (modules/payments/cardPayment).
  app.post("/stores/:slug/orders/:orderId/card-payment", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { slug, orderId } = request.params as { slug: string; orderId: string };
    const parsed = cardPaymentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Dados do cartão incompletos.", code: "VALIDATION_ERROR" });
    const store = await prisma.store.findUnique({ where: { slug }, select: { id: true } });
    const order = store ? await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { publicTokenHash: true } }) : null;
    if (!store || !order || !orderTokenMatches(request.headers[ORDER_TOKEN_HEADER], order.publicTokenHash)) {
      return reply.code(404).send({ error: "Pedido não encontrado.", code: "ORDER_NOT_FOUND" });
    }
    const result = await payOrderWithCard({ storeId: store.id, orderId, card: parsed.data });
    return reply.code(result.status).send(result.body);
  });

  // Consultado pela tela de checkout enquanto aguarda a confirmação do PIX.
  app.get("/stores/:slug/orders/:orderId/payment-status", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { slug, orderId } = request.params as { slug: string; orderId: string };
    const store = await prisma.store.findUnique({ where: { slug } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });

    const order = await prisma.order.findFirst({
      where: { id: orderId, storeId: store.id },
      include: { payment: true },
    });
    // NG-16: sem o token certo a resposta é IGUAL à de pedido inexistente (não confirma que o pedido existe).
    if (!order || !orderTokenMatches(request.headers[ORDER_TOKEN_HEADER], order.publicTokenHash)) {
      return reply.code(404).send({ error: "Pedido não encontrado." });
    }

    // `terminal`: o polling do checkout para (pedido cancelado ou pagamento em estado final).
    const paymentStatus = order.payment?.status ?? null;
    const terminal =
      order.status === "CANCELADO" ||
      (paymentStatus !== null && ["APROVADO", "REJEITADO", "EXPIRADO", "CANCELADO", "REEMBOLSADO", "CONTESTADO"].includes(paymentStatus));
    const cancelRow =
      order.status === "CANCELADO"
        ? await prisma.orderStatusHistory.findFirst({ where: { orderId: order.id, kind: "CANCEL" }, orderBy: { seq: "desc" } })
        : null;
    return {
      awaitingPayment: order.awaitingPayment,
      // Pix pela chave fixa: o pedido só vai para a loja depois do comprovante (o cliente vê o pedido de envio até mandar).
      paymentProof: order.paymentProofRequired ? { sent: order.paymentProofAt !== null } : null,
      paymentStatus,
      paymentKind: order.payment?.kind ?? null, // "PIX" | "CARD": a tela de cartão usa o mesmo polling
      orderStatus: order.status,
      terminal,
      // Mesma fonte do painel: frase fixa por (motivo, ator) + linha de dinheiro calculada agora (sem prazo).
      cancelReason: cancelRow
        ? {
            customerMessage: customerMessageFor(customerReasonCode(cancelRow.reasonCode, order.payment), messageActorFor(cancelRow.source)),
            moneyLine: moneyLineFor(order.payment, customerReasonCode(cancelRow.reasonCode, order.payment)),
          }
        : null,
    };
  });

  // API-19 — link público de ACOMPANHAMENTO do pedido (B13a). Sem login: quem tem o token do pedido (cabeçalho `x-order-token`, nunca na URL)
  // vê onde o pedido está. Resposta SÓ com o que o cliente já sabe e precisa: código, tipo, etapa atual, horários das etapas, nome da loja e,
  // se cancelado, a frase fixa e a linha do dinheiro. NUNCA telefone, endereço, e-mail, observações, ids internos nem dado de pagamento do provedor.
  // Sem token certo: o MESMO 404 de pedido inexistente (não revela que o pedido existe). Não indexável, sem Referer, sem cache.
  app.get("/stores/:slug/orders/:orderId/tracking", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("X-Robots-Tag", "noindex, nofollow").header("Referrer-Policy", "no-referrer");
    const { slug, orderId } = request.params as { slug: string; orderId: string };
    const store = await prisma.store.findUnique({ where: { slug }, select: { id: true, name: true } });
    const order = store
      ? await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, include: { payment: { select: { status: true, amountCents: true, refundAbandonedAt: true } }, items: { where: { canceledAt: null }, orderBy: { id: "asc" }, select: { productName: true, quantity: true } } } })
      : null;
    if (!store || !order || !orderTokenMatches(request.headers[ORDER_TOKEN_HEADER], order.publicTokenHash)) {
      return reply.code(404).send({ error: "Pedido não encontrado." });
    }
    const history = await prisma.orderStatusHistory.findMany({
      where: { orderId: order.id, kind: { in: ["ADVANCE", "UNDO", "CANCEL"] } },
      orderBy: { seq: "asc" },
      select: { status: true, createdAt: true, kind: true, reasonCode: true, source: true },
    });
    const cancelRow = order.status === "CANCELADO" ? [...history].reverse().find((h) => h.kind === "CANCEL") : undefined;
    return {
      store: { name: store.name },
      order: { code: order.code, type: order.type, status: order.status, createdAt: order.createdAt.toISOString(), awaitingPayment: order.awaitingPayment, totalCents: order.totalCents, items: order.items.map((i) => ({ name: i.productName, quantity: i.quantity })) },
      timeline: visibleTimeline(history).map((h) => ({ status: h.status, at: h.createdAt.toISOString() })),
      cancelReason: cancelRow
        ? { customerMessage: customerMessageFor(customerReasonCode(cancelRow.reasonCode, order.payment), messageActorFor(cancelRow.source)), moneyLine: moneyLineFor(order.payment, customerReasonCode(cancelRow.reasonCode, order.payment)) }
        : null,
    };
  });

  // Cliente só cancela enquanto a loja não aceitou (PENDENTE); vence quem chegar primeiro.
  // Com PIX já aprovado, o estorno roda automaticamente (ADR-0007 §5.3).
  app.post("/stores/:slug/orders/:orderId/cancel", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { slug, orderId } = request.params as { slug: string; orderId: string };
    const store = await prisma.store.findUnique({ where: { slug } });
    if (!store) return reply.code(404).send({ error: "Loja não encontrada." });
    // NG-16: o cliente só cancela o PRÓPRIO pedido (token do pedido); falha ⇒ mesmo 404 de pedido inexistente.
    const owned = await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { publicTokenHash: true } });
    if (!owned || !orderTokenMatches(request.headers[ORDER_TOKEN_HEADER], owned.publicTokenHash)) {
      return reply.code(404).send({ error: "Pedido não encontrado." });
    }
    try {
      return await orderService.cancelByCustomer(store.id, orderId);
    } catch (error) {
      if (error instanceof DomainError) {
        return reply.code(error.statusCode).send({ error: error.message, ...(error.code ? { code: error.code } : {}), ...error.extra });
      }
      throw error;
    }
  });
};

export default storefrontRoutes;
