"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Menu, Product } from "@/core/domain/storefront";
import { useStorefrontServices } from "@/core/services/StorefrontServices";
import { formatCents } from "@/shared/format/money";
import { BottomNav, type NavTab } from "./components/BottomNav";
import { CartDrawer } from "./components/CartDrawer";
import { CategoriesScreen } from "./components/CategoriesScreen";
import { CategoryChips, CategorySectionHeading, StickyBar } from "./components/CategoryNav";
import { CheckoutDrawer, type CheckoutDraft } from "./components/CheckoutDrawer";
import { OrderResultScreen } from "./components/OrderResultScreen";
import { CardPaymentScreen } from "./components/CardPaymentScreen";
import { OrdersScreen } from "./components/OrdersScreen";
import { ProductDetailScreen } from "./components/ProductDetailScreen";
import { ProductListItem } from "./components/ProductListItem";
import { CloseIcon, SearchIcon } from "./icons";
import { SearchResults } from "./components/SearchScreen";
import { MenuBanner } from "./components/MenuBanner";
import { MenuSkeleton } from "./components/Skeleton";
import { StoreHeader } from "./components/StoreHeader";
import { FeaturedDishHero, featuredDishes, storeCover } from "./components/FeaturedDishHero";
import { localDishCutouts } from "./localDishArtwork";
import { bannerForStore } from "./banners";
import { cartLineMustBeReviewed, quoteCart } from "./cartPricing";
import { orderNeedsUpdatedCatalog } from "./productOptions";
import { buildOrderSummary, type CheckoutForm, type CheckoutTotals } from "./checkoutForm";
import { restoreReturnPoint, type ReturnPoint } from "./focusReturn";
import { useCart } from "./hooks/useCart";
import { ReelsStrip, ReelsViewer } from "./reels/ReelsFeed";
import { ReelArtwork } from "./reels/ReelMedia";
import { Icon } from "@/shared/icons/Icon";
import { ReelsMenu } from "./reels/ReelsMenu";
import { trackReelEvent } from "./reels/reelMetrics";
import { useReels } from "./reels/useReels";
import { useInView } from "./hooks/useInView";
import { useRevealOnEnter } from "./hooks/useRevealOnEnter";
import { useScrolledPast } from "./hooks/useScrolledPast";
import { useScrollSpy } from "./hooks/useScrollSpy";
import { useMenu } from "./hooks/useMenu";
import { useMenuAutoRefresh } from "./hooks/useMenuAutoRefresh";
import { useOrderFlow } from "./hooks/useOrderFlow";
import { useOrderHistory } from "./hooks/useOrderHistory";
import { prefersReducedMotion, scrollBehavior } from "@/lib/motion";
import { storeInitials } from "@/lib/storeInitials";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { lojaTitleFont } from "./fonts";
import { activeCategoryId as activeCategory, isCompactCategory, isStoreAcceptingOrders, quickAddMode } from "./storeInfo";
import { lojaThemeStyle } from "./theme";
import "./loja.css";
import "./cardapio.css";
import "./vitrine.css";
import "./motion.css";
import "./vitrine-interativa.css";

// useLayoutEffect avisa no servidor (SSR); lá o efeito não precisa rodar.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Orquestra as telas da loja pública: decide qual aparece e liga carrinho e pedido.
// Desenho, regras do carrinho, ciclo do pedido e HTTP vivem em arquivos próprios.
export function LojaPage({ slug, initialMenu }: { slug: string; initialMenu?: Menu }) {
  const { storefront } = useStorefrontServices();
  const { menu, notFound, error: menuError, loading: menuLoading, refresh, silentRefresh, markClosedByServer } = useMenu(slug, initialMenu);
  // P12 (E11): o cardápio aberto confere sozinho o que esgotou (a cada minuto e ao voltar para a aba).
  useMenuAutoRefresh(() => void silentRefresh(), !!menu);
  const history = useOrderHistory(slug);
  const order = useOrderFlow(slug, history.record);

  const [tab, setTab] = useState<NavTab>("itens");
  const [searchTerm, setSearchTerm] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [showCategories, setShowCategories] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // Só na memória da página: fechar o checkout para somar itens não apaga os dados. Some ao concluir o pedido ou sair.
  const checkoutDraft = useRef<CheckoutDraft | null>(null);
  const keepCheckoutDraft = useCallback((draft: CheckoutDraft) => { checkoutDraft.current = draft; }, []);
  // De onde o detalhe abriu: ao fechar, a rolagem e o foco voltam para lá (WEB-22, F2).
  const returnPoint = useRef<ReturnPoint | null>(null);

  const productsById = useMemo(
    () => new Map(menu?.categories.flatMap((c) => c.products.map((p) => [p.id, p] as const)) ?? []),
    [menu],
  );
  const cart = useCart(productsById);
  const [entryLink, setEntryLink] = useState<{ productId: string | null } | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const productId = query.get("reel");
    setEntryLink(productId || query.get("reels") === "1" ? { productId } : null);
  }, [slug]);
  const sharedProductId = entryLink?.productId;
  // Um link recém-compartilhado pode chegar antes de o cardápio em cache sinalizar o primeiro vídeo.
  const { reels: publishedReels, ready: reelsReady } = useReels(slug,
    menu?.store.hasReels === true || Boolean(sharedProductId && productsById.has(sharedProductId)));
  const reels = useMemo(() => publishedReels.flatMap((reel) => {
    const product = productsById.get(reel.product.id);
    if (!product) return [];
    const soldOut = Boolean(product.soldOut || product.unavailableByOptions || reel.product.soldOut);
    return [{ ...reel, fromPriceCents: product.fromPriceCents, product: { ...reel.product, soldOut } }];
  }), [publishedReels, productsById]);
  const [reelsAt, setReelsAt] = useState<number | null>(null);
  const lastFeaturedDish = useRef<string | null>(null);
  const reelOpenedFromHero = useRef(false);
  // Respeita o modelo inicial da loja e deixa o visitante alternar nesta sessão.
  const [view, setView] = useState<"CLASSIC" | "REELS" | null>(null);
  const inFeed = (view ?? menu?.store.menuLayout) === "REELS";
  const reelsIndex = useRef(0);
  const openedReelsFor = useRef<string | null>(null);
  useEffect(() => {
    if (!menu || !entryLink || openedReelsFor.current === slug) return;
    if (sharedProductId) {
      const product = productsById.get(sharedProductId);
      if (product && !reelsReady) return;
      openedReelsFor.current = slug;
      const index = reels.findIndex((reel) => reel.product.id === sharedProductId);
      if (index >= 0) setReelsAt(index);
      else if (product) openProduct(product);
      else setView("CLASSIC");
    } else if (reels.length) {
      openedReelsFor.current = slug;
      setReelsAt(0);
    }
  }, [entryLink, menu, productsById, reels, reelsReady, sharedProductId, slug]);
  const unavailableInCart = cart.cart.some((line) => cartLineMustBeReviewed(line, productsById.get(line.productId)));

  useEffect(() => {
    if (checkoutOpen && unavailableInCart) {
      setCheckoutOpen(false);
      setCartOpen(true);
    }
  }, [checkoutOpen, unavailableInCart]);

  // Barra de categorias fixa e destaque da categoria na tela (spec 12 §2.1). Tudo por IntersectionObserver: nenhum
  // ouvinte de scroll. O marcador fica logo abaixo da identidade; quando ela sai de vista, as barras fixas aparecem.
  const [identityMarker, setIdentityMarker] = useState<Element | null>(null);
  const [ribbonHeight, setRibbonHeight] = useState(0);
  const identityGone = useScrolledPast(identityMarker, ribbonHeight);
  const wide = useMediaQuery("(min-width: 801px)");
  const wideShowcase = useMediaQuery("(min-width: 1024px)");
  const sectionIds = useMemo(() => (menu?.categories ?? []).filter((category) => category.products.length > 0).map((category) => "categoria-" + category.id), [menu]);
  // Faixa de leitura: abaixo das barras fixas (56 + 56 no celular; uma linha só de 64 em tela larga).
  // A tela do cardápio só existe quando nada (detalhe, busca, categorias, resultado do pedido) está por cima.
  const itemsScreenShown = Boolean(menu) && !order.placed && !detailProduct && tab === "itens" && !showCategories && !inFeed;
  // Fim da página: as últimas categorias são curtas e não chegam à linha de leitura. Se a pessoa tocou num chip e a página
  // parou no fim, o chip tocado continua destacado (o pino cai assim que ela sai do fim).
  const [endMarker, setEndMarker] = useState<Element | null>(null);
  const atEnd = useInView(endMarker);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  useEffect(() => {
    if (!atEnd) setPinnedId(null);
  }, [atEnd]);
  useRevealOnEnter(itemsScreenShown);
  const spyId = useScrollSpy(sectionIds, { topOffsetPx: ribbonHeight + (wide ? 72 : 120), enabled: itemsScreenShown });

  // M-07: a pílula do carrinho pulsa (1 → 1,06 → 1, 300 ms) quando entra item ou o total muda, com a pílula já na tela.
  // Web Animations API (só `transform`), sem classe nem remontagem: o foco do botão não se perde. A 1ª aparição tem
  // animação própria (CSS) e não pulsa; quem pediu menos movimento não recebe pulso.
  const cartBarRef = useRef<HTMLButtonElement>(null);
  const lastCart = useRef({ count: 0, total: 0 });
  useEffect(() => {
    const before = lastCart.current;
    lastCart.current = { count: cart.itemCount, total: cart.totalCents };
    const bar = cartBarRef.current;
    if (!bar || before.count === 0 || cart.itemCount === 0) return;
    if (before.count === cart.itemCount && before.total === cart.totalCents) return;
    if (prefersReducedMotion() || typeof bar.animate !== "function") return;
    bar.animate(
      [{ transform: "translateX(-50%) scale(1)" }, { transform: "translateX(-50%) scale(1.06)" }, { transform: "translateX(-50%) scale(1)" }],
      { duration: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [cart.itemCount, cart.totalCents]);

  // Se o servidor recusou por loja fechada, rebusca o cardápio: o banner e o bloqueio passam a vir do estado real.
  useEffect(() => {
    if (orderNeedsUpdatedCatalog(order.errorCode)) {
      void refresh();
      return;
    }
    if (order.errorCode !== "STORE_CLOSED" && order.errorCode !== "SUBSCRIPTION_INACTIVE") return;
    markClosedByServer();
    void refresh();
  }, [order.errorCode, refresh, markClosedByServer]);

  const rootStyle = lojaThemeStyle(menu?.store.primaryColor);

  function openProduct(product: Product, bannerId?: string, featured?: boolean) {
    returnPoint.current = { productId: product.id, scrollY: window.scrollY, bannerId, featured };
    setDetailProduct(product);
  }

  function closeDetail() {
    setDetailProduct(null);
    if (editingLine !== null) setCartOpen(true);
    setEditingLine(null);
  }

  useIsomorphicLayoutEffect(() => {
    if (detailProduct) {
      window.scrollTo(0, 0); // o detalhe começa no topo (sem `return`: o valor devolvido por um efeito vira função de limpeza)
      return;
    }
    const point = returnPoint.current;
    returnPoint.current = null;
    if (point) restoreReturnPoint(document, point, (y) => window.scrollTo(0, y));
  }, [detailProduct]);

  // "+" do cartão (spec 12 §3): sem adicionais ou só com adicionais OPCIONAIS adiciona 1 unidade simples; só grupo
  // obrigatório (quando existir, API-15) abre o detalhe. O servidor valida do mesmo jeito (RN-B8-01).
  function quickAdd(product: Product) {
    if (product.soldOut || product.unavailableByOptions || !menu || !isStoreAcceptingOrders(menu.store)) return;
    if (quickAddMode(product) === "detail") return openProduct(product);
    cart.add(product.id, 1, [], "");
  }

  function openSearch() {
    setTab("pesquisa");
    if (tab !== "pesquisa") setSearchTerm("");
    searchInput.current?.focus();
  }

  function closeSearch() {
    setTab("itens");
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".loja__menu-hero .loja__search")?.focus());
  }

  function scrollToCategory(id: string, focusSection = false) {
    setTab("itens");
    setShowCategories(false);
    setPinnedId(id);
    setTimeout(() => {
      const section = document.getElementById(`categoria-${id}`);
      section?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      if (focusSection) section?.focus({ preventScroll: true });
    }, 0);
  }

  async function submitOrder(form: CheckoutForm, totals: CheckoutTotals, captchaToken?: string) {
    if (unavailableInCart) {
      setCheckoutOpen(false);
      setCartOpen(true);
      return;
    }
    const summary = buildOrderSummary(form, cart.cart, productsById, totals.totalCents);
    const placed = await order.submit(form, quoteCart(cart.cart, productsById), totals.totalCents, summary, captchaToken);
    if (!placed) return;
    cart.clear();
    setCheckoutOpen(false);
    checkoutDraft.current = null;
  }

  function renderScreen() {
    if (notFound) return <main className="loja__message" id="cardapio-conteudo" tabIndex={-1}>Loja não encontrada.</main>;
    if (!menu) return (
      <main className="loja__loading" id="cardapio-conteudo" tabIndex={-1}>
        {menuError ? (
          <div className="loja__load-error">
            <h1>Cardápio indisponível</h1>
            <p role="alert">{menuError}</p>
            <button type="button" className="loja__retry" onClick={() => { void refresh(); }} disabled={menuLoading}>
              Tentar novamente
            </button>
          </div>
        ) : <MenuSkeleton />}
      </main>
    );

    const { store, categories } = menu;
    const banner = store.campaign === undefined ? bannerForStore(slug) : store.campaign ?? undefined;
    // Categoria sem produto não aparece para o cliente (spec 09 §6).
    const visibleCategories = categories.filter((category) => category.products.length > 0);
    const featuredProducts = featuredDishes(visibleCategories);
    const showFeaturedHero = tab === "itens" && featuredProducts.length > 0;
    const hasProducts = visibleCategories.length > 0;
    // Destaque do chip (regras em activeCategoryId): leitura da rolagem, o chip tocado no fim e a última categoria no fim.
    const activeCategoryId = activeCategory({ ids: visibleCategories.map((category) => category.id), spy: spyId ? spyId.replace("categoria-", "") : null, pinned: pinnedId, atEnd });
    const identity = { name: store.name, logoUrl: store.logoUrl, initials: storeInitials(store.name) };
    const closedNow = !isStoreAcceptingOrders(store);
    // API-40: loja fechada AGORA que aceita agendamento continua montando o carrinho; o checkout só deixa agendar.
    // Interruptor da loja desligado ou assinatura inativa bloqueiam tudo (o agendamento também é recusado pela API).
    const canSchedule = store.scheduling === true && store.acceptingOrders && store.accepting !== false;
    const closed = closedNow && !canSchedule;

    // Cartão pelo site ainda não pago: o formulário do Mercado Pago (tela própria). Pago, falho ou cancelado: a tela de resultado de sempre.
    const cardDue = order.placed?.card && !order.placed.paymentConfirmed && !order.placed.paymentFailedMessage && !order.placed.cancelled && !order.placed.trackingUnavailable;
    if (order.placed && order.placed.card && cardDue) {
      return (
        <CardPaymentScreen
          code={order.placed.code}
          card={order.placed.card}
          storeName={store.name}
          processing={order.placed.cardProcessing === true}
          cancelError={order.placed.cancelError}
          onPay={order.payCard}
          onCancel={order.cancel}
        />
      );
    }

    if (order.placed) {
      const receipt = history.orders[0];
      const readTracking = order.placed.resume === "none" && receipt?.code === order.placed.code ? order.trackingFor(receipt) : undefined;
      return (
        <OrderResultScreen timeZone={store.timezone}
          readTracking={readTracking}
          code={order.placed.code}
          cancelled={order.placed.cancelled}
          pixData={order.placed.pixData}
          pixKey={order.placed.pixKey ?? null}
          proofSent={order.placed.proofSent === true}
          onSendProof={order.sendProof}
          paymentConfirmed={order.placed.paymentConfirmed}
          paymentFailedMessage={order.placed.paymentFailedMessage}
          cancelError={order.placed.cancelError}
          trackingUnavailable={order.placed.trackingUnavailable}
          resume={order.placed.resume}
          pixExpiresAt={order.placed.pixExpiresAt}
          storeName={store.name}
          storeSlug={slug}
          storeCoverUrl={store.coverImageUrl}
          totalCents={order.placed.totalCents}
          summary={order.placed.summary}
          paidWithCard={Boolean(order.placed.card)}
          whatsapp={store.whatsapp}
          onCancel={order.cancel}
          onBack={order.back}
        />
      );
    }

    if (detailProduct) {
      const currentProduct = productsById.get(detailProduct.id);
      return (
        <ProductDetailScreen
          product={currentProduct ?? { ...detailProduct, soldOut: true }}
          initialChoice={editingLine === null ? undefined : cart.cart[editingLine]}
          closed={closed}
          logoUrl={store.logoUrl}
          onClose={closeDetail}
          onConfirm={(choice) => {
            if (!currentProduct || currentProduct.soldOut || closed) return;
            if (editingLine === null) cart.add(currentProduct.id, choice.quantity, choice.additionalIds, choice.notes, choice.optionSelections);
            else cart.edit(editingLine, choice);
            closeDetail();
          }}
        />
      );
    }

    if (showCategories) {
      return <CategoriesScreen categories={visibleCategories} onClose={() => {
        setShowCategories(false);
        requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".loja__category-picker button")?.focus());
      }} onSelect={(id) => scrollToCategory(id, true)} />;
    }

    function openFeed(index?: number) {
      if (index !== undefined) reelsIndex.current = index;
      setView("REELS");
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".reels-menu__list-btn")?.focus({ preventScroll: true }));
    }
    const hasExtras = tab === "itens" && Boolean(banner || reels.length);
    // Só ocupa o espaço que já existe sob a campanha na composição larga.
    const feedShortcuts = wideShowcase && banner && showFeaturedHero && !reels.length && reelsReady
      ? Array.from(productsById.values()).map((product, index) => ({ product, index })).filter(({ product }) => product.imageUrl).slice(0, 4)
      : [];
    const extrasAfterFirstCategory = hasExtras && hasProducts && (!wideShowcase || !showFeaturedHero);
    const extras = hasExtras && (
      <aside className="menu-extras" aria-label="Campanhas e vídeos da loja">
        <MenuBanner banner={banner} categories={categories}
          onSelectCategory={(id) => scrollToCategory(id, true)}
          onOpenProduct={(product) => openProduct(product, banner?.id)} />
        <ReelsStrip reels={reels} onOpen={setReelsAt} />
        {feedShortcuts.length > 0 && <section className="reels-strip reels-strip--photos" aria-label="Explorar o cardápio em Reels">
          <h2 className="reels-strip__title">Explore em Reels</h2>
          <ul className="reels-strip__list">
            {feedShortcuts.map(({ product, index }) => <li key={product.id}>
              <button type="button" className="reels-strip__item" onClick={() => openFeed(index)} aria-label={`Abrir ${product.name} em Reels`}>
                <span className="reels-strip__cover">
                  <ReelArtwork photo={product.imageUrl} fallback={<Icon name="products" />} />
                </span>
                <span className="reels-strip__name">{product.name}</span>
              </button>
            </li>)}
          </ul>
        </section>}
      </aside>
    );
    return (
      <main className="loja__page">
        {tab === "itens" && inFeed ? (
          <ReelsMenu storeSlug={slug} storeName={store.name} logoUrl={store.logoUrl} categories={visibleCategories} reels={reels} quantityByProduct={cart.quantityByProduct}
            closed={closed} covered={cartOpen || checkoutOpen || reelsAt !== null} onAdd={quickAdd} onOpen={(product) => openProduct(product)}
            onShowList={() => {
              setView("CLASSIC");
              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".reels-menu-return")?.focus());
            }}
            startIndex={reelsIndex.current} onIndexChange={(i) => { reelsIndex.current = i; }}
            onReelEvent={(reelId, type) => trackReelEvent(slug, reelId, type, "MENU")} />
        ) : tab === "pedidos" ? (
          <div className="loja__column">
            <OrdersScreen timeZone={store.timezone} orders={history.orders} storeName={store.name} whatsapp={store.whatsapp} pendingPix={order.pendingPix} trackingFor={order.trackingFor} />
          </div>
        ) : (
          <>
            <StickyBar visible={identityGone} identity={identity} onOpenSearch={openSearch} />
            <div className={`menu-opening${hasExtras && showFeaturedHero ? " menu-opening--split" : ""}${tab === "pesquisa" ? " menu-opening--search" : ""}`}>
              <StoreHeader
                store={store}
                onRibbonHeightChange={setRibbonHeight}
                reelsControl={tab === "itens" && (hasProducts || store.menuLayout === "REELS") && (
                  <button type="button" className="reels-menu-return" aria-label="Ver em Reels" onClick={() => openFeed()}>
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none">
                      <rect x="2.5" y="3" width="19" height="18" rx="5" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M3 8h18M8 3l3 5m3-5 3 5" stroke="currentColor" strokeWidth="1.7" />
                      <path d="M10 12a.7.7 0 0 1 1.06-.6l4.06 2.4a.7.7 0 0 1 0 1.2l-4.06 2.4a.7.7 0 0 1-1.06-.6z" fill="currentColor" />
                    </svg>
                    Reels
                  </button>
                )}
                compactCover
                featuredHero={showFeaturedHero && <FeaturedDishHero cover={storeCover(store)} dishes={featuredProducts} reels={reels}
                  cutoutsByImage={localDishCutouts(slug)}
                  covered={cartOpen || checkoutOpen || reelsAt !== null}
                  initialProductId={lastFeaturedDish.current}
                  onSelect={(id) => { lastFeaturedDish.current = id; }}
                  onOpenProduct={(product) => openProduct(product, undefined, true)}
                  onOpenReel={(index) => {
                    reelOpenedFromHero.current = true;
                    setReelsAt(index);
                  }} />}
                onOpenSearch={openSearch}
                onViewAllCategories={() => setShowCategories(true)}
                showCategoriesHead={visibleCategories.length > 1}
                searchField={tab === "pesquisa" ? (
                  <div className="loja__search loja__search--editing">
                    <SearchIcon size="md" />
                    <input autoFocus ref={searchInput} value={searchTerm} aria-label="Pesquisar no cardápio" placeholder="Pesquisar no cardápio"
                      onChange={(event) => setSearchTerm(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") closeSearch(); }} />
                    <button type="button" aria-label="Fechar a busca e voltar ao cardápio" onClick={closeSearch}><CloseIcon /></button>
                  </div>
                ) : undefined}
              />
              {!extrasAfterFirstCategory && extras}
            </div>
            <div ref={setIdentityMarker} className="loja__marker" aria-hidden="true" />
            {/* Filha da página inteira (não da folha da identidade): é o que a deixa fixa até o fim da rolagem. */}
            {tab === "itens" && <CategoryChips
              categories={visibleCategories}
              activeCategoryId={featuredProducts.length && !spyId && !pinnedId ? null : activeCategoryId}
              stuck={identityGone}
              identity={identity}
              onSelect={scrollToCategory}
              onSelectAll={featuredProducts.length ? () => {
                setTab("itens");
                setPinnedId(null);
                requestAnimationFrame(() => document.getElementById("loja-destaques")?.scrollIntoView({ behavior: scrollBehavior() }));
              } : undefined}
              onOpenSearch={openSearch}
            />}

            {/* Destino do link "Ir para o cardápio" (primeiro foco da página). */}
            <div className="loja__content" id="cardapio-conteudo" tabIndex={-1}>
              {tab === "pesquisa" ? (
                <SearchResults categories={visibleCategories} term={searchTerm} closed={closed}
                  quantityByProduct={cart.quantityByProduct} onOpenProduct={openProduct} onQuickAdd={quickAdd}
                  onRemoveOne={(product) => cart.removeOne(product.id)}
                  onClear={() => { setSearchTerm(""); searchInput.current?.focus(); }} />
              ) : (
                <>
                  {!hasProducts && (
                    <div className="loja__empty-menu" role="status">
                      <p>Este cardápio ainda não tem produtos.</p>
                      {store.whatsapp && (
                        <a href={"https://wa.me/" + store.whatsapp} target="_blank" rel="noreferrer" className="loja__empty-menu-link">
                          Falar com a loja
                        </a>
                      )}
                    </div>
                  )}
                  {visibleCategories.map((category, index) => {
                    const compact = isCompactCategory(category);
                    return (
                      <Fragment key={category.id}>
                        <section id={"categoria-" + category.id} className="loja__section menu-section" tabIndex={-1}>
                          <CategorySectionHeading category={category} count={category.products.length} />
                          <div className={`loja__list menu-dishes${compact ? " loja__list--compact" : " menu-dishes--photographic"}`}>
                            {category.products.map((product) => (
                              <ProductListItem
                                key={product.id}
                                closed={closed}
                                compact={compact && !product.imageUrl}
                                categoryIcon={category.icon}
                                product={product}
                                quantityInCart={cart.quantityByProduct[product.id] ?? 0}
                                onOpen={openProduct}
                                onQuickAdd={quickAdd}
                                onRemoveOne={(item) => cart.removeOne(item.id)}
                              />
                            ))}
                          </div>
                        </section>
                        {index === 0 && extrasAfterFirstCategory && extras}
                      </Fragment>
                    );
                  })}
                </>
              )}
            </div>
            <div ref={setEndMarker} className="loja__end" aria-hidden="true" />
          </>
        )}

        {cart.itemCount > 0 && !checkoutOpen && (
          <button
            ref={cartBarRef}
            type="button"
            onClick={() => setCartOpen(true)}
            className="loja__cart-bar"
            aria-label={"Ver carrinho: " + cart.itemCount + (cart.itemCount === 1 ? " item, " : " itens, ") + formatCents(cart.totalCents)}
          >
            <span className="loja__cart-bar-left">
              <span className="loja__cart-bar-count" aria-hidden="true">
                {cart.itemCount}
              </span>
              <span aria-hidden="true">Ver carrinho</span>
            </span>
            {/* M-07: o total "rola" (sai por cima, entra por baixo) quando muda: o `key` refaz só este trecho */}
            <span className="loja__cart-bar-total" aria-hidden="true">
              <span key={cart.totalCents} className="loja__roll">
                {formatCents(cart.totalCents)}
              </span>
            </span>
          </button>
        )}

        <BottomNav active={tab} onSelect={(next) => next === "pesquisa" ? openSearch() : setTab(next)} />

        {cartOpen && (
          <CartDrawer
            cart={cart.cart}
            productsById={productsById}
            lineTotalCents={cart.lineTotalCents}
            totalCents={cart.totalCents}
            minOrderCents={store.minOrderCents}
            closed={closed}
            totalLabel={store.deliveryEnabled ? "Subtotal" : "Total"}
            onChangeQuantity={cart.changeQuantity}
            onEdit={(index, product) => {
              setEditingLine(index);
              setCartOpen(false);
              setDetailProduct(product);
            }}
            onClose={() => setCartOpen(false)}
            onContinue={() => {
              setCartOpen(false);
              setCheckoutOpen(true);
            }}
          />
        )}

        {reelsAt !== null && reels.length > 0 && (
          <ReelsViewer storeSlug={slug} reels={reels} startIndex={reelsAt} closed={closed}
            onReelEvent={(reelId, type) => trackReelEvent(slug, reelId, type, "MENU")} onClose={() => {
            reelOpenedFromHero.current = false;
            setReelsAt(null);
          }}
            onOrder={(productId) => {
              const product = productsById.get(productId);
              if (closed || !product || product.soldOut || product.unavailableByOptions) return;
              const returnToHero = reelOpenedFromHero.current && product.featured;
              if (returnToHero) lastFeaturedDish.current = product.id;
              reelOpenedFromHero.current = false;
              setReelsAt(null);
              openProduct(product, undefined, returnToHero);
            }} />
        )}

        {checkoutOpen && (
          <CheckoutDrawer
            store={store}
            gateway={storefront}
            pixAvailable={store.payment?.pixAvailable}
            cardAvailable={store.payment?.cardAvailable === true}
            subtotalCents={cart.totalCents}
            closed={closedNow}
            submitting={order.submitting || (order.errorCode === "ITEM_PRICE_CHANGED" && menuLoading)}
            error={order.error}
            errorCode={order.errorCode}
            errorDetails={order.errorDetails}
            draft={checkoutDraft.current}
            onDraftChange={keepCheckoutDraft}
            onClose={() => setCheckoutOpen(false)}
            onSubmit={submitOrder}
          />
        )}
      </main>
    );
  }

  return (
    <div className={"loja " + lojaTitleFont.variable} style={rootStyle}>
      <a href="#cardapio-conteudo" className="loja__skip">
        Ir para o cardápio
      </a>
      {renderScreen()}
    </div>
  );
}
