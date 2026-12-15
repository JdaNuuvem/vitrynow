import { Icon, type IconName } from "@/shared/icons/Icon";
import { periodLabels, type InicioMetrics, type SalesPeriod } from "../services/inicioMetrics";

const TYPES: { key: keyof InicioMetrics["orderTypes"]; label: string; icon: IconName }[] = [
  { key: "delivery", label: "Delivery", icon: "delivery" },
  { key: "table", label: "Mesas", icon: "mesa" },
  { key: "pickup", label: "Retirada", icon: "pickup" },
];

export function OrderTypesCard({ orderTypes, period }: { orderTypes: InicioMetrics["orderTypes"]; period: SalesPeriod }) {
  const total = TYPES.reduce((sum, { key }) => sum + orderTypes[key], 0);
  const offsets = [0, orderTypes.delivery, orderTypes.delivery + orderTypes.table];
  return (
    <section className="inicio-card inicio-types">
      <h2>Vendas por modalidade</h2>
      <p className="inicio-period">{periodLabels[period]}</p>
      {total === 0 ? <p className="inicio-muted">Ainda não há vendas neste período.</p> : <>
        <div className="inicio-types__distribution">
          <div className="inicio-types__chart" aria-hidden="true">
            <svg key={period} viewBox="0 0 100 100" fill="none" strokeWidth="11">
              {TYPES.map(({ key }, index) => (
                <circle key={key} className={`inicio-type--${key}`} cx="50" cy="50" r="44" pathLength="100"
                  strokeDasharray={`${orderTypes[key] * 100 / total} 100`} strokeDashoffset={-offsets[index] * 100 / total} />
              ))}
            </svg>
            <div><strong>{total}</strong><span>{total === 1 ? "venda" : "vendas"}</span></div>
          </div>
          <dl className="inicio-types__row">
            {TYPES.map(({ key, label, icon }) => (
              <div key={key} className={`inicio-types__item inicio-type--${key}`}>
                <dt><Icon name={icon} size={19} />{label}</dt>
                <dd><strong>{orderTypes[key]}</strong><small>{Math.round(orderTypes[key] * 100 / total)}%</small></dd>
              </div>
            ))}
          </dl>
        </div>
      </>}
    </section>
  );
}
