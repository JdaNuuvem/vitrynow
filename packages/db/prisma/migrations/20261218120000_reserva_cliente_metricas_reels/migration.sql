-- Reserva pedida pelo cliente no link da loja (status REQUESTED, a equipe confirma) e métricas dos Reels por dia e origem.
-- Só contadores nas métricas: nenhum dado de quem assistiu.

-- AlterEnum
ALTER TYPE "ReservationStatus" ADD VALUE 'REQUESTED';

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "reservationsOnline" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "publicTokenHash" TEXT,
ALTER COLUMN "createdByUserId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ReelStat" (
    "reelId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "adds" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReelStat_pkey" PRIMARY KEY ("reelId","day","source")
);

-- CreateIndex
CREATE INDEX "ReelStat_storeId_day_idx" ON "ReelStat"("storeId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_publicTokenHash_key" ON "Reservation"("publicTokenHash");

-- AddForeignKey
ALTER TABLE "ReelStat" ADD CONSTRAINT "ReelStat_reelId_storeId_fkey" FOREIGN KEY ("reelId", "storeId") REFERENCES "Reel"("id", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;

