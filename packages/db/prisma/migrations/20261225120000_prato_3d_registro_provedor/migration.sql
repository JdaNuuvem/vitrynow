-- Prato 3D: registro do que foi pedido ao provedor (versão do modelo, parâmetros e custo) em cada geração.
ALTER TABLE "Dish3dJob" ADD COLUMN "providerEndpoint" TEXT;
ALTER TABLE "Dish3dJob" ADD COLUMN "providerParams" JSONB;
ALTER TABLE "Dish3dJob" ADD COLUMN "costUsdCents" INTEGER;

-- Rodin Gen-2 aceita até 5 fotos do mesmo prato (DISH3D_MAX_PHOTOS = 5).
ALTER TABLE "Dish3dJob" DROP CONSTRAINT "Dish3dJob_photos_check";
ALTER TABLE "Dish3dJob" ADD CONSTRAINT "Dish3dJob_photos_check" CHECK ("photoCount" BETWEEN 1 AND 5);
