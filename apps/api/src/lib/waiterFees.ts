import { prisma } from "@meucardapio/db";
import { memberName } from "@meucardapio/shared-types";
import { tableLabelOf } from "./printable";
import type { ReportRange } from "./reports";

// 10% DO GARÇOM: de quem é a taxa de serviço das contas de mesa. O garçom da mesa é gravado no recebimento (Receipt.waiterUserId) na
// hora de fechar; o dono vê o total de cada pessoa no período e pode corrigir conta por conta (PATCH /api/receipts/:id/waiter).

export const TABLE_WAITER_FEE_SELECT = { id: true, waiter: { select: { id: true, email: true, displayName: true } } } as const;
type TableWithWaiter = { id: string; waiter: { id: string; email: string; displayName: string | null } | null };

/** Garçom da conta: o da mesa principal; em mesas juntas sem garçom na principal, o primeiro das outras. */
export function waiterOfTables(leaderId: string, tables: TableWithWaiter[]): { id: string; name: string } | null {
  const waiter = tables.find((t) => t.id === leaderId)?.waiter ?? tables.find((t) => t.waiter)?.waiter ?? null;
  return waiter ? { id: waiter.id, name: memberName(waiter) } : null;
}

/** Quantas contas a lista detalhada mostra (as mais novas). Os totais somam TODAS as do período. */
export const WAITER_FEE_LIST_MAX = 300;

export async function buildWaiterFees(storeId: string, range: ReportRange) {
  const [receipts, team] = await Promise.all([
    prisma.receipt.findMany({
      where: { storeId, kind: "TABLE", reversedAt: null, serviceFeeCents: { gt: 0 }, receivedAt: { gte: range.fromUtc, lt: range.toExclusiveUtc } },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      select: { id: true, receivedAt: true, subtotalCents: true, serviceFeeCents: true, waiterUserId: true, waiterName: true, table: { select: { label: true } } },
    }),
    prisma.user.findMany({ where: { storeId }, select: { id: true, email: true, displayName: true } }),
  ]);
  const teamName = new Map(team.map((u) => [u.id, memberName(u)]));
  // Nome de hoje para quem está na equipe; quem saiu fica com o nome gravado no recebimento.
  const waiterOf = (r: (typeof receipts)[number]) =>
    r.waiterUserId ? { id: r.waiterUserId, name: teamName.get(r.waiterUserId) ?? r.waiterName ?? "Fora da equipe", inTeam: teamName.has(r.waiterUserId) } : null;
  const byWaiter = new Map<string, { id: string; name: string; inTeam: boolean; feeCents: number; accounts: number }>();
  let totalCents = 0;
  const unassigned = { feeCents: 0, accounts: 0 };
  for (const r of receipts) {
    totalCents += r.serviceFeeCents;
    const waiter = waiterOf(r);
    const row = waiter ? (byWaiter.get(waiter.id) ?? { ...waiter, feeCents: 0, accounts: 0 }) : unassigned;
    row.feeCents += r.serviceFeeCents;
    row.accounts += 1;
    if (waiter) byWaiter.set(waiter.id, row as { id: string; name: string; inTeam: boolean; feeCents: number; accounts: number });
  }
  return {
    from: range.fromDate,
    to: range.toDate,
    totalCents,
    waiters: [...byWaiter.values()].sort((a, b) => b.feeCents - a.feeCents || a.name.localeCompare(b.name, "pt-BR")),
    unassigned,
    team: team.map((u) => ({ id: u.id, name: memberName(u) })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    accounts: receipts.slice(0, WAITER_FEE_LIST_MAX).map((r) => {
      const waiter = waiterOf(r);
      return { id: r.id, receivedAt: r.receivedAt.toISOString(), tableLabel: r.table ? tableLabelOf(r.table.label) : "Mesa", subtotalCents: r.subtotalCents, feeCents: r.serviceFeeCents, waiter: waiter ? { id: waiter.id, name: waiter.name } : null };
    }),
    accountsTotal: receipts.length,
  };
}
