-- Comprovante NÃO fiscal do cliente (fila de impressão).
ALTER TYPE "PrintKind" ADD VALUE 'ORDER_CUSTOMER_RECEIPT';
CREATE TYPE "CustomerReceiptMode" AS ENUM ('OFF', 'ALWAYS', 'DELIVERY');
ALTER TABLE "Store" ADD COLUMN "printCustomerReceipt" "CustomerReceiptMode" NOT NULL DEFAULT 'OFF';
