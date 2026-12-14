"use client";

import "./gestao.css";
import { BUSINESS_DUE_DAYS_OPTIONS, type BusinessGroup, type PlatformAccountRow, type PlatformBusinessOverview } from "@meucardapio/shared-types";
import { useCallback, useMemo, useState } from "react";
import { Button, StateMessage } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { ManualPaymentDialog } from "../cobranca/ManualPaymentDialog";
import { usePlatform } from "../PlatformShell";
import { PlatformHeading } from "../PlatformUi";
import { usePlatformResource } from "../usePlatformResource";
import { BusinessAccounts } from "./BusinessAccounts";
import { businessApi } from "./businessApi";
import { Chip, ForecastPanel, MonthlyChart, PlansTable, SituationList, StatTile } from "./BusinessPanels";
import { deltaText, formatClock, formatCount, formatRate, groupCounts, monthLabel, plural } from "./businessModel";

// GESTÃO (só a equipe ADMIN da plataforma): quem paga, quem deve, quem está perto de vencer, quanto entra e quanto deve entrar.

export function PlatformBusiness() {
  const { session } = usePlatform();
  if (session.role !== "ADMIN") {
    return <>
      <PlatformHeading title="Gestão" />
      <StateMessage tone="warning" title="Só administradores da plataforma veem a gestão (receita e clientes)." />
    </>;
  }
  return <BusinessDashboard />;
}

function BusinessDashboard() {
  const [dueDays, setDueDays] = useState(7);
  const [group, setGroup] = useState<BusinessGroup>("overdue");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [paying, setPaying] = useState<PlatformAccountRow | null>(null);
  const [notice, setNotice] = useState("");

  const loadOverview = useCallback(() => businessApi.overview(dueDays), [dueDays]);
  const overview = usePlatformResource(loadOverview);
  const loadAccounts = useCallback(() => businessApi.accounts({ group, dueDays, q: query, page }), [group, dueDays, query, page]);
  const accounts = usePlatformResource(loadAccounts);
  const counts = useMemo(() => (overview.data ? groupCounts(overview.data.counts) : null), [overview.data]);

  return <>
    <PlatformHeading title="Gestão" description="Clientes por situação, receita das assinaturas e o que deve entrar nos próximos 30 dias." />
    <div className="gs-filters" role="group" aria-label="Filtros da gestão">
      <label className="platform-field">“Perto de vencer” é até<select value={dueDays} onChange={(e) => { setDueDays(Number(e.target.value)); setPage(1); }}>
        {BUSINESS_DUE_DAYS_OPTIONS.map((d) => <option key={d} value={d}>{d} dias</option>)}
      </select></label>
      <Button onClick={() => { overview.reload(); accounts.reload(); }} busy={overview.loading}>Atualizar</Button>
      {overview.data && <span className="gs-updated" role="status">Atualizado às {formatClock(overview.data.generatedAt)}</span>}
    </div>

    {notice && <p className="platform-message platform-message--ok" role="status">{notice}</p>}
    {overview.loading && <StateMessage busy title="Carregando a gestão…" />}
    {overview.error && <StateMessage tone="danger" title={overview.error} action={<Button onClick={overview.reload}>Tentar novamente</Button>} />}
    {overview.data && <Overview data={overview.data} />}

    <BusinessAccounts
      group={group} query={query} dueDays={dueDays} counts={counts}
      data={accounts.data} loading={accounts.loading} error={accounts.error} retry={accounts.reload}
      onGroup={(g) => { setGroup(g); setPage(1); }}
      onSearch={(q) => { if (q === query && page === 1) accounts.reload(); setQuery(q); setPage(1); }}
      onPage={setPage}
      onPay={(row) => { setNotice(""); setPaying(row); }}
    />
    {paying && <ManualPaymentDialog storeId={paying.storeId} storeName={paying.name} currentPlanCode={paying.planCode}
      onClose={() => setPaying(null)}
      onDone={(message) => { setPaying(null); setNotice(`${paying.name}: ${message}`); overview.reload(); accounts.reload(); }} />}
  </>;
}

function Overview({ data }: { data: PlatformBusinessOverview }) {
  const { money, rates, counts } = data;
  const thisMonth = data.monthly[data.monthly.length - 1];
  const lastMonth = data.monthly[data.monthly.length - 2];
  const lastLabel = lastMonth ? monthLabel(lastMonth.month) : "mês passado";
  const trials = counts.trial + counts.trial_ending;
  const dueSoon = counts.due_soon + counts.trial_ending;
  return <>
    <section className="gs-hero" aria-label="Receita recorrente mensal">
      <span className="gs-hero__label">Receita recorrente mensal (MRR)</span>
      <strong className="gs-hero__value">{formatCents(money.mrrCents)}</strong>
      <span className="gs-hero__hint">
        {plural(money.payingCount, "pagante em dia", "pagantes em dia")} · ticket médio {formatCents(money.arpaCents)} · por ano (ARR) {formatCents(money.arrCents)}
      </span>
    </section>

    <div className="gs-tiles" role="list" aria-label="Resumo da gestão">
      <div role="listitem"><StatTile label={`Recebido em ${thisMonth ? monthLabel(thisMonth.month) : "este mês"} (até hoje)`} value={formatCents(money.receivedThisMonthCents)}
        delta={deltaText(money.receivedThisMonthCents, money.receivedLastMonthCents, lastLabel)}
        hint={`${lastLabel}: ${formatCents(money.receivedLastMonthCents)}`} /></div>
      <div role="listitem"><StatTile label="Previsão: próximos 30 dias" value={formatCents(data.forecast.next30Cents)} hint="renovações esperadas + testes que devem virar pagantes" /></div>
      <div role="listitem"><StatTile label="Devendo (em Consulta)" value={formatCents(money.overdueCents)}
        chip={counts.overdue > 0 ? <Chip level="fail">{plural(counts.overdue, "loja", "lojas")}</Chip> : <Chip level="ok">ninguém</Chip>}
        hint="venceram há até 7 dias e ainda podem pagar" /></div>
      <div role="listitem"><StatTile label="Suspensas por falta de pagamento" value={formatCents(money.suspendedCents)}
        chip={counts.suspended > 0 ? <Chip level="fail">{plural(counts.suspended, "loja", "lojas")}</Chip> : undefined}
        hint="venceram há mais de 7 dias" /></div>
      <div role="listitem"><StatTile label={`Perto de vencer (até ${data.dueDays} dias)`} value={formatCents(money.dueSoonCents)}
        chip={dueSoon > 0 ? <Chip level="warn">{plural(dueSoon, "loja", "lojas")}</Chip> : undefined}
        hint={`${plural(counts.due_soon, "pagante", "pagantes")} · ${plural(counts.trial_ending, "teste acabando", "testes acabando")}`} /></div>
      <div role="listitem"><StatTile label="Em teste" value={formatCount(trials)}
        hint={rates.trialConversion === null ? "sem testes encerrados nos últimos 90 dias" : `conversão em 90 dias: ${formatRate(rates.trialConversion)} (${rates.trialsConverted90} de ${rates.trialsEnded90})`} /></div>
      <div role="listitem"><StatTile label="Renovação (90 dias)" value={formatRate(rates.renewal)}
        hint={`${plural(rates.renewed90, "renovou", "renovaram")} · ${formatCount(rates.lost90)} não · ${formatCount(rates.lost30)} não renovaram nos últimos 30 dias`} /></div>
      <div role="listitem"><StatTile label="Recebido em 12 meses" value={formatCents(money.received12mCents)} hint={`${plural(counts.total, "loja cadastrada", "lojas cadastradas")}`} /></div>
    </div>

    <div className="gs-layout">
      <MonthlyChart months={data.monthly} />
      <SituationList counts={counts} />
    </div>
    <div className="gs-layout gs-layout--even">
      <ForecastPanel overview={data} />
      <PlansTable plans={data.plans} mrrCents={money.mrrCents} />
    </div>
  </>;
}
