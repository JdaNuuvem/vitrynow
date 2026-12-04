import { Icon, type IconName } from "@/shared/icons/Icon";
import type { InicioMetrics } from "../services/inicioMetrics";

const TYPES: { key: keyof InicioMetrics["orderTypes"]; label: string; icon: IconName }[] = [
  { key: "delivery", label: "Delivery", icon: "delivery" },
  { key: "table", label: "Mesas", icon: "mesa" },
  { key: "pickup", label: "Retirada", icon: "pickup" },
];

export function OrderTypesCard({ orderTypes, weekly }: { orderTypes: InicioMetrics["orderTypes"]; weekly?: boolean }) {
  const total = TYPES.reduce((sum, { key }) => sum + orderTypes[key], 0);
  return (
    <section className="inicio-card inicio-types">
      <h2>Pedidos por modalidade</h2>
      <p className="inicio-period">{weekly ? "Últimos 7 dias" : "Este mês"}</p>
      {total === 0 ? <p className="inicio-muted">Nenhum pedido por modalidade neste período.</p> : <>
        <div className="inicio-types__chart" aria-hidden="true">
          {TYPES.filter(({ key }) => orderTypes[key] > 0).map(({ key }) =>
            <span key={key} className={`inicio-type--${key}`} style={{ flexGrow: orderTypes[key] }} />
          )}
        </div>
        <dl className="inicio-types__row">
          {TYPES.map(({ key, label, icon }) => (
            <div key={key} className={`inicio-types__item inicio-type--${key}`}>
              <dt><Icon name={icon} size={19} />{label}</dt>
              <dd><strong>{orderTypes[key]}</strong><small>{Math.round(orderTypes[key] * 100 / total)}%</small></dd>
            </div>
          ))}
        </dl>
      </>}
    </section>
  );
}
