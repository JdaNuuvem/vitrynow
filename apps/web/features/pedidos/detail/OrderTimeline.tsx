"use client";

import { CANCEL_REQUEST_KITCHEN_LABELS, REMAKE_REASON_LABELS, TABLE_MOVE_REASON_LABELS, UNDO_REASON_LABELS, type OrderTimelineEntry } from "@meucardapio/shared-types";
import { statusLabel } from "@/core/domain/orderLabels";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { CANCEL_REASONS } from "../cancelReasons";

// P1 (auditoria de exceções): a linha do tempo do pedido no detalhe. Cada mudança com hora, o que aconteceu, quem fez e o motivo.
// Quem fez: o nome de exibição na equipe, quando existe, e sempre o papel; o e-mail nunca aparece (o servidor nem manda).

export type TimelineLine = { key: string; at: string; what: string; who: string; reason: string | null; tone: "normal" | "undo" | "cancel" };

function whatOf(entry: OrderTimelineEntry, index: number): string {
  if (entry.kind === "CANCEL") return "Cancelado";
  // P7: pedido de cancelamento, resposta da cozinha e recusa (a aprovação é o próprio "Cancelado").
  if (entry.kind === "CANCEL_REQUEST") return "Pediu o cancelamento";
  if (entry.kind === "CANCEL_REQUEST_KITCHEN") {
    const answer = (CANCEL_REQUEST_KITCHEN_LABELS as Record<string, string>)[entry.reasonCode ?? ""];
    return answer ? `Cozinha respondeu: ${answer}` : "Cozinha respondeu";
  }
  if (entry.kind === "CANCEL_REQUEST_REJECTED") return "Pedido de cancelamento recusado";
  // P6: item cancelado ou itens acrescentados depois do pedido feito (`item` = "1× Pizza" ou a lista acrescentada).
  if (entry.kind === "ITEM_CANCEL") return entry.item ? `Item cancelado: ${entry.item}` : "Item cancelado";
  if (entry.kind === "ITEM_ADD") return entry.item ? `Acrescentou: ${entry.item}` : "Acrescentou itens";
  // P9: o pedido mudou de mesa (`item` = "01 → 05").
  if (entry.kind === "TABLE_MOVE") return entry.item ? `Mudou de mesa: ${entry.item}` : "Mudou de mesa";
  // P10: pratos mandados refazer (`item` = "1× Pizza"); o pedido voltou para "Em preparo".
  if (entry.kind === "REMAKE") return entry.item ? `Refazer: ${entry.item}` : "Mandou refazer";
  if (entry.kind === "UNDO") return `Desfeito: voltou para ${statusLabel(entry.status)}`;
  if (index === 0 && entry.status === "PENDENTE") return "Pedido recebido";
  return entry.kind === "SYSTEM" ? `${statusLabel(entry.status)} (automático)` : statusLabel(entry.status);
}

function whoOf(entry: OrderTimelineEntry): string {
  if (entry.byRole === "OWNER") return entry.by ? `${entry.by} (dono)` : "Dono";
  if (entry.byRole === "STAFF") return entry.by ? `${entry.by} (equipe)` : "Equipe";
  if (entry.source === "CUSTOMER") return "Cliente";
  if (entry.source === "PANEL") return "Painel";
  return "Sistema";
}

function reasonOf(entry: OrderTimelineEntry): string | null {
  if (entry.kind === "CANCEL_REQUEST_KITCHEN" || entry.kind === "ITEM_ADD") return null; // a resposta / os itens já estão no "o que aconteceu"
  if (entry.kind === "CANCEL_REQUEST_REJECTED") return entry.reasonText ?? null;
  const label =
    entry.kind === "UNDO"
      ? (UNDO_REASON_LABELS as Record<string, string>)[entry.reasonCode ?? ""] ?? null
      : entry.kind === "TABLE_MOVE"
        ? (TABLE_MOVE_REASON_LABELS as Record<string, string>)[entry.reasonCode ?? ""] ?? null
        : entry.kind === "REMAKE"
          ? (REMAKE_REASON_LABELS as Record<string, string>)[entry.reasonCode ?? ""] ?? null
          : CANCEL_REASONS.find((reason) => reason.code === entry.reasonCode)?.label ?? null;
  if (label && entry.reasonText) return `${label} · ${entry.reasonText}`;
  return label ?? entry.reasonText ?? null;
}

export function timelineLines(entries: OrderTimelineEntry[], formatAt: (iso: string, withDay: boolean) => string): TimelineLine[] {
  const firstDay = entries[0] ? formatAt(entries[0].at, true).slice(0, 5) : "";
  return entries.map((entry, index) => {
    const withDay = formatAt(entry.at, true).slice(0, 5) !== firstDay;
    return {
      key: `${index}-${entry.at}`,
      at: formatAt(entry.at, withDay),
      what: whatOf(entry, index),
      who: whoOf(entry),
      reason: reasonOf(entry),
      tone: entry.kind === "CANCEL" || entry.kind === "ITEM_CANCEL" ? "cancel" : entry.kind === "UNDO" || entry.kind === "REMAKE" ? "undo" : "normal",
    };
  });
}

export function OrderTimeline({ entries }: { entries: OrderTimelineEntry[] }) {
  const timeZone = useStoreTimezone();
  if (entries.length === 0) return null;
  const formatAt = (iso: string, withDay: boolean) =>
    formatInStoreTimezone(iso, timeZone, withDay ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
  const lines = timelineLines(entries, formatAt);
  return (
    <div className="pedido-detalhe">
      <section aria-labelledby="det-historico">
        <h3 id="det-historico">Histórico do pedido</h3>
        <ol className="pedido-timeline">
          {lines.map((line) => (
            <li key={line.key} data-tone={line.tone}>
              <span className="pedido-timeline__at">{line.at}</span>
              <span>
                <strong>{line.what}</strong> · {line.who}
                {line.reason && <span className="pedido-timeline__reason">Motivo: {line.reason}</span>}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
