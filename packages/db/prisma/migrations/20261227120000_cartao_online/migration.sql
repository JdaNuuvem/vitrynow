-- Cartão de crédito online pelo Mercado Pago (conta da loja).
ALTER TABLE "PaymentAccount" ADD COLUMN "publicKey" TEXT;

ALTER TABLE "Payment" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'PIX';
ALTER TABLE "Payment" ADD COLUMN "cardBrand" TEXT;
ALTER TABLE "Payment" ADD COLUMN "cardLastFour" TEXT;
ALTER TABLE "Payment" ADD COLUMN "installments" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "cardAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "cardInFlightUntil" TIMESTAMP(3);
