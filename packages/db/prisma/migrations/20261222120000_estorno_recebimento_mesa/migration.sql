-- P8 (auditoria de exceções): estornar o recebimento da mesa e reabrir a conta. O recebimento nunca é apagado: fica marcado.
ALTER TABLE "Receipt" ADD COLUMN "reversedAt" TIMESTAMP(3),
ADD COLUMN "reversedByUserId" TEXT,
ADD COLUMN "reversalReason" TEXT,
ADD COLUMN "reversalReasonText" TEXT,
ADD COLUMN "reversalCashMovementId" TEXT,
ADD COLUMN "reversedOrderIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "Receipt_reversalCashMovementId_key" ON "Receipt"("reversalCashMovementId");
