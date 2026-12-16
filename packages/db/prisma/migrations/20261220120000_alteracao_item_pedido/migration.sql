-- P6 (fase 2 da auditoria de exceções, decisão D6): cancelar um item ou acrescentar itens num pedido já feito.
-- O item cancelado fica na tabela (histórico e tíquete de alteração) e sai do total, da conta, dos relatórios e da cozinha.
ALTER TABLE "OrderItem" ADD COLUMN "canceledAt" TIMESTAMP(3),
ADD COLUMN "canceledById" TEXT,
ADD COLUMN "cancelReasonCode" TEXT,
ADD COLUMN "cancelReasonText" TEXT,
ADD COLUMN "stockWasted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "addedAt" TIMESTAMP(3),
ADD COLUMN "addedById" TEXT;

-- Tíquete de alteração: vai como ORDER_REPRINT com o que saiu e o que entrou (null = 2ª via comum).
ALTER TABLE "PrintJob" ADD COLUMN "alteration" JSONB;
