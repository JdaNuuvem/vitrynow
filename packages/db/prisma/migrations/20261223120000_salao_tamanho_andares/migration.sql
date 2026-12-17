-- SALÃO 3D: tamanho do salão (nulo = automático) e andares (1 ou 2); cada mesa e elemento fica num andar.
ALTER TABLE "Store" ADD COLUMN "roomWidth" DOUBLE PRECISION, ADD COLUMN "roomDepth" DOUBLE PRECISION, ADD COLUMN "floorCount" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Table" ADD COLUMN "floor" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "FloorElement" ADD COLUMN "floor" INTEGER NOT NULL DEFAULT 1;
