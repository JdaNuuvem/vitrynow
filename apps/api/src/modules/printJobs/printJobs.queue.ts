import type { Prisma } from "@meucardapio/db";
import type { TicketAlteration } from "@meucardapio/shared-types";
import { dedupeKeyFor, DEFAULT_MAX_ATTEMPTS } from "../../lib/printJobs";

// Operações da fila que acontecem DENTRO de outras transações (criar o pedido, aprovar o pagamento, cancelar).
// Recebem o cliente da transação, então o job nasce (ou é cancelado) junto do pedido: nunca pedido sem tíquete,
// nunca tíquete de pedido que não existe. Idempotentes por `dedupeKey` (1 job por pedido e tipo).

type Tx = Pick<Prisma.TransactionClient, "printJob" | "store" | "$executeRaw">;

// Lock consultivo da loja em modo COMPARTILHADO: a troca de modo o pede em modo EXCLUSIVO. ORDEM ÚNICA DE TRAVAS NO SISTEMA:
// lock da loja → Pedido → Pagamento. Quem vai criar/cancelar job de impressão (cancelamento, saga de estorno) o toma ANTES de qualquer
// linha de pedido ou pagamento; senão a troca (que segura o lock exclusivo e atualiza pedido/job na reconciliação) forma um ciclo e o
// Postgres aborta um dos dois com 40P01. Re-entrante na mesma transação (tomar de novo é inofensivo).
export async function lockPrintMode(tx: Pick<Prisma.TransactionClient, "$executeRaw">, storeId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${"printmode:" + storeId}))`;
}

// Tíquete original do pedido (ORDER_KITCHEN). Devolve true se CRIOU (quem chama publica `print.available` depois do commit).
// Com o comprovante automático ligado (e a loja em QUEUE), nasce também o ORDER_CUSTOMER_RECEIPT na mesma transação.
export async function enqueueOrderTicket(tx: Tx & Pick<Prisma.TransactionClient, "order">, order: { id: string; storeId: string }): Promise<boolean> {
  const created = await tx.printJob.createMany({
    data: [
      {
        storeId: order.storeId,
        orderId: order.id,
        kind: "ORDER_KITCHEN",
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
        dedupeKey: dedupeKeyFor(order.id, "ORDER_KITCHEN"),
      },
    ],
    skipDuplicates: true,
  });
  // Comprovante do cliente junto com o pedido: só se o dono ligou a opção E a loja está no modo QUEUE (no LEGACY ninguém consome jobs).
  if (created.count === 1) {
    const store = await tx.store.findUnique({ where: { id: order.storeId }, select: { printMode: true, printCustomerReceipt: true } });
    const wanted =
      store?.printMode === "QUEUE" &&
      (store.printCustomerReceipt === "ALWAYS" ||
        (store.printCustomerReceipt === "DELIVERY" && (await tx.order.findUnique({ where: { id: order.id }, select: { type: true } }))?.type === "DELIVERY"));
    if (wanted) {
      await tx.printJob.createMany({
        data: [
          {
            storeId: order.storeId,
            orderId: order.id,
            kind: "ORDER_CUSTOMER_RECEIPT",
            maxAttempts: DEFAULT_MAX_ATTEMPTS,
            dedupeKey: dedupeKeyFor(order.id, "ORDER_CUSTOMER_RECEIPT"),
          },
        ],
        skipDuplicates: true,
      });
    }
  }
  return created.count === 1;
}

// Pedido cancelado: o que ainda NÃO começou a imprimir deixa de ser entregue (CANCELED). Roda na transação do cancelamento.
export async function cancelPendingTickets(tx: Tx, order: { id: string; storeId: string }): Promise<number> {
  const canceled = await tx.printJob.updateMany({
    where: { storeId: order.storeId, orderId: order.id, kind: { in: ["ORDER_KITCHEN", "ORDER_REPRINT", "ORDER_CUSTOMER_RECEIPT"] }, status: { in: ["PENDING", "STALE"] } },
    data: { status: "CANCELED" },
  });
  return canceled.count;
}

// Depois do commit do cancelamento: se algum tíquete do pedido já saiu (ou está saindo agora), manda o AVISO de
// cancelamento para a cozinha. Idempotente. Devolve true se criou o aviso.
export async function enqueueCancelNoticeIfPrinted(tx: Tx, order: { id: string; storeId: string }): Promise<boolean> {
  // No modo LEGACY ninguém consome jobs: um aviso criado aqui ficaria parado e sairia, velho, na hora da virada. O legado já
  // tem o evento order.cancel_notice; o job só nasce com a loja em QUEUE.
  // PRÉ-CONDIÇÃO: o chamador já tomou `lockPrintMode(tx, storeId)` como a PRIMEIRA instrução da transação (o cancelamento do painel/cliente/
  // sistema e a Tx 2 do estorno o fazem; há teste de varredura). NÃO tome o lock aqui dentro: nesse ponto o pedido e os jobs já estão
  // travados e a troca de modo (lock exclusivo, atualiza as mesmas linhas) forma um ciclo ⇒ deadlock 40P01. Com o lock já tomado no começo,
  // ou o cancelamento termina antes da virada, ou espera por ela e LÊ o modo novo.
  const store = await tx.store.findUnique({ where: { id: order.storeId }, select: { printMode: true } });
  if (store?.printMode !== "QUEUE") return false;
  const out = await tx.printJob.findFirst({
    where: { storeId: order.storeId, orderId: order.id, kind: { in: ["ORDER_KITCHEN", "ORDER_REPRINT"] }, status: { in: ["PRINTED", "CLAIMED"] } },
    select: { id: true },
  });
  if (!out) return false;
  const created = await tx.printJob.createMany({
    data: [
      {
        storeId: order.storeId,
        orderId: order.id,
        kind: "ORDER_CANCEL_NOTICE",
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
        dedupeKey: dedupeKeyFor(order.id, "ORDER_CANCEL_NOTICE"),
      },
    ],
    skipDuplicates: true,
  });
  return created.count === 1;
}

// P6 (auditoria de exceções, D6): item cancelado ou acrescentado DEPOIS que a cozinha recebeu o tíquete. Sai um tíquete de ALTERAÇÃO
// (ORDER_REPRINT com `alteration`: só a cozinha, sem número de 2ª via) com o que saiu, o que entrou e o pedido como ficou. Tíquete ainda
// na fila (PENDING) não precisa: ele é montado na hora de imprimir, já com os itens novos. Só no modo QUEUE (no LEGACY o painel avisa).
// PRÉ-CONDIÇÃO: o chamador tomou `lockPrintMode(tx, storeId)` como a PRIMEIRA instrução da transação (mesma regra do aviso de cancelamento).
export async function enqueueAlterationIfPrinted(tx: Tx, order: { id: string; storeId: string }, alteration: TicketAlteration): Promise<boolean> {
  const store = await tx.store.findUnique({ where: { id: order.storeId }, select: { printMode: true } });
  if (store?.printMode !== "QUEUE") return false;
  const out = await tx.printJob.findFirst({
    where: { storeId: order.storeId, orderId: order.id, kind: { in: ["ORDER_KITCHEN", "ORDER_REPRINT"] }, status: { in: ["PRINTED", "CLAIMED"] } },
    select: { id: true },
  });
  if (!out) return false;
  await tx.printJob.create({
    data: { storeId: order.storeId, orderId: order.id, kind: "ORDER_REPRINT", maxAttempts: DEFAULT_MAX_ATTEMPTS, alteration },
    select: { id: true },
  });
  return true;
}
