-- COMPRA DE CRÉDITOS pelo painel: pacote pago por Pix na conta da plataforma; a aprovação lança PURCHASE no AiCreditLedger.
CREATE TABLE "AiCreditPurchase" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDENTE',
    "providerPaymentId" TEXT,
    "pixQrCode" TEXT,
    "pixQrCodeBase64" TEXT,
    "expiresAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiCreditPurchase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiCreditPurchase_providerPaymentId_key" ON "AiCreditPurchase"("providerPaymentId");
CREATE INDEX "AiCreditPurchase_storeId_createdAt_idx" ON "AiCreditPurchase"("storeId", "createdAt");
CREATE INDEX "AiCreditPurchase_status_expiresAt_idx" ON "AiCreditPurchase"("status", "expiresAt");

ALTER TABLE "AiCreditPurchase" ADD CONSTRAINT "AiCreditPurchase_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
