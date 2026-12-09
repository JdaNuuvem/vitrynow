"use client";

import { useEffect, useId, useState } from "react";
import { BOND_LABEL, METHOD_LABEL, PAY_MODE_LABEL, type DelivererDetail, type DelivererProfile } from "@/core/domain/deliveries";
import { usePanelServices } from "@/core/services/PanelServices";
import { Button, DataTable, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";
import { Modal } from "@/shared/ui/Modal";

const when = (iso: string | null) => (iso ? formatInStoreTimezone(iso, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" }) : "—");

// Perfil: cadastro, entregas recentes e (dono) o que tem a receber e os pagamentos.
export function DelivererProfileDialog({ deliverer, owner, onEdit, onClose }: { deliverer: DelivererProfile; owner: boolean; onEdit: () => void; onClose: () => void }) {
  const { deliverers: gateway } = usePanelServices();
  const title = useId();
  const [data, setData] = useState<DelivererDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void gateway.detail(deliverer.id).then((r) => { if (alive) { if (r.ok) setData(r.data); else setError(r.error); } });
    return () => { alive = false; };
  }, [gateway, deliverer.id]);

  const d = data?.deliverer ?? deliverer;
  return <Modal open onClose={onClose} labelledBy={title} width={720} sheetOnMobile>
    <div className="entregadores__form">
      <h2 id={title}>{d.name}</h2>
      <dl className="entregadores__facts">
        <div><dt>Telefone</dt><dd>{d.phone ?? "—"}</dd></div>
        <div><dt>Vínculo</dt><dd>{BOND_LABEL[d.bond]}</dd></div>
        <div><dt>Veículo</dt><dd>{d.vehicle ?? "—"}</dd></div>
        <div><dt>Documento</dt><dd>{d.document ?? "—"}</dd></div>
        <div><dt>Situação</dt><dd>{!d.active ? "Desativado" : d.available ? "Disponível" : "Fora do turno"}</dd></div>
        <div><dt>Entregas hoje</dt><dd>{d.deliveredToday}</dd></div>
        {owner && d.payMode && <div><dt>Recebe</dt><dd>{PAY_MODE_LABEL[d.payMode]}{d.perDeliveryCents ? ` · ${formatCents(d.perDeliveryCents)}/entrega` : ""}{d.dailyCents ? ` · ${formatCents(d.dailyCents)}/dia` : ""}</dd></div>}
        {owner && data?.unpaid && <div><dt>A receber</dt><dd>{formatCents(data.unpaid.totalCents)} ({data.unpaid.deliveries} entrega(s), {data.unpaid.days} diária(s))</dd></div>}
      </dl>
      {d.note && <p className="entregadores__muted">Observação: {d.note}</p>}
      {error && <StateMessage tone="danger" title="Perfil indisponível">{error}</StateMessage>}
      {!data && !error && <StateMessage title="Carregando entregas" busy />}
      {data && <>
        <h3>Entregas recentes</h3>
        {data.orders.length === 0 ? <p className="entregadores__muted">Nenhuma entrega ainda.</p> : <DataTable label="Entregas recentes" headers={["Pedido", "Cliente", "Saiu", "Concluiu", owner ? "Valor" : "Situação"]}>
          {data.orders.map((o) => <tr key={o.id}>
            <td>#{o.code}</td><td>{o.customerName ?? "—"}{o.deliveryIssue ? ` · ocorrência: ${o.deliveryIssue}` : ""}</td><td>{when(o.outAt)}</td><td>{when(o.doneAt)}</td>
            <td>{owner ? `${o.delivererFeeCents != null ? formatCents(o.delivererFeeCents) : "—"}${o.paid ? " · pago" : ""}` : o.status}</td>
          </tr>)}
        </DataTable>}
        {owner && !!data.payouts?.length && <>
          <h3>Pagamentos</h3>
          <ul className="entregadores__plain">{data.payouts.map((p) => <li key={p.id}>{when(p.createdAt)} · {formatCents(p.totalCents)} · {METHOD_LABEL[p.method]}{p.canceledAt ? " · cancelado" : ""}</li>)}</ul>
        </>}
      </>}
      <div className="entregadores__actions">
        {d.active && <Button onClick={onEdit}>Editar cadastro</Button>}
        <Button variant="primary" onClick={onClose}>Fechar</Button>
      </div>
    </div>
  </Modal>;
}
