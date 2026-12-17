"use client";

import { useMemo, useRef, useState } from "react";
import { DISCOUNT_REASON_LABELS, type DiscountReason } from "@/core/domain/manualOrder";
import type { PaymentMethod } from "@/core/domain/storefront";
import { formatCents } from "@/shared/format/money";
import { moneyFieldValue } from "@/shared/ui/MoneyInput";
import { buildReceiveBody, closeTotals, DISCOUNT_REASON_MISSING, parseMoney, undeliveredText, type PaymentPart, type ReceiveBody } from "./tableClose";
import { centsToInput, lastPaysRest, splitEqual } from "./splitBill";
import type { RecentReceipt } from "./RecentReceipts";

// FECHAR A CONTA DA MESA: resumo (consumo, taxa, desconto, total) + COMO VÃO PAGAR, com a divisão calculada sozinha:
//  - "Uma pessoa paga tudo": só a forma (e o troco, se for dinheiro);
//  - "Dividir igual": escolhe quantas pessoas, a tela calcula o valor de cada uma;
//  - "Cada um paga um valor": digita o valor de cada pessoa e a ÚLTIMA paga o resto.
// (Sem "pelo que cada um comeu": o garçom não sabe de quem é cada item; tirado a pedido do dono da loja.)
// Taxa e desconto entram na proporção. A soma sempre fecha o total; o servidor confere tudo de novo.

export type CloseAccount = {
  table: { id: string; label: string };
  orders: { id: string; code: string; status: string; totalCents: number; createdAt?: string; /** P9: mesa do pedido (API antiga não manda). */ tableId?: string; items?: { productName: string; quantity: number; unitPriceCents: number; lineTotalCents?: number; additionals?: string[] }[] }[];
  pendingOrders: number;
  /** P15: pedidos da conta que ainda não chegaram à mesa (API antiga não manda). */
  undeliveredOrders?: number;
  totalCents: number;
  /** P8: recebimentos das últimas 24 h, para o dono estornar (API antiga não manda). */
  recentReceipts?: RecentReceipt[];
};

type Mode = "ONE" | "EQUAL" | "VALUES";
type Person = { key: number; method: PaymentMethod; amount: string; changeFor: string };

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "ONE", label: "Uma pessoa paga", hint: "Alguém paga a conta toda, numa forma de pagamento." },
  { value: "EQUAL", label: "Dividir igual", hint: "A conta é dividida em partes iguais entre as pessoas." },
  { value: "VALUES", label: "Valores diferentes", hint: "Digite quanto cada um paga; a última pessoa paga o resto." },
];

export const PAYMENT_METHODS: { label: string; value: PaymentMethod }[] = [
  { label: "Dinheiro", value: "DINHEIRO" }, { label: "Pix", value: "PIX" },
  { label: "Crédito", value: "CREDITO" }, { label: "Débito", value: "DEBITO" },
  { label: "Vale-refeição", value: "VR" }, { label: "Vale-alimentação", value: "VA" },
];
const MAX_PEOPLE = 10; // limite da API (2 a 10 formas)

export function TableCloseForm({ account, feePercent, busy, serverError, waiterName, onReceive }: {
  account: CloseAccount;
  feePercent: number;
  busy: boolean;
  /** Recusa do servidor (caixa fechado, desconto acima do limite…): aparece junto do botão Receber. */
  serverError?: string;
  /** Garçom da mesa: a taxa de serviço é dele. `null` = mesa sem garçom; ausente = a tela não sabe. */
  waiterName?: string | null;
  onReceive: (body: ReceiveBody) => void;
}) {
  const seq = useRef(0);
  const newPerson = (method: PaymentMethod = "PIX"): Person => ({ key: ++seq.current, method, amount: "", changeFor: "" });
  const [mode, setMode] = useState<Mode>("ONE");
  const [single, setSingle] = useState<Person>(() => newPerson("DINHEIRO"));
  const [people, setPeople] = useState<Person[]>(() => [newPerson(), newPerson()]);
  const [includeFee, setIncludeFee] = useState(true);
  const [discount, setDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState<DiscountReason | "">("");
  const [error, setError] = useState("");

  const feeOn = includeFee && feePercent > 0;
  const discountCents = parseMoney(discount);
  const totals = closeTotals(account.totalCents, feePercent, feeOn, discountCents ?? 0);
  const total = totals.totalCents;

  // valor de cada pessoa, calculado pelo modo
  const split = useMemo(() => {
    const n = people.length;
    if (mode === "EQUAL") return { shares: splitEqual(total, n), invalid: false };
    if (mode === "VALUES") {
      const typed = people.slice(0, -1).map((p) => parseMoney(p.amount));
      if (typed.some((v) => v === null)) return { shares: [], invalid: true };
      const rest = lastPaysRest(total, typed as number[]);
      return { shares: [...(typed as number[]), rest], invalid: false };
    }
    return { shares: [total], invalid: false };
  }, [mode, people, total]);

  const rest = mode === "VALUES" && !split.invalid ? split.shares[split.shares.length - 1] : 0;
  const problem = discountCents === null ? "Desconto inválido."
    : total <= 0 ? "O desconto não pode zerar a conta."
    : discountCents > 0 && !discountReason ? DISCOUNT_REASON_MISSING
    : split.invalid ? "Confira os valores digitados (ex.: 25,50)."
    : mode === "VALUES" && rest < 0 ? `Os valores passam do total em ${formatCents(-rest)}.`
    : null;

  function parts(): PaymentPart[] {
    if (mode === "ONE") return [{ ...single, amount: "" }];
    const paying = people.map((p, i) => ({ ...p, amount: centsToInput(split.shares[i] ?? 0), cents: split.shares[i] ?? 0 })).filter((p) => p.cents > 0);
    // só uma pessoa com valor = pagamento único (não precisa de plano pago)
    if (paying.length === 1) return [{ ...paying[0], amount: "" }];
    return paying.map(({ cents: _c, ...p }) => p);
  }

  function submit() {
    if (problem) return setError(problem);
    const built = buildReceiveBody({ subtotalCents: account.totalCents, serviceFeePercent: feePercent, includeFee: feeOn, discount, discountReason: discountReason || null, parts: parts() });
    if (!built.ok) return setError(built.error);
    setError("");
    onReceive(built.body);
  }

  const setPerson = (key: number, patch: Partial<Person>) => setPeople((all) => all.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  function setCount(n: number) {
    const count = Math.min(MAX_PEOPLE, Math.max(2, n));
    setPeople((all) => (count > all.length ? [...all, ...Array.from({ length: count - all.length }, () => newPerson())] : all.slice(0, count)));
  }
  const ready = !problem && account.pendingOrders === 0;
  const splitting = mode !== "ONE";
  return (
    <form className="conta-fechar" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <dl className="operacao__summary">
        <div><dt>Consumo</dt><dd>{formatCents(account.totalCents)}</dd></div>
        {feePercent > 0 && <div>
          <dt><label className="operacao__check"><input type="checkbox" checked={includeFee} disabled={busy} onChange={(e) => setIncludeFee(e.target.checked)} /> Taxa de serviço ({feePercent}%)</label></dt>
          <dd>{feeOn ? formatCents(totals.serviceFeeCents) : "—"}</dd>
        </div>}
        {feeOn && waiterName !== undefined && <div>
          <dt className="operacao__muted">{waiterName ? `A taxa fica com ${waiterName}` : "Mesa sem garçom: a taxa fica sem dono"}</dt><dd />
        </div>}
        <div>
          <dt><label>Desconto (R$)<input inputMode="numeric" placeholder="0,00" value={discount} disabled={busy} onChange={(e) => setDiscount(moneyFieldValue(e.target.value))} /></label></dt>
          <dd>{discountCents ? `− ${formatCents(discountCents)}` : "—"}</dd>
        </div>
        {/* P2 (auditoria de exceções): desconto pede o motivo, na mesma lista fechada do pedido manual. */}
        {discountCents ? (
          <div>
            <dt><label>Motivo do desconto
              <select value={discountReason} disabled={busy} onChange={(e) => setDiscountReason(e.target.value as DiscountReason | "")}>
                <option value="">Escolha…</option>
                {Object.entries(DISCOUNT_REASON_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label></dt>
            <dd>{discountReason ? null : <span className="operacao__muted">Obrigatório com desconto</span>}</dd>
          </div>
        ) : null}
        <div className="operacao__summary-total"><dt>Total a receber</dt><dd>{formatCents(Math.max(0, total))}</dd></div>
      </dl>

      <fieldset className="conta-fechar__modos">
        <legend>Como vão pagar?</legend>
        <div className="conta-fechar__opcoes" role="radiogroup">
          {MODES.map((m) => (
            <label key={m.value} className="conta-fechar__opcao" data-checked={mode === m.value}>
              <input type="radio" name="modo" value={m.value} checked={mode === m.value} disabled={busy} onChange={() => { setMode(m.value); setError(""); }} />
              {m.label}
            </label>
          ))}
        </div>
        <p className="operacao__muted">{MODES.find((m) => m.value === mode)?.hint}</p>
      </fieldset>

      {mode === "ONE" ? (
        <div className="operacao__row">
          <MethodSelect value={single.method} disabled={busy} onChange={(method) => setSingle({ ...single, method, changeFor: "" })} />
          {single.method === "DINHEIRO" && <label>Troco para (opcional)<input inputMode="numeric" placeholder="0,00" value={single.changeFor} disabled={busy} onChange={(e) => setSingle({ ...single, changeFor: moneyFieldValue(e.target.value) })} /></label>}
        </div>
      ) : (
        <>
          <div className="conta-fechar__pessoas-qtd">
            <span>Quantas pessoas vão pagar?</span>
            <div className="conta-fechar__stepper">
              <button type="button" className="ds-button" aria-label="Uma pessoa a menos" disabled={busy || people.length <= 2} onClick={() => setCount(people.length - 1)}>−</button>
              <strong aria-live="polite">{people.length}</strong>
              <button type="button" className="ds-button" aria-label="Uma pessoa a mais" disabled={busy || people.length >= MAX_PEOPLE} onClick={() => setCount(people.length + 1)}>+</button>
            </div>
          </div>

          <ol className="conta-fechar__pessoas">
            {people.map((p, i) => {
              const last = i === people.length - 1;
              const share = split.shares[i] ?? 0;
              const typed = mode === "VALUES" && !last;
              return (
                <li key={p.key}>
                  <span className="conta-fechar__pessoa">Pessoa {i + 1}</span>
                  {typed ? (
                    <label className="conta-fechar__valor">Valor (R$)<input inputMode="numeric" placeholder="0,00" value={p.amount} disabled={busy} onChange={(e) => setPerson(p.key, { amount: moneyFieldValue(e.target.value) })} /></label>
                  ) : (
                    <span className="conta-fechar__valor conta-fechar__valor--auto">
                      <strong>{split.invalid ? "—" : formatCents(Math.max(0, share))}</strong>
                      {mode === "VALUES" ? <small>o resto</small> : null}
                    </span>
                  )}
                  <MethodSelect value={p.method} disabled={busy} onChange={(method) => setPerson(p.key, { method, changeFor: "" })} />
                  {p.method === "DINHEIRO" && <label>Troco para<input inputMode="numeric" placeholder="0,00" value={p.changeFor} disabled={busy} onChange={(e) => setPerson(p.key, { changeFor: moneyFieldValue(e.target.value) })} /></label>}
                </li>
              );
            })}
          </ol>
        </>
      )}

      {splitting ? (
        <p className={problem ? "operacao__warning" : "conta-fechar__ok"} role="status">
          {problem ?? `Divisão fechada: a soma dá ${formatCents(total)}.`}
        </p>
      ) : null}
      {splitting ? <p className="operacao__muted">Pagar em mais de uma forma está nos planos pagos. Dinheiro em qualquer parte exige o caixa aberto.</p> : null}
      {account.pendingOrders > 0 ? <p className="operacao__warning">Aceite ou recuse os {account.pendingOrders} pedido(s) pendente(s) antes de receber.</p> : null}
      {/* P15: receber com prato a caminho é permitido; o aviso evita a surpresa (e a mesa fica marcada até a entrega). */}
      {account.undeliveredOrders ? <p className="operacao__warning" role="status">{undeliveredText(account.undeliveredOrders)}</p> : null}
      {error || serverError ? <p className="operacao__message" role="alert">{error || serverError}</p> : null}
      <button className="ds-button ds-button--primary conta-fechar__receber" type="submit" disabled={busy || !ready}>Receber {formatCents(Math.max(0, total))}</button>
    </form>
  );
}

function MethodSelect({ value, disabled, onChange }: { value: PaymentMethod; disabled: boolean; onChange: (method: PaymentMethod) => void }) {
  return (
    <label>Forma
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as PaymentMethod)}>
        {PAYMENT_METHODS.map((m) => <option value={m.value} key={m.value}>{m.label}</option>)}
      </select>
    </label>
  );
}
