-- Bairros ao redor: localização da loja no mapa (cache da busca de bairros por distância).
ALTER TABLE "Store" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "Store" ADD COLUMN "longitude" DOUBLE PRECISION;
ALTER TABLE "Store" ADD COLUMN "geoLabel" TEXT;
ALTER TABLE "Store" ADD COLUMN "geoApproximate" BOOLEAN NOT NULL DEFAULT false;
