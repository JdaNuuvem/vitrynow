-- JUNTAR MESAS (Salão 3D, dia a dia): a mesa juntada aponta para a mesa principal do grupo. Apagar a principal
-- desfaz o grupo (SET NULL). A API garante que principal e juntas são da MESMA loja e que o grupo é plano.
ALTER TABLE "Table" ADD COLUMN "joinedToId" TEXT;
CREATE INDEX "Table_joinedToId_idx" ON "Table"("joinedToId");
ALTER TABLE "Table" ADD CONSTRAINT "Table_joinedToId_fkey" FOREIGN KEY ("joinedToId") REFERENCES "Table"("id") ON DELETE SET NULL ON UPDATE CASCADE;
