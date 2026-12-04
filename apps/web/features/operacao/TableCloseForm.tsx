"use client";

import { useMemo, useRef, useState } from "react";
import type { PaymentMethod } from "@/core/domain/storefront";
import { formatCents } from "@/shared/format/money";
import { buildReceiveBody, closeTotals, parseMoney, type PaymentPart, type ReceiveBody } from "./tableClose";
import { centsToInput, lastPaysRest, splitByItems, splitEqual, type ItemLine } from "./splitBill";

// FECHAR A CONTA DA MESA: resumo (consumo, taxa, desconto, total) + COMO VÃO PAGAR, com a divisão calculada sozinha:
//  - "Uma pessoa paga tudo": só a forma (e o troco, se for dinheiro);
//  - "Dividir igual": escolhe quantas pessoas, a tela calcula o valor de cada uma;
//  - "Cada um paga um valor": digita o valor de cada pessoa e a ÚLTIMA paga o resto;
//  - "Pelo que cada um comeu": toca na pessoa ao lado de cada item; item de mais de uma pessoa é dividido entre elas.
// Taxa e desconto entram na proporção. A soma sempre fecha o total; o servidor confere tudo de novo.

export type CloseAccount = {
  table: { id: string; label: string };
  orders: { id: string; code: string; status: string; totalCents: number; createdAt?: string; items?: { productName: string; quantity: number; unitPriceCents: number }[] }[];
  pendingOrders: number;
  totalCents: number;
};

type Mode = "ONE" | "EQUAL" | "VALUES" | "ITEMS";
type Person = { key: number; method: PaymentMethod; amount: string; changeFor: string };

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "ONE", label: "Uma pessoa paga tudo", hint: "Uma forma de pagamento." },
  { value: "EQUAL", label: "Dividir igual", hint: "Todo mundo paga o mesmo valor." },
  { value: "VALUES", label: "Cada um paga um valor", hint: "Digite quanto cada um paga; a última pessoa paga o resto." },
  { value: "ITEMS", label: "Pelo que cada um comeu", hint: "Marque de quem é cada item. Item de mais de uma pessoa é dividido entre elas." },
];

export const PAYMENT_METHODS: { label: string; value: PaymentMethod }[] = [
  { label: "Dinheiro", value: "DINHEIRO" }, { label: "Pix", value: "PIX" },
  { label: "Crédito", value: "CREDITO" }, { label: "Débito", value: "DEBITO" },
  { label: "Vale-refeição", value: "VR" }, { label: "Vale-alimentação", value: "VA" },
];
const MAX_PEOPLE = 10; // limite da API (2 a 10 formas)

export function TableCloseForm({ account, feePercent, busy, onReceive }: {
  account: CloseAccount;
  feePercent: number;
  busy: boolean;
  onReceive: (body: ReceiveBody) => void;
}) {
  const seq = useRef(0);
  const newPerson = (method: PaymentMethod = "PIX"): Person => ({ key: ++seq.current, method, amount: "", changeFor: "" });
  const [mode, setMode] = useState<Mode>("ONE");
  const [single, setSingle] = useState<Person>(() => newPerson("DINHEIRO"));
  const [people, setPeople] = useState<Person[]>(() => [newPerson(), newPerson()]);
  const [owners, setOwners] = useState<Record<string, number[]>>({});
  const [includeFee, setIncludeFee] = useState(true);
  const [discount, setDiscount] = useState("");
  const [error, setError] = useState("");

  const feeOn = includeFee && feePercent > 0;
  const discountCents = parseMoney(discount);
  const totals = closeTotals(account.totalCents, feePercent, feeOn, discountCents ?? 0);
  const total = totals.totalCents;

  // linhas da conta para "pelo que cada um comeu" (item a item; pedido sem itens vira uma linha só)
  const lines = useMemo(() => account.orders.flatMap((o) => (o.items?.length
    ? o.items.map((it, i) => ({ key: `${o.id}:${i}`, cents: it.unitPriceCents * it.quantity, label: `${it.quantity}× ${it.productName}`, order: o.code }))
    : [{ key: o.id, cents: o.totalCents, label: `Pedido ${o.code}`, order: o.code }])), [account.orders]);

  // valor de cada pessoa, calculado pelo modo
  const split = useMemo(() => {
    const n = people.length;
    if (mode === "EQUAL") return { shares: splitEqual(total, n), missing: 0, invalid: false };
    if (mode === "VALUES") {
      const typed = people.slice(0, -1).map((p) => parseMoney(p.amount));
      if (typed.some((v) => v === null)) return { shares: [], missing: 0, invalid: true };
      const rest = lastPaysRest(total, typed as number[]);
      return { shares: [...(typed as number[]), rest], missing: 0, invalid: false };
    }
    if (mode === "ITEMS") {
      const r = splitByItems(total, lines as ItemLine[], owners, n);
      return { shares: r.shares, missing: r.unassignedCents, invalid: false };
    }
    return { shares: [total], missing: 0, invalid: false };
  }, [mode, people, total, lines, owners]);

  const rest = mode === "VALUES" && !split.invalid ? split.shares[split.shares.length - 1] : 0;
  const problem = discountCents === null ? "Desconto inválido."
    : total <= 0 ? "O desconto não pode zerar a conta."
    : split.invalid ? "Confira os valores digitados (ex.: 25,50)."
    : mode === "VALUES" && rest < 0 ? `Os valores passam do total em ${formatCents(-rest)}.`
    : mode === "ITEMS" && split.missing > 0 ? `Falta marcar de quem são itens que somam ${formatCents(split.missing)}.`
    : null;

  function parts(): PaymentPart[] {
    if (mode === "ONE") return [{ ...single, amount: "" }];
    const paying = people.map((p, i) => ({ ...p, amount: centsToInput(split.shares[i] ?? 0), cents: split.shares[i] ?? 0 })).filter((p) => p.cents > 0);
    // só uma pessoa com valor = pagamento único (não precisa do plano PRO)
    if (paying.length === 1) return [{ ...paying[0], amount: "" }];
    return paying.map(({ cents: _c, ...p }) => p);
  }

  function submit() {
    if (problem) return setError(problem);
    const built = buildReceiveBody({ subtotalCents: account.totalCents, serviceFeePercent: feePercent, includeFee: feeOn, discount, parts: parts() });
    if (!built.ok) return setError(built.error);
    setError("");
    onReceive(built.body);
  }

  const setPerson = (key: number, patch: Partial<Person>) => setPeople((all) => all.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  function setCount(n: number) {
    const count = Math.min(MAX_PEOPLE, Math.max(2, n));
    setPeople((all) => (count > all.length ? [...all, ...Array.from({ length: count - all.length }, () => newPerson())] : all.slice(0, count)));
    // quem saiu deixa de ser dono dos itens
    setOwners((all) => Object.fromEntries(Object.entries(all).map(([k, who]) => [k, who.filter((p) => p < count)])));
  }
  const toggleOwner = (line: string, person: number) => setOwners((all) => {
    const who = all[line] ?? [];
    return { ...all, [line]: who.includes(person) ? who.filter((p) => p !== person) : [...who, person].sort((a, b) => a - b) };
  });
  const shareAll = (line: string) => setOwners((all) => ({ ...all, [line]: people.map((_, i) => i) }));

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
        <div>
          <dt><label>Desconto (R$)<input inputMode="decimal" placeholder="0,00" value={discount} disabled={busy} onChange={(e) => setDiscount(e.target.value)} /></label></dt>
          <dd>{discountCents ? `− ${formatCents(discountCents)}` : "—"}</dd>
        </div>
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
          {single.method === "DINHEIRO" && <label>Troco para (opcional)<input inputMode="decimal" placeholder="0,00" value={single.changeFor} disabled={busy} onChange={(e) => setSingle({ ...single, changeFor: e.target.value })} /></label>}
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

          {mode === "ITEMS" && (
            <ul className="conta-fechar__itens" aria-label="De quem é cada item">
              {lines.map((line) => {
                const who = owners[line.key] ?? [];
                return (
                  <li key={line.key} data-missing={who.length === 0}>
                    <div className="conta-fechar__item-nome"><span>{line.label}</span><strong>{formatCents(line.cents)}</strong></div>
                    <div className="conta-fechar__donos">
                      {people.map((_, i) => (
                        <button key={i} type="button" className="conta-fechar__dono" aria-pressed={who.includes(i)} aria-label={`Pessoa ${i + 1}`} disabled={busy} onClick={() => toggleOwner(line.key, i)}>{i + 1}</button>
                      ))}
                      <button type="button" className="ds-button ds-button--quiet" disabled={busy} onClick={() => shareAll(line.key)}>Todos</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <ol className="conta-fechar__pessoas">
            {people.map((p, i) => {
              const last = i === people.length - 1;
              const share = split.shares[i] ?? 0;
              const typed = mode === "VALUES" && !last;
              return (
                <li key={p.key}>
                  <span className="conta-fechar__pessoa">Pessoa {i + 1}</span>
                  {typed ? (
                    <label className="conta-fechar__valor">Valor (R$)<input inputMode="decimal" placeholder="0,00" value={p.amount} disabled={busy} onChange={(e) => setPerson(p.key, { amount: e.target.value })} /></label>
                  ) : (
                    <span className="conta-fechar__valor conta-fechar__valor--auto">
                      <strong>{split.invalid ? "—" : formatCents(Math.max(0, share))}</strong>
                      {mode === "VALUES" ? <small>o resto</small> : null}
                    </span>
                  )}
                  <MethodSelect value={p.method} disabled={busy} onChange={(method) => setPerson(p.key, { method, changeFor: "" })} />
                  {p.method === "DINHEIRO" && <label>Troco para<input inputMode="decimal" placeholder="0,00" value={p.changeFor} disabled={busy} onChange={(e) => setPerson(p.key, { changeFor: e.target.value })} /></label>}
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
      {splitting ? <p className="operacao__muted">Pagar em mais de uma forma é do plano PRO. Dinheiro em qualquer parte exige o caixa aberto.</p> : null}
      {account.pendingOrders > 0 ? <p className="operacao__warning">Aceite ou recuse os {account.pendingOrders} pedido(s) pendente(s) antes de receber.</p> : null}
      {error ? <p className="operacao__message" role="alert">{error}</p> : null}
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
