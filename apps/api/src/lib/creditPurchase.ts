import { prisma, type AiCreditPurchase, type PaymentStatus, type Prisma, type PrismaClient } from "@meucardapio/db";
import { AI_CREDIT_BALANCE_MAX, type CreditPackage } from "@meucardapio/shared-types";
import { CodedError } from "../shared/errors";
import { logAudit } from "./audit";
import { creditBalance } from "./dish3d";
import { dish3dEnabled } from "./dish3dSwitch";
import { abacatePayConfigured, createPlatformPix } from "./abacatePay";
import { PIX_EXPIRATION_MINUTES } from "./mercadopago";
import { originsFor } from "./paymentStateMachine";

// COMPRA DE CRÉDITOS pelo painel (18/12/2026). O dono escolhe um pacote e paga por Pix na AbacatePay (conta da PLATAFORMA, como a
// assinatura). A confirmação vem do aviso da AbacatePay (routes/abacatePayWebhook) ou do payment.verify, que lança PURCHASE uma vez só.
// Teto: saldo + compras Pix ainda em aberto não passam de AI_CREDIT_BALANCE_MAX. Pix pago depois do teto entra mesmo assim (o dinheiro entrou).

type Tx = Prisma.TransactionClient | PrismaClient;

const MIN_PRICE_CENTS = 100; // R$ 1,00: abaixo disso é erro de digitação no Coolify
const MAX_PRICE_CENTS = 10_000_000; // R$ 100.000,00

/**
 * Pacotes à venda, de CREDIT_PACKAGES (Coolify). Formato: `créditos:preço em reais`, separados por `;`.
 * Ex.: `300:9,90; 1500:47,90; 3000:89,90`. Aceita `=` no lugar de `:`, `R$` e ponto de milhar ("1.500", "1.179,90").
 * Item inválido fica de fora (e vai em `invalid`, para a Saúde/teste); vazio = sem venda (a tela esconde a compra).
 */
export function parseCreditPackages(raw: string | undefined): { packages: CreditPackage[]; invalid: string[] } {
  const packages: CreditPackage[] = [];
  const invalid: string[] = [];
  for (const item of (raw ?? "").split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const match = item.match(/^([\d.]+)\s*[:=]\s*(?:R\$\s*)?([\d.,]+)$/i);
    const credits = match ? Number(match[1].replace(/\./g, "")) : NaN;
    const price = match ? (match[2].includes(",") ? match[2].replace(/\./g, "").replace(",", ".") : match[2]) : "";
    const priceCents = /^\d+(\.\d{1,2})?$/.test(price) ? Math.round(Number(price) * 100) : NaN;
    const ok = Number.isInteger(credits) && credits >= 1 && credits <= AI_CREDIT_BALANCE_MAX
      && Number.isInteger(priceCents) && priceCents >= MIN_PRICE_CENTS && priceCents <= MAX_PRICE_CENTS
      && !packages.some((p) => p.credits === credits);
    if (ok) packages.push({ credits, priceCents });
    else invalid.push(item);
  }
  return { packages: packages.sort((a, b) => a.credits - b.credits), invalid };
}

// Sem a chave da AbacatePay (ABACATEPAY_API_KEY) não há como gerar o Pix: a compra fica escondida, como sem pacotes (nunca um botão que falha).
// Os créditos só servem ao prato 3D: em stand-by (DISH3D_ENABLED) também não há venda.
export const creditPackages = (env: NodeJS.ProcessEnv = process.env) =>
  abacatePayConfigured(env) && dish3dEnabled() ? parseCreditPackages(env.CREDIT_PACKAGES).packages : [];

const openPurchaseWhere = (storeId: string, now: Date): Prisma.AiCreditPurchaseWhereInput => ({
  storeId,
  status: "PENDENTE",
  OR: [{ expiresAt: { gt: now } }, { expiresAt: null, createdAt: { gt: new Date(now.getTime() - PIX_EXPIRATION_MINUTES * 60_000) } }],
});

/** Quanto ainda cabe na loja: teto - saldo - compras Pix em aberto (nunca negativo). */
export async function creditRoom(storeId: string, db: Tx = prisma, now = new Date()): Promise<{ balance: number; pending: number; room: number }> {
  const balance = await creditBalance(storeId, db);
  const open = await db.aiCreditPurchase.aggregate({ where: openPurchaseWhere(storeId, now), _sum: { credits: true } });
  const pending = open._sum.credits ?? 0;
  return { balance, pending, room: Math.max(0, AI_CREDIT_BALANCE_MAX - balance - pending) };
}

/** O que a tela de Pratos 3D precisa para vender: teto, quanto cabe e os pacotes. */
export async function creditShop(storeId: string) {
  const { room } = await creditRoom(storeId);
  return { max: AI_CREDIT_BALANCE_MAX, room, packages: creditPackages() };
}

export function purchaseView(p: AiCreditPurchase) {
  return {
    id: p.id,
    credits: p.credits,
    amountCents: p.amountCents,
    status: p.status,
    pixQrCode: p.pixQrCode,
    pixQrCodeBase64: p.pixQrCodeBase64,
    expiresAt: p.expiresAt?.toISOString() ?? null,
  };
}

class OverCap extends Error {
  constructor(readonly room: number) {
    super("over cap");
  }
}

/** Começa a compra: confere o pacote e o teto, grava a compra e gera o Pix. Falha do Pix apaga a compra (nada fica em aberto). */
export async function startCreditPurchase(actor: { storeId: string; userId: string }, credits: number, onPixError?: (error: unknown) => void) {
  const packages = creditPackages();
  if (packages.length === 0) throw new CodedError(503, "CREDIT_PURCHASE_UNAVAILABLE", "A compra de créditos ainda não está disponível. Fale com o suporte.");
  const pkg = packages.find((p) => p.credits === credits);
  if (!pkg) throw new CodedError(422, "CREDIT_PACKAGE_UNKNOWN", "Esse pacote de créditos não está mais à venda. Atualize a tela e escolha outro.");

  let purchase: AiCreditPurchase;
  try {
    purchase = await prisma.$transaction(async (tx) => {
      // mesma trava dos lançamentos e do prato 3D: saldo e compras em aberto lidos aqui valem até o commit
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"ai-credit:" + actor.storeId}))`;
      const { room } = await creditRoom(actor.storeId, tx);
      if (pkg.credits > room) throw new OverCap(room);
      return tx.aiCreditPurchase.create({ data: { storeId: actor.storeId, credits: pkg.credits, amountCents: pkg.priceCents, createdByUserId: actor.userId } });
    });
  } catch (error) {
    if (error instanceof OverCap) {
      const fits = error.room > 0 ? `Ainda cabem ${error.room.toLocaleString("pt-BR")} créditos.` : "Use os créditos que você já tem antes de comprar mais.";
      throw new CodedError(409, "CREDIT_BALANCE_LIMIT", `Com esse pacote o saldo passaria do máximo de ${AI_CREDIT_BALANCE_MAX.toLocaleString("pt-BR")} créditos. ${fits}`, { room: error.room });
    }
    throw error;
  }

  const store = await prisma.store.findUniqueOrThrow({ where: { id: actor.storeId }, select: { name: true } });
  try {
    const pix = await createPlatformPix({
      externalId: purchase.id,
      amountCents: purchase.amountCents,
      description: `${purchase.credits} créditos de prato 3D - ${store.name}`,
      expiresInSeconds: PIX_EXPIRATION_MINUTES * 60,
      metadata: { kind: "credits", storeId: actor.storeId },
    });
    purchase = await prisma.aiCreditPurchase.update({
      where: { id: purchase.id },
      data: { providerPaymentId: pix.providerPaymentId, pixQrCode: pix.pixQrCode, pixQrCodeBase64: pix.pixQrCodeBase64, expiresAt: pix.expiresAt },
    });
  } catch (error) {
    onPixError?.(error);
    await prisma.aiCreditPurchase.delete({ where: { id: purchase.id } });
    throw new CodedError(502, "CREDIT_PIX_FAILED", "Não foi possível gerar o Pix agora. Tente de novo em alguns segundos.");
  }
  logAudit({ storeId: actor.storeId, userId: actor.userId, action: "credits.purchase_start", targetType: "AiCreditPurchase", targetId: purchase.id, metadata: { credits: purchase.credits, amountCents: purchase.amountCents } });
  return purchaseView(purchase);
}

/** Consultado pela tela enquanto espera o Pix: estado da compra e o saldo atual. */
export async function getCreditPurchase(storeId: string, id: string) {
  const purchase = await prisma.aiCreditPurchase.findFirst({ where: { id, storeId } });
  if (!purchase) throw new CodedError(404, "CREDIT_PURCHASE_NOT_FOUND", "Compra não encontrada.");
  return { status: purchase.status, credits: purchase.credits, balance: await creditBalance(storeId) };
}

/**
 * Aplica o estado da AbacatePay à compra. A troca de estado é um UPDATE condicional na MESMA transação do lançamento:
 * duas entregas simultâneas lançam uma vez só, e uma queda no meio não deixa "pago sem crédito".
 * APROVADO lança PURCHASE (+créditos). REEMBOLSADO/CONTESTADO tira os créditos de volta (ADJUST negativo), mesmo que o saldo fique negativo:
 * a loja já pode ter usado os créditos, e o saldo negativo só impede gerar outro prato até comprar de novo.
 */
export async function applyCreditPurchaseStatus(db: PrismaClient, purchase: AiCreditPurchase, mapped: PaymentStatus): Promise<PaymentStatus | null> {
  return db.$transaction(async (tx) => {
    const moved = await tx.aiCreditPurchase.updateMany({
      where: { id: purchase.id, status: { in: originsFor(mapped) } },
      data: { status: mapped, ...(mapped === "APROVADO" ? { paidAt: new Date() } : {}) },
    });
    if (moved.count !== 1) return null;
    const lock = () => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"ai-credit:" + purchase.storeId}))`;
    const ref = purchase.providerPaymentId ? `abacatepay:${purchase.providerPaymentId}` : null;
    if (mapped === "APROVADO") {
      await lock();
      await tx.aiCreditLedger.create({
        data: { storeId: purchase.storeId, delta: purchase.credits, reason: "PURCHASE", note: "Compra pelo painel (Pix)", externalRef: ref, priceCents: purchase.amountCents, idempotencyKey: `purchase:${purchase.id}` },
      });
      await tx.auditLog.create({ data: { storeId: purchase.storeId, userId: null, action: "credits.purchase_paid", targetType: "AiCreditPurchase", targetId: purchase.id, metadata: { credits: purchase.credits, amountCents: purchase.amountCents } } });
    } else if (mapped === "REEMBOLSADO" || mapped === "CONTESTADO") {
      await lock();
      const note = mapped === "REEMBOLSADO" ? "Compra de créditos estornada" : "Compra de créditos contestada (chargeback)";
      await tx.aiCreditLedger.create({
        data: { storeId: purchase.storeId, delta: -purchase.credits, reason: "ADJUST", note, externalRef: ref, idempotencyKey: `purchase-reversal:${purchase.id}` },
      });
      await tx.auditLog.create({ data: { storeId: purchase.storeId, userId: null, action: "credits.purchase_reverted", targetType: "AiCreditPurchase", targetId: purchase.id, metadata: { credits: purchase.credits, status: mapped } } });
    }
    return mapped;
  });
}

/** Job: compra com Pix vencido nunca será paga (se o webhook vier depois, ainda é conciliada pelo id do provedor). */
export async function expireCreditPurchases(db: Tx, now: Date): Promise<number> {
  const expired = await db.aiCreditPurchase.updateMany({
    where: {
      status: "PENDENTE",
      OR: [{ expiresAt: { lte: now } }, { expiresAt: null, createdAt: { lte: new Date(now.getTime() - PIX_EXPIRATION_MINUTES * 60_000) } }],
    },
    data: { status: "EXPIRADO" },
  });
  return expired.count;
}
