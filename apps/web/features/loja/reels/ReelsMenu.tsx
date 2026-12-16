"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Category, Product } from "@/core/domain/storefront";
import { scrollBehavior } from "@/lib/motion";
import { storeInitials } from "@/lib/storeInitials";
import { Icon } from "@/shared/icons/Icon";
import { StoreWordmark } from "../components/StoreWordmark";
import { ListIcon, PlusIcon } from "../icons";
import { startingPrice } from "../productOptions";
import { quickAddMode } from "../storeInfo";
import { ReelRating, ReelSocialActions } from "./ReelEngagement";
import { ReelMedia } from "./ReelMedia";
import type { ReelEventHandler } from "./reelMetrics";
import type { PublicReel } from "./useReels";
import "./reels-menu.css";

type ReelsMenuProps = {
  storeName: string;
  storeSlug?: string;
  logoUrl: string | null;
  categories: Category[];
  reels: PublicReel[];
  quantityByProduct: Record<string, number>;
  closed: boolean;
  onAdd: (product: Product) => void;
  onOpen: (product: Product) => void;
  onShowList: () => void;
  startIndex?: number;
  onIndexChange?: (index: number) => void;
  covered?: boolean;
  preview?: boolean;
  /** MÉTRICAS do vídeo (cardápio público; a prévia do painel não passa). */
  onReelEvent?: ReelEventHandler;
  /** Cardápio da MESA: mostra a mesa no topo (o pedido sai para ela). */
  tableLabel?: string;
};

export function ReelsMenu({
  storeName, storeSlug, logoUrl, categories, reels, quantityByProduct, closed, onAdd, onOpen, onShowList,
  startIndex = 0, onIndexChange, covered = false, preview = false, onReelEvent, tableLabel,
}: ReelsMenuProps) {
  const slides = useMemo(() => {
    const byProduct = new Map(reels.map((reel) => [reel.product.id, reel]));
    return categories.flatMap((category) =>
      [...category.products]
        .sort((a, b) => Number(byProduct.has(b.id)) - Number(byProduct.has(a.id)))
        .map((product) => ({ product, category, reel: byProduct.get(product.id) ?? null })),
    );
  }, [categories, reels]);
  const [active, setActive] = useState(startIndex);
  const index = Math.max(0, Math.min(active, slides.length - 1));
  const activeCategory = slides[index]?.category.id;
  const [muted, setMuted] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLElement>(null);
  const initialIndex = useRef(startIndex);
  const viewedProduct = useRef<string | null>(null);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    // Ajusta apenas a rolagem interna, inclusive quando o restaurante abre a prévia no painel.
    root.scrollTop = Math.min(initialIndex.current, root.children.length - 1) * root.clientHeight;
  }, []);

  // A lista de vídeos pode chegar depois do cardápio e reordenar uma categoria.
  // Preserve o prato de quem já começou a navegar.
  useEffect(() => {
    if (!viewedProduct.current || !scroller.current) return;
    const next = slides.findIndex((slide) => slide.product.id === viewedProduct.current);
    if (next < 0) { viewedProduct.current = null; return; }
    scroller.current.scrollTop = next * scroller.current.clientHeight;
    setActive(next);
  }, [slides]);

  useEffect(() => { onIndexChange?.(index); }, [index, onIndexChange]);

  useEffect(() => {
    const bar = chips.current;
    const chip = bar?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!bar || !chip) return;
    const left = chip.offsetLeft;
    if (left < bar.scrollLeft || left + chip.offsetWidth > bar.scrollLeft + bar.clientWidth) {
      bar.scrollTo?.({ left: left - (bar.clientWidth - chip.offsetWidth) / 2, behavior: scrollBehavior() });
    }
  }, [activeCategory]);

  function goTo(next: number) {
    const root = scroller.current;
    if (!root || next < 0 || next >= slides.length || next === index) return;
    // Uma categoria distante é um salto, sem tocar os vídeos dos pratos intermediários.
    if (root.clientHeight && typeof root.scrollTo === "function") {
      root.scrollTo({ top: next * root.clientHeight, behavior: Math.abs(next - index) === 1 ? scrollBehavior() : "auto" });
    } else {
      root.scrollTop = next * root.clientHeight;
      viewedProduct.current = slides[next].product.id;
      setActive(next);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!direction || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.target instanceof Element && event.target.closest(".reels-menu__social, [role='dialog'], input, textarea, select")) return;
    event.preventDefault();
    if (scroller.current?.contains(document.activeElement)) scroller.current.focus({ preventScroll: true });
    goTo(index + direction);
  }

  return (
    <section className="reels-menu" aria-label={`Cardápio de ${storeName}`} onKeyDown={(event) => {
      if (event.key === "Escape" && !covered && !event.defaultPrevented && !(event.target as Element).closest("[role='dialog'], .reels-menu__social")) {
        event.preventDefault();
        onShowList();
      } else onKeyDown(event);
    }}>
      <header className="reels-menu__top">
        <div className="reels-menu__brand">
          <h1 aria-label={storeName}><StoreWordmark name={storeName} logoUrl={logoUrl} compact /></h1>
          {tableLabel && <span className="reels-menu__table">{tableLabel}</span>}
          <button type="button" className="reels-menu__list-btn" onClick={onShowList}><ListIcon />Ver em lista</button>
        </div>
        {slides.length > 0 && <div className="reels-menu__filters">
          <nav className="reels-menu__chips" ref={chips} aria-label="Categorias">
            {categories.filter((category) => category.products.length > 0).map((category) => (
              <button key={category.id} type="button" className="reels-menu__chip" aria-current={category.id === activeCategory || undefined}
                onClick={() => goTo(slides.findIndex((slide) => slide.category.id === category.id))}>
                {category.name}
              </button>
            ))}
          </nav>
          {slides.length > 1 && <div className="reels-menu__pager" role="group" aria-label="Navegar pelos produtos">
            <button type="button" aria-label="Produto anterior" disabled={index === 0} onClick={() => goTo(index - 1)}><Icon name="chevronLeft" size={16} /></button>
            <span aria-live="polite" aria-atomic="true" aria-label={`Produto ${index + 1} de ${slides.length}`}>{index + 1} / {slides.length}</span>
            <button type="button" aria-label="Próximo produto" disabled={index === slides.length - 1} onClick={() => goTo(index + 1)}><Icon name="chevronRight" size={16} /></button>
          </div>}
        </div>}
      </header>

      {!slides.length ? <p id="cardapio-conteudo" tabIndex={-1} className="reels-menu__empty" role="status">Este cardápio ainda não tem produtos.</p> : (
        <div id="cardapio-conteudo" className="reels-menu__scroller" ref={scroller} tabIndex={0} aria-label="Produtos do cardápio"
          role="region" onScroll={(event) => {
            const root = event.currentTarget;
            if (!root.clientHeight) return;
            const next = Math.max(0, Math.min(slides.length - 1, Math.round(root.scrollTop / root.clientHeight)));
            viewedProduct.current = slides[next].product.id;
            setActive(next);
          }}>
          {slides.map(({ product, category, reel }, i) => {
            const current = i === index;
            const socialStoreSlug = current && !covered && reel ? storeSlug : undefined;
            const quantity = quantityByProduct[product.id] ?? 0;
            const unavailable = product.soldOut || product.unavailableByOptions;
            const configure = quickAddMode(product) === "detail";
            const action = unavailable ? (product.soldOut ? "Esgotado" : "Indisponível") : closed ? "Fechado" : configure ? "Escolher opções" : "Adicionar";
            return (
              <article key={product.id} className="reels-menu__slide" aria-label={product.name} aria-hidden={!current || undefined}
                ref={(el) => { el?.toggleAttribute("inert", !current); }}>
                <div className="reels-menu__visual" data-photo-active={current && !covered && !reel && !!product.imageUrl || undefined} data-photo={!reel && !!product.imageUrl || undefined}>
                  {!reel && product.imageUrl && Math.abs(index - i) <= 1 && (
                    <img className="reels-menu__ambient" src={product.imageUrl} draggable={false} alt="" aria-hidden="true" />
                  )}
                  <ReelMedia reel={reel} imageUrl={product.imageUrl} active={current && !covered} near={Math.abs(i - index) <= 1} muted={muted}
                    onToggleSound={() => setMuted((value) => !value)}
                    onStarted={reel && onReelEvent ? () => onReelEvent(reel.id, "view") : undefined}
                    onWatched={reel && onReelEvent ? () => onReelEvent(reel.id, "complete") : undefined} fallback={
                      <div className="reels-menu__placeholder" aria-hidden="true"><span>{category.icon || storeInitials(product.name)}</span></div>
                    } />
                  {i === 0 && current && !reel && slides.length > 1 && (
                    <span className="reels-menu__hint" aria-hidden="true">
                      <svg width="16" height="18" viewBox="0 0 16 18" fill="none">
                        <path d="m3 8 5-5 5 5M3 14l5-5 5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>Deslize para cima</span>
                    </span>
                  )}
                  {socialStoreSlug && (
                    <div className="reels-menu__social">
                      <ReelSocialActions key={product.id} productId={product.id} productName={product.name} storeSlug={socialStoreSlug} />
                    </div>
                  )}
                </div>
                <div className="reels-menu__info">
                  <span className="reels-menu__cat">{category.name}</span>
                  <div className="reels-menu__heading">
                    <h2>{product.name}</h2>
                    {socialStoreSlug && <ReelRating />}
                  </div>
                  {product.description && <p className="reels-menu__description">{product.description}</p>}
                  <div className="reels-menu__buy">
                    <strong className="reels-menu__price">{startingPrice(product, product.promoCents)}</strong>
                    <button type="button" className="reels-menu__more" disabled={preview} onClick={() => onOpen(product)} data-product-id={product.id}>
                      Detalhes <Icon name="chevronRight" size={14} />
                    </button>
                  </div>
                  <button type="button" className="reels-menu__add" disabled={preview || unavailable || closed} onClick={() => {
                    if (reel) onReelEvent?.(reel.id, "add");
                    onAdd(product);
                  }}
                    aria-label={`${action} ${product.name}`}>
                    {!unavailable && !closed && !configure && (quantity ? <Icon name="check" size={18} /> : <PlusIcon />)}
                    <span key={quantity} className="reels-menu__add-label" data-in-cart={quantity > 0 || undefined} aria-live="polite">
                      {action}{quantity > 0 && !unavailable && !closed && !configure && ` (${quantity})`}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
