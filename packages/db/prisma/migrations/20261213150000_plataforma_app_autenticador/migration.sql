-- App autenticador (TOTP) OBRIGATÓRIO para a equipe da plataforma: o back-office passou a ser aberto à internet (13/12/2026).
-- Segredos cifrados pela API (lib/paymentCrypto); a entrada pela metade (senha + código do e-mail conferidos) vira um ticket.
ALTER TABLE "PlatformAdmin" ADD COLUMN "totpSecret" TEXT,
ADD COLUMN "totpPendingSecret" TEXT,
ADD COLUMN "totpLastStep" INTEGER,
ADD COLUMN "totpEnabledAt" TIMESTAMP(3);

CREATE TABLE "PlatformLoginTicket" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformLoginTicket_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformLoginTicket_tokenHash_key" ON "PlatformLoginTicket"("tokenHash");
CREATE INDEX "PlatformLoginTicket_adminId_createdAt_idx" ON "PlatformLoginTicket"("adminId", "createdAt");

ALTER TABLE "PlatformLoginTicket" ADD CONSTRAINT "PlatformLoginTicket_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "PlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
