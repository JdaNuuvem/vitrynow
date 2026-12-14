import type { PartnerCommissionKind, Prisma } from "@meucardapio/db";
import { PARTNER_COMMISSION_RATE_BPS, partnerCommissionCents } from "@meucardapio/shared-types";

// COMISSÃO DE PARCEIRO (14/12/2026). Nasce do dinheiro RECEBIDO, sempre DENTRO da transação que o confirma (webhook do Mercado Pago que
// venceu a troca de estado, pagamento manual, taxa de implementação): ou o pagamento e a comissão ficam gravados juntos, ou nenhum dos dois.
// - vai para o parceiro que a loja tem NO MOMENTO em que o dinheiro entra (trocar o parceiro depois não muda comissão já gerada);
// - grava o percentual da época (PARTNER_COMMISSION_RATE_BPS);
// - nunca derruba a transação de quem chama: repetição cai no ON CONFLICT DO NOTHING (uma comissão por pagamento, pelo índice único).
// Dinheiro devolvido ao cliente: a comissão em aberto é CANCELADA; a já paga ao parceiro vira um ESTORNO negativo, descontado no próximo
// pagamento a ele (a trava da linha serializa com o registro do pagamento ao parceiro).

type Tx = Prisma.TransactionClient;
type Source = { subscriptionPaymentId: string } | { implementationPaymentId: string };

async function accrue(
  tx: Tx,
  input: { storeId: string; kind: Exclude<PartnerCommissionKind, "REVERSAL">; baseCents: number; earnedAt: Date; source: Source },
): Promise<{ id: string; partnerId: string; amountCents: number } | null> {
  const store = await tx.store.findUnique({ where: { id: input.storeId }, select: { partnerId: true } });
  if (!store?.partnerId) return null;
  const rateBps = PARTNER_COMMISSION_RATE_BPS[input.kind];
  const amountCents = partnerCommissionCents(input.baseCents, rateBps);
  if (amountCents <= 0) return null; // valor ínfimo: não há o que pagar
  await tx.partnerCommission.createMany({
    data: [{ partnerId: store.partnerId, storeId: input.storeId, kind: input.kind, baseCents: input.baseCents, rateBps, amountCents, earnedAt: input.earnedAt, ...input.source }],
    skipDuplicates: true,
  });
  const where = "subscriptionPaymentId" in input.source
    ? { subscriptionPaymentId: input.source.subscriptionPaymentId }
    : { implementationPaymentId: input.source.implementationPaymentId };
  return tx.partnerCommission.findUnique({ where, select: { id: true, partnerId: true, amountCents: true } });
}

/** Mensalidade APROVADA (Mercado Pago ou manual): a parte do parceiro da loja, se ela tiver um. */
export async function accrueMonthlyCommission(tx: Tx, subscriptionPaymentId: string) {
  const payment = await tx.subscriptionPayment.findUnique({
    where: { id: subscriptionPaymentId },
    select: { amountCents: true, paidAt: true, status: true, subscription: { select: { storeId: true } } },
  });
  if (!payment || payment.status !== "APROVADO") return null;
  return accrue(tx, {
    storeId: payment.subscription.storeId,
    kind: "MONTHLY",
    baseCents: payment.amountCents,
    earnedAt: payment.paidAt ?? new Date(),
    source: { subscriptionPaymentId },
  });
}

/** Taxa de implementação registrada: a parte do parceiro da loja, se ela tiver um. */
export async function accrueImplementationCommission(tx: Tx, payment: { id: string; storeId: string; amountCents: number; paidAt: Date }) {
  return accrue(tx, { storeId: payment.storeId, kind: "IMPLEMENTATION", baseCents: payment.amountCents, earnedAt: payment.paidAt, source: { implementationPaymentId: payment.id } });
}

export type CommissionReversal = { canceled: string } | { reversal: string } | null;

/**
 * A mensalidade voltou para o cliente (estorno ou contestação). Comissão em aberto: cancelada. Já paga ao parceiro: estorno negativo,
 * descontado no próximo pagamento. Idempotente (comissão já cancelada ou já estornada: nada a fazer).
 */
export async function reverseMonthlyCommission(tx: Tx, subscriptionPaymentId: string, reason: string): Promise<CommissionReversal> {
  const found = await tx.partnerCommission.findUnique({ where: { subscriptionPaymentId }, select: { id: true } });
  if (!found) return null;
  // Trava a linha: o registro do pagamento ao parceiro trava as mesmas linhas; ou a comissão entra no pagamento e vira estorno aqui,
  // ou é cancelada aqui e fica fora do pagamento. Nunca as duas coisas.
  await tx.$queryRaw`SELECT "id" FROM "PartnerCommission" WHERE "id" = ${found.id} FOR UPDATE`;
  const commission = await tx.partnerCommission.findUniqueOrThrow({ where: { id: found.id }, include: { reversedBy: { select: { id: true } } } });
  if (commission.canceledAt || commission.reversedBy) return null;
  if (!commission.payoutId) {
    await tx.partnerCommission.update({ where: { id: commission.id }, data: { canceledAt: new Date(), cancelReason: reason } });
    return { canceled: commission.id };
  }
  await tx.partnerCommission.createMany({
    data: [{
      partnerId: commission.partnerId,
      storeId: commission.storeId,
      kind: "REVERSAL",
      baseCents: commission.baseCents,
      rateBps: commission.rateBps,
      amountCents: -commission.amountCents,
      earnedAt: new Date(),
      reversalOfId: commission.id,
    }],
    skipDuplicates: true,
  });
  const reversal = await tx.partnerCommission.findUniqueOrThrow({ where: { reversalOfId: commission.id }, select: { id: true } });
  return { reversal: reversal.id };
}
