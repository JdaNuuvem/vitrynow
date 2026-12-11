-- Equipe com funções e áreas. Quem já era funcionário vira Gerente com TODAS as áreas: ninguém perde acesso de surpresa.
CREATE TYPE "StaffFunction" AS ENUM ('GARCOM', 'COZINHA', 'CAIXA', 'ENTREGADOR', 'GERENTE');

ALTER TABLE "User" ADD COLUMN "staffFunction" "StaffFunction";
ALTER TABLE "User" ADD COLUMN "staffAreas" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "User"
SET "staffFunction" = 'GERENTE',
    "staffAreas" = ARRAY['PEDIDOS', 'MESAS', 'CARDAPIO', 'CAIXA', 'ESTOQUE', 'ENTREGAS', 'RELATORIOS']
WHERE "role" = 'STAFF';
