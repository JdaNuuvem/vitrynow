import { prisma } from "@meucardapio/db";
import { SERVICE_TIME_MARKS, type ServiceTimeSummary } from "@meucardapio/shared-types";
import { startOfStoreDay } from "./storeTime";
import { storeTimeZone } from "./storeTz";

// SALÃO 3D — tempo médio de atendimento do dia, calculado do histórico real de status (nenhuma estimativa).
// Preparo: 1ª vez que o pedido foi ACEITO até a 1ª vez que ficou PRONTO depois disso.
// Atendimento: pedido FEITO (createdAt) até a 1ª entrega na mesa. Só conta o que terminou hoje (fuso da loja).

type Mark = { status: string; createdAt: Date };
type OrderMarks = { createdAt: Date; history: Mark[] };

const firstAt = (history: Mark[], status: string, after?: Date) =>
  history.find((h) => h.status === status && (!after || h.createdAt >= after))?.createdAt ?? null;

/** Regra pura (testada): médias em segundos de quem terminou a etapa a partir de `since`. Histórico em ordem (seq). */
export function summarizeServiceTimes(orders: readonly OrderMarks[], since: Date): Omit<ServiceTimeSummary, "since"> {
  const prep: number[] = [];
  const serve: number[] = [];
  for (const o of orders) {
    const accepted = firstAt(o.history, SERVICE_TIME_MARKS.accepted);
    const ready = accepted ? firstAt(o.history, SERVICE_TIME_MARKS.ready, accepted) : null;
    if (accepted && ready && ready >= since) prep.push((ready.getTime() - accepted.getTime()) / 1000);
    const served = firstAt(o.history, SERVICE_TIME_MARKS.served, o.createdAt);
    if (served && served >= since) serve.push((served.getTime() - o.createdAt.getTime()) / 1000);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return { prepAvgSeconds: avg(prep), prepCount: prep.length, serveAvgSeconds: avg(serve), serveCount: serve.length };
}

export async function serviceTimeToday(storeId: string, now = new Date()): Promise<ServiceTimeSummary> {
  const since = startOfStoreDay(now, await storeTimeZone(storeId));
  const marks = [SERVICE_TIME_MARKS.accepted, SERVICE_TIME_MARKS.ready, SERVICE_TIME_MARKS.served];
  const orders = await prisma.order.findMany({
    where: {
      storeId,
      type: "MESA",
      status: { not: "CANCELADO" },
      statusHistory: { some: { status: { in: [SERVICE_TIME_MARKS.ready, SERVICE_TIME_MARKS.served] }, createdAt: { gte: since } } },
    },
    select: { createdAt: true, statusHistory: { where: { status: { in: marks } }, select: { status: true, createdAt: true }, orderBy: { seq: "asc" } } },
    take: 5000, // teto de segurança: um dia de salão nunca chega perto disso
  });
  return { since: since.toISOString(), ...summarizeServiceTimes(orders.map((o) => ({ createdAt: o.createdAt, history: o.statusHistory })), since) };
}
