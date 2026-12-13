-- Comprovante do Pix pela chave fixa da loja: o pedido só vai para a loja depois que o cliente envia o comprovante.
ALTER TABLE "Order" ADD COLUMN "paymentProofRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "paymentProofKey" TEXT;
ALTER TABLE "Order" ADD COLUMN "paymentProofMime" TEXT;
ALTER TABLE "Order" ADD COLUMN "paymentProofAt" TIMESTAMP(3);
