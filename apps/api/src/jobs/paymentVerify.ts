import { errorTag } from "./errorTag";
import { utc } from "../lib/sqlTime";
import { prismaAuditLogger } from "../shared/audit";
import { gatewayOfPayment } from "../modules/storePayments/gateway";
import { paymentService } from "../modules/payments/payments.module";
import { abacatePayConfigured } from "../lib/abacatePay";
import { claimWithLock } from "./lock";
import { JOB_LOCK_KEYS } from "./lockKeys";
import type { Job, JobContext } from "./types";

// S-01/S-02/S-03 — o PIX não pode depender SÓ do aviso (webhook) do Mercado Pago. Este job confere ativamente, por LEITURA no provedor, três situações:
//  A) pagamento já gravado como final, mas o pedido não acompanhou (a transação do pedido caiu depois de gravar o pagamento) ⇒ reaplica os efeitos;
//  B) PIX de pedido ainda aguardando pagamento ⇒ pergunta o status ao provedor (o aviso pode não ter chegado: URL não configurada, rede, queda);
//  C) pedido já CANCELADO com cobrança ainda aberta (o cancelamento no provedor falhou) ⇒ confere: se foi pago vira estorno; se segue aberta, cancela de novo.
// Tudo passa pelo MESMO caminho do webhook (`handleNotification` / `resumeOrderEffects`): transições condicionais, efeitos uma vez só.
export const VERIFY_GRACE_MS = 60_000; // folga: o webhook e a própria transação ainda podem estar chegando
export const VERIFY_EVERY_MS = 2 * 60_000; // a mesma cobrança é consultada no máximo a cada 2 min
export const VERIFY_WINDOW_HOURS = 24; // pedidos aguardando pagamento e efeitos presos: até 24 h
export const CANCEL_RETRY_WINDOW_HOURS = 72; // cobrança aberta de pedido cancelado: confere por até 3 dias (depois o próprio PIX já venceu)

type Row = { id: string; storeId: string; providerPaymentId: string | null };
type Phase = "effects" | "pending" | "cancel_failed";

export const paymentVerifyJob: Job = {
  name: "payment.verify",
  everyMs: 60_000,
  lockKey: JOB_LOCK_KEYS["payment.verify"],
  limit: 30,
  async runOnce(ctx) {
    let processed = 0;
    for (const phase of ["effects", "pending", "cancel_failed"] as const) processed += await runPhase(ctx, phase);
    processed += await verifyPlatformCharges(ctx);
    return { processed };
  },
  async lagMs({ now, db }) {
    // Atraso = PIX aguardando pagamento sem conferência há mais tempo (o que o aviso deveria ter resolvido).
    const rows = await db.$queryRaw<{ oldest: Date | null }[]>`
      SELECT min(COALESCE(p."lastCheckedAt", p."createdAt")) AS oldest FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
       WHERE p."status" IN ('PENDENTE', 'EM_ANALISE') AND p."providerPaymentId" IS NOT NULL AND o."awaitingPayment" = true AND o."status" <> 'CANCELADO'
         AND p."createdAt" >= ${utc(new Date(now.getTime() - VERIFY_WINDOW_HOURS * 3_600_000))}`;
    const oldest = rows[0]?.oldest;
    return oldest ? Math.max(0, now.getTime() - oldest.getTime() - VERIFY_EVERY_MS) : null;
  },
};

async function runPhase({ now, db, limit, log }: JobContext, phase: Phase): Promise<number> {
  const graceAt = utc(new Date(now.getTime() - VERIFY_GRACE_MS));
  const checkedBefore = utc(new Date(now.getTime() - VERIFY_EVERY_MS));
  const windowStart = utc(new Date(now.getTime() - VERIFY_WINDOW_HOURS * 3_600_000));
  const cancelWindowStart = utc(new Date(now.getTime() - CANCEL_RETRY_WINDOW_HOURS * 3_600_000));
  const claimed = await claimWithLock(db, JOB_LOCK_KEYS["payment.verify"], (tx) => {
    if (phase === "effects") {
      return tx.$queryRaw<Row[]>`
        SELECT p."id", o."storeId", p."providerPaymentId" FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
         WHERE p."createdAt" >= ${windowStart} AND p."updatedAt" <= ${graceAt}
           AND (
             (p."status" = 'APROVADO' AND o."awaitingPayment" = true AND o."status" <> 'CANCELADO')
             OR (p."status" = 'APROVADO' AND o."status" = 'CANCELADO' AND p."refundRequestedAt" IS NULL AND p."refundManualAt" IS NULL)
             OR (p."status" IN ('REJEITADO', 'EXPIRADO', 'CANCELADO') AND o."awaitingPayment" = true AND o."status" <> 'CANCELADO')
           )
         ORDER BY p."createdAt" ASC LIMIT ${limit}`;
    }
    if (phase === "pending") {
      return tx.$queryRaw<Row[]>`
        SELECT p."id", o."storeId", p."providerPaymentId" FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
         WHERE p."status" IN ('PENDENTE', 'EM_ANALISE') AND p."providerPaymentId" IS NOT NULL
           AND o."awaitingPayment" = true AND o."status" <> 'CANCELADO'
           AND p."createdAt" >= ${windowStart} AND p."createdAt" <= ${graceAt}
           AND (p."lastCheckedAt" IS NULL OR p."lastCheckedAt" <= ${checkedBefore})
         ORDER BY p."lastCheckedAt" ASC NULLS FIRST, p."createdAt" ASC LIMIT ${limit}`;
    }
    return tx.$queryRaw<Row[]>`
      SELECT p."id", o."storeId", p."providerPaymentId" FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
       WHERE p."status" IN ('PENDENTE', 'EM_ANALISE') AND p."providerPaymentId" IS NOT NULL AND o."status" = 'CANCELADO'
         AND p."createdAt" >= ${cancelWindowStart}
         AND (p."lastCheckedAt" IS NULL OR p."lastCheckedAt" <= ${checkedBefore})
       ORDER BY p."lastCheckedAt" ASC NULLS FIRST, p."createdAt" ASC LIMIT ${limit}`;
  });
  if (!claimed.acquired) return 0;

  let processed = 0;
  for (const row of claimed.value) {
    try {
      await verifyOne(db, row, phase, now);
      processed += 1;
    } catch (error) {
      // Provedor fora do ar / conta desconectada: marca a conferência para não martelar e tenta de novo depois de VERIFY_EVERY_MS.
      await db.payment.updateMany({ where: { id: row.id }, data: { lastCheckedAt: now } }).catch(() => undefined);
      log.error({ paymentId: row.id, phase, ...errorTag(error) }, "payment.verify: falha ao conferir a cobrança");
    }
  }
  return processed;
}

// D) Pix da PLATAFORMA na AbacatePay (mensalidade e compra de créditos): sem isto, dependiam só do aviso; aviso perdido = cliente pagou e não recebeu.
// Pergunta ao provedor pelo MESMO caminho do webhook. Janela curta (o Pix vale 30 min; aprovação tardia ainda chega pelo aviso) e cada cobrança é
// consultada no máximo a cada VERIFY_EVERY_MS (marca em memória: o job roda num só processo, sob a trava dele). Sem ABACATEPAY_API_KEY, não há o que conferir.
export const PLATFORM_VERIFY_WINDOW_MS = 2 * 3_600_000;
const platformChecked = new Map<string, number>();
export function resetPlatformVerifyMemory() {
  platformChecked.clear();
}

async function verifyPlatformCharges({ now, db, limit, log }: JobContext): Promise<number> {
  if (!abacatePayConfigured()) return 0;
  const since = new Date(now.getTime() - PLATFORM_VERIFY_WINDOW_MS);
  const until = new Date(now.getTime() - VERIFY_GRACE_MS);
  const where = { status: "PENDENTE" as const, providerPaymentId: { not: null }, createdAt: { gte: since, lte: until } };
  const [subscriptions, credits] = await Promise.all([
    db.subscriptionPayment.findMany({ where, select: { id: true, providerPaymentId: true }, orderBy: { createdAt: "asc" }, take: limit }),
    db.aiCreditPurchase.findMany({ where, select: { id: true, providerPaymentId: true }, orderBy: { createdAt: "asc" }, take: limit }),
  ]);
  for (const [key, last] of platformChecked) if (last < since.getTime()) platformChecked.delete(key);
  let processed = 0;
  for (const row of [...subscriptions, ...credits]) {
    if (!row.providerPaymentId || (platformChecked.get(row.id) ?? 0) > now.getTime() - VERIFY_EVERY_MS) continue;
    platformChecked.set(row.id, now.getTime());
    try {
      await paymentService.handlePlatformCharge(row.providerPaymentId);
      processed += 1;
    } catch (error) {
      log.error({ chargeId: row.id, ...errorTag(error) }, "payment.verify: falha ao conferir o Pix da plataforma");
    }
  }
  return processed;
}

async function verifyOne(db: JobContext["db"], row: Row, phase: Phase, now: Date) {
  if (phase === "effects") {
    await paymentService.resumeOrderEffects(row.id);
    return;
  }
  if (!row.providerPaymentId) return;
  // Mesmo caminho do webhook: consulta o provedor com a conta do PRÓPRIO pagamento e aplica a transição (ou reaplica efeitos).
  await paymentService.handleNotification(row.providerPaymentId);
  if (phase !== "cancel_failed") return;

  // C) Pedido cancelado e a cobrança continua aberta no provedor: tenta cancelar de novo (senão o cliente ainda consegue pagar).
  const fresh = await db.payment.findUnique({ where: { id: row.id } });
  if (!fresh || fresh.status !== "PENDENTE" || !fresh.providerPaymentId) return;
  await (await gatewayOfPayment(fresh, row.storeId)).cancelPayment(fresh.providerPaymentId);
  const closed = await db.payment.updateMany({ where: { id: fresh.id, status: "PENDENTE" }, data: { status: "CANCELADO", lastCheckedAt: now } });
  if (closed.count === 1) prismaAuditLogger.log({ storeId: row.storeId, action: "payment.cancel_retried", targetType: "Payment", targetId: fresh.id });
}
