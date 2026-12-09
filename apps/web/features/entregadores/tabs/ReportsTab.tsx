"use client";

import { useEffect, useState } from "react";
import type { DeliveryReport } from "@/core/domain/deliveries";
import { extractErrorMessage } from "@/core/http/FetchHttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { DateRangeFilter } from "@/features/relatorios/components/DateRangeFilter";
import { defaultRange, type DateRange } from "@/features/relatorios/dateRange";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { apiFetch } from "@/lib/api";
import { Button, DataTable, Panel, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";

// Desempenho por entregador no período, com a mesma tabela em CSV.
export function ReportsTab({ version }: { version: number }) {
  const { deliverers: gateway } = usePanelServices();
  const timezone = useStoreTimezone();
  const [range, setRange] = useState<DateRange>(() => defaultRange(new Date(), timezone));
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    setReport(null);
    void gateway.report(range).then((r) => {
      if (!alive) return;
      if (!r.ok) return setError(r.error);
      setError(null);
      setReport(r.data);
    });
    return () => { alive = false; };
  }, [gateway, range, version]);

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const response = await apiFetch(`/api/deliveries/report.csv?${new URLSearchParams(range)}`);
      if (!response.ok) return setError(extractErrorMessage(await response.json().catch(() => null)));
      const file = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = file;
      link.download = `entregas-${range.from}-a-${range.to}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(file), 1000);
    } catch {
      setError("Não foi possível baixar a planilha.");
    } finally {
      setExporting(false);
    }
  }

  const totals = report?.deliverers.reduce((t, d) => ({ delivered: t.delivered + d.delivered, fees: t.fees + d.deliveryFeesCents, paid: t.paid + d.paidCents, pending: t.pending + d.pendingCents }), { delivered: 0, fees: 0, paid: 0, pending: 0 });
  return <Panel title="Relatório de entregas" actions={<Button busy={exporting} disabled={!report} onClick={() => void exportCsv()}>Baixar CSV</Button>}>
    <DateRangeFilter range={range} onChange={setRange} />
    {error && <StateMessage tone="danger" title="Relatório indisponível">{error}</StateMessage>}
    {!report && !error && <StateMessage title="Carregando relatório" busy />}
    {report && totals && <>
      <dl className="entregadores__kpis">
        <div><dt>Entregas concluídas</dt><dd>{totals.delivered}</dd></div>
        <div><dt>Taxas cobradas dos clientes</dt><dd>{formatCents(totals.fees)}</dd></div>
        <div><dt>Pago aos entregadores</dt><dd>{formatCents(totals.paid)}</dd></div>
        <div><dt>Ainda a pagar</dt><dd>{formatCents(totals.pending)}</dd></div>
      </dl>
      {report.deliverers.length === 0 ? <p className="entregadores__muted">Nenhuma entrega no período.</p> : <DataTable label="Desempenho por entregador" headers={["Entregador", "Entregues", "Canceladas", "Ocorrências", "Tempo médio", "Taxas cobradas", "Pago", "A pagar"]}>
        {report.deliverers.map((d) => <tr key={d.delivererId}>
          <td>{d.name}{d.active ? "" : " (desativado)"}</td><td>{d.delivered}</td><td>{d.canceled}</td><td>{d.issues}</td>
          <td>{d.averageMinutes === null ? "—" : `${d.averageMinutes} min`}</td><td>{formatCents(d.deliveryFeesCents)}</td><td>{formatCents(d.paidCents)}</td><td>{formatCents(d.pendingCents)}</td>
        </tr>)}
      </DataTable>}
    </>}
  </Panel>;
}
