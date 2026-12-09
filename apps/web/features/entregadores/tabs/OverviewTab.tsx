"use client";

import { useEffect, useState } from "react";
import type { DeliveriesOverview } from "@/core/domain/deliveries";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, Panel, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import type { DeliveryFilter } from "./DeliveriesTab";

// Resumo do dia e alertas com o atalho que resolve cada um. Tudo vem de /api/deliveries/overview (dados reais, sem GPS).
export function OverviewTab({ owner, version, goDeliveries, goPayments, onChanged }: {
  owner: boolean;
  version: number;
  goDeliveries: (f: DeliveryFilter) => void;
  goPayments: () => void;
  onChanged: () => unknown;
}) {
  const { deliverers: gateway } = usePanelServices();
  const [data, setData] = useState<DeliveriesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [maxPer, setMaxPer] = useState("");
  const [late, setLate] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void gateway.overview().then((r) => {
      if (!alive) return;
      if (!r.ok) return setError(r.error);
      setError(null);
      setData(r.data);
      setMaxPer(String(r.data.rules.deliveryMaxPerDeliverer));
      setLate(String(r.data.rules.deliveryLateMinutes));
    });
    return () => { alive = false; };
  }, [gateway, version]);

  async function saveRules() {
    setSaving(true);
    setSaved(null);
    const r = await gateway.saveRules({ deliveryMaxPerDeliverer: Number(maxPer), deliveryLateMinutes: Number(late) });
    setSaving(false);
    setSaved(r.ok ? "Regras salvas." : r.error);
    if (r.ok) onChanged();
  }

  if (error) return <StateMessage tone="danger" title="Resumo indisponível">{error}</StateMessage>;
  if (!data) return <StateMessage title="Carregando resumo" busy />;
  const { alerts, today, deliverers } = data;
  const list = [
    alerts.noneAvailable && { key: "none", tone: "danger", text: "Nenhum entregador disponível agora.", action: null },
    alerts.waitingTooLong.length > 0 && { key: "wait", tone: "warning", text: `${alerts.waitingTooLong.length} pedido(s) pronto(s) esperando entregador há muito tempo (${alerts.waitingTooLong.map((a) => `#${a.code}`).join(", ")}).`, action: () => goDeliveries("AGUARDANDO_ENTREGADOR") },
    alerts.late.length > 0 && { key: "late", tone: "danger", text: `${alerts.late.length} entrega(s) atrasada(s): ${alerts.late.map((a) => `#${a.code}${a.deliverer ? ` (${a.deliverer})` : ""}`).join(", ")}.`, action: () => goDeliveries("EM_ROTA") },
    alerts.issues.length > 0 && { key: "issue", tone: "danger", text: `${alerts.issues.length} entrega(s) com ocorrência aberta.`, action: () => goDeliveries("COM_PROBLEMA") },
    alerts.noDelivererOnRoute.length > 0 && { key: "nodel", tone: "warning", text: `${alerts.noDelivererOnRoute.length} pedido(s) saíram para entrega sem entregador registrado.`, action: () => goDeliveries("EM_ROTA") },
    alerts.overloaded.length > 0 && { key: "over", tone: "warning", text: `Acima do limite de entregas simultâneas: ${alerts.overloaded.map((o) => `${o.name} (${o.ongoing})`).join(", ")}.`, action: null },
  ].filter(Boolean) as { key: string; tone: string; text: string; action: (() => void) | null }[];

  return <>
    <dl className="entregadores__kpis">
      <div><dt>Disponíveis</dt><dd>{deliverers.available}<small> de {deliverers.active} ativos</small></dd></div>
      <div><dt>Em rota agora</dt><dd>{deliverers.onRoute}</dd></div>
      <div><dt>Entregas abertas</dt><dd>{today.pending}</dd></div>
      <div><dt>Entregues hoje</dt><dd>{today.delivered}</dd></div>
      <div><dt>Tempo médio hoje</dt><dd>{today.averageMinutes === null ? "—" : `${today.averageMinutes} min`}</dd></div>
      <div><dt>Taxas de entrega hoje</dt><dd>{formatCents(today.deliveryFeesCents)}</dd></div>
      {owner && <div><dt>A pagar aos entregadores</dt><dd>{formatCents(data.pendingPayCents ?? 0)}<small> · {data.unpaidDeliveries ?? 0} entrega(s)</small></dd></div>}
    </dl>
    <Panel title="Alertas">
      {list.length === 0 ? <p className="entregadores__muted">Nada pedindo atenção agora.</p> : <ul className="entregadores__alerts">
        {list.map((a) => <li key={a.key} className={`entregadores__alert entregadores__alert--${a.tone}`}>
          <span>{a.text}</span>{a.action && <Button onClick={a.action}>Ver entregas</Button>}
        </li>)}
        {owner && (data.pendingPayCents ?? 0) > 0 && <li className="entregadores__alert"><span>Há pagamentos pendentes aos entregadores.</span><Button onClick={goPayments}>Ir para pagamentos</Button></li>}
      </ul>}
    </Panel>
    {owner && <Panel title="Regras de entrega">
      <form className="entregadores__rules" onSubmit={(e) => { e.preventDefault(); void saveRules(); }}>
        <label>Máximo de entregas ao mesmo tempo por entregador<input type="number" min={1} max={20} required value={maxPer} onChange={(e) => setMaxPer(e.target.value)} /></label>
        <label>Considerar atrasada após (minutos em rota)<input type="number" min={5} max={240} required value={late} onChange={(e) => setLate(e.target.value)} /></label>
        <Button type="submit" variant="primary" busy={saving}>Salvar regras</Button>
        {saved && <span role="status" className="entregadores__muted">{saved}</span>}
      </form>
      <p className="entregadores__hint">A distribuição automática respeita esse limite e escolhe quem está com menos entregas. Ela não usa distância: o sistema não tem a localização dos entregadores.</p>
    </Panel>}
  </>;
}
