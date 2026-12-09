"use client";

import { useEffect, useId, useRef, useState } from "react";
import { METHOD_LABEL, PAY_MODE_LABEL, type DelivererProfile, type Payout, type PayoutMethod, type PayoutPreview } from "@/core/domain/deliveries";
import { usePanelServices } from "@/core/services/PanelServices";
import { DateRangeFilter } from "@/features/relatorios/components/DateRangeFilter";
import { defaultRange, type DateRange } from "@/features/relatorios/dateRange";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { Button, DataTable, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { digitsToCents, formatCents, maskMoneyInput } from "@/shared/format/money";
import { activeStoreTimezone, formatInStoreTimezone } from "@/shared/format/storeTime";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Modal } from "@/shared/ui/Modal";
import { MoneyInput } from "@/shared/ui/MoneyInput";

const when = (iso: string) => formatInStoreTimezone(iso, activeStoreTimezone(), { dateStyle: "short", timeStyle: "short" });
const dayLabel = (day: string) => day.split("-").reverse().join("/");

// Fechamento do dono: quanto cada um tem a receber, o pagamento conferido item a item e o histórico (com cancelamento).
// O servidor recalcula tudo na hora de gravar; uma entrega ou diária só pode estar em um pagamento válido.
export function PaymentsTab({ deliverers, version, onChanged }: { deliverers: DelivererProfile[]; version: number; onChanged: () => unknown }) {
  const { deliverers: gateway } = usePanelServices();
  const [payouts, setPayouts] = useState<Payout[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<DelivererProfile | null>(null);
  const [canceling, setCanceling] = useState<Payout | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void gateway.payouts().then((r) => { if (alive) { if (r.ok) setPayouts(r.data.payouts); else setError(r.error); } });
    return () => { alive = false; };
  }, [gateway, version]);

  async function cancel() {
    if (!canceling) return;
    setCancelBusy(true);
    setCancelError(null);
    const r = await gateway.cancelPayout(canceling.id);
    setCancelBusy(false);
    if (!r.ok) return setCancelError(r.error);
    setCanceling(null);
    onChanged();
  }

  const due = deliverers.filter((d) => (d.pendingCents ?? 0) > 0 || d.active);
  return <>
    <Panel title="A pagar">
      {due.length === 0 ? <p className="entregadores__muted">Nenhum entregador ativo.</p> : <DataTable label="Valores a pagar" headers={["Entregador", "Forma de pagamento", "Pendente", ""]}>
        {due.map((d) => <tr key={d.id}>
          <td>{d.name}{!d.active && <> <StatusBadge>Desativado</StatusBadge></>}</td>
          <td>{d.payMode ? PAY_MODE_LABEL[d.payMode] : "—"}</td>
          <td className={(d.pendingCents ?? 0) > 0 ? "entregadores__due" : undefined}>{formatCents(d.pendingCents ?? 0)}</td>
          <td><Button variant={(d.pendingCents ?? 0) > 0 ? "primary" : "secondary"} onClick={() => setPaying(d)}>Fazer fechamento</Button></td>
        </tr>)}
      </DataTable>}
    </Panel>
    <Panel title="Pagamentos feitos">
      {error && <StateMessage tone="danger" title="Histórico indisponível">{error}</StateMessage>}
      {!payouts && !error && <StateMessage title="Carregando pagamentos" busy />}
      {payouts?.length === 0 && <p className="entregadores__muted">Nenhum pagamento registrado ainda.</p>}
      {!!payouts?.length && <DataTable label="Pagamentos feitos" headers={["Quando", "Entregador", "Período", "Itens", "Total", "Como", ""]}>
        {payouts.map((p) => <tr key={p.id} className={p.canceledAt ? "entregadores__canceled" : undefined}>
          <td>{when(p.createdAt)}</td>
          <td>{p.delivererName ?? "—"}</td>
          <td>{dayLabel(p.periodFrom)} a {dayLabel(p.periodTo)}</td>
          <td>{p.deliveriesCount} entrega(s){p.daysCount ? ` · ${p.daysCount} diária(s)` : ""}{p.bonusCents ? ` · +${formatCents(p.bonusCents)}` : ""}{p.discountCents ? ` · −${formatCents(p.discountCents)}` : ""}</td>
          <td>{formatCents(p.totalCents)}</td>
          <td>{METHOD_LABEL[p.method]}{p.note ? ` · ${p.note}` : ""}</td>
          <td>{p.canceledAt ? <StatusBadge tone="danger">Cancelado</StatusBadge> : <Button onClick={() => { setCancelError(null); setCanceling(p); }}>Cancelar</Button>}</td>
        </tr>)}
      </DataTable>}
    </Panel>
    {paying && <PayoutDialog deliverer={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); onChanged(); }} />}
    {canceling && <ConfirmDialog open tone="danger" title={`Cancelar o pagamento de ${formatCents(canceling.totalCents)}?`}
      message={canceling.method === "DINHEIRO_CAIXA" ? "O valor volta para o caixa (se o caixa daquele pagamento ainda estiver aberto) e as entregas voltam a ficar pendentes." : "As entregas e diárias voltam a ficar pendentes. Combine a devolução com o entregador."}
      confirmLabel="Cancelar pagamento" busy={cancelBusy} error={cancelError} onConfirm={() => void cancel()} onCancel={() => { if (!cancelBusy) setCanceling(null); }} />}
  </>;
}

function PayoutDialog({ deliverer, onClose, onDone }: { deliverer: DelivererProfile; onClose: () => void; onDone: () => void }) {
  const { deliverers: gateway } = usePanelServices();
  const timezone = useStoreTimezone();
  const title = useId();
  const [range, setRange] = useState<DateRange>(() => defaultRange(new Date(), timezone));
  const [preview, setPreview] = useState<PayoutPreview | null>(null);
  const [orders, setOrders] = useState<Set<string>>(new Set());
  const [days, setDays] = useState<Set<string>>(new Set());
  const [bonus, setBonus] = useState(maskMoneyInput("0"));
  const [discount, setDiscount] = useState(maskMoneyInput("0"));
  const [method, setMethod] = useState<PayoutMethod>("PIX");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let alive = true;
    setPreview(null);
    setConfirming(false);
    void gateway.payoutPreview(deliverer.id, range.from, range.to).then((r) => {
      if (!alive) return;
      if (!r.ok) return setError(r.error);
      setError(null);
      setPreview(r.data);
      setOrders(new Set(r.data.deliveries.map((d) => d.orderId)));
      setDays(new Set(r.data.days));
    });
    return () => { alive = false; };
  }, [gateway, deliverer.id, range]);

  const daily = preview?.deliverer.dailyCents ?? 0;
  const deliveriesCents = preview?.deliveries.filter((d) => orders.has(d.orderId)).reduce((s, d) => s + d.feeCents, 0) ?? 0;
  const dailyCents = daily * days.size;
  const bonusCents = digitsToCents(bonus);
  const discountCents = digitsToCents(discount);
  const total = deliveriesCents + dailyCents + bonusCents - discountCents;
  const empty = orders.size === 0 && days.size === 0 && bonusCents === 0;

  function toggle(set: Set<string>, value: string, apply: (s: Set<string>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value); else next.add(value);
    apply(next);
    setConfirming(false);
  }

  async function submit() {
    if (inFlight.current || !preview) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const r = await gateway.createPayout(deliverer.id, { from: range.from, to: range.to, orderIds: [...orders], days: [...days], bonusCents, discountCents, method, note: note.trim() || undefined });
    inFlight.current = false;
    setBusy(false);
    if (!r.ok) { setConfirming(false); return setError(r.error); }
    onDone();
  }

  return <Modal open onClose={() => { if (!busy) onClose(); }} labelledBy={title} width={640} sheetOnMobile>
    <div className="entregadores__form">
      <h2 id={title}>Fechamento de {deliverer.name}</h2>
      <DateRangeFilter range={range} onChange={setRange} />
      {!preview && !error && <StateMessage title="Calculando" busy />}
      {error && <StateMessage tone="danger" title="Não deu para fechar">{error}</StateMessage>}
      {preview && <>
        <p className="entregadores__muted">Remuneração: {PAY_MODE_LABEL[preview.deliverer.payMode]}{preview.deliverer.perDeliveryCents ? ` · ${formatCents(preview.deliverer.perDeliveryCents)} por entrega` : ""}{daily ? ` · diária de ${formatCents(daily)}` : ""}. Desmarque o que não entra neste pagamento.</p>
        {preview.deliveries.length > 0 && <fieldset className="entregadores__checklist">
          <legend>Entregas não pagas ({orders.size} de {preview.deliveries.length})</legend>
          {preview.deliveries.map((d) => <label key={d.orderId}>
            <input type="checkbox" checked={orders.has(d.orderId)} onChange={() => toggle(orders, d.orderId, setOrders)} />
            <span>#{d.code} · {when(d.doneAt)}{d.customerName ? ` · ${d.customerName}` : ""}</span>
            <strong>{formatCents(d.feeCents)}</strong>
            {d.feeFromCurrentRate && <small className="entregadores__muted">valor atual (entrega antiga, sem valor gravado)</small>}
          </label>)}
        </fieldset>}
        {preview.days.length > 0 && <fieldset className="entregadores__checklist">
          <legend>Diárias não pagas ({days.size} de {preview.days.length})</legend>
          {preview.days.map((day) => <label key={day}>
            <input type="checkbox" checked={days.has(day)} onChange={() => toggle(days, day, setDays)} />
            <span>{dayLabel(day)}</span><strong>{formatCents(daily)}</strong>
          </label>)}
        </fieldset>}
        {preview.deliveries.length === 0 && preview.days.length === 0 && <p className="entregadores__muted">Nada pendente neste período.</p>}
        <div className="entregadores__grid2">
          <label>Bônus<MoneyInput name="bonus" value={bonus} onChange={(v: string) => { setBonus(v); setConfirming(false); }} /></label>
          <label>Desconto<MoneyInput name="discount" value={discount} onChange={(v: string) => { setDiscount(v); setConfirming(false); }} /></label>
          <label>Como vai pagar<select value={method} onChange={(e) => { setMethod(e.target.value as PayoutMethod); setConfirming(false); }}>
            {(Object.keys(METHOD_LABEL) as PayoutMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select></label>
          <label>Observação<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        {method === "DINHEIRO_CAIXA" && <p className="entregadores__hint">Sai como retirada (sangria) do caixa aberto agora. Sem caixa aberto, o pagamento não é feito.</p>}
        <dl className="entregadores__summary">
          <div><dt>Entregas</dt><dd>{formatCents(deliveriesCents)}</dd></div>
          <div><dt>Diárias</dt><dd>{formatCents(dailyCents)}</dd></div>
          {bonusCents > 0 && <div><dt>Bônus</dt><dd>+{formatCents(bonusCents)}</dd></div>}
          {discountCents > 0 && <div><dt>Desconto</dt><dd>−{formatCents(discountCents)}</dd></div>}
          <div className="entregadores__summary-total"><dt>Total</dt><dd>{formatCents(total)}</dd></div>
        </dl>
        {total < 0 && <StateMessage tone="danger" title="Desconto maior que o valor">Reduza o desconto.</StateMessage>}
      </>}
      <div className="entregadores__actions">
        <Button onClick={onClose} disabled={busy}>Fechar</Button>
        {!confirming
          ? <Button variant="primary" disabled={!preview || empty || total < 0} onClick={() => setConfirming(true)}>Revisar pagamento</Button>
          : <Button variant="primary" busy={busy} onClick={() => void submit()}>Confirmar pagamento de {formatCents(total)} ({METHOD_LABEL[method]})</Button>}
      </div>
    </div>
  </Modal>;
}
