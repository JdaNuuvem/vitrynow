import Link from "next/link";
import type { ReportTopProduct } from "@/core/domain/reports";
import { moneyOrHidden } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";

type Props = { products: ReportTopProduct[]; hidden: boolean; reportsHref: string; weekly?: boolean };

export function TopProductsCard({ products, hidden, reportsHref, weekly }: Props) {
  const highestQuantity = products.reduce((max, product) => Math.max(max, product.quantity), 0);
  return (
    <section className="inicio-card inicio-top">
      <div className="inicio-section-title">
        <div><h2>Pratos mais vendidos</h2><p className="inicio-period">{weekly ? "Últimos 7 dias" : "Este mês"}</p></div>
        <Link href={reportsHref}>Ver relatório <Icon name="chevronRight" size={15} /></Link>
      </div>
      {products.length === 0 ? <p className="inicio-muted">O ranking aparece após os primeiros pedidos.</p> : (
        <ol className="inicio-top__list">{products.map((product, index) => (
          <li key={`${index}-${product.productName}`}>
            <span className="inicio-top__position">{String(index + 1).padStart(2, "0")}</span>
            <div className="inicio-top__product">
              <strong>{product.productName}</strong>
              <div className="inicio-top__track" aria-hidden="true"><span style={{ width: `${highestQuantity ? product.quantity * 100 / highestQuantity : 0}%` }} /></div>
            </div>
            <div className="inicio-top__quantity"><strong>{product.quantity} un.</strong>{product.revenueCents !== undefined && <small>{moneyOrHidden(product.revenueCents, hidden)}</small>}</div>
          </li>
        ))}</ol>
      )}
    </section>
  );
}
