-- iFood: pedidos recebidos do iFood, vínculo da loja, eventos e fila de ações
ALTER TYPE "OrderSource" ADD VALUE 'IFOOD';

ALTER TABLE "Order" ADD COLUMN "externalId" TEXT;
ALTER TABLE "Order" ADD COLUMN "externalDisplayId" TEXT;
ALTER TABLE "Order" ADD COLUMN "externalData" JSONB;
CREATE UNIQUE INDEX "Order_externalId_key" ON "Order"("externalId");

CREATE TABLE "IfoodMerchant" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "name" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastPollAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IfoodMerchant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IfoodMerchant_storeId_key" ON "IfoodMerchant"("storeId");
CREATE UNIQUE INDEX "IfoodMerchant_merchantId_key" ON "IfoodMerchant"("merchantId");
ALTER TABLE "IfoodMerchant" ADD CONSTRAINT "IfoodMerchant_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "IfoodEvent" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "fullCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "payload" JSONB NOT NULL,
    CONSTRAINT "IfoodEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IfoodEvent_processedAt_nextTryAt_idx" ON "IfoodEvent"("processedAt", "nextTryAt");
CREATE INDEX "IfoodEvent_orderId_idx" ON "IfoodEvent"("orderId");

CREATE TABLE "IfoodOutbox" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "body" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),
    CONSTRAINT "IfoodOutbox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IfoodOutbox_status_nextTryAt_idx" ON "IfoodOutbox"("status", "nextTryAt");
CREATE INDEX "IfoodOutbox_orderId_idx" ON "IfoodOutbox"("orderId");
