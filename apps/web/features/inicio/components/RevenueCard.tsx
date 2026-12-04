import Link from "next/link";
import { useHelp } from "@/features/ajuda/HelpWidget";
import { moneyOrHidden } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { useRevenueNotice } from "../hooks/useRevenueNotice";
import type { InicioMetrics } from "../services/inicioMetrics";
import { MonthChart } from "./MonthChart";

type RevenueMetrics = Pick<InicioMetrics, "revenueCents" | "tipCents" | "awaiting" | "awaitingKnown" | "chartExact" | "monthSeries" | "orderCount" | "customerCount" | "averageTicketCents">;
type Props = { metrics: RevenueMetrics; weekly?: boolean; hidden: boolean; onToggleHidden: () => void; teamHref: string };

export function RevenueCard({ metrics, weekly, hidden, onToggleHidden, teamHref }: Props) {
  const { openHelp } = useHelp();
  const notice = useRevenueNotice();
  const hasMoney = metrics.revenueCents !== undefined;
  const money = (cents: number) => moneyOrHidden(cents, hidden);
  return (
    <div className="inicio-revenue">
      <div className="inicio-revenue__total">
        <p>{hasMoney ? "Faturamento" : "Vendas aceitas"} {weekly ? "nos últimos 7 dias" : "do mês"}</p>
        <div className="inicio-revenue__value">
          <strong>{metrics.revenueCents !== undefined ? money(metrics.revenueCents) : metrics.orderCount}</strong>
          {hasMoney && <button type="button" onClick={onToggleHidden} aria-pressed={hidden} aria-label={hidden ? "Mostrar valores do gráfico" : "Ocultar valores do gráfico"}><Icon name={hidden ? "eyeOff" : "eye"} size={19} /></button>}
        </div>
      </div>
      <dl className="inicio-revenue__figures">
        {hasMoney && <div><dt>Vendas aceitas</dt><dd>{metrics.orderCount}</dd></div>}
        <div><dt>Clientes</dt><dd>{metrics.customerCount}</dd></div>
        {hasMoney && metrics.averageTicketCents !== undefined && <div><dt>Ticket médio</dt><dd>{money(metrics.averageTicketCents)}</dd></div>}
      </dl>

      <MonthChart series={metrics.monthSeries} hideMoney={!hasMoney || hidden} continuous={weekly} />
      {hasMoney && !metrics.chartExact && !hidden && <p className="inicio-muted">O gráfico ainda inclui as gorjetas.</p>}
      {metrics.awaiting.count > 0 && (
        <p className="inicio-muted">Aguardando aceite: {metrics.awaiting.count} {metrics.awaiting.count === 1 ? "pedido" : "pedidos"}{hasMoney && metrics.awaiting.cents !== undefined && ` · ${money(metrics.awaiting.cents)}`} (ainda não contam)</p>
      )}
      {hasMoney && metrics.tipCents !== undefined && metrics.tipCents > 0 && <p className="inicio-muted">Gorjetas: {money(metrics.tipCents)} (não entram no faturamento)</p>}
      {!metrics.awaitingKnown && <p className="inicio-muted">Não deu para separar os pedidos aguardando aceite agora: o valor pode incluí-los.</p>}
      {hasMoney && notice.visible && (
        <div className="inicio-revenue__notice" role="note">
          <p>Mudamos como contamos o faturamento. Agora contam só pedidos aceitos.</p>
          <button type="button" onClick={notice.dismiss}>Entendi</button>
        </div>
      )}
      <div className="inicio-revenue__footer">
        <Link href="/dashboard/relatorios">Ver relatório <Icon name="chevronRight" size={15} /></Link>
        <details>
          <summary>Mais opções</summary>
          <Link href={teamHref}>Gerenciar acessos da equipe</Link>
          <button type="button" onClick={() => openHelp("feedback")}>Enviar sugestão</button>
        </details>
      </div>
    </div>
  );
}
