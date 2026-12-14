-- Equipe da plataforma pela tela (/plataforma/equipe, só ADMIN). Antes só o script create-platform-admin.ts criava contas.
-- Conta convidada fica SEM senha até a pessoa abrir o link do convite; sem senha não há entrada (o login compara com um hash falso).
ALTER TABLE "PlatformAdmin" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- Links de senha da equipe (convite ou senha nova). Só o hash do token; o link novo apaga os anteriores.
CREATE TABLE "PlatformPasswordLink" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformPasswordLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformPasswordLink_tokenHash_key" ON "PlatformPasswordLink"("tokenHash");

CREATE INDEX "PlatformPasswordLink_adminId_createdAt_idx" ON "PlatformPasswordLink"("adminId", "createdAt");

ALTER TABLE "PlatformPasswordLink" ADD CONSTRAINT "PlatformPasswordLink_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "PlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
