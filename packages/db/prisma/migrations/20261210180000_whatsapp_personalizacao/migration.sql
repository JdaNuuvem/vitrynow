-- Robô de WhatsApp: personalização das mensagens por loja, intervalo da saudação e link do pedido. Só acrescenta.
CREATE TYPE "WhatsAppTemplateKind" AS ENUM ('GREETING', 'ABSENCE', 'RECEIVED', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'READY_FOR_PICKUP', 'COMPLETED', 'CANCELED');

CREATE TABLE "WhatsAppTemplate" (
    "storeId" TEXT NOT NULL,
    "kind" "WhatsAppTemplateKind" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "text" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("storeId","kind")
);

ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Store" ADD COLUMN "whatsappGreetingIntervalMinutes" INTEGER NOT NULL DEFAULT 90;
ALTER TABLE "WhatsAppContact" ADD COLUMN "lastCustomerAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "publicTokenEnc" TEXT;
