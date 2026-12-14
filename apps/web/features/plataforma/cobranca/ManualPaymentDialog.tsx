"use client";

import "./cobranca.css";
import { MANUAL_PAYMENT_MAX_PERIODS, MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from "@meucardapio/shared-types";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { digitsToCents, formatCents, maskMoneyInput } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { formatDay } from "../gestao/businessModel";
import type { PlatformChallenge } from "../platformApi";
import { usePlatform } from "../PlatformShell";
import { usePlatformResource } from "../usePlatformResource";
import { billingApi, type ManualPaymentDraft } from "./billingApi";
import { METHOD_LABEL, paidAtFromInput, planChoices, todayInput } from "./billingModel";

const REFERENCE = /^[\w .\-/#:]{3,120}$/;
const centsToMask = (cents: number) => maskMoneyInput(String(cents));

/**
 * REGISTRAR PAGAMENTO recebido fora do Mercado Pago (Pix direto, transferência…). Mexe com dinheiro: revisão, código por e-mail e senha
 * (como a concessão de créditos). A chave de idempotência nasce na revisão: repetir depois de uma falha consulta/conclui o MESMO registro.
 */
export function ManualPaymentDialog({ storeId, storeName, currentPlanCode, onClose, onDone }: {
  storeId: string; storeName: string; currentPlanCode: string | null; onClose: () => void; onDone: (message: string) => void;
}) {
  const { request } = usePlatform();
  const plans = usePlatformResource(billingApi.plans);
  const choices = useMemo(() => planChoices(plans.data?.plans ?? [], currentPlanCode), [plans.data, currentPlanCode]);
  const [planCode, setPlanCode] = useState("");
  const [periods, setPeriods] = useState(1);
  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [method, setMethod] = useState<ManualPaymentMethod>("PIX");
  const [paidDay, setPaidDay] = useState(() => todayInput());
  const [operation, setOperation] = useState<{ draft: ManualPaymentDraft; key: string } | null>(null);
  const [challenge, setChallenge] = useState<PlatformChallenge | null>(null);
  const [verified, setVerified] = useState(false);
  const [password, setPassword] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const close = () => { if (!running.current && !uncertain) onClose(); };

  const plan = choices.find((p) => p.code === planCode) ?? null;
  // Plano padrão: o atual da loja (se ainda estiver na lista) ou o primeiro à venda.
  useEffect(() => {
    if (planCode || !choices.length) return;
    setPlanCode((choices.find((p) => p.code === currentPlanCode) ?? choices[0]).code);
  }, [choices, currentPlanCode, planCode]);
  // Valor sugerido = preço × meses, até a pessoa mexer no valor (desconto, valor combinado).
  useEffect(() => {
    if (!amountTouched && plan) setAmount(centsToMask(plan.priceCents * periods));
  }, [plan, periods, amountTouched]);
  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const reference = String(fields.get("reference") ?? "").trim();
    const note = String(fields.get("note") ?? "").trim();
    const amountCents = digitsToCents(amount);
    if (!plan) return setError("Escolha o plano.");
    if (!Number.isInteger(periods) || periods < 1 || periods > MANUAL_PAYMENT_MAX_PERIODS) return setError(`Informe de 1 a ${MANUAL_PAYMENT_MAX_PERIODS} meses.`);
    if (amountCents <= 0) return setError("Informe o valor recebido.");
    if (!paidDay || paidDay > todayInput()) return setError("A data do pagamento não pode ser no futuro.");
    if (reference && !REFERENCE.test(reference)) return setError("Referência inválida. Use letras, números, espaço e os sinais . - / # : ou _.");
    if (note.length < 5) return setError("Escreva uma observação com pelo menos cinco caracteres.");
    setError(null);
    setOperation({
      key: window.crypto.randomUUID(),
      draft: { planCode: plan.code, periods, amountCents, method, paidAt: paidAtFromInput(paidDay), note, ...(reference ? { reference } : {}) },
    });
  }

  async function sendCode() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await request(billingApi.challenge);
    if (result.ok) {
      setChallenge(result.data);
      setVerified(false);
      setResendSeconds(60);
    } else setError(result.error);
    running.current = false;
    setBusy(false);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || !challenge || running.current) return;
    const fields = new FormData(event.currentTarget);
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!verified) {
        const checked = await request(() => billingApi.verify(challenge.challengeId, String(fields.get("code") ?? "")));
        if (!checked.ok) {
          setError(checked.error);
          if (["MFA_LOCKED", "MFA_EXPIRED"].includes(checked.code ?? "")) setChallenge(null);
          return;
        }
        setVerified(true);
      }
      const result = await request(() => billingApi.registerPayment(storeId, operation.draft, operation.key, password, challenge.challengeId));
      setPassword("");
      if (result.ok) {
        onDone(result.data.idempotent
          ? "Este pagamento já estava registrado."
          : `Pagamento registrado.${result.data.currentPeriodEnd ? ` A assinatura vale até ${formatDay(result.data.currentPeriodEnd)}.` : ""}`);
        return;
      }
      if (result.code === "MFA_REQUIRED") {
        setVerified(false);
        setChallenge(null);
      }
      if (result.status >= 500) {
        setUncertain(true);
        setError("O registro ainda não foi confirmado. Repita a confirmação para consultar ou concluir o MESMO pagamento.");
      } else setError(result.error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const draft = operation?.draft;
  return <Modal open onClose={close} labelledBy="platform-manual-payment-title" width={560} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-manual-payment-title">{operation ? "Confirmar pagamento" : "Registrar pagamento"}</h2><p>{storeName}</p></header>
      {!operation ? <form className="platform-form" onSubmit={review}>
        <p className="platform-muted">Para dinheiro que entrou fora do Mercado Pago. Cada mês soma 30 dias à assinatura, a partir do fim do período pago (ou de hoje, se já venceu).</p>
        {plans.error && <p className="platform-message platform-message--error" role="alert">{plans.error}</p>}
        <div className="platform-form__pair">
          <label className="platform-field">Plano<select value={planCode} onChange={(e) => setPlanCode(e.target.value)} required disabled={plans.loading}>
            {plans.loading && <option value="">Carregando…</option>}
            {choices.map((p) => <option key={p.code} value={p.code}>{p.name} — {formatCents(p.priceCents)} por mês{p.active ? "" : " (fora da venda)"}</option>)}
          </select></label>
          <label className="platform-field">Meses pagos<input type="number" min={1} max={MANUAL_PAYMENT_MAX_PERIODS} step={1} required value={periods}
            onChange={(e) => setPeriods(Number(e.target.value))} /></label>
        </div>
        <div className="platform-form__pair">
          <label className="platform-field">Valor recebido<MoneyInput value={amount} name="amount" onChange={(value) => { setAmountTouched(true); setAmount(value); }} /></label>
          <label className="platform-field">Forma<select value={method} onChange={(e) => setMethod(e.target.value as ManualPaymentMethod)}>
            {MANUAL_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select></label>
        </div>
        <div className="platform-form__pair">
          <label className="platform-field">Data do pagamento<input type="date" required max={todayInput()} value={paidDay} onChange={(e) => setPaidDay(e.target.value)} /></label>
          <label className="platform-field">Referência opcional<input name="reference" maxLength={120} placeholder="ID do Pix, nº do comprovante" /></label>
        </div>
        <label className="platform-field">Observação<textarea name="note" rows={2} minLength={5} maxLength={300} required placeholder="Ex.: Pix recebido na conta da empresa, conferido no extrato" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button type="button" onClick={close}>Cancelar</Button><Button type="submit" variant="primary" disabled={!plan}>Revisar pagamento</Button></div>
      </form> : <form className="platform-form" onSubmit={confirm}>
        {draft && <dl className="platform-details" aria-label="Resumo do pagamento">
          <div><dt>Valor</dt><dd>{formatCents(draft.amountCents)}</dd></div>
          <div><dt>Plano</dt><dd>{plan?.name ?? draft.planCode} · {draft.periods} {draft.periods === 1 ? "mês" : "meses"}</dd></div>
          <div><dt>Forma</dt><dd>{METHOD_LABEL[draft.method]}{draft.reference ? ` · ${draft.reference}` : ""}</dd></div>
          <div><dt>Pago em</dt><dd>{formatDay(draft.paidAt)}</dd></div>
        </dl>}
        {challenge && !verified && <label className="platform-field">Código enviado para {challenge.maskedEmail}
          <input key={challenge.challengeId} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} />
        </label>}
        {challenge && <label className="platform-field">Sua senha
          <input name="password" type="password" autoComplete="current-password" required maxLength={200} disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>}
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        {(!challenge || !verified) && <Button variant={challenge ? "quiet" : "secondary"} disabled={busy || resendSeconds > 0} type="button" onClick={() => void sendCode()}>
          {resendSeconds > 0 ? `Novo código em ${resendSeconds}s` : challenge ? "Reenviar código" : "Enviar código de segurança"}
        </Button>}
        <div className="platform-actions">
          <Button type="button" disabled={busy || uncertain} onClick={() => { setOperation(null); setChallenge(null); setVerified(false); setError(null); }}>Voltar</Button>
          {challenge && <Button type="submit" variant="primary" busy={busy}>Confirmar pagamento</Button>}
        </div>
      </form>}
    </div>
  </Modal>;
}
