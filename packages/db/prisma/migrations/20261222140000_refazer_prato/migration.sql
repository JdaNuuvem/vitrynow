-- P10 (auditoria de exceções): o pedido de mesa volta para a cozinha REFAZER pratos (faltou, mesa errada, devolvido).
-- AlterEnum
ALTER TYPE "HistoryKind" ADD VALUE 'REMAKE';

-- AlterTable
ALTER TABLE "OrderStatusHistory" ADD COLUMN     "detail" TEXT;
