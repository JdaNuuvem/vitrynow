"use client";

import "./parceiros.css";
import { formatRateBps, MANUAL_PAYMENT_METHODS, PARTNER_COMMISSION_RATE_BPS, partnerCommissionCents, type ManualPaymentMethod, type PlatformStorePartner } from "@meucardapio/shared-types";
import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { Button, DataTable, Panel, StatusBadge } from "@/shared/design/components";
import { digitsToCents, formatCents } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { METHOD_LABEL, paidAtFromInput, todayInput } from "../cobranca/billingModel";
import { formatDay } from "../gestao/businessModel";
import { PlatformState } from "../PlatformUi";
import { usePlatformResource } from "../usePlatformResource";
import { partnersApi, type ImplementationDraft } from "./partnersApi";
import { COMMISSION_STATUS_LABEL, COMMISSION_STATUS_TONE, KIND_LABEL, SOURCE_LABEL } from "./partnersModel";
import { ReauthForm } from "./ReauthForm";

const REFERENCE = /^[\w .\-/#:]{3,120}$/;

/** Painel "Parceiro e implementação" da ficha da loja (só ADMIN): quem trouxe a loja, a taxa de implementação recebida e as comissões. */
export function StorePartnerPanel({ storeId, storeName, onChanged }: { storeId: string; storeName: string; onChanged: (message: string) => void }) {
  const load = useCallback(() => partnersApi.storePartner(storeId), [storeId]);
  const { data, error, loading, reload } = usePlatformResource(load);
  const [dialog, setDialog] = useState<"link" | "implementation" | null>(null);
  const done = (message: string) => { setDialog(null); reload(); onChanged(message); };

  return <Panel title="Parceiro e implementação" className="pp-store" actions={data ? <div className="platform-actions">
    <Button variant="primary" onClick={() => setDialog("implementation")}>Registrar implementação</Button>
    <Button onClick={() => setDialog("link")}>{data.partner ? "Trocar parceiro" : "Vincular parceiro"}</Button>
  </div> : undefined}>
    {loading || error || !data ? <PlatformState loading={loading} error={error} retry={reload} /> : <>
      <dl className="platform-details">
        <div><dt>Parceiro</dt><dd>{data.partner
          ? <><Link href={`/plataforma/parceiros/${data.partner.id}`}>{data.partner.name}</Link> · {data.partner.code}{data.partner.disabled && " (desativado)"}</>
          : "Sem parceiro"}</dd></div>
        {data.partner && <div><dt>Desde</dt><dd>{formatDay(data.linkedAt)}{data.source ? ` · ${SOURCE_LABEL[data.source]}` : ""}</dd></div>}
      </dl>
      {data.implementationPayments.length > 0 && <h3 className="pp-sub">Taxa de implementação recebida</h3>}
      {data.implementationPayments.length > 0 && <DataTable label="Taxa de implementação recebida" headers={["Pago em", "Forma", "Valor", "Comissão"]}>
        {data.implementationPayments.map((p) => <tr key={p.id}>
          <td>{formatDay(p.paidAt)}</td>
          <td>{METHOD_LABEL[p.method] ?? p.method}{p.reference && <small>Ref.: {p.reference}</small>}<small>{p.note}</small>{p.recordedBy && <small>Registrado por {p.recordedBy}</small>}</td>
          <td>{formatCents(p.amountCents)}</td>
          <td>{p.commissionCents === null ? <small>sem parceiro</small> : formatCents(p.commissionCents)}</td>
        </tr>)}
      </DataTable>}
      {data.commissions.length > 0 && <h3 className="pp-sub">Comissões geradas por esta loja</h3>}
      {data.commissions.length > 0 && <DataTable label="Comissões geradas por esta loja" headers={["Data", "Parceiro recebe por", "Situação", "Comissão"]}>
        {data.commissions.map((c) => <tr key={c.id}>
          <td>{formatDay(c.earnedAt)}</td>
          <td>{KIND_LABEL[c.kind]} · {formatRateBps(c.rateBps)} de {formatCents(c.baseCents)}</td>
          <td><StatusBadge tone={COMMISSION_STATUS_TONE[c.status]}>{COMMISSION_STATUS_LABEL[c.status]}</StatusBadge></td>
          <td>{formatCents(c.amountCents)}</td>
        </tr>)}
      </DataTable>}
      {!data.implementationPayments.length && !data.commissions.length && <p className="platform-muted">Nenhuma taxa de implementação registrada e nenhuma comissão gerada.</p>}
    </>}
    {dialog === "link" && data && <LinkStoreDialog storeId={storeId} storeName={storeName} current={data.partner} onClose={() => setDialog(null)} onDone={done} />}
    {dialog === "implementation" && data && <ImplementationDialog storeId={storeId} storeName={storeName} partner={data.partner} onClose={() => setDialog(null)} onDone={done} />}
  </Panel>;
}

function LinkStoreDialog({ storeId, storeName, current, onClose, onDone }: {
  storeId: string; storeName: string; current: PlatformStorePartner["partner"]; onClose: () => void; onDone: (message: string) => void;
}) {
  const partners = usePlatformResource(partnersApi.list);
  const [choice, setChoice] = useState<string>("");
  const [draft, setDraft] = useState<{ partnerId: string | null; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = (partners.data?.partners ?? []).filter((p) => !p.disabled && p.id !== current?.id);
  const chosenName = (id: string | null) => (id ? partners.data?.partners.find((p) => p.id === id)?.name ?? "?" : "Sem parceiro");

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (!choice) return setError("Escolha o parceiro (ou “Sem parceiro”).");
    if (reason.length < 5) return setError("Escreva o motivo com pelo menos cinco caracteres.");
    setError(null);
    setDraft({ partnerId: choice === "none" ? null : choice, reason });
  }

  return <Modal open onClose={onClose} labelledBy="platform-store-partner-title" width={520} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-store-partner-title">{current ? "Trocar parceiro" : "Vincular parceiro"}</h2><p>{storeName}</p></header>
      {!draft ? <form className="platform-form" onSubmit={review} noValidate>
        <p className="platform-muted">Vale para o dinheiro que entrar daqui em diante. Comissões já geradas continuam com quem as ganhou.</p>
        {partners.error && <p className="platform-message platform-message--error" role="alert">{partners.error}</p>}
        <label className="platform-field">Parceiro<select value={choice} onChange={(e) => setChoice(e.target.value)} disabled={partners.loading} required>
          <option value="">{partners.loading ? "Carregando…" : "Escolha"}</option>
          {options.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
          {current && <option value="none">Sem parceiro (tirar o vínculo com {current.name})</option>}
        </select></label>
        <label className="platform-field">Motivo<textarea name="reason" rows={2} minLength={5} maxLength={300} required placeholder="Ex.: a loja veio por indicação do parceiro, sem usar o link" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary">Continuar</Button></div>
      </form> : <ReauthForm
        purpose="platform_partner"
        confirmLabel="Confirmar"
        summary={<dl className="platform-details" aria-label="Resumo do vínculo">
          <div><dt>Hoje</dt><dd>{current ? current.name : "Sem parceiro"}</dd></div>
          <div><dt>Passa a ser</dt><dd>{chosenName(draft.partnerId)}</dd></div>
          <div><dt>Motivo</dt><dd>{draft.reason}</dd></div>
        </dl>}
        onBack={() => setDraft(null)}
        submit={(password, proof) => partnersApi.linkStore(storeId, draft.partnerId, draft.reason, password, proof)}
        onSuccess={() => onDone(draft.partnerId ? `Loja vinculada a ${chosenName(draft.partnerId)}.` : "A loja ficou sem parceiro.")}
      />}
    </div>
  </Modal>;
}

/** Taxa de implementação recebida (valor combinado com a loja). Mexe com dinheiro: mesmo cuidado do pagamento manual (chave de idempotência). */
function ImplementationDialog({ storeId, storeName, partner, onClose, onDone }: {
  storeId: string; storeName: string; partner: PlatformStorePartner["partner"]; onClose: () => void; onDone: (message: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ManualPaymentMethod>("PIX");
  const [paidDay, setPaidDay] = useState(() => todayInput());
  const [operation, setOperation] = useState<{ draft: ImplementationDraft; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const close = () => { if (!locked) onClose(); };
  const rate = PARTNER_COMMISSION_RATE_BPS.IMPLEMENTATION;

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const reference = String(f.get("reference") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();
    const amountCents = digitsToCents(amount);
    if (amountCents <= 0) return setError("Informe o valor recebido.");
    if (!paidDay || paidDay > todayInput()) return setError("A data do pagamento não pode ser no futuro.");
    if (reference && !REFERENCE.test(reference)) return setError("Referência inválida. Use letras, números, espaço e os sinais . - / # : ou _.");
    if (note.length < 5) return setError("Escreva uma observação com pelo menos cinco caracteres.");
    setError(null);
    setOperation({ key: window.crypto.randomUUID(), draft: { amountCents, method, paidAt: paidAtFromInput(paidDay), note, ...(reference ? { reference } : {}) } });
  }

  return <Modal open onClose={close} labelledBy="platform-implementation-title" width={560} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-implementation-title">{operation ? "Confirmar implementação" : "Registrar implementação"}</h2><p>{storeName}</p></header>
      {!operation ? <form className="platform-form" onSubmit={review} noValidate>
        <p className="platform-muted">{partner
          ? `Taxa de implementação recebida da loja. ${partner.name} ganha ${formatRateBps(rate)} dela.`
          : "Taxa de implementação recebida da loja. A loja não tem parceiro: não gera comissão."}</p>
        <div className="platform-form__pair">
          <label className="platform-field">Valor recebido<MoneyInput value={amount} name="amount" onChange={setAmount} /></label>
          <label className="platform-field">Forma<select value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
            {MANUAL_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select></label>
        </div>
        <div className="platform-form__pair">
          <label className="platform-field">Data do pagamento<input type="date" required max={todayInput()} value={paidDay} onChange={(e) => setPaidDay(e.target.value)} /></label>
          <label className="platform-field">Referência opcional<input name="reference" maxLength={120} placeholder="ID do Pix, nº do comprovante" /></label>
        </div>
        <label className="platform-field">Observação<textarea name="note" rows={2} minLength={5} maxLength={300} required placeholder="Ex.: implantação combinada em 2 parcelas, 1ª parcela" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={close}>Cancelar</Button><Button type="submit" variant="primary">Revisar</Button></div>
      </form> : <ReauthForm
        purpose="platform_billing"
        confirmLabel="Confirmar implementação"
        retrySafe
        onUncertain={() => setLocked(true)}
        summary={<dl className="platform-details" aria-label="Resumo da implementação">
          <div><dt>Valor</dt><dd>{formatCents(operation.draft.amountCents)}</dd></div>
          <div><dt>Forma</dt><dd>{METHOD_LABEL[operation.draft.method]}{operation.draft.reference ? ` · ${operation.draft.reference}` : ""}</dd></div>
          <div><dt>Pago em</dt><dd>{formatDay(operation.draft.paidAt)}</dd></div>
          <div><dt>Comissão</dt><dd>{partner ? `${formatCents(partnerCommissionCents(operation.draft.amountCents, rate))} para ${partner.name}` : "Sem parceiro"}</dd></div>
        </dl>}
        onBack={() => setOperation(null)}
        submit={(password, proof) => partnersApi.implementation(storeId, operation.draft, operation.key, password, proof)}
        onSuccess={(data) => onDone(data.idempotent ? "Esta implementação já estava registrada." : `Implementação de ${formatCents(data.payment.amountCents)} registrada.`)}
      />}
    </div>
  </Modal>;
}
