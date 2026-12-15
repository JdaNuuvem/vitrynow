"use client";

import { useState } from "react";
import type { DelivererProfile } from "@/core/domain/deliveries";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { HowTo } from "@/features/onboarding/HowTo";
import { Button, PageHeading, StateMessage } from "@/shared/design/components";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { DelivererForm } from "./components/DelivererForm";
import { DelivererProfileDialog } from "./components/DelivererProfileDialog";
import { useEntregadores } from "./hooks/useEntregadores";
import { DeliverersTab, type DelivererFilter } from "./tabs/DeliverersTab";
import { DeliveriesTab, type DeliveryFilter } from "./tabs/DeliveriesTab";
import { HistoryTab } from "./tabs/HistoryTab";
import { OverviewTab } from "./tabs/OverviewTab";
import { PaymentsTab } from "./tabs/PaymentsTab";
import { ReportsTab } from "./tabs/ReportsTab";
import "./entregadores.css";

type Tab = "visao" | "entregas" | "equipe" | "pagamentos" | "historico" | "relatorios";
const TABS: { id: Tab; label: string; ownerOnly?: boolean; guide: string }[] = [
  { id: "visao", label: "Visão geral", guide: "O que está acontecendo agora e o que precisa de atenção. Cada alerta leva direto às entregas envolvidas." },
  { id: "entregas", label: "Entregas", guide: "Escolha o entregador de cada pedido (ou distribua automaticamente), marque a saída e a conclusão e registre ocorrências." },
  { id: "equipe", label: "Entregadores", guide: "Cadastro da equipe. Use o interruptor para marcar quem está no turno: só quem está disponível recebe entregas." },
  { id: "pagamentos", label: "Pagamentos", ownerOnly: true, guide: "Faça o fechamento de cada entregador: confira as entregas e diárias, ajuste bônus ou desconto e registre como pagou. Nada é pago duas vezes." },
  { id: "historico", label: "Histórico", guide: "Tudo o que aconteceu com cada entregador, com data, hora e quem fez." },
  { id: "relatorios", label: "Relatórios", ownerOnly: true, guide: "Desempenho por entregador no período, com download em planilha (CSV)." },
];

export function EntregadoresPage() {
  const { deliverers, error, reload, run, version, gateway } = useEntregadores();
  const owner = useCurrentRole() === "OWNER";
  const [tab, setTab] = useState<Tab>("visao");
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>("ABERTAS");
  const [teamFilter, setTeamFilter] = useState<DelivererFilter>("ativos");
  const [editing, setEditing] = useState<DelivererProfile | "new" | null>(null);
  const [viewing, setViewing] = useState<DelivererProfile | null>(null);
  const [deleting, setDeleting] = useState<DelivererProfile | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const tabs = TABS.filter((t) => owner || !t.ownerOnly);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];

  function goDeliveries(f: DeliveryFilter) { setDeliveryFilter(f); setTab("entregas"); }

  async function remove() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const message = await run(() => gateway.remove(deleting.id));
    setDeleteBusy(false);
    if (message) return setDeleteError(message);
    setDeleting(null);
  }

  return <main className="entregadores">
    <PageHeading title="Entregadores" description="Acompanhe as entregas do dia, consulte o histórico da equipe e faça o fechamento de cada entregador."
      actions={<Button variant="primary" icon="delivery" onClick={() => setEditing("new")}>Novo entregador</Button>} />
    <HowTo id="entregadores" />
    {error && <StateMessage title="Dados indisponíveis" tone="danger" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>{error}</StateMessage>}
    {!deliverers && !error && <StateMessage title="Carregando entregadores" busy />}
    {deliverers && <>
      <nav className="entregadores__tabs" role="tablist" aria-label="Seções de entregadores">
        {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t.id === current.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </nav>
      <p className="entregadores__guide">{current.guide}</p>
      <section role="tabpanel" aria-label={current.label}>
        {current.id === "visao" && <OverviewTab owner={owner} version={version} goDeliveries={goDeliveries} goPayments={() => setTab("pagamentos")} onChanged={reload} />}
        {current.id === "entregas" && <DeliveriesTab deliverers={deliverers} filter={deliveryFilter} onFilter={setDeliveryFilter} version={version} onChanged={reload} />}
        {current.id === "equipe" && <DeliverersTab deliverers={deliverers} owner={owner} filter={teamFilter} onFilter={setTeamFilter}
          onNew={() => setEditing("new")} onEdit={setEditing} onOpen={setViewing}
          onToggle={(d, field) => run(() => field === "available" ? gateway.update(d.id, { available: !d.available }) : gateway.setActive(d.id, !d.active))}
          onRemove={(d) => { setDeleteError(null); setDeleting(d); }} />}
        {current.id === "pagamentos" && <PaymentsTab deliverers={deliverers} version={version} onChanged={reload} />}
        {current.id === "historico" && <HistoryTab deliverers={deliverers} version={version} />}
        {current.id === "relatorios" && <ReportsTab version={version} />}
      </section>
    </>}
    {editing && <DelivererForm initial={editing === "new" ? undefined : editing} owner={owner} onClose={() => setEditing(null)}
      onSave={(input) => run(() => editing === "new" ? gateway.create(input) : gateway.update(editing.id, input))} />}
    {viewing && <DelivererProfileDialog deliverer={viewing} owner={owner} onClose={() => setViewing(null)} onEdit={() => { setEditing(viewing); setViewing(null); }} />}
    {deleting && <ConfirmDialog open tone="danger" title={`Excluir ${deleting.name}?`}
      message="Só dá para excluir quem nunca fez entrega. Se já tiver histórico, desative: o histórico e os pagamentos ficam guardados."
      confirmLabel="Excluir entregador" busy={deleteBusy} error={deleteError} onConfirm={() => void remove()} onCancel={() => { if (!deleteBusy) setDeleting(null); }} />}
  </main>;
}
