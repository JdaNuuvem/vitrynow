-- ESTOQUE: cancelar uma COMPRA lançada à mão vira uma contrapartida PURCHASE negativa (reversalOfId). Só amplia a regra; nada apagado.
ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_reversal_loss_only";
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_reversal_loss_only" CHECK ("reversalOfId" IS NULL OR "type" IN ('WASTE', 'SPOILAGE', 'PURCHASE'));
