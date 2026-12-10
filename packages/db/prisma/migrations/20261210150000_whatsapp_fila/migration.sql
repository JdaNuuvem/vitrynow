-- Robô de WhatsApp, etapa 1: fila de envio (ordem, novas tentativas, sem duplicar) e conversa por cliente (cardápio uma vez; quieto quando a equipe responde). Só cria tabelas.
-- CreateEnum
CREATE TYPE "WhatsAppOutboxKind" AS ENUM ('WELCOME', 'ORDER_STATUS');

-- CreateEnum
CREATE TYPE "WhatsAppOutboxStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "WhatsAppOutbox" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "kind" "WhatsAppOutboxKind" NOT NULL,
    "orderId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "WhatsAppOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppContact" (
    "storeId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "lastWelcomeAt" TIMESTAMP(3),
    "lastHumanAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppContact_pkey" PRIMARY KEY ("storeId","phone")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppOutbox_dedupeKey_key" ON "WhatsAppOutbox"("dedupeKey");

-- CreateIndex
CREATE INDEX "WhatsAppOutbox_status_availableAt_idx" ON "WhatsAppOutbox"("status", "availableAt");

-- CreateIndex
CREATE INDEX "WhatsAppOutbox_storeId_to_createdAt_idx" ON "WhatsAppOutbox"("storeId", "to", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppOutbox_providerMessageId_idx" ON "WhatsAppOutbox"("providerMessageId");

-- AddForeignKey
ALTER TABLE "WhatsAppOutbox" ADD CONSTRAINT "WhatsAppOutbox_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

