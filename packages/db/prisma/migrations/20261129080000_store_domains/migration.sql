-- Domínios próprios da loja (rotas /api/store/domains): vários hosts por loja, cada um verificado por
-- registro TXT "_vitrynow.<host>" no DNS do cliente. O subdomínio padrão da plataforma (<slug>.base)
-- não é linha desta tabela: é derivado do slug + PLATFORM_SUBDOMAIN_BASE em tempo de resposta.
CREATE TABLE "StoreDomain" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3) NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StoreDomain_pkey" PRIMARY KEY ("id")
);
-- host é ÚNICO no banco (mesma convenção SEC-14/ST-18 de Store.customDomain): duas lojas nunca reivindicam o mesmo domínio
CREATE UNIQUE INDEX "StoreDomain_host_key" ON "StoreDomain"("host");
CREATE INDEX "StoreDomain_storeId_idx" ON "StoreDomain"("storeId");
ALTER TABLE "StoreDomain" ADD CONSTRAINT "StoreDomain_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
