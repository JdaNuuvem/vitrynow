-- Robô de WhatsApp: modo teste (só responde aos números da lista). Ligado por padrão, inclusive nas lojas que já existem:
-- conectar um número não pode sair respondendo os contatos reais dele. Só acrescenta colunas.
ALTER TABLE "Store" ADD COLUMN "whatsappBotTestMode" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Store" ADD COLUMN "whatsappBotTestNumbers" TEXT[] DEFAULT ARRAY[]::TEXT[];
