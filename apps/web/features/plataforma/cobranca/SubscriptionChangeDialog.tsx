"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";
import { formatDay } from "../gestao/businessModel";
import { usePlatform } from "../PlatformShell";
import { usePlatformResource } from "../usePlatformResource";
import { billingApi } from "./billingApi";

export type SubscriptionChange = "plan" | "cancel" | "resume";

const COPY: Record<SubscriptionChange, { title: string; confirm: string; done: string }> = {
  plan: { title: "Trocar plano", confirm: "Trocar plano", done: "Plano trocado." },
  cancel: { title: "Cancelar assinatura", confirm: "Cancelar assinatura", done: "Assinatura cancelada. A loja segue com acesso até o fim do período pago." },
  resume: { title: "Desfazer cancelamento", confirm: "Desfazer cancelamento", done: "Cancelamento desfeito. A assinatura está ativa de novo." },
};

/** Trocar plano, cancelar ou desfazer o cancelamento: só ADMIN, com motivo (vai para a auditoria). Não mexe em dinheiro nem em datas. */
export function SubscriptionChangeDialog({ storeId, storeName, change, currentPlanCode, periodEnd, onClose, onDone }: {
  storeId: string; storeName: string; change: SubscriptionChange; currentPlanCode: string | null; periodEnd: string | null;
  onClose: () => void; onDone: (message: string) => void;
}) {
  const { request } = usePlatform();
  const plans = usePlatformResource(billingApi.plans);
  const choices = useMemo(() => (plans.data?.plans ?? []).filter((p) => p.active && p.code !== currentPlanCode), [plans.data, currentPlanCode]);
  const [planCode, setPlanCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const close = () => { if (!running.current) onClose(); };
  const copy = COPY[change];
  const selected = planCode || choices[0]?.code || "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || uncertain) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (change === "plan" && !selected) return setError("Escolha o novo plano.");
    if (reason.length < 5) return setError("Informe um motivo com pelo menos cinco caracteres.");
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await request(() => change === "plan" ? billingApi.changePlan(storeId, selected, reason)
      : change === "cancel" ? billingApi.cancel(storeId, reason) : billingApi.resume(storeId, reason));
    running.current = false;
    setBusy(false);
    if (result.ok) onDone(copy.done);
    else if (result.status >= 500 || result.status === 409) {
      // 409 = a situação mudou (outra pessoa agiu, o período acabou): mostra o motivo e manda atualizar a ficha.
      setUncertain(true);
      setError(result.status === 409 ? result.error : "A operação não foi confirmada. Confira a situação da assinatura antes de tentar de novo.");
    } else setError(result.error);
  }

  return <Modal open onClose={close} labelledBy="platform-subscription-change-title" width={500} closeOnScrim={false}>
    <form className="platform-dialog platform-form" onSubmit={submit}>
      <header><h2 id="platform-subscription-change-title">{copy.title}</h2><p>{storeName}</p></header>
      {change === "plan" && <>
        <p className="platform-muted">Vale já, sem cobrança proporcional: o vencimento ({formatDay(periodEnd)}) não muda e a próxima renovação sai pelo preço do novo plano.</p>
        {plans.error && <p className="platform-message platform-message--error" role="alert">{plans.error}</p>}
        {!plans.loading && !plans.error && !choices.length ? <p className="platform-muted">Não há outro plano à venda.</p> :
          <label className="platform-field">Novo plano<select value={selected} onChange={(e) => setPlanCode(e.target.value)} required disabled={plans.loading || busy || uncertain}>
            {plans.loading && <option value="">Carregando…</option>}
            {choices.map((p) => <option key={p.code} value={p.code}>{p.name} — {formatCents(p.priceCents)} por mês</option>)}
          </select></label>}
      </>}
      {change === "cancel" && <p>A loja continua com acesso até {formatDay(periodEnd)} e sai da previsão de renovações. Dá para desfazer enquanto o período pago não acabar; um novo pagamento também reativa.</p>}
      {change === "resume" && <p>A assinatura volta a contar como ativa e entra de novo na previsão de renovações. O vencimento ({formatDay(periodEnd)}) não muda.</p>}
      <label className="platform-field">Motivo
        <textarea name="reason" minLength={5} maxLength={300} rows={3} required disabled={busy || uncertain} />
      </label>
      {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
      <div className="platform-actions">
        <Button type="button" onClick={() => uncertain ? onDone("") : close()} disabled={busy}>{uncertain ? "Atualizar situação" : "Voltar"}</Button>
        {!uncertain && <Button variant={change === "cancel" ? "danger" : "primary"} type="submit" busy={busy}
          disabled={change === "plan" && !selected}>{busy ? "Processando…" : copy.confirm}</Button>}
      </div>
    </form>
  </Modal>;
}
