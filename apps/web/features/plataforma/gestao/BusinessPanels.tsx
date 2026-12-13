"use client";

import type { BusinessMonth, BusinessSituation, PlatformBusinessOverview } from "@meucardapio/shared-types";
import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Button, DataTable } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { type ChipLevel, formatCount, formatRate, monthLabel, monthLong, niceMax, plural, SITUATION_LABEL, SITUATION_LEVEL, SITUATION_ORDER } from "./businessModel";

const LEVEL_ICON: Record<ChipLevel, "check" | "alert" | "close" | "info"> = { ok: "check", warn: "alert", fail: "close", idle: "info", note: "info" };

/** Chip de situação: ícone + texto (a cor nunca vem sozinha). */
export function Chip({ level, children }: { level: ChipLevel; children: ReactNode }) {
  return <span className={`gs-chip gs-chip--${level}`}><Icon name={LEVEL_ICON[level]} size={13} />{children}</span>;
}

export function SituationChip({ situation }: { situation: BusinessSituation }) {
  return <Chip level={SITUATION_LEVEL[situation]}>{SITUATION_LABEL[situation]}</Chip>;
}

/** Cartão de número: rótulo, valor e, se houver, a comparação com um período com nome. */
export function StatTile({ label, value, delta, hint, chip }: { label: string; value: string; delta?: string | null; hint?: string; chip?: ReactNode }) {
  return <div className="gs-tile">
    <span className="gs-tile__label">{label}</span>
    <strong className="gs-tile__value">{value}</strong>
    {delta && <span className="gs-tile__delta">{delta}</span>}
    {chip}
    {hint && <span className="gs-tile__hint">{hint}</span>}
  </div>;
}

/** Recebido por mês (12 meses): uma série, barras finas com topo arredondado; dica ao passar o mouse ou com as setas; tabela ao lado. */
export function MonthlyChart({ months }: { months: BusinessMonth[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);
  const top = niceMax(Math.max(0, ...months.map((m) => m.receivedCents)));
  const peak = months.reduce((best, m, i) => (m.receivedCents > (months[best]?.receivedCents ?? 0) ? i : best), 0);
  const current = months.length - 1;
  const shown = active === null ? null : months[active];

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    setActive((cur) => Math.min(current, Math.max(0, (cur ?? (step > 0 ? -1 : current + 1)) + step)));
  }

  return <section className="platform-panel gs-chart" aria-label="Recebido por mês">
    <header className="gs-chart__head">
      <div>
        <h2>Recebido por mês</h2>
        <p className="gs-note">Cobranças de assinatura aprovadas, nos últimos 12 meses.</p>
      </div>
      <Button onClick={() => setView((v) => (v === "chart" ? "table" : "chart"))}>{view === "chart" ? "Ver tabela" : "Ver gráfico"}</Button>
    </header>
    {view === "table" ? <DataTable label="Recebido por mês, em tabela" headers={["Mês", "Recebido", "Cobranças", "Reembolsado", "Lojas novas", "Novos pagantes", "Não renovaram"]}>
      {[...months].reverse().map((m) => <tr key={m.month}>
        <th scope="row">{monthLong(m.month)}{m.month === months[current]?.month ? " (até hoje)" : ""}</th>
        <td className="gs-num">{formatCents(m.receivedCents)}</td>
        <td className="gs-num">{formatCount(m.payments)}</td>
        <td className="gs-num">{m.refundedCents ? formatCents(m.refundedCents) : "—"}</td>
        <td className="gs-num">{formatCount(m.newStores)}</td>
        <td className="gs-num">{formatCount(m.newPaying)}</td>
        <td className="gs-num">{formatCount(m.lost)}</td>
      </tr>)}
    </DataTable> : <>
      <div className="gs-legend" aria-hidden="true"><span className="gs-legend__bar" /> recebido <span className="gs-legend__bar gs-legend__bar--partial" /> mês atual (até hoje)</div>
      <div className="gs-plot" role="group" tabIndex={0} onKeyDown={onKey} onBlur={() => setActive(null)}
        aria-label={`Recebido por mês. Maior mês: ${months[peak] ? `${monthLong(months[peak].month)}, ${formatCents(months[peak].receivedCents)}` : "nenhum"}. Use as setas para ver cada mês ou abra a tabela.`}>
        {top > 0 && <>
          <span className="gs-grid gs-grid--top"><span>{formatCents(top)}</span></span>
          <span className="gs-grid gs-grid--mid"><span>{formatCents(top / 2)}</span></span>
        </>}
        <div className="gs-bars">
          {months.map((m, i) => {
            const height = top > 0 ? (m.receivedCents / top) * 100 : 0;
            return <div key={m.month} className={`gs-bars__col${active === i ? " gs-bars__col--active" : ""}`} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
              <div className="gs-bars__track">
                {i === peak && m.receivedCents > 0 && <span className="gs-bars__label">{formatCents(m.receivedCents)}</span>}
                <span className={`gs-bars__bar${i === current ? " gs-bars__bar--partial" : ""}`} style={{ height: `${height}%` }} />
              </div>
              <span className="gs-bars__month">{monthLabel(m.month)}</span>
            </div>;
          })}
        </div>
        {shown && active !== null && <div className={`gs-tip gs-tip--${active < months.length / 2 ? "right" : "left"}`}
          style={{ "--x": (active < months.length / 2 ? active + 1 : active) / months.length } as CSSProperties} role="status">
          <strong>{monthLong(shown.month)}{active === current ? " (até hoje)" : ""}</strong>
          <span>{formatCents(shown.receivedCents)} em {plural(shown.payments, "cobrança", "cobranças")}</span>
          {shown.refundedCents > 0 && <span>{formatCents(shown.refundedCents)} reembolsado</span>}
          <span>{plural(shown.newStores, "loja nova", "lojas novas")} · {plural(shown.newPaying, "novo pagante", "novos pagantes")}</span>
          <span>{plural(shown.lost, "não renovou", "não renovaram")}</span>
        </div>}
      </div>
    </>}
  </section>;
}

/** Quantas lojas em cada situação: lista com chip (ícone + texto), número e uma barra fina neutra de proporção. */
export function SituationList({ counts }: { counts: PlatformBusinessOverview["counts"] }) {
  const total = Math.max(counts.total, 1);
  return <section className="platform-panel" aria-label="Lojas por situação">
    <h2>Lojas por situação <span className="gs-muted">({formatCount(counts.total)})</span></h2>
    <ul className="gs-situations">
      {SITUATION_ORDER.map((s) => <li key={s}>
        <SituationChip situation={s} />
        <span className="gs-situations__track" aria-hidden="true"><span style={{ width: `${(counts[s] / total) * 100}%` }} /></span>
        <strong className="gs-num">{formatCount(counts[s])}</strong>
      </li>)}
    </ul>
  </section>;
}

export function PlansTable({ plans, mrrCents }: { plans: PlatformBusinessOverview["plans"]; mrrCents: number }) {
  return <section className="platform-panel" aria-label="Receita por plano">
    <h2>Receita por plano</h2>
    {plans.length === 0 ? <p className="platform-muted">Nenhum plano ativo.</p>
      : <DataTable label="Receita por plano" headers={["Plano", "Preço por mês", "Pagantes", "MRR", "Parte do MRR"]}>
        {plans.map((p) => <tr key={p.code}>
          <th scope="row">{p.name}</th>
          <td className="gs-num">{formatCents(p.priceCents)}</td>
          <td className="gs-num">{formatCount(p.paying)}</td>
          <td className="gs-num">{formatCents(p.mrrCents)}</td>
          <td className="gs-num">{mrrCents > 0 ? formatRate(p.mrrCents / mrrCents) : "—"}</td>
        </tr>)}
      </DataTable>}
  </section>;
}

/** De onde sai a previsão dos próximos 30 dias, com as suposições escritas. */
export function ForecastPanel({ overview }: { overview: PlatformBusinessOverview }) {
  const f = overview.forecast;
  const r = overview.rates;
  return <section className="platform-panel" aria-label="Como a previsão é calculada">
    <h2>Previsão: próximos 30 dias</h2>
    <dl className="gs-forecast">
      <div>
        <dt>Renovações</dt>
        <dd>{plural(f.renewalsDue, "assinatura vence", "assinaturas vencem")} ({formatCents(f.renewalsDueCents)}) × {formatRate(f.renewalRateAssumed)} de renovação</dd>
        <dd className="gs-num"><strong>{formatCents(f.renewalsExpectedCents)}</strong></dd>
      </div>
      <div>
        <dt>Testes que viram pagantes</dt>
        <dd>{plural(f.trialsEnding, "teste acaba", "testes acabam")} × {formatRate(f.conversionRateAssumed)} de conversão × {formatCents(f.trialPlanPriceCents)}
          {f.conversionsExpected > 0 && ` (≈ ${f.conversionsExpected.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} lojas)`}</dd>
        <dd className="gs-num"><strong>{formatCents(f.conversionsExpectedCents)}</strong></dd>
      </div>
      <div className="gs-forecast__total">
        <dt>Total estimado</dt>
        <dd />
        <dd className="gs-num"><strong>{formatCents(f.next30Cents)}</strong></dd>
      </div>
    </dl>
    <ul className="gs-assumptions">
      <li>{r.renewal === null
        ? "Ainda não há histórico de renovação: a conta supõe que todos renovam."
        : `Renovação medida nos últimos 90 dias: ${formatCount(r.renewed90)} renovaram e ${formatCount(r.lost90)} não.`}</li>
      <li>{r.trialConversion === null
        ? "Nenhum teste terminou nos últimos 90 dias: a conta supõe que nenhum teste vira pagante."
        : `Conversão medida nos últimos 90 dias: ${formatCount(r.trialsConverted90)} de ${formatCount(r.trialsEnded90)} testes viraram pagantes.`}</li>
      <li>Lojas devendo não entram na conta; se pagarem, é receita a mais.</li>
    </ul>
  </section>;
}
