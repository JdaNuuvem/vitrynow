-- 10% DO GARÇOM: de quem é a taxa de serviço de cada conta de mesa recebida. Nulo = ninguém (recebimentos de antes desta versão).
ALTER TABLE "Receipt" ADD COLUMN "waiterUserId" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "waiterName" TEXT;
