"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { PlanStatusBanner } from "@/features/planos/PlanStatusBanner";
import { useStore } from "@/features/shell/StoreProvider";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";
import { formatInStoreTimezone } from "@/shared/format/storeTime";
import { Icon } from "@/shared/icons/Icon";
import { Shine } from "@/shared/ui/Shine";
import { CurrentOrdersCard } from "./components/CurrentOrdersCard";
import { OrderTypesCard } from "./components/OrderTypesCard";
import { PromoCard } from "./components/PromoCard";
import { RevenueCard } from "./components/RevenueCard";
import { StoreOperations } from "./components/StoreOperations";
import { TopProductsCard } from "./components/TopProductsCard";
import { useHiddenValues } from "./hooks/useHiddenValues";
import { useInicioData } from "./hooks/useInicioData";
import { visiblePromoCards } from "./promoCards";
import { buildPeriodMetrics, buildPeriodSeries, monthRange, weekRange } from "./services/inicioMetrics";
import "./inicio.css";

type Update = { error: string | null; updatedAt: Date | null; retry: () => void };

function UpdateNotice({ label, source }: { label: string; source: Update }) {
  const timeZone = useStoreTimezone();
  if (!source.error) return null;
  return (
    <div className="inicio-notice" role="status">
      <span><strong>{label}.</strong> {source.error}{source.updatedAt && ` Última atualização às ${formatInStoreTimezone(source.updatedAt, timeZone, { hour: "2-digit", minute: "2-digit" })}.`}</span>
      <button type="button" onClick={source.retry}>Tentar novamente</button>
    </div>
  );
}

export function InicioPage() {
  const { month, week, open, waiting, legacyOrders } = useInicioData();
  const { hidden, toggle } = useHiddenValues();
  const store = useStore();
  const timeZone = useStoreTimezone();
  const [period, setPeriod] = useState<"month" | "week">("week");
  const [queue, setQueue] = useState<"open" | "pix">("open");
  const periodSource = period === "month" ? month : week;
  const completeOrders = legacyOrders.data && !legacyOrders.error && !legacyOrders.data.openCapped && !legacyOrders.data.openHidden
    ? legacyOrders.data.orders : null;
  const metrics = useMemo(() => {
    if (!periodSource.data || !periodSource.updatedAt) return null;
    const getRange = period === "month" ? monthRange : weekRange;
    const range = getRange(periodSource.updatedAt, timeZone);
    const sales = buildPeriodMetrics(periodSource.data, range, completeOrders, timeZone);
    return {
      ...sales,
      customerCount: periodSource.data.customerCount,
      monthSeries: buildPeriodSeries(sales.byDay, range, timeZone),
    };
  }, [period, periodSource.data, periodSource.updatedAt, timeZone, completeOrders]);

  const hideOrderValues = hidden || month.data?.revenueCents === undefined;
  const updatedAt = open.updatedAt ?? waiting.updatedAt ?? month.updatedAt ?? week.updatedAt;
  const pixCount = waiting.data?.count === 200 ? "200+" : waiting.data?.count;
  return (
    <main className="inicio">
      <PlanStatusBanner variant="desktop" plansHref="/dashboard/planos" />
      <PlanStatusBanner variant="mobile" plansHref="/dashboard/planos" />
      <SetupHints screen="inicio" />
      <header className="inicio__heading">
        <div>
          <h1>Visão geral</h1>
          <div className="inicio__context">
            {store && <span className="inicio__store">{store.name}</span>}
            {updatedAt && (
              <time dateTime={updatedAt.toISOString()}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                  <rect x="3" y="5" width="18" height="16" rx="3" />
                  <path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2M7 17.5h2" />
                </svg>
                {formatInStoreTimezone(updatedAt, timeZone, { day: "numeric", month: "long", year: "numeric" })}
              </time>
            )}
          </div>
        </div>
        <Link className="ds-button ds-button--primary inicio-primary" href="/dashboard/pedidos/novo"><Icon name="plus" size={19} strokeWidth={2} />Novo pedido</Link>
      </header>

      <div className="inicio__overview">
        <div className="inicio__layout">
          <section className="inicio-card inicio-queue" id="inicio-fila" aria-label="Fila de pedidos" tabIndex={-1}>
            <div className="inicio-section-title"><h2>Fila de pedidos</h2><Link href="/dashboard/pedidos">Abrir painel <Icon name="chevronRight" size={15} /></Link></div>
            <div className="inicio-switch inicio-queue__switch" role="group" aria-label="Escolher fila de pedidos">
              <button type="button" aria-pressed={queue === "open"} onClick={() => setQueue("open")}>Em andamento <b>{open.data?.total ?? "—"}</b></button>
              <button type="button" aria-pressed={queue === "pix"} onClick={() => setQueue("pix")}>Pix pendentes <b>{pixCount ?? "—"}</b></button>
            </div>
            {queue === "open" ? <>
              <UpdateNotice label="Pedidos em andamento" source={open} />
              <CurrentOrdersCard title="Pedidos em andamento" data={open.data} error={open.error} hidden={hideOrderValues} />
            </> : <>
              <UpdateNotice label="Pix pendentes" source={waiting} />
              <CurrentOrdersCard title="Pix pendentes" waiting data={waiting.data} error={waiting.error} hidden={hideOrderValues} />
            </>}
          </section>

          <section className="inicio-card inicio-performance" aria-label="Desempenho de vendas">
            <div className="inicio-performance__header">
              <h2>{metrics && metrics.revenueCents === undefined ? "Vendas aceitas" : "Faturamento"}</h2>
              <div className="inicio-switch" role="group" aria-label="Período dos indicadores de vendas">
                <button type="button" aria-pressed={period === "week"} onClick={() => setPeriod("week")}>7 dias</button>
                <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>Este mês</button>
              </div>
            </div>
            <UpdateNotice label={period === "month" ? "Resumo do mês" : "Últimos 7 dias"} source={periodSource} />
            {metrics ? (
              <RevenueCard metrics={metrics} weekly={period === "week"} hidden={hidden} onToggleHidden={toggle} teamHref="/dashboard/equipe" />
            ) : !periodSource.error && <div aria-label="Carregando vendas" aria-busy="true"><Shine height={180} /></div>}
          </section>
        </div>
        {metrics && periodSource.data && (
          <div className="inicio__insights">
            <TopProductsCard products={periodSource.data.topProducts} hidden={hidden || metrics.revenueCents === undefined} reportsHref="/dashboard/relatorios" weekly={period === "week"} />
            <OrderTypesCard orderTypes={metrics.orderTypes} weekly={period === "week"} />
          </div>
        )}
        <StoreOperations />
      </div>
      {visiblePromoCards().map((config) => <PromoCard key={config.id} config={config} />)}
    </main>
  );
}
