import { randomUUID } from "node:crypto";
import { prisma, type PrismaClient, type WhatsAppOutboxKind } from "@meucardapio/db";
import { evolutionConfig, sendEvolutionText, whatsappInstanceOf } from "./evolution";

// API-41 etapa 1: FILA do robô de WhatsApp. Toda mensagem automática entra aqui (enqueueWhatsApp) e sai por
// processOutbox — chamado pelo job whatsapp.outbox e, para não esperar o próximo tick, logo depois de enfileirar.
//
// Garantias:
// - ORDEM por conversa: só a mensagem PENDENTE mais antiga de cada (loja, número) pode sair; a seguinte espera.
// - SEM ENVIO DUPLO: a mensagem é "reservada" (availableAt vai para daqui a LEASE_MS) no mesmo UPDATE que a escolhe;
//   dois processos ao mesmo tempo nunca pegam a mesma linha. A reserva é renovada antes de CADA envio e `attempts` é a senha dela:
//   se venceu e outro processo pegou (ou o pedido foi cancelado), este não envia.
// - NOVA TENTATIVA espaçada (BACKOFF_MS) até OUTBOX_MAX_ATTEMPTS; depois fica FAILED (aparece no histórico).
// - AVISO VELHO NÃO SAI: aviso de pedido com mais de ORDER_STATUS_STALE_MS (e saudação com mais de WELCOME_STALE_MS) vira SKIPPED.
// - LOJAS INDEPENDENTES: cada loja é enviada em paralelo; a primeira falha de uma loja devolve o resto dela à fila (número desconectado
//   não segura as outras lojas nem gasta as tentativas das mensagens que nem foram tentadas).
// - SEM DUPLICAR: dedupeKey única (ex.: "order:<id>:CONFIRMADO").

export const OUTBOX_MAX_ATTEMPTS = 6;
const BACKOFF_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
const LEASE_MS = 2 * 60_000;
export const ORDER_STATUS_STALE_MS = 2 * 60 * 60_000;
export const WELCOME_STALE_MS = 30 * 60_000;
export const OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60_000;

export type OutboxInput = { storeId: string; to: string; kind: WhatsAppOutboxKind; orderId?: string | null; dedupeKey: string; text: string };

/** Enfileira (idempotente pela dedupeKey) e já tenta enviar. Retorna se entrou uma mensagem nova. Nunca lança. */
export async function enqueueWhatsApp(db: PrismaClient, input: OutboxInput): Promise<boolean> {
  try {
    // Datas pelo relógio da API (o mesmo que processOutbox usa): o DEFAULT now() do banco pode estar adiantado e
    // deixar a mensagem "no futuro", fora do envio imediato.
    const at = new Date();
    const result = await db.whatsAppOutbox.createMany({ data: [{ ...input, orderId: input.orderId ?? null, availableAt: at, createdAt: at }], skipDuplicates: true });
    if (result.count > 0) kickOutbox(db);
    return result.count > 0;
  } catch (error) {
    console.warn(`[whatsapp] não foi possível enfileirar (${input.kind}, loja ${input.storeId}):`, error instanceof Error ? error.message : String(error));
    return false;
  }
}

let kicking: Promise<unknown> | null = null;
/** Processa a fila agora (fire-and-forget). Uma rodada por vez neste processo; o job cobre o resto. */
export function kickOutbox(db: PrismaClient = prisma): void {
  if (kicking) return;
  kicking = processOutbox({ db, now: new Date(), limit: 20 })
    .catch((error) => console.warn("[whatsapp] fila:", error instanceof Error ? error.message : String(error)))
    .finally(() => {
      kicking = null;
    });
}

/** Para os testes: espera a rodada em andamento (se houver). */
export async function __waitOutboxForTests(): Promise<void> {
  while (kicking) await kicking;
}

type Claimed = { id: string; storeId: string; to: string; kind: WhatsAppOutboxKind; text: string; attempts: number; createdAt: Date };

/** Uma rodada da fila: reserva até `limit` cabeças de conversa vencidas e envia. Retorna quantas tratou. */
export async function processOutbox({ db, now, limit }: { db: PrismaClient; now: Date; limit: number }): Promise<{ processed: number }> {
  const lease = new Date(now.getTime() + LEASE_MS);
  // Cabeça = PENDING mais antiga de cada (loja, número). Só a cabeça vencida é reservada: a ordem por conversa nunca inverte.
  const claimed = await db.$queryRaw<Claimed[]>`
    WITH heads AS (
      SELECT DISTINCT ON ("storeId", "to") "id", "availableAt"
        FROM "WhatsAppOutbox" WHERE "status" = 'PENDING'
       ORDER BY "storeId", "to", "createdAt", "id"
    ), pick AS (
      SELECT "id" FROM heads WHERE "availableAt" <= ${now} ORDER BY "availableAt" LIMIT ${limit}
    )
    UPDATE "WhatsAppOutbox" o SET "availableAt" = ${lease}, "attempts" = o."attempts" + 1
     WHERE o."id" IN (SELECT "id" FROM pick) AND o."status" = 'PENDING' AND o."availableAt" <= ${now}
    RETURNING o."id", o."storeId", o."to", o."kind", o."text", o."attempts", o."createdAt"`;

  const startedAt = Date.now();
  const clock = () => new Date(now.getTime() + (Date.now() - startedAt));
  const byStore = new Map<string, Claimed[]>();
  for (const row of claimed) byStore.set(row.storeId, [...(byStore.get(row.storeId) ?? []), row]);
  await Promise.all([...byStore.values()].map((rows) => deliverStore(db, rows, clock)));
  return { processed: claimed.length };
}

async function deliverStore(db: PrismaClient, rows: Claimed[], clock: () => Date): Promise<void> {
  for (const [index, row] of rows.entries()) {
    const held = await db.whatsAppOutbox.updateMany({ where: { id: row.id, status: "PENDING", attempts: row.attempts }, data: { availableAt: new Date(clock().getTime() + LEASE_MS) } });
    if (held.count !== 1) continue; // a reserva venceu e outro pegou, ou o pedido foi cancelado enquanto esperava
    if (await deliver(db, row, clock())) continue;
    for (const rest of rows.slice(index + 1)) {
      await db.whatsAppOutbox.updateMany({
        where: { id: rest.id, status: "PENDING", attempts: rest.attempts },
        data: { availableAt: new Date(clock().getTime() + BACKOFF_MS[0]), attempts: { decrement: 1 } },
      });
    }
    return;
  }
}

/** Envia uma mensagem já reservada. Retorna false quando o WhatsApp da loja falhou (não adianta seguir com as outras agora). */
async function deliver(db: PrismaClient, row: Claimed, now: Date): Promise<boolean> {
  const finish = (data: { status: "SENT" | "FAILED" | "SKIPPED"; lastError?: string | null; providerMessageId?: string | null }) =>
    db.whatsAppOutbox.update({ where: { id: row.id }, data: { ...data, sentAt: data.status === "SENT" ? now : null } });

  if (row.kind === "ORDER_STATUS" && now.getTime() - row.createdAt.getTime() > ORDER_STATUS_STALE_MS) {
    await finish({ status: "SKIPPED", lastError: "Aviso vencido: o pedido já andou e a mensagem não faz mais sentido." });
    return true;
  }
  if (row.kind === "WELCOME" && now.getTime() - row.createdAt.getTime() > WELCOME_STALE_MS) {
    await finish({ status: "SKIPPED", lastError: "Saudação vencida: o cliente escreveu há muito tempo." });
    return true;
  }
  if (!evolutionConfig()) {
    await finish({ status: "SKIPPED", lastError: "Robô de WhatsApp não configurado no servidor." });
    return true;
  }
  const store = await db.store.findUnique({ where: { id: row.storeId }, select: { slug: true } });
  if (!store) {
    await finish({ status: "SKIPPED", lastError: "Loja não encontrada." });
    return true;
  }
  const result = await sendEvolutionText({ instance: whatsappInstanceOf(store.slug), to: row.to, text: row.text });
  if (result.ok) {
    await finish({ status: "SENT", lastError: null, providerMessageId: result.providerMessageId ?? null });
    return true;
  }
  if (result.notOnWhatsApp) {
    await finish({ status: "FAILED", lastError: "Este número não tem WhatsApp." });
    return true;
  }
  if (row.attempts >= OUTBOX_MAX_ATTEMPTS) {
    await finish({ status: "FAILED", lastError: "O WhatsApp não respondeu depois de várias tentativas." });
    return false;
  }
  const wait = BACKOFF_MS[Math.min(row.attempts - 1, BACKOFF_MS.length - 1)];
  await db.whatsAppOutbox.update({ where: { id: row.id }, data: { availableAt: new Date(now.getTime() + wait), lastError: "Falha ao enviar; nova tentativa agendada." } });
  return false;
}

/**
 * O eco de uma mensagem do PRÓPRIO robô (fromMe) não é resposta da equipe. O eco traz o mesmo id (key.id) que a Evolution
 * devolveu no envio: quando os dois ids são conhecidos, só o id decide. Assim a equipe que responde à mão logo depois de
 * um aviso do robô continua contando como equipe. A janela de tempo fica para o que não dá para comparar pelo id.
 */
export async function isRobotEcho(db: PrismaClient, storeId: string, to: string, providerMessageId: string | null, now: Date): Promise<boolean> {
  const recent = new Date(now.getTime() - 2 * 60_000);
  const hit = await db.whatsAppOutbox.findFirst({
    where: {
      storeId,
      to,
      OR: [
        ...(providerMessageId ? [{ providerMessageId }] : []),
        // Acabou de sair e não dá para comparar o id (a Evolution não devolveu o do envio, ou o eco veio sem id).
        { status: "SENT" as const, sentAt: { gte: recent }, ...(providerMessageId ? { providerMessageId: null } : {}) },
        // Envio em andamento: o eco pode chegar antes de gravarmos o id.
        { status: "PENDING" as const, attempts: { gt: 0 }, availableAt: { gte: now } },
      ],
    },
    select: { id: true },
  });
  return hit !== null;
}

/**
 * Envio feito FORA da fila (o "Enviar teste" do painel) fica registrado como enviado: sem isso, o eco dele parece a equipe
 * respondendo e o robô deixa de responder aquele número por HUMAN_QUIET_MS (o dono testava a saudação e nada vinha).
 * Nunca lança.
 */
export async function recordDirectSend(
  db: PrismaClient,
  input: { storeId: string; to: string; text: string; providerMessageId: string | null },
  now: Date = new Date(),
): Promise<void> {
  try {
    await db.whatsAppOutbox.create({
      data: {
        storeId: input.storeId,
        to: input.to,
        kind: "WELCOME",
        dedupeKey: `direct:${input.storeId}:${input.to}:${randomUUID()}`,
        text: input.text,
        status: "SENT",
        attempts: 1,
        availableAt: now,
        createdAt: now,
        sentAt: now,
        providerMessageId: input.providerMessageId,
      },
    });
  } catch (error) {
    console.warn(`[whatsapp] envio direto da loja ${input.storeId} não foi registrado:`, error instanceof Error ? error.message : String(error));
  }
}

/** Limpeza (LGPD): mensagens finalizadas e conversas paradas há mais de 30 dias saem do banco. */
export async function purgeOldWhatsApp(db: PrismaClient, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - OUTBOX_RETENTION_MS);
  const [messages, contacts] = await Promise.all([
    db.whatsAppOutbox.deleteMany({ where: { status: { in: ["SENT", "FAILED", "SKIPPED"] }, createdAt: { lt: cutoff } } }),
    db.whatsAppContact.deleteMany({ where: { updatedAt: { lt: cutoff } } }),
  ]);
  return messages.count + contacts.count;
}
