-- ENTREGADORES (gestão completa): só ACRESCENTA colunas, tabelas e índices. Nada é apagado nem reescrito.
-- CreateEnum
CREATE TYPE "DelivererBond" AS ENUM ('PROPRIO', 'TERCEIRIZADO', 'OUTRO');

-- CreateEnum
CREATE TYPE "DelivererPayMode" AS ENUM ('POR_ENTREGA', 'DIARIA', 'DIARIA_MAIS_ENTREGA', 'PERSONALIZADO');

-- CreateEnum
CREATE TYPE "DelivererPayoutMethod" AS ENUM ('DINHEIRO_CAIXA', 'DINHEIRO', 'PIX', 'OUTRO');

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "deliveryLateMinutes" INTEGER NOT NULL DEFAULT 45,
ADD COLUMN     "deliveryMaxPerDeliverer" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "delivererAssignedAt" TIMESTAMP(3),
ADD COLUMN     "delivererFeeCents" INTEGER,
ADD COLUMN     "delivererPayoutId" TEXT,
ADD COLUMN     "deliveryIssue" TEXT,
ADD COLUMN     "deliveryIssueAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Deliverer" ADD COLUMN     "available" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "bond" "DelivererBond" NOT NULL DEFAULT 'PROPRIO',
ADD COLUMN     "dailyCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "document" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "payMode" "DelivererPayMode" NOT NULL DEFAULT 'POR_ENTREGA',
ADD COLUMN     "perDeliveryCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "vehicle" TEXT;

-- CreateTable
CREATE TABLE "DelivererPayout" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "delivererId" TEXT NOT NULL,
    "periodFrom" TEXT NOT NULL,
    "periodTo" TEXT NOT NULL,
    "deliveriesCount" INTEGER NOT NULL DEFAULT 0,
    "deliveriesCents" INTEGER NOT NULL DEFAULT 0,
    "daysCount" INTEGER NOT NULL DEFAULT 0,
    "dailyCents" INTEGER NOT NULL DEFAULT 0,
    "bonusCents" INTEGER NOT NULL DEFAULT 0,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "method" "DelivererPayoutMethod" NOT NULL,
    "note" TEXT,
    "cashMovementId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceledAt" TIMESTAMP(3),
    "canceledByUserId" TEXT,

    CONSTRAINT "DelivererPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DelivererPaidDay" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "delivererId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,

    CONSTRAINT "DelivererPaidDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DelivererEvent" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "delivererId" TEXT,
    "orderId" TEXT,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DelivererEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DelivererPayout_storeId_createdAt_idx" ON "DelivererPayout"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "DelivererPayout_delivererId_idx" ON "DelivererPayout"("delivererId");

-- CreateIndex
CREATE UNIQUE INDEX "DelivererPaidDay_delivererId_day_key" ON "DelivererPaidDay"("delivererId", "day");

-- CreateIndex
CREATE INDEX "DelivererEvent_storeId_createdAt_idx" ON "DelivererEvent"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "DelivererEvent_delivererId_createdAt_idx" ON "DelivererEvent"("delivererId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_delivererPayoutId_idx" ON "Order"("delivererPayoutId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_delivererPayoutId_fkey" FOREIGN KEY ("delivererPayoutId") REFERENCES "DelivererPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererPayout" ADD CONSTRAINT "DelivererPayout_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererPayout" ADD CONSTRAINT "DelivererPayout_delivererId_storeId_fkey" FOREIGN KEY ("delivererId", "storeId") REFERENCES "Deliverer"("id", "storeId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererPaidDay" ADD CONSTRAINT "DelivererPaidDay_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererPaidDay" ADD CONSTRAINT "DelivererPaidDay_delivererId_storeId_fkey" FOREIGN KEY ("delivererId", "storeId") REFERENCES "Deliverer"("id", "storeId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererPaidDay" ADD CONSTRAINT "DelivererPaidDay_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "DelivererPayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererEvent" ADD CONSTRAINT "DelivererEvent_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DelivererEvent" ADD CONSTRAINT "DelivererEvent_delivererId_storeId_fkey" FOREIGN KEY ("delivererId", "storeId") REFERENCES "Deliverer"("id", "storeId") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Valores nunca negativos (o desconto entra à parte e o total do fechamento não fica abaixo de zero).
ALTER TABLE "Deliverer" ADD CONSTRAINT "Deliverer_pay_nonneg" CHECK ("perDeliveryCents" >= 0 AND "dailyCents" >= 0);
ALTER TABLE "DelivererPayout" ADD CONSTRAINT "DelivererPayout_amounts_nonneg" CHECK ("deliveriesCents" >= 0 AND "dailyCents" >= 0 AND "bonusCents" >= 0 AND "discountCents" >= 0 AND "totalCents" >= 0);
ALTER TABLE "Store" ADD CONSTRAINT "Store_delivery_rules" CHECK ("deliveryMaxPerDeliverer" BETWEEN 1 AND 20 AND "deliveryLateMinutes" BETWEEN 5 AND 240);
