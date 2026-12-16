"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Menu, OrderOptionSnapshot, Product } from "@/core/domain/storefront";
import { statusLabel } from "@/core/domain/orderLabels";
import { CartDrawer } from "@/features/loja/components/CartDrawer";
import { CategorySectionHeading, CategoryThumbnail } from "@/features/loja/components/CategoryNav";
import { FeaturedDishHero, featuredDishes } from "@/features/loja/components/FeaturedDishHero";
import { ProductDetailScreen } from "@/features/loja/components/ProductDetailScreen";
import { ProductListItem } from "@/features/loja/components/ProductListItem";
import { SearchResults } from "@/features/loja/components/SearchScreen";
import { Sheet } from "@/features/loja/components/Sheet";
import { MenuSkeleton } from "@/features/loja/components/Skeleton";
import { StoreHeader } from "@/features/loja/components/StoreHeader";
import { cartLineMustBeReviewed, isBelowMinOrder, quoteCart } from "@/features/loja/cartPricing";
import { restoreReturnPoint, type ReturnPoint } from "@/features/loja/focusReturn";
import { lojaTitleFont } from "@/features/loja/fonts";
import { useCart } from "@/features/loja/hooks/useCart";
import { useMenuAutoRefresh } from "@/features/loja/hooks/useMenuAutoRefresh";
import { CloseIcon, SearchIcon } from "@/features/loja/icons";
import { localDishCutouts } from "@/features/loja/localDishArtwork";
import { beginAttempt, settleAttempt, type OrderAttempt } from "@/features/loja/orderAttempt";
import { orderNeedsUpdatedCatalog } from "@/features/loja/productOptions";
import { isCompactCategory, isStoreAcceptingOrders, quickAddMode } from "@/features/loja/storeInfo";
import { lojaThemeStyle } from "@/features/loja/theme";
import { ReelsMenu } from "@/features/loja/reels/ReelsMenu";
import { trackReelEvent } from "@/features/loja/reels/reelMetrics";
import { useReels } from "@/features/loja/reels/useReels";
import { tableDisplayName } from "@/features/loja/publicPaths";
import { formatCents } from "@/shared/format/money";
import { isValidBrPhone, maskPhoneInput, PHONE_INPUT_PROPS } from "@/shared/format/phone";
import { Icon } from "@/shared/icons/Icon";
import { operationRequest } from "./storeOperations";
import "@/features/loja/loja.css";
import "@/features/loja/cardapio.css";
import "@/features/loja/purchase.css";
import "@/features/loja/vitrine.css";
import { isDeviceOffline, OFFLINE_SEND_MESSAGE } from "@/shared/net/deviceOnline";
import "./mesa-cardapio.css";

type TableMenu = Menu & {
  table: { label: string };
  qr: { orderingEnabled: boolean; needsApproval: boolean };
};
type TableOrder = {
  id: string;
  code: string;
  status: string;
  totalCents: number;
  items: {
    productName: string;
    quantity: number;
    notes?: string | null;
    additionals?: { name: string }[];
    options?: OrderOptionSnapshot[];
  }[];
};

function newDeviceToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "mcd_" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function TableHistory({ orders, loading }: { orders: TableOrder[] | null; loading: boolean }) {
  if (orders === null) return loading ? <p role="status">Consultando pedidos…</p> : null;
  if (orders.length === 0) return <p>Nenhum pedido registrado neste aparelho.</p>;
  return (
    <ul className="mesa-cardapio__history" aria-label="Pedidos deste aparelho">
      {orders.map((order) => (
        <li key={order.id}>
          <header>
            <div><strong>Pedido {order.code}</strong><p>{statusLabel(order.status)}</p></div>
            <strong>{formatCents(order.totalCents)}</strong>
          </header>
          <ul>
            {order.items.map((item, index) => {
              const choices = [
                ...(item.options ?? []).map((option) => `${option.groupName}: ${option.quantity > 1 ? `${option.quantity}× ` : ""}${option.name}`),
                ...(item.additionals ?? []).map((entry) => entry.name),
              ];
              return <li key={index}>
                {item.quantity} × {item.productName}
                {choices.length > 0 && <small>{choices.join(" · ")}</small>}
                {item.notes && <small>{item.notes}</small>}
              </li>;
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function MesaCardapioPage({ slug, token }: { slug: string; token: string }) {
  const path = `/stores/${encodeURIComponent(slug)}/tables/${encodeURIComponent(token)}`;
  const deviceKey = `vitrynow.table.${slug}.${token}`;
  const [menu, setMenu] = useState<TableMenu | null>(null);
  const [menuLoading, setMenuLoading] = useState(true);
  const [detail, setDetail] = useState<Product | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [orderName, setOrderName] = useState("");
  const [orderPhone, setOrderPhone] = useState(""); // opcional: só para promoções e cupons da loja
  const [orderNotes, setOrderNotes] = useState("");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<"cart" | "review" | "history" | null>(null);
  const [orders, setOrders] = useState<TableOrder[] | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  // P3: tentativa de envio em aberto (sem resposta definitiva). Reenviar depois de falha de rede ou recarregar a página (guardada na aba,
  // por loja + mesa) reusa a chave e a API devolve o pedido já gravado; carrinho diferente ganha chave nova.
  const attemptRef = useRef<OrderAttempt | null>(null);
  const [needsOrderCheck, setNeedsOrderCheck] = useState(false);
  const [needsPriceReview, setNeedsPriceReview] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const returnPoint = useRef<ReturnPoint | null>(null);
  const lastFeaturedDish = useRef<string | undefined>(undefined);
  // REELS na mesa: o mesmo cardápio em vídeo de tela cheia da loja; o que entra no carrinho sai como pedido DESTA mesa.
  // Abre em vídeo quando a loja escolheu o modelo Reels ou quando o linktree da mesa pediu (?reels=1).
  const [view, setView] = useState<"LIST" | "REELS" | null>(null);
  const reelsIndex = useRef(0);

  useEffect(() => {
    try { setDevice(localStorage.getItem(deviceKey)); } catch { /* O pedido ainda pode ser acompanhado nesta aba. */ }
  }, [deviceKey]);

  const loadMenu = useCallback(async () => {
    setMenuLoading(true);
    try {
      const result = await operationRequest<TableMenu>(`${path}/menu`);
      if (result.ok) setMenu(result.data);
      else if (result.status === 404) {
        setMenu(null);
        setError("Este QR da mesa está indisponível. Peça o código atualizado ao atendente.");
      } else setError(result.error);
    } finally {
      setMenuLoading(false);
    }
  }, [path]);
  useEffect(() => { void loadMenu(); }, [loadMenu]);
  // P12 (E11): rebusca EM SILÊNCIO a cada minuto e ao voltar para a aba, para o cliente ver o que esgotou antes de pedir.
  // Falhou? Fica o cardápio da tela (sem erro nem "carregando").
  const silentMenu = useCallback(() => {
    operationRequest<TableMenu>(`${path}/menu`).then((result) => { if (result.ok) setMenu(result.data); }).catch(() => undefined);
  }, [path]);
  useMenuAutoRefresh(silentMenu, !!menu);

  const accepting = !!menu?.qr.orderingEnabled && isStoreAcceptingOrders(menu.store);
  const products = useMemo(() => new Map(menu?.categories.flatMap((category) => category.products.map((product) => [product.id, product] as const))), [menu]);
  const { reels: publishedReels } = useReels(slug, menu?.store.hasReels === true);
  const reels = useMemo(() => publishedReels.filter((reel) => products.has(reel.product.id)), [publishedReels, products]);
  const wantsReels = useMemo(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("reels") === "1", []);
  const inReels = !!menu && (view ?? (wantsReels || menu.store.menuLayout === "REELS" ? "REELS" : "LIST")) === "REELS";
  const categories = menu?.categories.filter((category) => category.products.length > 0) ?? [];
  const featured = useMemo(() => featuredDishes(menu?.categories ?? []), [menu]);
  const showFeatured = featured.length > 0 && !query.trim();
  const hideCover = showFeatured || !!query.trim();
  const tableName = menu && tableDisplayName(menu.table.label);
  const cart = useCart(products);
  const hasUnavailable = cart.cart.some((line) => cartLineMustBeReviewed(line, products.get(line.productId)));
  const belowMinimum = isBelowMinOrder(cart.totalCents, menu?.store.minOrderCents ?? null, cart.cart.length > 0);

  useEffect(() => {
    if (detail) { window.scrollTo(0, 0); return; }
    const point = returnPoint.current;
    returnPoint.current = null;
    if (point && !dialog) restoreReturnPoint(document, point, (y) => window.scrollTo(0, y));
    else if (point) window.scrollTo(0, point.scrollY);
  }, [detail, dialog]);

  function openDetails(product: Product, index: number | null = null, featured = false) {
    returnPoint.current = { productId: product.id, scrollY: window.scrollY, featured };
    setEditing(index);
    setDialog(null);
    setDetail(product);
  }

  function closeDetails() {
    setDetail(null);
    if (editing !== null) setDialog("cart");
    setEditing(null);
  }

  function quickAdd(product: Product) {
    if (!accepting || product.soldOut || product.unavailableByOptions) return;
    if (quickAddMode(product) === "detail") openDetails(product);
    else cart.add(product.id, 1, [], "");
  }

  function rememberDevice(tokenValue: string) {
    setDevice(tokenValue);
    try { localStorage.setItem(deviceKey, tokenValue); } catch { /* O token permanece no estado desta aba. */ }
  }

  async function loadOrders(value = device) {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await operationRequest<{ orders: TableOrder[] }>(`${path}/my-orders`, "GET", undefined, value ? { "x-device-token": value } : undefined);
      if (!result.ok) {
        setHistoryError(result.error);
        return;
      }
      setOrders(result.data.orders);
      if (needsOrderCheck) {
        setError("");
        setNotice("Confira se o pedido aparece em Meus pedidos antes de reenviar.");
        setNeedsOrderCheck(false);
      }
    } finally {
      setHistoryLoading(false);
    }
  }

  async function sendOrder() {
    if (!cart.cart.length || !accepting || pending.current || hasUnavailable || belowMinimum || needsOrderCheck) return;
    if (isDeviceOffline()) { setError(OFFLINE_SEND_MESSAGE); return; } // P14: sem rede o envio falharia de certeza
    if (orderPhone.trim() && !isValidBrPhone(orderPhone)) { setError("Confira o telefone com DDD ou deixe o campo em branco."); return; }
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const sentDevice = device ?? newDeviceToken();
    rememberDevice(sentDevice);
    const body = {
      customerName: orderName.trim() || undefined,
      customerPhone: orderPhone.trim() || undefined,
      notes: orderNotes.trim() || undefined,
      items: quoteCart(cart.cart, products),
    };
    const scope = { slug, table: token };
    const attempt = beginAttempt(scope, attemptRef.current, JSON.stringify(body), "mesa");
    attemptRef.current = attempt;
    try {
      const result = await operationRequest<{ code: string; deviceToken?: string }>(`${path}/orders`, "POST", body, { "x-device-token": sentDevice, "idempotency-key": attempt.key });
      if (!settleAttempt(scope, attempt, result)) attemptRef.current = null;
      if (result.ok) {
        const value = result.data.deviceToken ?? sentDevice;
        if (value !== sentDevice) rememberDevice(value);
        cart.clear();
        setOrderNotes("");
        setNeedsPriceReview(false);
        setNotice(`Pedido ${result.data.code} enviado.`);
        setDialog("history");
        await loadOrders(value);
      } else if (result.status === 408 || result.status >= 500) {
        setNeedsOrderCheck(true);
        setError("Não foi possível confirmar o envio. Abra Meus pedidos para conferir antes de reenviar.");
      } else {
        if (orderNeedsUpdatedCatalog(result.code) || result.code === "STORE_CLOSED" || result.code === "QR_ORDERING_DISABLED" || result.status === 404) await loadMenu();
        if (result.code === "ITEM_PRICE_CHANGED") setNeedsPriceReview(true);
        setError(result.error);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function alertStaff(action: "call-waiter" | "ask-bill") {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await operationRequest<{ notified: boolean }>(`${path}/${action}`, "POST");
      if (result.ok) setNotice(result.data.notified ? "Equipe avisada." : "A equipe já foi avisada há pouco.");
      else setError(result.error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const currentProduct = detail && products.get(detail.id);
  return (
    <div className={`loja mesa-cardapio ${lojaTitleFont.variable}`} style={lojaThemeStyle(menu?.store.primaryColor)}>
      {detail && menu ? (
        <ProductDetailScreen
          product={currentProduct || { ...detail, soldOut: true }}
          initialChoice={editing === null ? undefined : cart.cart[editing]}
          logoUrl={menu.store.logoUrl}
          closed={!accepting}
          onClose={closeDetails}
          onConfirm={(choice) => {
            if (!currentProduct || !accepting || currentProduct.soldOut || currentProduct.unavailableByOptions) return;
            if (editing === null) cart.add(detail.id, choice.quantity, choice.additionalIds, choice.notes, choice.optionSelections);
            else cart.edit(editing, choice);
            closeDetails();
          }}
        />
      ) : (
        <main className="mesa-cardapio__main">
          {!menu ? (
            menuLoading ? <MenuSkeleton /> : <div className="mesa-cardapio__message">
              <h1>Cardápio da mesa</h1>
              <p role="alert">{error}</p>
              <button className="loja__retry" type="button" onClick={() => { setError(""); void loadMenu(); }}>Tentar novamente</button>
            </div>
          ) : <>
            <div className={`menu-opening${hideCover ? " menu-opening--search" : ""}`}>
              <StoreHeader
                store={hideCover && menu.store.coverImageUrl ? { ...menu.store, coverImageUrl: null } : menu.store}
                tableLabel={tableName ?? undefined}
                qrDisabled={!menu.qr.orderingEnabled}
                compactCover
                showCategoriesHead={false}
                onOpenSearch={() => undefined}
                onViewAllCategories={() => undefined}
                searchField={<div className="loja__search loja__search--editing">
                  <SearchIcon size="md" />
                  <input type="search" aria-label="Pesquisar no cardápio" placeholder="Pesquisar no cardápio" value={query} onChange={(event) => setQuery(event.target.value)} />
                  {query && <button type="button" aria-label="Limpar busca" onClick={() => setQuery("")}><CloseIcon /></button>}
                </div>}
              />
            </div>
            <div id="cardapio-conteudo" tabIndex={-1} className="loja__content mesa-cardapio__content">
              <nav className="mesa-cardapio__actions" aria-label="Serviços da mesa">
                <div className="mesa-cardapio__service-head">
                  <h2>{tableName}</h2>
                  <button type="button" className="mesa-cardapio__history-link" onClick={() => { setDialog("history"); void loadOrders(); }}>
                    <Icon name="orders" size={17} />Meus pedidos
                  </button>
                  {products.size > 0 && <button type="button" className="mesa-cardapio__history-link" onClick={() => {
                    setView("REELS");
                    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".reels-menu__list-btn")?.focus({ preventScroll: true }));
                  }}>
                    <Icon name="play" size={17} />Ver em vídeo
                  </button>}
                </div>
                <div className="mesa-cardapio__service-buttons">
                  <button type="button" disabled={busy} onClick={() => void alertStaff("call-waiter")}><Icon name="bell" size={18} />Chamar atendente</button>
                  <button type="button" disabled={busy} onClick={() => void alertStaff("ask-bill")}><Icon name="wallet" size={18} />Pedir a conta</button>
                </div>
              </nav>
              {error && !dialog && <p className="loja__warning" role="alert">{error}</p>}
              {notice && !dialog && <p className="mesa-cardapio__notice" role="status">{notice}</p>}
              {query.trim() ? (
                <SearchResults categories={categories} term={query} closed={!accepting || busy}
                  quantityByProduct={cart.quantityByProduct} onOpenProduct={openDetails} onQuickAdd={quickAdd}
                  onRemoveOne={(product) => cart.removeOne(product.id)} onClear={() => setQuery("")} />
              ) : <>
                {showFeatured && <div id="mesa-destaques" className="loja__orbit-stage mesa-cardapio__featured">
                  <FeaturedDishHero dishes={featured} cutoutsByImage={localDishCutouts(slug)}
                    initialProductId={lastFeaturedDish.current} onSelect={(id) => { lastFeaturedDish.current = id; }}
                    covered={dialog !== null} onOpenProduct={(picked) => openDetails(picked, null, true)} />
                </div>}
                {categories.length > 1 && <nav className="mesa-cardapio__categories" aria-label="Categorias">
                  {categories.map((category) => <a key={category.id} href={`#mesa-categoria-${encodeURIComponent(category.id)}`}>
                    <CategoryThumbnail category={category} />{category.name}
                  </a>)}
                </nav>}
                {!products.size && <p className="loja__empty-menu" role="status">Nenhum produto disponível no cardápio.</p>}
                {categories.map((category) => {
                  const compact = isCompactCategory(category);
                  return <section className="loja__section menu-section" tabIndex={-1} id={`mesa-categoria-${category.id}`} key={category.id}>
                    <CategorySectionHeading category={category} count={category.products.length} />
                    <div className={`loja__list menu-dishes${compact ? " loja__list--compact" : " menu-dishes--photographic"}`}>{category.products.map((product) => (
                      <ProductListItem key={product.id} product={product} quantityInCart={cart.quantityByProduct[product.id] ?? 0}
                        compact={compact}
                        closed={!accepting || busy} categoryIcon={category.icon} onOpen={openDetails} onQuickAdd={quickAdd}
                        onRemoveOne={(product) => cart.removeOne(product.id)} />
                    ))}</div>
                  </section>;
                })}
              </>}
            </div>
            {inReels && <ReelsMenu storeSlug={slug} storeName={menu.store.name} logoUrl={menu.store.logoUrl} categories={categories} reels={reels}
              quantityByProduct={cart.quantityByProduct} closed={!accepting || busy} covered={dialog !== null} tableLabel={tableName ?? undefined}
              onAdd={quickAdd} onOpen={(product) => openDetails(product)}
              onShowList={() => {
                setView("LIST");
                requestAnimationFrame(() => document.querySelector<HTMLElement>(".mesa-cardapio__actions h2")?.scrollIntoView({ block: "center" }));
              }}
              startIndex={reelsIndex.current} onIndexChange={(i) => { reelsIndex.current = i; }}
              onReelEvent={(reelId, type) => trackReelEvent(slug, reelId, type, "TABLE")} />}
            {cart.itemCount > 0 && (
              <button className="loja__cart-bar" type="button" onClick={() => setDialog("cart")}>
                <span className="loja__cart-bar-left"><span className="loja__cart-bar-count">{cart.itemCount}</span>Ver carrinho</span>
                <strong className="loja__cart-bar-total">{formatCents(cart.totalCents)}</strong>
              </button>
            )}
            {dialog === "cart" && <CartDrawer cart={cart.cart} productsById={products} lineTotalCents={cart.lineTotalCents}
              totalCents={cart.totalCents} minOrderCents={menu.store.minOrderCents} closed={!accepting || busy}
              totalLabel="Total" onChangeQuantity={cart.changeQuantity} onEdit={(index, product) => openDetails(product, index)}
              onClose={() => setDialog(null)} onContinue={() => setDialog("review")} />}
            {dialog === "review" && <Sheet title="Revisar pedido da mesa" purchase onClose={() => { if (!busy) setDialog("cart"); }}>
              <form className="mesa-cardapio__form" onSubmit={(event) => { event.preventDefault(); void sendOrder(); }}>
                <div className="mesa-cardapio__review-table"><Icon name="orders" size={22} /><strong>{tableName}</strong></div>
                <label className="loja__label">Seu nome (opcional)<input className="loja__field" maxLength={60} value={orderName} onChange={(event) => setOrderName(event.target.value)} /></label>
                <label className="loja__label">Seu telefone (opcional)
                  <input className="loja__field" {...PHONE_INPUT_PROPS} autoComplete="tel" value={orderPhone} onChange={(event) => setOrderPhone(maskPhoneInput(event.target.value))} />
                  <span className="loja__hint">Para receber promoções e cupons da loja. Deixe em branco se não quiser.</span>
                </label>
                <label className="loja__label">Observação do pedido (opcional)<textarea className="loja__field" maxLength={500} rows={2} value={orderNotes} onChange={(event) => setOrderNotes(event.target.value)} /></label>
                <p>O pagamento é feito com a equipe.</p>
                {menu.qr.needsApproval && <p>Após o envio, aguarde a confirmação da equipe.</p>}
                {hasUnavailable && <p className="loja__warning" role="alert">Revise os itens no carrinho.</p>}
                {error && <p className="loja__warning" role="alert">{error}</p>}
                {needsOrderCheck && <button type="button" className="loja__retry" onClick={() => { setDialog("history"); void loadOrders(); }}>Conferir meus pedidos</button>}
                <button type="submit" className="loja__cta" disabled={busy || menuLoading || !accepting || hasUnavailable || belowMinimum || needsOrderCheck}>
                  {busy ? "Enviando…" : `${needsPriceReview ? "Confirmar novo valor" : "Enviar pedido"} · ${formatCents(cart.totalCents)}`}
                </button>
              </form>
            </Sheet>}
            {dialog === "history" && <Sheet title="Meus pedidos" onClose={() => setDialog(null)} purchase>
              {notice && <p className="mesa-cardapio__notice" role="status">{notice}</p>}
              {historyError && <p className="loja__warning" role="alert">{historyError}</p>}
              <TableHistory orders={orders} loading={historyLoading} />
              <button className="loja__retry" type="button" disabled={historyLoading} onClick={() => void loadOrders()}>Atualizar pedidos</button>
            </Sheet>}
          </>}
        </main>
      )}
    </div>
  );
}
