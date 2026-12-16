-- P10 (auditoria de exceções): prato REFEITO que se perdeu sai como WASTE ligado ao pedido, motivo PEDIDO_REFEITO.
-- Antes: só PEDIDO_CANCELADO podia ter orderId num WASTE.
ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_order_link";
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_order_link" CHECK (
  ("type" IN ('SALE', 'SALE_REVERSAL') OR ("type" = 'WASTE' AND "reason" IN ('PEDIDO_CANCELADO', 'PEDIDO_REFEITO'))) = ("orderId" IS NOT NULL)
);
