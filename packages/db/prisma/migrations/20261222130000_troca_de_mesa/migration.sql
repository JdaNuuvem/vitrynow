-- P9 (auditoria de exceções): o pedido muda de mesa com histórico (de qual mesa para qual, quem e o motivo).
-- CreateTable
CREATE TABLE "OrderTableMove" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "fromTableId" TEXT,
    "toTableId" TEXT NOT NULL,
    "fromLabel" TEXT NOT NULL,
    "toLabel" TEXT NOT NULL,
    "userId" TEXT,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderTableMove_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderTableMove_orderId_idx" ON "OrderTableMove"("orderId");

-- AddForeignKey
ALTER TABLE "OrderTableMove" ADD CONSTRAINT "OrderTableMove_orderId_storeId_fkey" FOREIGN KEY ("orderId", "storeId") REFERENCES "Order"("id", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;

