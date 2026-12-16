import type { PrismaClient, WhatsAppTemplateKind } from "@meucardapio/db";
import { orderTrackingBaseUrl } from "../../lib/orderLink";
import { storeMenuUrl } from "../../lib/storeMenuUrl";
import { prismaAuditLogger } from "../../shared/audit";
import {
  GREETING_INTERVAL_MAX,
  GREETING_INTERVAL_MIN,
  renderTemplate,
  TEMPLATE_KINDS,
  TEMPLATES,
  templateProblem,
  VARIABLE_LABELS,
  type TemplateValues,
} from "./whatsappTemplates";

// Personalização do robô: lê e grava as mensagens da loja. Sem linha no banco = mensagem PADRÃO e LIGADA.
// Toda alteração vai para a auditoria ("todas as alterações são monitoradas").

export type ResolvedTemplate = { enabled: boolean; text: string; custom: boolean };

export async function loadTemplates(db: PrismaClient, storeId: string): Promise<Record<WhatsAppTemplateKind, ResolvedTemplate>> {
  const rows = await db.whatsAppTemplate.findMany({ where: { storeId } });
  const byKind = new Map(rows.map((row) => [row.kind, row]));
  return Object.fromEntries(
    TEMPLATE_KINDS.map((kind) => {
      const row = byKind.get(kind);
      return [kind, { enabled: row?.enabled ?? true, text: row?.text ?? TEMPLATES[kind].defaultText, custom: Boolean(row?.text) }];
    }),
  ) as Record<WhatsAppTemplateKind, ResolvedTemplate>;
}

/** Texto final de um tipo para a loja, ou null se a loja desligou esse tipo. */
export async function renderForStore(db: PrismaClient, storeId: string, kind: WhatsAppTemplateKind, values: TemplateValues): Promise<string | null> {
  const row = await db.whatsAppTemplate.findUnique({ where: { storeId_kind: { storeId, kind } } });
  if (row && !row.enabled) return null;
  const text = renderTemplate(row?.text ?? TEMPLATES[kind].defaultText, values);
  return text || null;
}

/** Valores de exemplo para a prévia do painel. */
function sampleValues(store: { name: string; slug: string }): TemplateValues {
  const menu = storeMenuUrl({ slug: store.slug });
  return {
    nome: "Maria",
    loja: store.name,
    pedido: "#0042",
    link_cardapio: menu,
    link_pedido: `${orderTrackingBaseUrl(store.slug)}/…`,
    motivo: "Item indisponível no momento.",
    quando_abre: "Abrimos hoje às 18:00.",
  };
}

export async function messagesView(db: PrismaClient, storeId: string) {
  const store = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true, slug: true, whatsappGreetingIntervalMinutes: true } });
  const templates = await loadTemplates(db, storeId);
  const sample = sampleValues(store);
  return {
    greetingIntervalMinutes: store.whatsappGreetingIntervalMinutes,
    variables: Object.entries(VARIABLE_LABELS).map(([key, label]) => ({ key, label })),
    items: TEMPLATE_KINDS.map((kind) => {
      const info = TEMPLATES[kind];
      const current = templates[kind];
      return {
        kind,
        label: info.label,
        hint: info.hint,
        trigger: info.trigger,
        enabled: current.enabled,
        custom: current.custom,
        text: current.custom ? current.text : null,
        defaultText: info.defaultText,
        variables: info.variables,
        preview: renderTemplate(current.text, sample),
        defaultPreview: renderTemplate(info.defaultText, sample),
      };
    }),
  };
}

export class TemplateInputError extends Error {}

/** Liga/desliga e troca o texto de um tipo. text null = volta ao padrão. Audita o que mudou (sem gravar o texto inteiro). */
export async function updateTemplate(db: PrismaClient, actor: { storeId: string; userId: string }, kind: WhatsAppTemplateKind, input: { enabled: boolean; text: string | null }) {
  const text = input.text === null ? null : input.text.replace(/\r\n?/g, "\n").trim();
  if (text !== null) {
    const problem = templateProblem(kind, text);
    if (problem) throw new TemplateInputError(problem);
  }
  const custom = text !== null && text !== TEMPLATES[kind].defaultText ? text : null;
  const before = await db.whatsAppTemplate.findUnique({ where: { storeId_kind: { storeId: actor.storeId, kind } } });
  await db.whatsAppTemplate.upsert({
    where: { storeId_kind: { storeId: actor.storeId, kind } },
    create: { storeId: actor.storeId, kind, enabled: input.enabled, text: custom },
    update: { enabled: input.enabled, text: custom },
  });
  prismaAuditLogger.log({
    storeId: actor.storeId,
    userId: actor.userId,
    action: "whatsapp.message_updated",
    targetType: "Store",
    targetId: actor.storeId,
    metadata: {
      kind,
      enabled: input.enabled,
      enabledChanged: (before?.enabled ?? true) !== input.enabled,
      textChanged: (before?.text ?? null) !== custom,
      restoredDefault: custom === null && (before?.text ?? null) !== null,
    },
  });
}

export async function updateGreetingInterval(db: PrismaClient, actor: { storeId: string; userId: string }, minutes: number) {
  if (!Number.isInteger(minutes) || minutes < GREETING_INTERVAL_MIN || minutes > GREETING_INTERVAL_MAX) {
    throw new TemplateInputError(`Use um intervalo entre ${GREETING_INTERVAL_MIN} e ${GREETING_INTERVAL_MAX} minutos.`);
  }
  const before = await db.store.findUniqueOrThrow({ where: { id: actor.storeId }, select: { whatsappGreetingIntervalMinutes: true } });
  await db.store.update({ where: { id: actor.storeId }, data: { whatsappGreetingIntervalMinutes: minutes } });
  prismaAuditLogger.log({
    storeId: actor.storeId,
    userId: actor.userId,
    action: "whatsapp.greeting_interval_updated",
    targetType: "Store",
    targetId: actor.storeId,
    metadata: { from: before.whatsappGreetingIntervalMinutes, to: minutes },
  });
}
