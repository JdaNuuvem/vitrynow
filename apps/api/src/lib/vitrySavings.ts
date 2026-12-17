import { Prisma, prisma } from "@meucardapio/db";
import { IFOOD_COMMISSION_PERCENT, savedCentsFor, type VitrySavings } from "@meucardapio/shared-types";
import { SALE_STATUSES } from "./saleLines";
import { localMidnightUtc } from "./storeTime";
import { utc } from "./sqlTime";

// "Quanto você economizou ao usar a Vitry" (regra em packages/shared-types/src/savings.ts). Agregado NO BANCO, com a MESMA definição
// de venda do relatório (lib/reports, API-21): status de venda, fora de "aguardando pagamento", faturamento = total − gorjeta.
// Fora da conta: MESA (o iFood não atende o salão; a venda da mesa é o recebimento) e pedido que VEIO do iFood (pagou a comissão).
const n = (value: bigint | number | null | undefined) => Number(value ?? 0);

export async function buildVitrySavings(storeId: string, timeZone: string, now: Date = new Date()): Promise<VitrySavings> {
  const [y, m] = now.toLocaleDateString("en-CA", { timeZone }).split("-").map(Number);
  const monthFrom = `${y}-${String(m).padStart(2, "0")}-01`;
  const monthStartUtc = localMidnightUtc(y, m, 1, timeZone);

  const [row] = await prisma.$queryRaw<{ count: bigint; revenue: bigint; monthCount: bigint; monthRevenue: bigint; since: Date | null }[]>(Prisma.sql`
    SELECT
      count(*) AS "count",
      coalesce(sum(o."totalCents" - o."tipCents"), 0)::bigint AS "revenue",
      count(*) FILTER (WHERE o."createdAt" >= ${utc(monthStartUtc)}) AS "monthCount",
      coalesce(sum(o."totalCents" - o."tipCents") FILTER (WHERE o."createdAt" >= ${utc(monthStartUtc)}), 0)::bigint AS "monthRevenue",
      min(o."createdAt") AS "since"
    FROM "Order" o
    WHERE o."storeId" = ${storeId}
      AND o."awaitingPayment" = false
      AND o."status"::text = ANY(${[...SALE_STATUSES]})
      AND o."type"::text <> 'MESA'
      AND o."source"::text <> 'IFOOD'`);

  const revenue = n(row?.revenue);
  const monthRevenue = n(row?.monthRevenue);
  return {
    commissionPercent: IFOOD_COMMISSION_PERCENT,
    allTime: { orderCount: n(row?.count), revenueCents: revenue, savedCents: savedCentsFor(revenue), since: row?.since ? row.since.toISOString() : null },
    thisMonth: { orderCount: n(row?.monthCount), revenueCents: monthRevenue, savedCents: savedCentsFor(monthRevenue), from: monthFrom },
  };
}
