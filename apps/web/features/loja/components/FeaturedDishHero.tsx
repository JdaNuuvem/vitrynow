import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { Category, Product } from "@/core/domain/storefront";
import { Icon } from "@/shared/icons/Icon";
import { formatCents } from "@/shared/format/money";
import { prefersReducedMotion, scrollBehavior } from "@/lib/motion";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useBrokenImage } from "../hooks/useBrokenImage";
import { startingPrice } from "../productOptions";
import type { PublicReel } from "../reels/useReels";
import "./featured-dish.css";

export function featuredDishes(categories: Category[]) {
  return categories.flatMap((category) =>
    category.products.filter((product) => product.featured).map((product) => ({ product, category })),
  );
}

const useTitleLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function DishTitle({ name }: { name: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  useTitleLayoutEffect(() => {
    const sample = measure.current;
    const heading = title.current;
    if (!sample?.parentElement || !heading) return;
    const fit = () => {
      const naturalWidth = sample.getBoundingClientRect().width;
      if (naturalWidth > 0) {
        const scale = Math.min(1, (heading.clientWidth - 4) / naturalWidth);
        heading.style.setProperty("--dish-name-fit", scale + "em");
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(sample); // A largura também muda quando a fonte termina de carregar.
    observer.observe(sample.parentElement);
    return () => observer.disconnect();
  }, [name]);
  return (
    <h2 ref={title} className="dish-orbit__name">
      <span aria-hidden="true" className="dish-orbit__measure-window">
        <span ref={measure} className="dish-orbit__name-measure">{name}</span>
      </span>
      <span className="dish-orbit__name-text">{name}</span>
    </h2>
  );
}

function DishPhoto({ product, category, cutout, poster, thumbnail = false, priority = false }: {
  product: Product; category: Category; cutout?: string; poster?: string; thumbnail?: boolean; priority?: boolean;
}) {
  const foreground = useBrokenImage(cutout);
  const showCutout = !!cutout && !foreground.failed;
  const photoUrl = showCutout ? null : product.imageUrl;
  const photo = useBrokenImage(photoUrl);
  const showPhoto = !!photoUrl && !photo.failed;
  const fallbackUrl = !showCutout && !showPhoto && poster !== photoUrl ? poster : undefined;
  const fallback = useBrokenImage(fallbackUrl);
  const src = showCutout ? cutout : showPhoto ? photoUrl : !fallback.failed && fallbackUrl;
  const image = showCutout ? foreground : showPhoto ? photo : fallback;
  return (
    <div className="dish-orbit__plate" aria-hidden="true">
      {src ? <img ref={image.ref} src={src} width={thumbnail ? 56 : 520} height={thumbnail ? 56 : 520}
        alt="" decoding="async" loading={thumbnail ? "lazy" : "eager"} fetchPriority={priority ? "high" : undefined} draggable={false} onError={image.onError} /> :
        <span className="dish-orbit__placeholder">{category.icon || <Icon name="products" size={58} />}</span>}
    </div>
  );
}

type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };

function DishBackdrop({ photoUrl, reel, covered }: {
  photoUrl: string | null; reel?: PublicReel; covered: boolean;
}) {
  const area = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [eligible, setEligible] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [unplayable, setUnplayable] = useState<string | null>(null);
  const posterUrl = reel?.posterUrl;
  const poster = useBrokenImage(posterUrl);
  const showPoster = !!posterUrl && !poster.failed;
  const photo = useBrokenImage(showPoster ? null : photoUrl);
  const image = showPoster ? poster : photo;
  const imageUrl = showPoster ? posterUrl : !photo.failed && photoUrl;
  const videoUrl = reel?.videoUrl;

  // A foto já vem no HTML. O MP4 só ganha um elemento depois de o prato permanecer visível
  // e sai ao cobrir o cardápio, mudar de aba, economizar dados ou solicitar menos movimento.
  useEffect(() => {
    setEligible(false);
    setPlaying(false);
    if (!area.current || !videoUrl || covered || typeof IntersectionObserver === "undefined" || !window.matchMedia) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const data = window.matchMedia("(prefers-reduced-data: reduce)");
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    let visible = false;
    let timer = 0;
    function update() {
      window.clearTimeout(timer);
      const slowNetwork = connection?.effectiveType && ["slow-2g", "2g", "3g"].includes(connection.effectiveType);
      if (!visible || document.hidden || motion.matches || data.matches || connection?.saveData || slowNetwork) {
        player.current?.pause();
        setEligible(false);
        setPlaying(false);
        return;
      }
      timer = window.setTimeout(() => setEligible(true), 650);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .3;
      update();
    }, { threshold: .3 });
    observer.observe(area.current);
    motion.addEventListener("change", update);
    data.addEventListener("change", update);
    connection?.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      motion.removeEventListener("change", update);
      data.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [videoUrl, covered]);

  const showVideo = eligible && !covered && !!videoUrl && videoUrl !== unplayable;
  useEffect(() => {
    const video = player.current;
    if (!video || !showVideo || !videoUrl) return;
    let mounted = true;
    video.muted = true;
    video.play()?.catch(() => { if (mounted) setUnplayable(videoUrl); });
    return () => { mounted = false; video.pause(); };
  }, [videoUrl, showVideo]);

  return (
    <div className="dish-orbit__backdrop" aria-hidden="true" ref={area}>
      {imageUrl && <img ref={image.ref} src={imageUrl} alt="" width={720} height={480} decoding="async" onError={image.onError} />}
      {showVideo && <video ref={player} src={videoUrl} muted playsInline loop preload="none" tabIndex={-1}
        disablePictureInPicture disableRemotePlayback data-playing={playing || undefined}
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setUnplayable(videoUrl)} />}
    </div>
  );
}

/** Capa da loja (banner da Aparência): entra como primeiro slide do carrossel. */
export type HeroCover = { imageUrl: string; title: string; subtitle?: string | null };

const COVER_ID = "__capa__";

export function storeCover(store: { name: string; coverImageUrl?: string | null }): HeroCover | null {
  return store.coverImageUrl ? { imageUrl: store.coverImageUrl, title: store.name } : null;
}

function CoverThumb({ imageUrl }: { imageUrl: string }) {
  const image = useBrokenImage(imageUrl);
  return (
    <div className="dish-orbit__plate dish-orbit__plate--cover" aria-hidden="true">
      {!image.failed ? <img ref={image.ref} src={imageUrl} width={56} height={56} alt="" decoding="async" loading="lazy" draggable={false} onError={image.onError} /> :
        <span className="dish-orbit__placeholder"><Icon name="store" size={24} /></span>}
    </div>
  );
}

type Props = {
  cover?: HeroCover | null;
  dishes: ReturnType<typeof featuredDishes>;
  reels?: PublicReel[];
  initialProductId?: string | null;
  cutoutsByImage?: Readonly<Record<string, string>>;
  covered?: boolean;
  onSelect?: (id: string) => void;
  onOpenProduct?: (product: Product) => void;
  onOpenReel?: (index: number) => void;
};

export function FeaturedDishHero({ cover, dishes, reels = [], initialProductId, cutoutsByImage, covered = false, onSelect, onOpenProduct, onOpenReel }: Props) {
  const [slide, setSlide] = useState({ id: initialProductId, previous: null as string | null, direction: 0 });
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const thumbRow = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const allowMotion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const [paused, setPaused] = useState(Boolean(initialProductId));
  const [visible, setVisible] = useState(false);
  const reelForDish = useMemo(() => {
    const byId = new Map<string, number>();
    reels.forEach((reel, i) => { if (!byId.has(reel.product.id)) byId.set(reel.product.id, i); });
    return byId;
  }, [reels]);
  const offset = cover ? 1 : 0;
  const total = dishes.length + offset;
  const found = dishes.findIndex(({ product }) => product.id === slide.id);
  const index = slide.id === COVER_ID || found < 0 ? 0 : found + offset;
  const onCover = !!cover && index === 0;
  const rotate = allowMotion && total > 1 && Boolean(onOpenProduct);
  const playing = rotate && visible && !paused && !covered;
  useEffect(() => {
    const card = stage.current;
    if (!rotate || !card) return;
    let inViewport = true;
    const update = () => setVisible(inViewport && !document.hidden);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      inViewport = entry.intersectionRatio >= .45;
      update();
    }, { threshold: .45 });
    observer?.observe(card);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [rotate]);
  useEffect(() => {
    const row = thumbRow.current;
    const button = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row?.clientWidth || !button) return;
    const start = button.offsetLeft;
    const end = start + button.offsetWidth;
    const left = start < row.scrollLeft ? start : end > row.scrollLeft + row.clientWidth ? end - row.clientWidth : row.scrollLeft;
    if (left === row.scrollLeft) return;
    if (row.scrollTo) row.scrollTo({ left, behavior: scrollBehavior() });
    else row.scrollLeft = left;
  }, [index]);
  const current = onCover ? undefined : dishes[index - offset];
  const outgoing = slide.previous ? dishes.find(({ product }) => product.id === slide.previous) : undefined;
  if (!current && !onCover) return null;
  const product = current?.product;
  const reelIndex = product ? reelForDish.get(product.id) ?? -1 : -1;
  const hasReel = reelIndex >= 0 && !!onOpenReel;
  const promo = product && product.fromPriceCents == null ? product.promoCents : null;

  function goTo(target: number, direction: number, manual = true) {
    if (manual) setPaused(true);
    if (target === index) return;
    const next = target < offset ? COVER_ID : dishes[target - offset].product.id;
    setSlide({ id: next, previous: prefersReducedMotion() || !product ? null : product.id, direction });
    if (next !== COVER_ID) onSelect?.(next);
  }

  function change(direction: number) {
    goTo((index + direction + total) % total, direction);
  }

  function beginSwipe(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || total < 2) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function followSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (start?.id !== event.pointerId || !allowMotion) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < 5 && !event.currentTarget.hasAttribute("data-drag")) return;
    event.currentTarget.setAttribute("data-drag", "");
    event.currentTarget.style.setProperty("--drag", Math.max(-40, Math.min(40, dx * .35)) + "px");
  }

  function clearSwipe(event: PointerEvent<HTMLDivElement>) {
    gesture.current = null;
    event.currentTarget.removeAttribute("data-drag");
    event.currentTarget.style.removeProperty("--drag");
  }

  function endSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    clearSwipe(event);
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.4) change(dx < 0 ? 1 : -1);
  }

  return (
    <section ref={stage} className="dish-orbit" aria-label="Pratos em destaque" aria-roledescription={total > 1 ? "carrossel" : undefined}
      data-playing={playing || undefined} data-cover={onCover || undefined}
      onFocusCapture={(event) => { if (!(event.target as Element).closest(".dish-orbit__toggle")) setPaused(true); }}
      data-direction={slide.direction} onKeyDown={(event) => {
        if (total < 2 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        change(event.key === "ArrowRight" ? 1 : -1);
      }}>
      {rotate && <div className="dish-orbit__autoplay">
        <div className="dish-orbit__track" aria-hidden="true">
          <span key={index} onAnimationEnd={() => {
            if (playing) goTo((index + 1) % total, 1, false);
          }} />
        </div>
        <button type="button" className="dish-orbit__toggle" aria-label={paused ? "Retomar destaques" : "Pausar destaques"}
          onClick={() => setPaused(value => !value)}>
          <Icon name={paused ? "play" : "pause"} size={14} fill="currentColor" />
        </button>
      </div>}
      {cover && onCover ? <div className="dish-orbit__backdrop dish-orbit__backdrop--cover" aria-hidden="true">
        <img src={cover.imageUrl} alt="" width={1408} height={768} decoding="async" draggable={false} />
      </div> : product && <DishBackdrop key={product.id} photoUrl={product.imageUrl} reel={reels[reelIndex]} covered={covered || !onOpenProduct} />}
      <div className="dish-orbit__body" onPointerDown={beginSwipe} onPointerMove={followSwipe} onPointerUp={endSwipe} onPointerCancel={clearSwipe}>
        {cover && onCover ? <div className="dish-orbit__copy dish-orbit__copy--cover" aria-live={playing ? "off" : "polite"} aria-atomic="true">
          <div className="dish-orbit__details">
            <span className="sr-only">{cover.title}</span>
            {cover.subtitle && <p className="dish-orbit__description">{cover.subtitle}</p>}
          </div>
        </div> : current && product && <>
        <div className="dish-orbit__art" aria-hidden="true">
          {outgoing && <div key={"out-" + outgoing.product.id} className="dish-orbit__traveller dish-orbit__traveller--leaving"
            onAnimationEnd={() => setSlide((state) => state.previous === outgoing.product.id ? { ...state, previous: null } : state)}>
            <DishPhoto product={outgoing.product} category={outgoing.category}
              cutout={outgoing.product.imageUrl ? cutoutsByImage?.[outgoing.product.imageUrl] : undefined}
              poster={reels[reelForDish.get(outgoing.product.id) ?? -1]?.posterUrl} />
          </div>}
          <div key={product.id} className="dish-orbit__traveller">
            <DishPhoto product={product} category={current.category} poster={reels[reelIndex]?.posterUrl}
              cutout={product.imageUrl ? cutoutsByImage?.[product.imageUrl] : undefined}
              priority={!!onOpenProduct && !initialProductId && index === offset && slide.direction === 0} />
          </div>
        </div>
        <div className="dish-orbit__copy" aria-live={playing ? "off" : "polite"} aria-atomic="true">
          <div className="dish-orbit__details">
            <p className="dish-orbit__category">{current.category.name}</p>
            <DishTitle key={product.id} name={product.name} />
            {product.description && <p className="dish-orbit__description">{product.description}</p>}
            <p className="dish-orbit__price">
              {promo != null && <s>{formatCents(product.priceCents)}</s>}
              {startingPrice(product, promo)}
              {(product.saleUnit === "KG" || product.saleUnit === "HG") && " / kg"}
              {(product.soldOut || product.unavailableByOptions) && <span>{product.unavailableByOptions ? "Indisponível" : "Esgotado"}</span>}
            </p>
          </div>
        </div>
        </>}
      </div>
      <div className="dish-orbit__footer">
        {onCover && dishes.length > 0 && <div className="dish-orbit__actions">
          <button type="button" className="dish-orbit__primary" onClick={() => change(1)}>
            Ver destaques <Icon name="chevronRight" size={15} />
          </button>
        </div>}
        {onOpenProduct && product && <div className="dish-orbit__actions">
          {hasReel && <button type="button" className="dish-orbit__primary dish-orbit__play" aria-label={`Ver Reel de ${product.name}`} onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onOpenReel(reelIndex);
          }}>
            <Icon name="play" size={20} fill="currentColor" />
          </button>}
          <button type="button" className={hasReel ? "dish-orbit__detail" : "dish-orbit__primary"}
            data-featured-product-id={product.id} onClick={() => onOpenProduct(product)}>
            Ver prato <Icon name="chevronRight" size={15} />
          </button>
        </div>}
        {total > 1 && <div className="dish-orbit__thumbs" ref={thumbRow} role="group" aria-label="Miniaturas dos pratos em destaque"
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const key = event.key;
            if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(key)) return;
            event.preventDefault();
            event.stopPropagation();
            const direction = key === "ArrowLeft" || key === "Home" ? -1 : 1;
            const target = key === "Home" ? 0 : key === "End" ? total - 1 : (index + direction + total) % total;
            goTo(target, direction);
            thumbRow.current?.querySelectorAll("button")[target]?.focus({ preventScroll: true });
          }}>
          {cover && <button type="button" aria-label={`Mostrar capa de ${cover.title}`} title={cover.title}
            aria-current={onCover ? "true" : undefined} tabIndex={onCover ? 0 : -1} onClick={() => goTo(0, -1)}>
            <CoverThumb imageUrl={cover.imageUrl} />
          </button>}
          {dishes.map(({ product: item, category: group }, n) => {
            const i = n + offset;
            return <button type="button" key={item.id} aria-label={`Mostrar ${item.name}`} title={item.name}
              aria-current={i === index ? "true" : undefined} tabIndex={i === index ? 0 : -1}
              onClick={() => goTo(i, i > index ? 1 : -1)}>
              <DishPhoto product={item} category={group} poster={reels[reelForDish.get(item.id) ?? -1]?.posterUrl} thumbnail />
            </button>;
          })}
        </div>}
        {total > 1 && <nav className="dish-orbit__nav" aria-label="Escolher destaque">
          <button type="button" onClick={() => change(-1)} aria-label="Destaque anterior"><Icon name="chevronLeft" size={16} /></button>
          <span className="dish-orbit__count" aria-label={`Destaque ${index + 1} de ${total}`}>{index + 1} / {total}</span>
          <button type="button" onClick={() => change(1)} aria-label="Próximo destaque"><Icon name="chevronRight" size={16} /></button>
        </nav>}
      </div>
    </section>
  );
}
