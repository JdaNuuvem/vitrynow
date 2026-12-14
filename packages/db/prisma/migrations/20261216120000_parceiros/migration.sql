-- PARCEIROS (14/12/2026): vendedores que trazem lojas. 30% da taxa de implementação e 5% de cada mensalidade recebida (shared-types:
-- PARTNER_COMMISSION_RATE_BPS). Aditiva: colunas novas nulas na loja e tabelas novas; nenhuma linha existente muda.

-- CreateEnum
CREATE TYPE "PartnerCommissionKind" AS ENUM ('IMPLEMENTATION', 'MONTHLY', 'REVERSAL');

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "partnerId" TEXT,
ADD COLUMN     "partnerLinkedAt" TIMESTAMP(3),
ADD COLUMN     "partnerSource" TEXT;

-- CreateTable
CREATE TABLE "Partner" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "pixKey" TEXT,
    "note" TEXT,
    "code" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImplementationPayment" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "note" TEXT NOT NULL,
    "recordedById" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImplementationPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCommission" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "storeId" TEXT,
    "kind" "PartnerCommissionKind" NOT NULL,
    "baseCents" INTEGER NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL,
    "subscriptionPaymentId" TEXT,
    "implementationPaymentId" TEXT,
    "reversalOfId" TEXT,
    "canceledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "payoutId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerPayout" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "recordedById" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Partner_email_key" ON "Partner"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Partner_code_key" ON "Partner"("code");

-- CreateIndex
CREATE INDEX "ImplementationPayment_storeId_paidAt_idx" ON "ImplementationPayment"("storeId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "ImplementationPayment_storeId_idempotencyKey_key" ON "ImplementationPayment"("storeId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCommission_subscriptionPaymentId_key" ON "PartnerCommission"("subscriptionPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCommission_implementationPaymentId_key" ON "PartnerCommission"("implementationPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCommission_reversalOfId_key" ON "PartnerCommission"("reversalOfId");

-- CreateIndex
CREATE INDEX "PartnerCommission_partnerId_payoutId_earnedAt_idx" ON "PartnerCommission"("partnerId", "payoutId", "earnedAt");

-- CreateIndex
CREATE INDEX "PartnerCommission_storeId_idx" ON "PartnerCommission"("storeId");

-- CreateIndex
CREATE INDEX "PartnerCommission_payoutId_idx" ON "PartnerCommission"("payoutId");

-- CreateIndex
CREATE INDEX "PartnerPayout_partnerId_paidAt_idx" ON "PartnerPayout"("partnerId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerPayout_partnerId_idempotencyKey_key" ON "PartnerPayout"("partnerId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Store_partnerId_idx" ON "Store"("partnerId");

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImplementationPayment" ADD CONSTRAINT "ImplementationPayment_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImplementationPayment" ADD CONSTRAINT "ImplementationPayment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_subscriptionPaymentId_fkey" FOREIGN KEY ("subscriptionPaymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_implementationPaymentId_fkey" FOREIGN KEY ("implementationPaymentId") REFERENCES "ImplementationPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "PartnerCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "PartnerPayout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerPayout" ADD CONSTRAINT "PartnerPayout_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerPayout" ADD CONSTRAINT "PartnerPayout_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Regras que o Prisma não modela (o drift continua 0): sinal do valor por tipo, faixas e "cancelada nunca está paga".
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_amount_sign_chk"
  CHECK (("kind" = 'REVERSAL' AND "amountCents" < 0) OR ("kind" <> 'REVERSAL' AND "amountCents" > 0));
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_rate_chk" CHECK ("rateBps" BETWEEN 0 AND 10000 AND "baseCents" > 0);
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_one_source_chk"
  CHECK (num_nonnulls("subscriptionPaymentId", "implementationPaymentId", "reversalOfId") <= 1);
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_canceled_unpaid_chk" CHECK ("canceledAt" IS NULL OR "payoutId" IS NULL);
ALTER TABLE "PartnerPayout" ADD CONSTRAINT "PartnerPayout_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "ImplementationPayment" ADD CONSTRAINT "ImplementationPayment_amount_positive" CHECK ("amountCents" > 0);
