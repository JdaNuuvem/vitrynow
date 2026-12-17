import { panelRoleSchema } from "@meucardapio/shared-types";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { couponMinOrderMessage } from "@meucardapio/shared-types";
import { buildOrderLines } from "../lib/orderItems";
import { Prisma, prisma } from "@meucardapio/db";
import { createManualOrderSchema } from "@meucardapio/shared-types";
import { toOrderPaymentMethod } from "../lib/paymentMethod";
import { newOrderToken } from "../lib/orderToken";
import { orderService } from "../modules/orders/orders.module";
import { IDEMPOTENCY_KEY, orderBodyHash } from "../lib/orderIdempotency";
import { logAudit } from "../lib/audit";
import { publishToStore } from "../realtime/hub";
import { limited, tooMany } from "../lib/slidingLimit";
import { CodedError, useDomainErrors } from "../shared/errors";
import { assertOrderMoneyFits } from "../lib/orderItems";
import { quoteOrder } from "../lib/quoteOrder";
import { SERVICE_MODE_SELECT, serviceModeOf, serviceModeRefusal } from "../lib/serviceModes";
import { soldOutNow } from "../lib/stockOut";
import { sealOrderToken } from "../lib/orderLink";

// API-13 — pedido lançado no PAINEL (B2). O servidor decide TODO preço (RN-B2-01); o pedido nasce CONFIRMADO (o atendente já o aceitou), com tíquete na MESMA
// transação (nunca pedido sem job) e `source = PAINEL`. Ignora "loja fechada", horário e pedido mínimo: a loja decide (RN-B2-04).
// MODALIDADE desligada na loja (entrega, mesa, retirada por telefone/WhatsApp) é recusada; venda no balcão sempre passa (lib/serviceModes).
// Não cria cobrança no provedor: PIX aqui é "presencial", confirmado à mão (RN-B2-08).
// Cada pedido imprime um tíquete (papel físico): limite por USUÁRIO, não só por IP.
const MANUAL_ORDERS_PER_MINUTE = 60;
// Impressão digital do corpo e formato da chave: fonte única em lib/orderIdempotency (a vitrine usa o mesmo).
const bodyHash = (v: unknown) => orderBodyHash("manual-order-body-v1", v);

function replayOrConflict(reply: FastifyReply, existing: { id: string; code: string; manualBodyHash: string | null }, fingerprint: string) {
  if (existing.manualBodyHash === fingerprint) return reply.code(200).send({ orderId: existing.id, code: existing.code, replay: true });
  return reply.code(409).send({ error: "Este pedido já foi lançado.", code: "IDEMPOTENCY_KEY_REUSED", details: { orderId: existing.id, code: existing.code } });
}

const manualOrderRoutes: FastifyPluginAsync = async (app) => {
  useDomainErrors(app);

  app.post("/api/orders", { preHandler: app.requirePanelAuth }, async (request, reply) => {
    const { storeId, userId, role, staffFunction } = request.user;
    if (limited(`manual-order:${userId}`, MANUAL_ORDERS_PER_MINUTE)) return tooMany(reply);
    const parsed = createManualOrderSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Corpo inválido.", code: "VALIDATION_ERROR", fields: parsed.error.flatten().fieldErrors });
    const input = parsed.data;

    // RN-B2-10: cada abertura do formulário manda uma chave; duplo clique ou reenvio por rede lenta devolvem o MESMO pedido.
    // CONTRATO: a chave identifica a ABERTURA do formulário. Mesma chave + MESMO corpo = 200 replay (duplo clique); mesma chave + corpo DIFERENTE = 409
    // IDEMPOTENCY_KEY_REUSED com `details.orderId` (o atendente não pode achar que o pedido novo foi lançado quando a cozinha só recebeu o antigo).
    const fingerprint = bodyHash(input);
    const rawKey = request.headers["idempotency-key"];
    const manualKey = typeof rawKey === "string" ? rawKey : undefined;
    if (manualKey !== undefined && !IDEMPOTENCY_KEY.test(manualKey)) {
      return reply.code(400).send({ error: "Idempotency-Key inválida.", code: "IDEMPOTENCY_KEY_INVALID" });
    }
    if (manualKey) {
      const existing = await prisma.order.findUnique({ where: { storeId_manualKey: { storeId, manualKey } }, select: { id: true, code: true, manualBodyHash: true } });
      if (existing) return replayOrConflict(reply, existing, fingerprint);
    }

    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { id: true, deliveryFeeCents: true, manualDiscountStaffLimitPercent: true, ...SERVICE_MODE_SELECT } });
    const modeOff = serviceModeRefusal(store, serviceModeOf({ origin: "MANUAL", type: input.type, channel: input.channel }));
    if (modeOff) return reply.code(409).send(modeOff);

    if (input.type === "DELIVERY") {
      if (!input.address?.trim()) return reply.code(400).send({ error: "Informe o endereço de entrega.", code: "ADDRESS_REQUIRED" });
      if (!input.customerPhone) return reply.code(400).send({ error: "Informe um telefone para contato da entrega.", code: "PHONE_REQUIRED" });
    }
    // SALÃO 3D: pedido lançado NA MESA entra na conta dela (paga no fechamento da mesa, nunca aqui).
    if ((input.type === "MESA") !== !!input.tableId) {
      return reply.code(400).send({ error: "Pedido de mesa precisa da mesa (e só ele leva mesa).", code: "TABLE_REQUIRED" });
    }
    if (input.type === "MESA") {
      if (input.alreadyPaid || input.paymentMethod || input.changeForCents !== undefined) {
        return reply.code(400).send({ error: "O pedido da mesa é pago no fechamento da mesa.", code: "TABLE_PAYS_AT_CLOSE" });
      }
      const table = await prisma.table.findFirst({ where: { id: input.tableId, storeId, active: true }, select: { id: true } });
      if (!table) return reply.code(404).send({ error: "Mesa não encontrada.", code: "TABLE_NOT_FOUND" });
    }
    if (input.alreadyPaid && !input.paymentMethod) {
      return reply.code(400).send({ error: "Informe a forma de pagamento de um pedido já pago.", code: "PAYMENT_METHOD_REQUIRED" });
    }

    // RN-B2-06: desconto manual do STAFF até o limite da loja; acima disso só o OWNER.
    if (input.discount && role !== panelRoleSchema.enum.OWNER && input.discount.percent > store.manualDiscountStaffLimitPercent) {
      return reply.code(403).send({ error: "Desconto acima do seu limite. Peça ao dono.", code: "DISCOUNT_ABOVE_LIMIT", limitPercent: store.manualDiscountStaffLimitPercent });
    }
    if (input.forceCoupon && role !== panelRoleSchema.enum.OWNER) {
      return reply.code(403).send({ error: "Só o dono pode forçar um cupom esgotado.", code: "FORBIDDEN_ROLE" });
    }

    // Produtos SÓ desta loja (CA-B2-10); inativo não entra nem pelo painel (RN-B2-02).
    const products = await prisma.product.findMany({ where: { storeId, id: { in: input.items.map((i) => i.productId) } }, include: { additionals: true } });
    if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
      return reply.code(400).send({ error: "Um ou mais produtos não estão mais no cardápio. Atualize a página.", code: "PRODUCT_NOT_FOUND" });
    }
    const unavailable = products.filter((p) => !p.active);
    if (unavailable.length > 0) {
      return reply.code(400).send({
        error: `Item indisponível no momento: ${unavailable.map((p) => p.name).join(", ")}.`,
        code: "ITEM_UNAVAILABLE",
        details: { items: unavailable.map((p) => ({ id: p.id, name: p.name })) },
      });
    }
    // P12 (D4): produto esgotado (manual ou pelo estoque) só entra com a confirmação do funcionário; a tela mostra o aviso.
    const soldOut = await soldOutNow(prisma, storeId, products, new Date());
    if (soldOut.length > 0 && !input.confirmSoldOut) {
      return reply.code(409).send({
        error: `Esgotado: ${soldOut.map((p) => p.name).join(", ")}. Confira com a cozinha antes de lançar.`,
        code: "ITEM_SOLD_OUT",
        details: { items: soldOut.map((p) => ({ id: p.id, name: p.name })) },
      });
    }
    const built = await buildOrderLines(storeId, products, input.items);
    if (!built.ok) return reply.code(built.status).send(built.body);
    const itemsData = built.lines;
    const subtotalCents = itemsData.reduce((sum, i) => sum + i.lineTotalCents, 0);

    // Cupom: mesma validação do cardápio (validade, limite, mínimo); o OWNER pode forçar um cupom ESGOTADO (RN-B2-05), nunca um inativo ou vencido.
    let coupon = null;
    if (input.couponCode) {
      coupon = await prisma.coupon.findUnique({ where: { storeId_code: { storeId, code: input.couponCode.trim().toUpperCase() } } });
      if (!coupon || !coupon.active) return reply.code(400).send({ error: "Este cupom não existe ou não vale nesta loja.", code: "COUPON_INVALID" });
      if (coupon.expiresAt && coupon.expiresAt < new Date()) return reply.code(400).send({ error: "Este cupom expirou.", code: "COUPON_EXPIRED" });
      if (coupon.minOrderCents !== null && subtotalCents < coupon.minOrderCents) {
        return reply.code(400).send({ error: couponMinOrderMessage(coupon.minOrderCents), code: "COUPON_MIN_ORDER" });
      }
      const exhausted = coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses;
      if (exhausted && !(input.forceCoupon && role === panelRoleSchema.enum.OWNER)) return reply.code(400).send({ error: "Esse cupom acabou.", code: "COUPON_EXHAUSTED" });
    }
    // D5: cálculo único em lib/quoteOrder. Desconto manual em % sobre o que sobrou depois do cupom; o total de desconto nunca passa do subtotal (RN-B2-06).
    const { discountCents, deliveryFeeCents, totalCents } = quoteOrder({
      lineTotalsCents: itemsData.map((i) => i.lineTotalCents),
      coupon,
      manualDiscountPercent: input.discount?.percent,
      delivery: input.type === "DELIVERY" ? { baseFeeCents: store.deliveryFeeCents } : null,
      tipCents: input.tipCents,
    });
    const tipCents = input.tipCents ?? 0;
    assertOrderMoneyFits(totalCents);
    const zeroTotal = totalCents === 0;
    const paymentMethod = zeroTotal || input.type === "MESA" ? null : toOrderPaymentMethod(input.paymentMethod);
    if (!zeroTotal && input.changeForCents !== undefined) {
      if (paymentMethod !== "DINHEIRO") return reply.code(400).send({ error: "Troco só vale para pagamento em dinheiro.", code: "CHANGE_ONLY_CASH" });
      if (input.changeForCents < totalCents) return reply.code(400).send({ error: "O valor para troco precisa cobrir o total do pedido.", code: "CHANGE_TOO_LOW" });
    }
    const receivedNow = !!input.alreadyPaid && !zeroTotal;
    const accessToken = newOrderToken();

    let order;
    try {
      order = await orderService.create({
        origin: "MANUAL",
        storeId,
        items: itemsData,
        // RN-B2-07: dinheiro "já pago" só com caixa ABERTO. FOR SHARE: o fechamento (FOR UPDATE) espera este pedido terminar, e o dinheiro nunca cai num caixa já fechado.
        precondition: async (tx) => {
          if (receivedNow && paymentMethod === "DINHEIRO") {
            const open = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CashSession" WHERE "storeId" = ${storeId} AND "closedAt" IS NULL FOR SHARE`;
            if (open.length === 0) throw new CodedError(409, "CASH_REQUIRED", "Abra o caixa para registrar este pagamento em dinheiro.");
          }
        },
        coupon: coupon ? { id: coupon.id, ignoreLimit: !!input.forceCoupon && role === panelRoleSchema.enum.OWNER, exhaustedError: () => new CodedError(400, "COUPON_EXHAUSTED", "Esse cupom acabou.") } : null,
        release: true,
        fields: (code) => ({
          type: input.type,
          tableId: input.type === "MESA" ? input.tableId : null,
          status: "CONFIRMADO", // o atendente já aceitou ao lançar
          channel: input.channel ?? null,
          createdByUserId: userId,
          manualKey: manualKey ?? null,
          manualBodyHash: manualKey ? fingerprint : null,
          customerName: (input.customerName ?? (input.type === "BALCAO" ? `Balcão #${code}` : undefined))?.normalize("NFC"),
          customerPhone: input.customerPhone,
          address: input.address,
          notes: input.notes,
          subtotalCents,
          discountCents,
          deliveryFeeCents,
          tipCents,
          totalCents,
          paymentMethod,
          changeForCents: zeroTotal ? undefined : input.changeForCents,
          couponId: coupon?.id,
          manualDiscountPercent: input.discount?.percent,
          manualDiscountReason: input.discount?.reason,
          awaitingPayment: false,
          paidAt: receivedNow ? new Date() : null, // RN-CX-02(a): "já pago" = recebido agora
          publicTokenHash: accessToken.hash,
          publicTokenEnc: sealOrderToken(storeId, accessToken.token), // link do pedido no WhatsApp (lib/orderLink)
          statusHistory: { create: { status: "CONFIRMADO", userId, source: "PANEL", kind: "ADVANCE" } },
        }),
        afterCommit: (created) =>
          logAudit({
            storeId,
            userId,
            action: "order.manual_create",
            targetType: "Order",
            targetId: created.id,
            metadata: { channel: input.channel ?? null, type: input.type, totalCents, ...(input.discount ? { discountPercent: input.discount.percent, discountReason: input.discount.reason } : {}), ...(input.forceCoupon ? { couponForced: true } : {}), ...(soldOut.length ? { soldOutConfirmed: soldOut.map((p) => p.id) } : {}), role },
          }),
      });
    } catch (error) {
      // Duas aberturas com a MESMA chave que chegaram juntas: a unicidade do banco decide, o perdedor recebe o pedido do vencedor.
      if (manualKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await prisma.order.findUnique({ where: { storeId_manualKey: { storeId, manualKey } }, select: { id: true, code: true, manualBodyHash: true } });
        if (existing) return replayOrConflict(reply, existing, fingerprint);
      }
      throw error;
    }

    // 10% DO GARÇOM: quem lança o pedido numa mesa SEM garçom passa a atendê-la (só a função garçom; mesa com dono nunca muda aqui).
    if (input.type === "MESA" && input.tableId && staffFunction === "GARCOM") {
      const taken = await prisma.table.updateMany({ where: { id: input.tableId, storeId, waiterUserId: null }, data: { waiterUserId: userId } });
      if (taken.count > 0) {
        logAudit({ storeId, userId, action: "table.waiter", targetType: "Table", targetId: input.tableId, metadata: { waiterUserId: userId, previousWaiterUserId: null, byOrder: order.id } });
        publishToStore(storeId, { type: "table.updated", tableId: input.tableId });
      }
    }

    return reply.code(201).send({ orderId: order.id, code: order.code, token: accessToken.token });
  });
  // SEC-15 / RN-B2-06: o limite de desconto manual do STAFF (%) é do DONO: só o OWNER muda (0 = STAFF sem desconto), a faixa é 0..100 e a mudança fica na auditoria.
  // Limite atual (a tela mostra o valor em vigor; a equipe também lê, para saber até quanto pode dar sem pedir ao dono).
  app.get("/api/store/manual-discount-limit", { preHandler: app.requirePanelAuth }, async (request) => {
    const store = await prisma.store.findUniqueOrThrow({ where: { id: request.user.storeId }, select: { manualDiscountStaffLimitPercent: true } });
    return { limitPercent: store.manualDiscountStaffLimitPercent };
  });

  app.put("/api/store/manual-discount-limit", { preHandler: [app.requirePanelAuth, app.requireOwner] }, async (request, reply) => {
    const { storeId, userId } = request.user;
    const percent = (request.body as { limitPercent?: unknown } | null)?.limitPercent;
    if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 0 || percent > 100) {
      return reply.code(400).send({ error: "Informe o limite em % (inteiro de 0 a 100).", code: "VALIDATION_ERROR" });
    }
    const before = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { manualDiscountStaffLimitPercent: true } });
    await prisma.store.update({ where: { id: storeId }, data: { manualDiscountStaffLimitPercent: percent } });
    logAudit({ storeId, userId, action: "store.manual_discount_limit_change", targetType: "Store", targetId: storeId, metadata: { fromPercent: before.manualDiscountStaffLimitPercent, toPercent: percent } });
    return { limitPercent: percent };
  });
};

export default manualOrderRoutes;
