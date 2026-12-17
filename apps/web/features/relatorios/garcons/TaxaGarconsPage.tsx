"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { operationRequest } from "@/features/operacao/storeOperations";
import { Button, DataTable, PageHeading, Panel, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { DateRangeFilter } from "../components/DateRangeFilter";
import { toDateInput, toReportRange, type DateRange } from "../dateRange";
import "../relatorios.css";
import "./garcons.css";

type Person = { id: string; name: string };
export type WaiterFees = {
  totalCents: number;
  waiters: (Person & { inTeam: boolean; feeCents: number; accounts: number })[];
  unassigned: { feeCents: number; accounts: number };
  team: Person[];
  accounts: { id: string; receivedAt: string; tableLabel: string; subtotalCents: number; feeCents: number; waiter: Person | null }[];
  accountsTotal: number;
};
const DAY_MS = 86_400_000;
const accountsText = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;

// TAXA DOS GARÇONS (só o dono): os 10% das contas de mesa, somados por quem atendia a mesa no fechamento. O dono corrige conta por conta.
export function TaxaGarconsPage() {
  const timeZone = useStoreTimezone();
  const [range, setRange] = useState<DateRange>(() => { const today = toDateInput(new Date(), timeZone); return { from: today, to: today }; });
  const [data, setData] = useState<WaiterFees | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const version = useRef(0);

  const load = useCallback(async () => {
    const current = ++version.current;
    const { from, to } = toReportRange(range, timeZone);
    if (!Number.isFinite(+from) || !Number.isFinite(+to) || from > to) {
      setLoading(false);
      setData(null);
      return setError("Informe um período com a data inicial anterior ou igual à final.");
    }
    setLoading(true);
    setError("");
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    const result = await operationRequest<WaiterFees>(`/api/reports/waiter-fees?${query}`).catch(() => null);
    if (current !== version.current) return;
    setLoading(false);
    if (result?.ok) return setData(result.data);
    setData(null);
    setError(result?.error || "Não foi possível carregar a taxa dos garçons.");
  }, [range, timeZone]);
  useEffect(() => {
    void load();
    return () => { version.current += 1; };
  }, [load]);

  async function correct(id: string, userId: string | null) {
    setSaving(id);
    setSaveError("");
    const result = await operationRequest(`/api/receipts/${encodeURIComponent(id)}/waiter`, "PATCH", { userId }).catch(() => null);
    if (!result?.ok) setSaveError(result?.error || "Não foi possível salvar. Tente de novo.");
    else await load();
    setSaving(null);
  }

  const now = Date.now();
  const today = toDateInput(new Date(now), timeZone);
  const periods = [1, 7, 30].map((days) => ({ days, from: toDateInput(new Date(now - (days - 1) * DAY_MS), timeZone), to: today }));

  return (
    <main className="relatorios garcons">
      <PageHeading title="Taxa dos garçons" description="A taxa de serviço das contas de mesa, somada para quem atendia a mesa quando a conta foi fechada." />
      <section aria-label="Período" className="relatorios__period">
        <div className="relatorios__presets" role="group" aria-label="Período rápido">
          {periods.map(({ days, from, to }) => <Button key={days} aria-pressed={range.from === from && range.to === to} onClick={() => setRange({ from, to })}>
            {days === 1 ? "Hoje" : `Últimos ${days} dias`}
          </Button>)}
        </div>
        <DateRangeFilter range={range} onChange={setRange} />
        <button type="button" className="relatorios__control" onClick={() => void load()} disabled={loading}>{loading ? "Atualizando…" : "Atualizar"}</button>
      </section>

      {error && <StateMessage title="Não deu para mostrar" tone="danger">{error}</StateMessage>}
      {!data && loading && <StateMessage title="Carregando" busy />}
      {data && data.accountsTotal === 0 && (
        <StateMessage title="Nenhuma taxa de serviço neste período.">Quando uma conta de mesa é fechada com a taxa de serviço, ela aparece aqui no nome do garçom da mesa.</StateMessage>
      )}

      {data && data.accountsTotal > 0 && <>
        <Panel title="Quanto é de cada um">
          <DataTable label="Taxa de cada garçom" headers={["Garçom", "Contas", "Taxa"]}>
            {data.waiters.map((waiter) => <tr key={waiter.id}>
              <th scope="row">{waiter.name}{!waiter.inTeam && <small> (saiu da equipe)</small>}</th>
              <td>{accountsText(waiter.accounts)}</td>
              <td className="garcons__money">{formatCents(waiter.feeCents)}</td>
            </tr>)}
            {data.unassigned.accounts > 0 && <tr className="garcons__none">
              <th scope="row">Sem garçom</th>
              <td>{accountsText(data.unassigned.accounts)}</td>
              <td className="garcons__money">{formatCents(data.unassigned.feeCents)}</td>
            </tr>}
            <tr className="garcons__total"><th scope="row">Total</th><td>{accountsText(data.accountsTotal)}</td><td className="garcons__money">{formatCents(data.totalCents)}</td></tr>
          </DataTable>
          {data.unassigned.accounts > 0 && <p className="relatorios__muted">Para dar um dono às contas “Sem garçom”, escolha a pessoa na lista abaixo.</p>}
        </Panel>

        <Panel title="Contas do período">
          {saveError && <p className="relatorios__notice" role="alert">{saveError}</p>}
          <div className="garcons__accounts"><DataTable label="Contas de mesa com taxa" headers={["Fechada em", "Mesa", "Consumo", "Taxa", "Garçom"]}>
            {data.accounts.map((account) => <tr key={account.id}>
              <td>{formatInStoreTimezone(account.receivedAt, timeZone, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
              <td>{account.tableLabel}</td>
              <td className="garcons__money">{formatCents(account.subtotalCents)}</td>
              <td className="garcons__money">{formatCents(account.feeCents)}</td>
              <td><select className="relatorios__control" value={account.waiter?.id ?? ""} disabled={saving !== null} aria-label={`Garçom da conta da ${account.tableLabel}`} onChange={(event) => void correct(account.id, event.target.value || null)}>
                <option value="">Sem garçom</option>
                {account.waiter && !data.team.some((person) => person.id === account.waiter?.id) && <option value={account.waiter.id}>{account.waiter.name}</option>}
                {data.team.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select></td>
            </tr>)}
          </DataTable></div>
          {data.accountsTotal > data.accounts.length && <p className="relatorios__muted">Mostrando as {data.accounts.length} contas mais novas de {data.accountsTotal}. O total acima soma todas.</p>}
        </Panel>
      </>}
    </main>
  );
}
