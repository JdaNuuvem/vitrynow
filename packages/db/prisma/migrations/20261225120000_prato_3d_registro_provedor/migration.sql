-- Prato 3D: registro do que foi pedido ao provedor (versão do modelo, parâmetros e custo) em cada geração.
ALTER TABLE "Dish3dJob" ADD COLUMN "providerEndpoint" TEXT;
ALTER TABLE "Dish3dJob" ADD COLUMN "providerParams" JSONB;
ALTER TABLE "Dish3dJob" ADD COLUMN "costUsdCents" INTEGER;
