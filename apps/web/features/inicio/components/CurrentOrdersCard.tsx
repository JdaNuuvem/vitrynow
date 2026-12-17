import Link from "next/link";
import type { HistoryResponse } from "@/core/domain/orderHistory";
import type { PendingPixList } from "@/core/gateways/OrdersGateway";
import { formatWhen, statusChip, typeLabel } from "@/features/pedidos/historico/historyFormat";
import { Icon, type IconName } from "@/shared/icons/Icon";
import { Shine } from "@/shared/ui/Shine";
import { moneyOrHidden } from "@/shared/format/money";
import { useStoreTimezone } from "@/features/shell/useStoreTimezone";

const PIX_HREF = "/dashboard/pedidos/pix";
const OPEN_HREF = "/dashboard/pedidos/historico?status=ABERTO";

type QueueProps = {
  title: string;
  error: string | null;
  hidden: boolean;
} & ({ waiting: true; data: PendingPixList | null } | { waiting?: false; data: HistoryResponse | null });

const typeIcons: Record<string, IconName> = { MESA: "mesa", BALCAO: "pickup", DELIVERY: "delivery" };

export function CurrentOrdersCard(props: QueueProps) {
  const { waiting, data, title, error, hidden } = props;
  const timeZone = useStoreTimezone();
  const total = waiting ? data?.count : data?.total;
  const rows = waiting ? data?.orders.slice(0, 4).map((row) => ({
    ...row,
    href: `${PIX_HREF}#pix-${encodeURIComponent(row.id)}`,
    typeLabel: "Pix",
    icon: "payments" as const,
    when: formatWhen(row.createdAt, timeZone),
    status: "Aguardando pagamento",
    tone: "pending",
  })) : data?.rows.map((row) => ({
    ...row,
    href: `/dashboard/pedidos?pedido=${encodeURIComponent(row.id)}`,
    typeLabel: row.tableLabel || typeLabel(row.type),
    icon: typeIcons[row.type] ?? "orders",
    when: formatWhen(row.createdAt, data.timezone),
    status: statusChip(row).text,
    tone: row.status === "PRONTO" ? "ready" : "open",
  }));

  return (
    <div className="inicio-queue__content" role="region" aria-label={title}>
      <div className="inicio-queue__list" aria-busy={!data && !error}>
        {!data && !error && <Shine height={120} />}
        {total === 0 && (
          <div className="inicio-queue__empty">
            <span><Icon name={waiting ? "payments" : "orders"} size={26} /></span>
            <strong>{waiting ? "Nenhum Pix pendente" : "Nenhum pedido em andamento"}</strong>
            <p>{waiting ? "Os pedidos que aguardam pagamento por Pix aparecem aqui." : "Os próximos pedidos vão aparecer aqui."}</p>
          </div>
        )}
        {rows?.map((row) => (
          <Link key={row.id} href={row.href} className="inicio-order">
            <span className="inicio-order__icon"><Icon name={row.icon} size={20} /></span>
            <div className="inicio-order__body">
              <div className="inicio-order__top"><strong>#{row.code.replace(/^#/, "")} · {row.typeLabel}</strong><time dateTime={row.createdAt}>{row.when}</time></div>
              <div className="inicio-order__main"><strong className="inicio-order__customer">{row.customerName?.trim() || "Cliente não informado"}</strong><span className="inicio-order__meta">{moneyOrHidden(row.totalCents, hidden)}</span></div>
              <span className={`inicio-order__status inicio-order__status--${row.tone}`}><Icon name={row.tone === "ready" ? "check" : "clock"} size={13} />{row.status}</span>
            </div>
          </Link>
        ))}
      </div>
      <Link className="inicio-queue__foot" href={waiting ? PIX_HREF : OPEN_HREF}>
        {waiting ? "Ver Pix pendentes" : "Ver pedidos em aberto"} <Icon name="chevronRight" size={16} />
      </Link>
    </div>
  );
}
