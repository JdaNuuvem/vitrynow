-- Planos novos: Básico R$ 180 com tudo menos o 3D; Premium (código PRO) R$ 250 = Básico + Salão 3D e Prato 3D.
-- Ainda não há assinantes pagando: troca direta de preço e recursos. Sem limite de usuários e impressoras nos dois.
UPDATE "Plan"
SET "name" = 'Básico',
    "priceCents" = 18000,
    "features" = ARRAY['multi_user', 'table_qr', 'tab_service', 'scheduled_orders', 'advanced_reports', 'reels', 'whatsapp_auto'],
    "limits" = '{"maxUsers":null,"maxPrinters":null}'::jsonb,
    "active" = true,
    "position" = 1
WHERE "code" = 'BASICO';

UPDATE "Plan"
SET "name" = 'Premium',
    "priceCents" = 25000,
    "features" = ARRAY['multi_user', 'table_qr', 'tab_service', 'scheduled_orders', 'advanced_reports', 'reels', 'whatsapp_auto', 'floor_3d', 'dish_3d'],
    "limits" = '{"maxUsers":null,"maxPrinters":null}'::jsonb,
    "active" = true,
    "position" = 2
WHERE "code" = 'PRO';
