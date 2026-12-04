import { Prisma, prisma } from "@meucardapio/db";

// JUNTAR MESAS (dia a dia): grupo = mesa principal + as mesas que apontam para ela (Table.joinedToId).
// Uma conta só (pedidos de todas as mesas do grupo); ao receber, o grupo se desfaz. Mesa sozinha = grupo de 1.

type Db = typeof prisma | Prisma.TransactionClient;
export type TableGroup = { leaderId: string; ids: string[]; labels: string[] };

/** Grupo da mesa (a principal primeiro). `null` = a mesa não existe nesta loja. */
export async function tableGroupOf(db: Db, storeId: string, tableId: string): Promise<TableGroup | null> {
  const table = await db.table.findFirst({ where: { id: tableId, storeId }, select: { id: true, joinedToId: true } });
  if (!table) return null;
  const leaderId = table.joinedToId ?? table.id;
  const rows = await db.table.findMany({
    where: { storeId, OR: [{ id: leaderId }, { joinedToId: leaderId }] },
    orderBy: [{ position: "asc" }, { label: "asc" }],
    select: { id: true, label: true },
  });
  rows.sort((a, b) => Number(b.id === leaderId) - Number(a.id === leaderId)); // principal primeiro, as outras na ordem das mesas
  return { leaderId, ids: rows.map((r) => r.id), labels: rows.map((r) => r.label) };
}

/** Nome do grupo para a equipe: "02 + 03". */
export const groupLabel = (labels: readonly string[]) => labels.join(" + ");
