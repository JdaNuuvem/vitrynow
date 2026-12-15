import Link from "next/link";
import { useMemo } from "react";
import type { ReportTopProduct } from "@/core/domain/reports";
import { useBrokenImage } from "@/features/loja/hooks/useBrokenImage";
import { useStoreCatalog } from "@/features/shell/StoreProvider";
import { moneyOrHidden } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { periodLabels, type SalesPeriod } from "../services/inicioMetrics";

type Props = { products: ReportTopProduct[]; hidden: boolean; reportsHref: string; period: SalesPeriod };

export function TopProductsCard({ products, hidden, reportsHref, period }: Props) {
  const { categories } = useStoreCatalog();
  const leader = products[0];
  const photo = useMemo(() => {
    if (!leader || !categories) return null;
    // O histórico usa nomes. Tanto o relatório quanto o catálogo precisam identificar um único prato.
    if (products.slice(1).some((product) => product.productName === leader.productName)) return null;
    const matches = categories.flatMap((category) => category.products.filter((item) => item.name === leader.productName));
    return matches.length === 1 ? matches[0].imageUrl : null;
  }, [categories, leader, products]);
  const leaderImage = useBrokenImage(photo);

  function rankedItem(product: ReportTopProduct, position: number) {
    const share = leader.quantity ? product.quantity * 100 / leader.quantity : 0;
    return (
      <li key={position}>
        <span className="inicio-top__position">{position}º</span>
        <div className="inicio-top__product">
          <strong>{product.productName}</strong>
          <div className="inicio-top__track" aria-hidden="true"><span style={{ width: share + "%" }} /></div>
        </div>
        <div className="inicio-top__quantity">
          <strong>{product.quantity} un.</strong>
          {product.revenueCents !== undefined && <small>{moneyOrHidden(product.revenueCents, hidden)}</small>}
        </div>
      </li>
    );
  }

  return (
    <section className="inicio-card inicio-top">
      <div className="inicio-section-title">
        <div><h2>Mais vendidos</h2><p className="inicio-period">{periodLabels[period]}</p></div>
        <Link href={reportsHref}>Ver relatório <Icon name="chevronRight" size={15} /></Link>
      </div>
      {!leader ? <p className="inicio-muted">Depois das primeiras vendas, você verá aqui os itens mais pedidos.</p> : (
        <>
          <div className="inicio-top__ranking" key={period}>
            <div className="inicio-top__leader">
              {photo && !leaderImage.failed && <img ref={leaderImage.ref} src={photo} onError={leaderImage.onError} alt="" loading="lazy" width={400} height={230} />}
              <div className="inicio-top__leader-copy">
                <span><Icon name="plan" size={13} fill="currentColor" />1º lugar</span>
                <strong>{leader.productName}</strong>
                <p>{leader.quantity} un.{leader.revenueCents !== undefined && <> · {moneyOrHidden(leader.revenueCents, hidden)}</>}</p>
              </div>
            </div>
            {products.length > 1 && (
              <ol className="inicio-top__list" start={2}>
                {products.slice(1, 5).map((product, index) => rankedItem(product, index + 2))}
              </ol>
            )}
          </div>
          {products.length > 5 && (
            <details className="inicio-top__more">
              <summary>Ver mais itens ({products.length - 5})</summary>
              <ol className="inicio-top__list" start={6}>
                {products.slice(5).map((product, index) => rankedItem(product, index + 6))}
              </ol>
            </details>
          )}
        </>
      )}
    </section>
  );
}
