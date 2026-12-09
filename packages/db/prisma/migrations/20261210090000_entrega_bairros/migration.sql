-- Entregas: cidade/UF, região, pedido mínimo, observação e pausa temporária por bairro. Só acrescenta colunas.
ALTER TABLE "DeliveryZone" ADD COLUMN "city" TEXT;
ALTER TABLE "DeliveryZone" ADD COLUMN "state" TEXT;
ALTER TABLE "DeliveryZone" ADD COLUMN "cityKey" TEXT NOT NULL DEFAULT '';
ALTER TABLE "DeliveryZone" ADD COLUMN "region" TEXT;
ALTER TABLE "DeliveryZone" ADD COLUMN "minOrderCents" INTEGER;
ALTER TABLE "DeliveryZone" ADD COLUMN "notes" TEXT;
ALTER TABLE "DeliveryZone" ADD COLUMN "pausedUntil" TIMESTAMP(3);
ALTER TABLE "DeliveryZone" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Mesmo nome de bairro em cidades diferentes passa a ser permitido (os existentes ficam com cityKey '').
DROP INDEX "DeliveryZone_storeId_nameKey_key";
CREATE UNIQUE INDEX "DeliveryZone_storeId_nameKey_cityKey_key" ON "DeliveryZone"("storeId", "nameKey", "cityKey");
