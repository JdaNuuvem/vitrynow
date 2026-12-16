-- P7 da auditoria de exceções (fase 2): pedido de cancelamento com aprovação do dono ou do gerente (decisão D1).
-- Nada é apagado: o pedido de cancelamento fica com quem pediu, a resposta da cozinha e quem decidiu.

-- CreateEnum
CREATE TYPE "CancelRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CLOSED');

-- CreateTable
CREATE TABLE "OrderCancelRequest" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "status" "CancelRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "reasonText" TEXT,
    "kitchenAnswer" TEXT,
    "kitchenAnsweredById" TEXT,
    "kitchenAnsweredAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderCancelRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderCancelRequest_storeId_status_idx" ON "OrderCancelRequest"("storeId", "status");

-- CreateIndex
CREATE INDEX "OrderCancelRequest_orderId_idx" ON "OrderCancelRequest"("orderId");

-- Um só pedido de cancelamento em aberto por pedido (o segundo toque recebe 409, não duplica).
CREATE UNIQUE INDEX "OrderCancelRequest_one_pending_per_order" ON "OrderCancelRequest"("orderId") WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "OrderCancelRequest" ADD CONSTRAINT "OrderCancelRequest_orderId_storeId_fkey" FOREIGN KEY ("orderId", "storeId") REFERENCES "Order"("id", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;
