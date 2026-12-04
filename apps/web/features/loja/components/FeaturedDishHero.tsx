import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { Category, Product } from "@/core/domain/storefront";
import { Icon } from "@/shared/icons/Icon";
import { formatCents } from "@/shared/format/money";
import { prefersReducedMotion, scrollBehavior } from "@/lib/motion";
import { useBrokenImage } from "../hooks/useBrokenImage";
import { startingPrice } from "../productOptions";
import type { PublicReel } from "../reels/useReels";
import "./featured-dish.css";

export function featuredDishes(categories: Category[]) {
  return categories.flatMap((category) =>
    category.products.filter((product) => product.featured).map((product) => ({ product, category })),
  );
}

// Dois recortes de texto deslizam em sentidos opostos. Mantém palavras e o nome de catálogo inteiros.
function titleLines(name: string) {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return words;
  let first = words[0];
  for (let i = 1; i < words.length - 1; i++) {
    const longer = first + " " + words[i];
    if (Math.abs(first.length - name.length / 2) < Math.abs(longer.length - name.length / 2)) break;
    first = longer;
  }
  return [first, words.slice(first.split(" ").length).join(" ")];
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

function DishBackdrop({ photoUrl, reel, covered, paused, onToggle }: {
  photoUrl: string | null; reel?: PublicReel; covered: boolean; paused: boolean; onToggle: () => void;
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

  const allowed = eligible && !covered && !!videoUrl && videoUrl !== unplayable;
  const showVideo = allowed && !paused;
  useEffect(() => {
    const video = player.current;
    if (!video || !showVideo || !videoUrl) return;
    let mounted = true;
    video.muted = true;
    video.play()?.catch(() => { if (mounted) setUnplayable(videoUrl); });
    return () => { mounted = false; video.pause(); };
  }, [videoUrl, showVideo]);

  return <>
    <div className="dish-orbit__backdrop" aria-hidden="true" ref={area}>
      {imageUrl && <img ref={image.ref} src={imageUrl} alt="" width={720} height={480} decoding="async" onError={image.onError} />}
      {showVideo && <video ref={player} src={videoUrl} muted playsInline loop preload="none" tabIndex={-1}
        disablePictureInPicture disableRemotePlayback data-playing={playing || undefined}
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setUnplayable(videoUrl)} />}
    </div>
    {allowed && <button type="button" className="dish-orbit__ambient-toggle" onClick={() => { setPlaying(false); onToggle(); }}
      aria-label={paused ? "Reproduzir vídeo de fundo" : "Pausar vídeo de fundo"}>
      <Icon name={paused ? "play" : "pause"} size={15} />
    </button>}
  </>;
}

type Props = {
  dishes: ReturnType<typeof featuredDishes>;
  reels?: PublicReel[];
  initialProductId?: string | null;
  cutoutsByImage?: Readonly<Record<string, string>>;
  covered?: boolean;
  onSelect?: (id: string) => void;
  onOpenProduct?: (product: Product) => void;
  onOpenReel?: (index: number) => void;
};

export function FeaturedDishHero({ dishes, reels = [], initialProductId, cutoutsByImage, covered = false, onSelect, onOpenProduct, onOpenReel }: Props) {
  const [slide, setSlide] = useState({ id: initialProductId, previous: null as string | null, direction: 0 });
  const [ambientPaused, setAmbientPaused] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const thumbRow = useRef<HTMLDivElement>(null);
  const reelForDish = useMemo(() => {
    const byId = new Map<string, number>();
    reels.forEach((reel, i) => { if (!byId.has(reel.product.id)) byId.set(reel.product.id, i); });
    return byId;
  }, [reels]);
  const index = Math.max(0, dishes.findIndex(({ product }) => product.id === slide.id));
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
  const current = dishes[index];
  const outgoing = slide.previous ? dishes.find(({ product }) => product.id === slide.previous) : undefined;
  if (!current) return null;
  const { product, category } = current;
  const reelIndex = reelForDish.get(product.id) ?? -1;
  const hasReel = reelIndex >= 0 && !!onOpenReel;
  const promo = product.fromPriceCents == null ? product.promoCents : null;

  function goTo(target: number, direction: number) {
    if (target === index) return;
    const next = dishes[target].product.id;
    setSlide({ id: next, previous: prefersReducedMotion() ? null : product.id, direction });
    onSelect?.(next);
  }

  function change(direction: number) {
    goTo((index + direction + dishes.length) % dishes.length, direction);
  }

  function beginSwipe(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || dishes.length < 2) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function endSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    gesture.current = null;
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.4) change(dx < 0 ? 1 : -1);
  }

  return (
    <section className="dish-orbit" aria-label="Pratos em destaque" aria-roledescription={dishes.length > 1 ? "carrossel" : undefined}
      data-direction={slide.direction} onKeyDown={(event) => {
        if (dishes.length < 2 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        change(event.key === "ArrowRight" ? 1 : -1);
      }}>
      <DishBackdrop key={product.id} photoUrl={product.imageUrl} reel={reels[reelIndex]}
        covered={covered || !onOpenProduct} paused={ambientPaused} onToggle={() => setAmbientPaused((value) => !value)} />
      <div className="dish-orbit__body" onPointerDown={beginSwipe} onPointerUp={endSwipe} onPointerCancel={() => { gesture.current = null; }}>
        <div className="dish-orbit__art" aria-hidden="true">
          {outgoing && <div key={"out-" + outgoing.product.id} className="dish-orbit__traveller dish-orbit__traveller--leaving"
            onAnimationEnd={() => setSlide((state) => state.previous === outgoing.product.id ? { ...state, previous: null } : state)}>
            <DishPhoto product={outgoing.product} category={outgoing.category}
              cutout={outgoing.product.imageUrl ? cutoutsByImage?.[outgoing.product.imageUrl] : undefined}
              poster={reels[reelForDish.get(outgoing.product.id) ?? -1]?.posterUrl} />
          </div>}
          <div key={product.id} className="dish-orbit__traveller">
            <DishPhoto product={product} category={category} poster={reels[reelIndex]?.posterUrl}
              cutout={product.imageUrl ? cutoutsByImage?.[product.imageUrl] : undefined}
              priority={!!onOpenProduct && !initialProductId && index === 0 && slide.direction === 0} />
          </div>
        </div>
        <div className="dish-orbit__copy" aria-live="polite" aria-atomic="true">
          <p className="dish-orbit__category">{category.name}</p>
          <h2 key={product.id} className="dish-orbit__name" aria-label={product.name}>
            {titleLines(product.name).map((line, i) =>
              <span className="dish-orbit__mask" key={i} aria-hidden="true"><span>{line}</span></span>)}
          </h2>
          {product.description && <p className="dish-orbit__description">{product.description}</p>}
          <p className="dish-orbit__price">
            {promo != null && <s>{formatCents(product.priceCents)}</s>}
            {startingPrice({ priceCents: promo ?? product.priceCents, fromPriceCents: product.fromPriceCents })}
            {(product.saleUnit === "KG" || product.saleUnit === "HG") && " / kg"}
            {(product.soldOut || product.unavailableByOptions) && <span>{product.unavailableByOptions ? "Indisponível" : "Esgotado"}</span>}
          </p>
        </div>
      </div>
      <div className="dish-orbit__footer">
        {onOpenProduct && <div className="dish-orbit__actions">
          {hasReel && <button type="button" className="dish-orbit__primary" onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onOpenReel(reelIndex);
          }}>
            <Icon name="play" size={17} />Ver Reel
          </button>}
          <button type="button" className={hasReel ? "dish-orbit__detail" : "dish-orbit__primary"}
            data-featured-product-id={product.id} onClick={() => onOpenProduct(product)}>
            Ver prato <Icon name="chevronRight" size={15} />
          </button>
        </div>}
        {dishes.length > 1 && <div className="dish-orbit__thumbs" ref={thumbRow} role="group" aria-label="Miniaturas dos pratos em destaque"
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const key = event.key;
            if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(key)) return;
            event.preventDefault();
            event.stopPropagation();
            const direction = key === "ArrowLeft" || key === "Home" ? -1 : 1;
            const target = key === "Home" ? 0 : key === "End" ? dishes.length - 1 : (index + direction + dishes.length) % dishes.length;
            goTo(target, direction);
            thumbRow.current?.querySelectorAll("button")[target]?.focus({ preventScroll: true });
          }}>
          {dishes.map(({ product: item, category: group }, i) => (
            <button type="button" key={item.id} aria-label={`Mostrar ${item.name}`} title={item.name}
              aria-current={i === index ? "true" : undefined} tabIndex={i === index ? 0 : -1}
              onClick={() => goTo(i, i > index ? 1 : -1)}>
              <DishPhoto product={item} category={group} poster={reels[reelForDish.get(item.id) ?? -1]?.posterUrl} thumbnail />
            </button>
          ))}
        </div>}
        {dishes.length > 1 && <nav className="dish-orbit__nav" aria-label="Escolher destaque">
          <button type="button" onClick={() => change(-1)} aria-label="Destaque anterior"><Icon name="chevronLeft" size={16} /></button>
          <span className="dish-orbit__count" aria-label={`Destaque ${index + 1} de ${dishes.length}`}>{index + 1} / {dishes.length}</span>
          <button type="button" onClick={() => change(1)} aria-label="Próximo destaque"><Icon name="chevronRight" size={16} /></button>
        </nav>}
      </div>
    </section>
  );
}
