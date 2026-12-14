"use client";

import {
  MANUAL_PAYMENT_METHODS,
  normalizePartnerCode,
  PARTNER_CODE_PATTERN,
  type ManualPaymentMethod,
  type PlatformPartnerCommission,
  type PlatformPartnerDetail,
} from "@meucardapio/shared-types";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { isValidBrPhone, maskPhoneInput, PHONE_INVALID_MESSAGE } from "@/shared/format/phone";
import { Modal } from "@/shared/ui/Modal";
import { METHOD_LABEL, paidAtFromInput, todayInput } from "../cobranca/billingModel";
import { formatDay } from "../gestao/businessModel";
import { partnersApi, type PartnerFields, type PayoutDraft } from "./partnersApi";
import { pendingUntil, RATE_SUMMARY, untilFromInput } from "./partnersModel";
import { ReauthForm } from "./ReauthForm";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const REFERENCE = /^[\w .\-/#:]{3,120}$/;

type Partner = PlatformPartnerDetail["partner"];

/** Cadastrar (`partner` null) ou editar um parceiro. O código do link só se escolhe no cadastro: depois de divulgado, não muda. */
export function PartnerFormDialog({ partner, onClose, onDone }: { partner: Partner | null; onClose: () => void; onDone: (message: string, id: string) => void }) {
  const [draft, setDraft] = useState<(PartnerFields & { code?: string }) | null>(null);
  const [prefill, setPrefill] = useState<(PartnerFields & { code?: string }) | null>(null);
  const [phone, setPhone] = useState(() => (partner?.phone ? maskPhoneInput(partner.phone) : ""));
  const [error, setError] = useState<string | null>(null);
  const initial = prefill ?? (partner ? { name: partner.name, email: partner.email, pixKey: partner.pixKey ?? "", note: partner.note ?? "" } : null);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "").trim();
    const fields: PartnerFields & { code?: string } = { name: text("name"), email: text("email").toLowerCase() };
    if (fields.name.length < 2) return setError("Informe o nome do parceiro.");
    if (!EMAIL.test(fields.email)) return setError("Informe um e-mail válido.");
    if (phone && !isValidBrPhone(phone)) return setError(PHONE_INVALID_MESSAGE);
    if (phone) fields.phone = phone;
    if (text("pixKey")) fields.pixKey = text("pixKey");
    if (text("note")) fields.note = text("note");
    if (!partner && text("code")) {
      const code = normalizePartnerCode(text("code"));
      if (!PARTNER_CODE_PATTERN.test(code)) return setError("O código tem de 3 a 24 letras sem acento, números ou hífen.");
      fields.code = code;
    }
    setError(null);
    setDraft(fields);
  }

  const title = partner ? "Editar parceiro" : "Novo parceiro";
  return <Modal open onClose={onClose} labelledBy="platform-partner-form-title" width={560} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-partner-form-title">{title}</h2>{partner && <p>{partner.name} · {partner.code}</p>}</header>
      {!draft ? <form className="platform-form" onSubmit={review} noValidate>
        {!partner && <p className="platform-muted">O parceiro ganha {RATE_SUMMARY} das lojas que trouxer, enquanto elas pagarem.</p>}
        <div className="platform-form__pair">
          <label className="platform-field">Nome<input name="name" maxLength={120} required defaultValue={initial?.name} autoComplete="off" /></label>
          <label className="platform-field">E-mail<input name="email" type="email" maxLength={200} required defaultValue={initial?.email} autoComplete="off" /></label>
        </div>
        <div className="platform-form__pair">
          <label className="platform-field">Telefone opcional<input name="phone" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setPhone(maskPhoneInput(e.target.value))} placeholder="(11) 98765-4321" /></label>
          <label className="platform-field">Chave Pix opcional<input name="pixKey" maxLength={140} defaultValue={initial?.pixKey} placeholder="Onde pagamos as comissões" autoComplete="off" /></label>
        </div>
        {!partner && <label className="platform-field">Código do link opcional
          <input name="code" maxLength={24} defaultValue={prefill?.code} placeholder="Ex.: MARIA-CENTRO (vazio = gerado do nome)" autoCapitalize="characters" spellCheck={false} />
        </label>}
        <label className="platform-field">Observação opcional<textarea name="note" rows={2} maxLength={300} defaultValue={initial?.note} placeholder="Região, combinado, contato…" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary">Revisar</Button></div>
      </form> : <ReauthForm
        purpose="platform_partner"
        confirmLabel={partner ? "Salvar parceiro" : "Cadastrar parceiro"}
        summary={<dl className="platform-details" aria-label="Resumo do parceiro">
          <div><dt>Nome</dt><dd>{draft.name}</dd></div>
          <div><dt>E-mail</dt><dd>{draft.email}</dd></div>
          <div><dt>Telefone</dt><dd>{draft.phone ?? "—"}</dd></div>
          <div><dt>Chave Pix</dt><dd>{draft.pixKey ?? "—"}</dd></div>
          {!partner && <div><dt>Código do link</dt><dd>{draft.code ?? "gerado do nome"}</dd></div>}
        </dl>}
        onBack={() => { setPrefill(draft); setDraft(null); }}
        submit={(password, proof) => partner ? partnersApi.update(partner.id, draft, password, proof) : partnersApi.create(draft, password, proof)}
        onSuccess={(data) => onDone(partner ? "Parceiro atualizado." : `Parceiro cadastrado. Código do link: ${data.partner.code}.`, data.partner.id)}
      />}
    </div>
  </Modal>;
}

/** Desativar (fecha o link de indicação; as lojas dele continuam gerando comissão) ou reativar. */
export function PartnerStatusDialog({ partner, onClose, onDone }: { partner: Partner; onClose: () => void; onDone: (message: string) => void }) {
  const action = partner.disabledAt ? "enable" : "disable";
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const title = action === "disable" ? "Desativar parceiro" : "Reativar parceiro";
  const hint = action === "disable"
    ? "O link de indicação para de valer e não dá mais para vincular lojas a ele. As lojas que ele já trouxe continuam gerando comissão enquanto pagarem."
    : "O link de indicação volta a valer e dá para vincular lojas a ele de novo.";

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (text.length < 5) return setError("Escreva o motivo com pelo menos cinco caracteres.");
    setError(null);
    setReason(text);
  }

  return <Modal open onClose={onClose} labelledBy="platform-partner-status-title" width={520} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-partner-status-title">{title}</h2><p>{partner.name} · {partner.code}</p></header>
      {reason === null ? <form className="platform-form" onSubmit={review} noValidate>
        <p className="platform-muted">{hint}</p>
        <label className="platform-field">Motivo<textarea name="reason" rows={2} minLength={5} maxLength={300} required
          placeholder={action === "disable" ? "Ex.: saiu do programa de parceiros" : "Ex.: voltou a vender"} /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary">Continuar</Button></div>
      </form> : <ReauthForm
        purpose="platform_partner"
        confirmLabel={action === "disable" ? "Desativar" : "Reativar"}
        danger={action === "disable"}
        summary={<dl className="platform-details" aria-label="Resumo da mudança">
          <div><dt>O que muda</dt><dd>{title}</dd></div>
          <div><dt>Motivo</dt><dd>{reason}</dd></div>
        </dl>}
        onBack={() => setReason(null)}
        submit={(password, proof) => partnersApi.setStatus(partner.id, action, reason, password, proof)}
        onSuccess={() => onDone(action === "disable" ? `${partner.name} foi desativado. O link de indicação não vale mais.` : `${partner.name} está ativo de novo.`)}
      />}
    </div>
  </Modal>;
}

/**
 * PAGAMENTO AO PARCEIRO: quita as comissões em aberto até uma data. O total previsto aqui vai junto como `expectedCents`; se mudou no meio do
 * caminho (entrou mensalidade, voltou um estorno), a API recusa e a tela mostra o valor novo para confirmar de novo.
 */
export function PayoutDialog({ partner, commissions, onClose, onDone }: {
  partner: Partner; commissions: PlatformPartnerCommission[]; onClose: () => void; onDone: (message: string) => void;
}) {
  const [untilDay, setUntilDay] = useState(() => todayInput());
  const [method, setMethod] = useState<ManualPaymentMethod>("PIX");
  const [paidDay, setPaidDay] = useState(() => todayInput());
  const [operation, setOperation] = useState<{ draft: PayoutDraft; key: string; count: number | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const preview = useMemo(() => pendingUntil(commissions, untilFromInput(untilDay)), [commissions, untilDay]);
  const close = () => { if (!locked) onClose(); };

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const reference = String(f.get("reference") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();
    if (!untilDay || untilDay > todayInput()) return setError("A data das comissões não pode ser no futuro.");
    if (preview.totalCents <= 0) return setError("Não há valor a pagar até essa data.");
    if (!paidDay || paidDay > todayInput()) return setError("A data do pagamento não pode ser no futuro.");
    if (reference && !REFERENCE.test(reference)) return setError("Referência inválida. Use letras, números, espaço e os sinais . - / # : ou _.");
    setError(null);
    setNotice(null);
    setOperation({
      key: window.crypto.randomUUID(),
      count: preview.items.length,
      draft: { until: untilFromInput(untilDay), expectedCents: preview.totalCents, method, paidAt: paidAtFromInput(paidDay), ...(reference ? { reference } : {}), ...(note ? { note } : {}) },
    });
  }

  return <Modal open onClose={close} labelledBy="platform-payout-title" width={560} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-payout-title">{operation ? "Confirmar pagamento ao parceiro" : "Registrar pagamento ao parceiro"}</h2><p>{partner.name}</p></header>
      {!operation ? <form className="platform-form" onSubmit={review} noValidate>
        <p className="platform-muted">Registre depois de fazer o Pix ou a transferência para o parceiro{partner.pixKey ? ` (chave ${partner.pixKey})` : ""}. As comissões incluídas saem de “A pagar”.</p>
        <div className="platform-form__pair">
          <label className="platform-field">Comissões ganhas até<input type="date" required max={todayInput()} value={untilDay} onChange={(e) => setUntilDay(e.target.value)} /></label>
          <div className="platform-field pp-total" aria-live="polite">A pagar<strong>{formatCents(preview.totalCents)}</strong>
            <small>{preview.items.length} {preview.items.length === 1 ? "comissão" : "comissões"}</small></div>
        </div>
        <div className="platform-form__pair">
          <label className="platform-field">Forma<select value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
            {MANUAL_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select></label>
          <label className="platform-field">Data do pagamento<input type="date" required max={todayInput()} value={paidDay} onChange={(e) => setPaidDay(e.target.value)} /></label>
        </div>
        <label className="platform-field">Referência opcional<input name="reference" maxLength={120} placeholder="ID do Pix, nº do comprovante" /></label>
        <label className="platform-field">Observação opcional<textarea name="note" rows={2} maxLength={300} placeholder="Ex.: comissões de novembro" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={close}>Cancelar</Button><Button type="submit" variant="primary" disabled={preview.totalCents <= 0}>Revisar pagamento</Button></div>
      </form> : <>
        {notice && <p className="platform-message platform-message--error" role="alert">{notice}</p>}
        <ReauthForm
          key={operation.draft.expectedCents}
          purpose="platform_partner"
          confirmLabel="Confirmar pagamento"
          retrySafe
          onUncertain={() => setLocked(true)}
          summary={<dl className="platform-details" aria-label="Resumo do pagamento ao parceiro">
            <div><dt>Valor</dt><dd>{formatCents(operation.draft.expectedCents)}</dd></div>
            <div><dt>Comissões</dt><dd>{operation.count === null ? "todas as em aberto" : operation.count} · ganhas até {formatDay(operation.draft.until)}</dd></div>
            <div><dt>Forma</dt><dd>{METHOD_LABEL[operation.draft.method]}{operation.draft.reference ? ` · ${operation.draft.reference}` : ""}</dd></div>
            <div><dt>Pago em</dt><dd>{formatDay(operation.draft.paidAt)}</dd></div>
          </dl>}
          onBack={() => { setOperation(null); setNotice(null); }}
          submit={(password, proof) => partnersApi.payout(partner.id, operation.draft, operation.key, password, proof)}
          onSuccess={(data) => onDone(data.idempotent ? "Este pagamento já estava registrado." : `Pagamento de ${formatCents(data.payout.amountCents)} registrado para ${partner.name}.`)}
          onFailure={(failure) => {
            const current = (failure.details as { currentCents?: number } | undefined)?.currentCents;
            if (failure.code !== "PARTNER_PAYOUT_CHANGED" || typeof current !== "number") return false;
            // O total mudou: mesma operação com o valor novo (chave nova, porque o conteúdo mudou) e um código novo.
            setOperation({ ...operation, count: null, key: window.crypto.randomUUID(), draft: { ...operation.draft, expectedCents: current } });
            setNotice(`${failure.error} Valor de agora: ${formatCents(current)}.`);
            return true;
          }}
        />
      </>}
    </div>
  </Modal>;
}
