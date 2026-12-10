import { processOutbox, purgeOldWhatsApp } from "../modules/whatsapp/outbox";
import { JOB_LOCK_KEYS } from "./lockKeys";
import type { Job } from "./types";

// API-41 etapa 1: envia a fila do robô de WhatsApp (o envio logo após enfileirar cobre o caso comum; este job cobre
// as novas tentativas, o que ficou para trás num reinício e a limpeza de 30 dias). A reserva de cada linha é no
// próprio UPDATE (outbox.ts), então rodar junto com o envio imediato nunca manda duas vezes.
let lastPurgeAt = 0;
export const whatsappOutboxJob: Job = {
  name: "whatsapp.outbox",
  everyMs: 5_000,
  lockKey: JOB_LOCK_KEYS["whatsapp.outbox"],
  limit: 50,
  async runOnce({ db, now, limit }) {
    const { processed } = await processOutbox({ db, now, limit });
    if (now.getTime() - lastPurgeAt > 60 * 60_000) {
      lastPurgeAt = now.getTime();
      await purgeOldWhatsApp(db, now);
    }
    return { processed };
  },
  async lagMs({ db, now }) {
    const oldest = await db.whatsAppOutbox.findFirst({ where: { status: "PENDING", availableAt: { lte: now } }, orderBy: { availableAt: "asc" }, select: { availableAt: true } });
    return oldest ? now.getTime() - oldest.availableAt.getTime() : null;
  },
};
