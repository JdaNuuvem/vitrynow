-- COBRANÇA MANUAL da assinatura pelo back-office (14/12/2026): pagamento recebido fora do Mercado Pago, registrado por um ADMIN.
-- `paidAt` = quando o dinheiro entrou (aprovação do MP ou data informada no manual).
-- AlterTable
ALTER TABLE "SubscriptionPayment" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "method" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "periods" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "recordedById" TEXT,
ADD COLUMN     "reference" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPayment_subscriptionId_idempotencyKey_key" ON "SubscriptionPayment"("subscriptionId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "PlatformAdmin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Cobranças já aprovadas: a última atualização é a da aprovação (melhor aproximação que a criação).
UPDATE "SubscriptionPayment" SET "paidAt" = "updatedAt" WHERE "status" = 'APROVADO' AND "paidAt" IS NULL;
