-- MODALIDADES (docs/ANALISE-MODALIDADES.md): Mesa ganha chave própria, ao lado de deliveryEnabled e pickupEnabled.
-- Ligada para todas as lojas: nada muda até o dono desligar (o pedido pelo QR continua com a chave dele, qrOrderingEnabled).
ALTER TABLE "Store" ADD COLUMN "tableEnabled" BOOLEAN NOT NULL DEFAULT true;
