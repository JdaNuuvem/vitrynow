-- Login do programa da impressora pelo navegador: código de uso único trocado pela chave de impressora (só tabela nova).
CREATE TABLE "PrinterLinkCode" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "label" TEXT,
    "replaceTokenId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrinterLinkCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PrinterLinkCode_codeHash_key" ON "PrinterLinkCode"("codeHash");
CREATE INDEX "PrinterLinkCode_expiresAt_idx" ON "PrinterLinkCode"("expiresAt");
