-- Portal do parceiro (14/12/2026): senha do parceiro (null = sem acesso), versão do token para derrubar sessões, última entrada
-- e os links de convite/senha nova (uso único; só o hash do token fica no banco).

-- AlterTable
ALTER TABLE "Partner" ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PartnerPasswordLink" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerPasswordLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerPasswordLink_tokenHash_key" ON "PartnerPasswordLink"("tokenHash");

-- CreateIndex
CREATE INDEX "PartnerPasswordLink_partnerId_createdAt_idx" ON "PartnerPasswordLink"("partnerId", "createdAt");

-- AddForeignKey
ALTER TABLE "PartnerPasswordLink" ADD CONSTRAINT "PartnerPasswordLink_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

