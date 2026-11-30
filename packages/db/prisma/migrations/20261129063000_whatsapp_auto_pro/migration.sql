-- API-41 (PRO): WhatsApp automático. O robô responde a primeira mensagem do cliente com o cardápio da loja
-- e avisa os status do pedido (CONFIRMADO, EM_PREPARO, SAIU_PARA_ENTREGA, CONCLUIDO + avaliação) via Evolution API.
UPDATE "Plan" SET "features" = array_append("features", 'whatsapp_auto')
WHERE "code" = 'PRO' AND NOT ('whatsapp_auto' = ANY("features"));
