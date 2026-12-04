import { joinedSeats } from "@meucardapio/shared-types";
import type { SalaoTable } from "./types";

// JUNTAR MESAS na tela: a API diz quem é a principal (`joinedToId`); aqui só agrupamos para desenhar UMA mesa comprida
// e mostrar UMA conta. Mesa sozinha = grupo de 1.

export type TableGroup = {
  leader: SalaoTable;
  /** A principal primeiro, as juntadas na ordem do número. */
  tables: SalaoTable[];
  label: string;
  seats: number;
  accountCents: number;
};

const byLabel = (a: SalaoTable, b: SalaoTable) => a.label.localeCompare(b.label, "pt-BR", { numeric: true });

/** Grupos das mesas recebidas. Juntada cuja principal não veio na lista (outro setor) aparece sozinha. */
export function groupTables(tables: readonly SalaoTable[]): TableGroup[] {
  const ids = new Set(tables.map((t) => t.id));
  const members = new Map<string, SalaoTable[]>();
  for (const t of tables) {
    if (t.joinedToId && ids.has(t.joinedToId)) members.set(t.joinedToId, [...(members.get(t.joinedToId) ?? []), t]);
  }
  return tables
    .filter((t) => !t.joinedToId || !ids.has(t.joinedToId))
    .map((leader) => {
      const all = [leader, ...(members.get(leader.id) ?? []).sort(byLabel)];
      return {
        leader,
        tables: all,
        label: all.map((t) => t.label).join(" + "),
        seats: all.length > 1 ? joinedSeats(all.map((t) => t.layout.seats)) : leader.layout.seats,
        accountCents: all.reduce((sum, t) => sum + t.accountCents, 0),
      };
    });
}

/** Grupo de uma mesa (pela principal ou por uma juntada). */
export function groupOf(groups: readonly TableGroup[], tableId: string): TableGroup | null {
  return groups.find((g) => g.tables.some((t) => t.id === tableId)) ?? null;
}

/**
 * Mesas que dá para juntar com o grupo: ativas, sozinhas (nem juntadas nem principal de outro grupo), da mais perto para a
 * mais longe da principal.
 */
export function joinCandidates(groups: readonly TableGroup[], group: TableGroup): SalaoTable[] {
  const { posX, posZ } = group.leader.layout;
  const dist = (t: SalaoTable) => Math.hypot(t.layout.posX - posX, t.layout.posZ - posZ);
  return groups
    .filter((g) => g !== group && g.tables.length === 1 && g.leader.active && !g.leader.joinedToId)
    .map((g) => g.leader)
    .sort((a, b) => dist(a) - dist(b) || byLabel(a, b));
}
