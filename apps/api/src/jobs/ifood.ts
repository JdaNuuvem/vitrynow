import { JOB_LOCK_KEYS } from "./lockKeys";
import { claimWithLock } from "./lock";
import type { Job } from "./types";
import { ifoodClient } from "../modules/ifood/ifood.client";
import { claimIfoodEvents, pollIfoodEvents, processIfoodEvents } from "../modules/ifood/ifood.events";
import { claimIfoodOutbox, sendIfoodOutbox } from "../modules/ifood/ifood.outbox";
import { orderService } from "../modules/orders/orders.module";

// `ifood.poll`: GET /events:polling a cada 30 s (intervalo exigido pelo iFood; é o polling que mantém as lojas ONLINE lá).
// Grava os eventos e manda o ACK. Sem IFOOD_CLIENT_ID/SECRET o job não faz nada.
export const ifoodPollJob: Job = {
  name: "ifood.poll",
  everyMs: 30_000,
  lockKey: JOB_LOCK_KEYS["ifood.poll"],
  limit: 100,
  async runOnce({ now, db, log }) {
    const client = ifoodClient();
    if (!client) return { processed: 0 };
    // Duas instâncias consultando juntas recebem os mesmos eventos: o id do iFood como chave descarta o repetido.
    return { processed: await pollIfoodEvents(db, client, now, log) };
  },
};

// `ifood.sync`: processa os eventos gravados (cria o pedido, sincroniza status) e envia a fila de ações ao iFood.
export const ifoodSyncJob: Job = {
  name: "ifood.sync",
  everyMs: 5_000,
  lockKey: JOB_LOCK_KEYS["ifood.sync"],
  limit: 50,
  async runOnce({ now, db, log, limit }) {
    const client = ifoodClient();
    if (!client) return { processed: 0 };
    let processed = 0;
    // Um evento por pedido a cada rodada (a ordem importa): várias rodadas curtas esvaziam a fila de um pedido no mesmo tick.
    for (let round = 0; round < 10; round += 1) {
      const events = await claimWithLock(db, JOB_LOCK_KEYS["ifood.sync"], (tx) => claimIfoodEvents(tx, now, limit));
      if (!events.acquired || events.value.length === 0) break;
      const done = await processIfoodEvents(db, client, orderService, now, events.value, log);
      processed += done;
      if (done === 0) break; // tudo o que veio ficou para depois (ex.: detalhes ainda não disponíveis)
    }
    for (let round = 0; round < 10; round += 1) {
      const outbox = await claimWithLock(db, JOB_LOCK_KEYS["ifood.sync"], (tx) => claimIfoodOutbox(tx, now, limit));
      if (!outbox.acquired || outbox.value.length === 0) break;
      const sent = await sendIfoodOutbox(db, client, now, outbox.value);
      processed += sent;
      if (sent === 0) break;
    }
    return { processed };
  },
  async lagMs({ now, db }) {
    const oldest = await db.ifoodOutbox.aggregate({ where: { status: "PENDING" }, _min: { nextTryAt: true } });
    const due = oldest._min.nextTryAt;
    return due && due < now ? now.getTime() - due.getTime() : null;
  },
};
