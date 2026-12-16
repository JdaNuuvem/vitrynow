-- P12 (auditoria de exceções, D4): o estoque zerado esgota o produto sozinho. Só o insumo CONTROLADO (já teve compra ou contagem)
-- esgota: o insumo cadastrado só para o custo da ficha (nunca comprado nem contado) não muda o cardápio.
ALTER TABLE "Ingredient" ADD COLUMN "stockControlled" BOOLEAN NOT NULL DEFAULT false;

-- Insumos que já tiveram compra ou ajuste de contagem passam a ser controlados.
UPDATE "Ingredient" i SET "stockControlled" = true
WHERE EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."ingredientId" = i."id" AND m."type" IN ('PURCHASE', 'ADJUSTMENT'));
