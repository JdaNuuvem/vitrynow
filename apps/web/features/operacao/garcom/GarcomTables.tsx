"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { TABLE_STATUS_LABEL, type TableStatus } from "@meucardapio/shared-types";
import type { TeamUser } from "@/core/domain/users";
import { isResync } from "@/core/gateways/RealtimeGateway";
import { usePanelServices } from "@/core/services/PanelServices";
import { useCurrentAccess } from "@/core/session/useCurrentAccess";
import { tableDisplayName } from "@/features/loja/publicPaths";
import { Button } from "@/shared/design/components";
import { operationRequest } from "../storeOperations";

type Table = { id: string; label: string; active: boolean; status?: TableStatus; accountOrders?: number; waiter?: { id: string; name: string } | null };
export const tableOrderHref = (id: string) => `/dashboard/mesas/garcom?pedido=${encodeURIComponent(id)}`;
const memberLabel = (user: TeamUser) => user.displayName?.trim() || user.email.split("@")[0];

/** Mesas no Modo garçom: escolher a mesa para lançar o pedido e dizer quem atende (a taxa de serviço da conta é dessa pessoa). */
export function GarcomTables({ onlyMine }: { onlyMine: boolean }) {
  const { realtime, users } = usePanelServices();
  const { userId, role } = useCurrentAccess();
  const owner = role === "OWNER";
  const [tables, setTables] = useState<Table[] | null>(null);
  const [team, setTeam] = useState<TeamUser[]>([]);
  const [feePercent, setFeePercent] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const version = useRef(0);

  const load = useCallback(async () => {
    const current = ++version.current;
    const result = await operationRequest<{ tables?: Table[]; settings?: { tableEnabled?: boolean; serviceFeePercent?: number } }>("/api/tables").catch(() => null);
    if (current !== version.current || !result) return; // sem rede: o aviso da tela já diz
    if (!result.ok) return setError(result.error);
    setFeePercent(result.data.settings?.serviceFeePercent ?? 0);
    setTables(result.data.settings?.tableEnabled === false ? [] : (result.data.tables ?? []).filter((table) => table.active));
  }, []);
  useEffect(() => {
    void load();
    return () => { version.current += 1; };
  }, [load]);
  useEffect(() => realtime.subscribe((event) => {
    if (!event?.type || isResync(event) || event.type.startsWith("order.") || event.type.startsWith("table.")) void load();
  }), [realtime, load]);
  // Só o dono escolhe qualquer pessoa (e só ele pode ler a equipe).
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void users.list().then((result) => { if (active && result.ok) setTeam(result.data.users); });
    return () => { active = false; };
  }, [owner, users]);

  async function setWaiter(table: Table, waiter: string | null) {
    setBusyId(table.id);
    setError("");
    const result = await operationRequest(`/api/tables/${encodeURIComponent(table.id)}/waiter`, "POST", { userId: waiter });
    if (!result.ok) setError(result.error);
    await load();
    setBusyId(null);
  }

  if (!tables?.length && !error) return null;
  const shown = (tables ?? []).filter((table) => !onlyMine || table.waiter?.id === userId);
  return (
    <section className="garcom__section" aria-label="Mesas para atender">
      <div className="garcom__tables-head">
        <h2>Mesas</h2>
        <Link className="ds-button ds-button--primary" href={tableOrderHref("escolher")}>Novo pedido na mesa</Link>
      </div>
      <p className="garcom__hint">{feePercent > 0 ? `Os ${feePercent}% da conta ficam com o garçom da mesa. ` : ""}Quem lança o primeiro pedido numa mesa sem garçom passa a atendê-la.</p>
      {error && <p className="servir__notice" role="alert">{error}</p>}
      {tables && shown.length === 0 && <p className="garcom__hint">Nenhuma mesa sua agora. Toque em “Todas as mesas” para assumir uma.</p>}
      <ul className="servir__list">
        {shown.map((table) => {
          const name = tableDisplayName(table.label);
          const mine = !!userId && table.waiter?.id === userId;
          return (
            <li key={table.id} className="servir__item" data-mine={mine || undefined} aria-label={name}>
              <div className="servir__info">
                <p className="servir__title"><strong>{name}</strong>{table.status && <span className="servir__code">{TABLE_STATUS_LABEL[table.status]}</span>}</p>
                {owner ? (
                  <label className="garcom__waiter">Garçom
                    <select value={table.waiter?.id ?? ""} disabled={busyId !== null} aria-label={`Garçom da ${name}`} onChange={(event) => void setWaiter(table, event.target.value || null)}>
                      <option value="">Ninguém</option>
                      {table.waiter && !team.some((user) => user.id === table.waiter?.id) && <option value={table.waiter.id}>{table.waiter.name}</option>}
                      {team.map((user) => <option key={user.id} value={user.id}>{memberLabel(user)}</option>)}
                    </select>
                  </label>
                ) : <p className="servir__who">{mine ? "Sua mesa" : table.waiter ? `Garçom: ${table.waiter.name}` : "Sem garçom"}</p>}
              </div>
              <div className="garcom__actions">
                {!owner && mine && <Button busy={busyId === table.id} disabled={busyId !== null} onClick={() => void setWaiter(table, null)}>Largar mesa</Button>}
                {!owner && !table.waiter && userId && <Button busy={busyId === table.id} disabled={busyId !== null} onClick={() => void setWaiter(table, userId)}>Assumir mesa</Button>}
                <Link className="ds-button ds-button--secondary" href={tableOrderHref(table.id)} aria-label={`Fazer pedido na ${name}`}>Fazer pedido</Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
