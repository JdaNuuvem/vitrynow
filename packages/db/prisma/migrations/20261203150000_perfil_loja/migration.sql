-- Perfil da loja (onboarding da primeira entrada): documento, endereço em partes, chave PIX e se o dono já viu o assistente.
ALTER TABLE "Store" ADD COLUMN "taxId" TEXT,
ADD COLUMN "addressCep" TEXT,
ADD COLUMN "addressStreet" TEXT,
ADD COLUMN "addressNumber" TEXT,
ADD COLUMN "addressComplement" TEXT,
ADD COLUMN "addressDistrict" TEXT,
ADD COLUMN "addressCity" TEXT,
ADD COLUMN "addressState" TEXT,
ADD COLUMN "pixKeyType" TEXT,
ADD COLUMN "pixKey" TEXT,
ADD COLUMN "pixReceiverName" TEXT,
ADD COLUMN "pixCity" TEXT,
ADD COLUMN "setupWizardSeenAt" TIMESTAMP(3);

-- Lojas que JÁ existiam não são interrompidas pelo assistente na próxima entrada (o lembrete do essencial continua).
UPDATE "Store" SET "setupWizardSeenAt" = NOW();
