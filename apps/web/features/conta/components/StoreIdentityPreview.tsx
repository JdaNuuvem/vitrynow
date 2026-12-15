import { useEffect, useMemo, useRef, useState } from "react";
import type { StoreSettings } from "@/core/domain/store";
import type { Category } from "@/core/domain/storefront";
import { CategoryChips, CategorySectionHeading } from "@/features/loja/components/CategoryNav";
import { ProductListItem } from "@/features/loja/components/ProductListItem";
import { StoreHeader } from "@/features/loja/components/StoreHeader";
import { FeaturedDishHero, featuredDishes, storeCover } from "@/features/loja/components/FeaturedDishHero";
import { SearchIcon } from "@/features/loja/icons";
import { localDishCutouts } from "@/features/loja/localDishArtwork";
import { ReelsMenu } from "@/features/loja/reels/ReelsMenu";
import { isCompactCategory, isStoreAcceptingOrders } from "@/features/loja/storeInfo";
import { lojaThemeStyle } from "@/features/loja/theme";
import { useStoreCatalog } from "@/features/shell/StoreProvider";
import { storeInitials } from "@/lib/storeInitials";
import { validateStoreImageUrl } from "@/shared/format/imageUrl";
import { Icon } from "@/shared/icons/Icon";
import type { ImageDraft } from "../aparencia/AppearanceImageField";
import "@/features/loja/loja.css";
import "@/features/loja/cardapio.css";
import "@/features/loja/vitrine.css";
import "@/features/loja/vitrine-interativa.css";

// Apenas dados visuais locais. O editor nunca recebe estes itens nem os inclui no envio.
const examples: Category[] = [
  { id: "preview-dishes", name: "Pratos", icon: null, products: [
    { id: "preview-tonkotsu", name: "Lámen tonkotsu", description: "Caldo de porco, ovo marinado e cebolinha.", imageUrl: "/local-ramenku/tonkotsu.webp", featured: true, priceCents: 4290, additionals: [] },
    { id: "preview-miso", name: "Lámen de missô", description: "Caldo de missô, milho e legumes.", imageUrl: "/local-ramenku/miso.webp", featured: true, priceCents: 3890, additionals: [] },
  ] },
  { id: "preview-drinks", name: "Bebidas", icon: null, products: [
    { id: "preview-tea", name: "Chá verde", description: "Gelado, com limão.", imageUrl: "/local-ramenku/cha-verde.webp", priceCents: 890, additionals: [] },
  ] },
];

function noop() {}
const desktopWidth = 900;

// O painel recebe o cadastro completo. A vitrine mostra só preços e disponibilidade
// vigentes, inclusive quando o prazo muda com a prévia ainda aberta.
function usePreviewCatalog(hideSoldOut = false) {
  const { categories, error } = useStoreCatalog();
  const [now, setNow] = useState(Date.now);
  const { published, nextChange } = useMemo(() => {
    let nextChange = Infinity;
    function deadline(value: string | null | undefined, fallback: number) {
      if (!value) return fallback;
      const time = Date.parse(value);
      if (time > now) nextChange = Math.min(nextChange, time);
      return time;
    }
    const published = (categories ?? []).map((category) => ({
      ...category,
      products: category.products.flatMap((product) => {
        if (!product.active || product.sellAlone === false) return [];
        const soldOut = Boolean(product.soldOut && deadline(product.soldOutUntil, Infinity) > now);
        if (hideSoldOut && soldOut) return [];
        const activePromo = product.promoCents != null && deadline(product.promoStartsAt, -Infinity) <= now
          && now < deadline(product.promoEndsAt, Infinity);
        return [{
          ...product, soldOut, promoCents: activePromo ? product.promoCents : null,
          additionals: product.additionals.flatMap((a) => a.id ? [{ ...a, id: a.id }] : []),
        }];
      }),
    })).filter((category) => category.products.length > 0);
    return { published, nextChange };
  }, [categories, hideSoldOut, now]);
  useEffect(() => {
    if (!Number.isFinite(nextChange)) return;
    const delay = Math.max(0, Math.min(nextChange - Date.now(), 2_147_483_647));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [nextChange, now]);
  return { published, error };
}

function previewUrl(value: string, saved: string | null) {
  if (value === saved && value === "/local-ramenku/fachada.webp") return value;
  return validateStoreImageUrl(value) === null ? value.trim() : "";
}

function usePreviewImage({ url, file }: ImageDraft, saved: string | null) {
  const [image, setImage] = useState(() => ({ src: previewUrl(url, saved), failed: false }));
  useEffect(() => {
    function change(next: string) {
      setImage((current) => current.src === next ? current : { src: next, failed: false });
    }
    if (file) {
      const objectUrl = URL.createObjectURL(file);
      change(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    const next = previewUrl(url, saved);
    if (!next || next === saved) {
      change(next);
      return;
    }
    const timer = window.setTimeout(() => change(next), 300);
    return () => window.clearTimeout(timer);
  }, [file, url, saved]);
  return {
    src: image.failed ? null : image.src || null,
    failed: image.failed,
    fail: () => setImage((current) => current.src === image.src ? { ...current, failed: true } : current),
  };
}

export function StoreIdentityPreview({ store, primaryColor, logo, cover, layout = "CLASSIC" }: {
  store: StoreSettings;
  primaryColor: string;
  logo: ImageDraft;
  cover: ImageDraft;
  layout?: "CLASSIC" | "REELS";
}) {
  const [wide, setWide] = useState(false);
  const [feed, setFeed] = useState(layout === "REELS");
  const [selected, setSelected] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => setFeed(layout === "REELS"), [layout]);
  useEffect(() => {
    if (!stage.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  const { published, error } = usePreviewCatalog(store.hideSoldOutProducts);
  const illustrative = published.length === 0;
  const visible = illustrative ? examples : published;
  const category = visible.find((c) => c.id === selected) ?? visible[0];
  const compact = isCompactCategory(category);
  const highlights = featuredDishes(visible);
  const logoImage = usePreviewImage(logo, store.logoUrl);
  const coverImage = usePreviewImage(cover, store.coverImageUrl);
  const previewStore = { ...store, logoUrl: logoImage.src, coverImageUrl: coverImage.src };
  const closed = !isStoreAcceptingOrders(store);

  return (
    <section className="appearance-preview" aria-labelledby="appearance-preview-heading" style={lojaThemeStyle(primaryColor)}>
      <div className="appearance-preview__tools">
        <h2 id="appearance-preview-heading">Prévia do cardápio</h2>
        <div className="appearance-preview__sizes" role="group" aria-label="Largura da prévia">
          <button type="button" aria-pressed={!wide} onClick={() => setWide(false)}>Celular</button>
          <button type="button" aria-pressed={wide} onClick={() => setWide(true)}>Desktop</button>
        </div>
      </div>
      {illustrative && <p className="appearance-preview__note">
        {error && "Não foi possível carregar o catálogo. "}
        <strong>Prévia ilustrativa.</strong> Os produtos de exemplo não aparecem na sua loja.
      </p>}
      <div className="appearance-preview__stage" ref={stage}>
        <div className={`loja appearance-preview__frame${wide ? " appearance-preview__frame--wide" : ""}`}
          role="group" aria-label="Cardápio em prévia" tabIndex={0}
          style={{ ...lojaThemeStyle(primaryColor), ...(wide && width ? { width: desktopWidth, zoom: Math.min(1, width / desktopWidth) } : {}) }}
          onErrorCapture={(event) => {
            if (!(event.target instanceof HTMLImageElement)) return;
            const url = event.target.getAttribute("src");
            if (url && url === logoImage.src) logoImage.fail();
            if (url && url === coverImage.src) coverImage.fail();
          }}>
          {feed ? (
            <div className="appearance-preview__reels">
              <ReelsMenu preview storeName={store.name} logoUrl={logoImage.src} categories={visible} reels={[]} quantityByProduct={{}} closed={closed}
                onAdd={noop} onOpen={noop} onShowList={() => setFeed(false)} />
            </div>
          ) : (
            <>
              <div className="menu-opening">
                <StoreHeader key={JSON.stringify([logoImage.src, coverImage.src])} preview store={previewStore} showCategoriesHead={false} onOpenSearch={noop} onViewAllCategories={noop}
                  searchField={<span className="loja__search">
                    <span className="loja__search-icon" aria-hidden="true"><SearchIcon size="md" /></span>
                    {wide ? "Pesquisar no cardápio" : "Pesquisar"}
                  </span>}
                  reelsControl={<button type="button" className="reels-menu-return" onClick={() => setFeed(true)}><Icon name="play" size={20} />Reels</button>}
                  featuredHero={highlights.length > 0 && <FeaturedDishHero cover={storeCover(previewStore)} dishes={highlights} cutoutsByImage={localDishCutouts(store.slug)} />} />
              </div>
              <CategoryChips categories={visible} activeCategoryId={category.id} stuck={false}
                identity={{ name: store.name, logoUrl: logoImage.src, initials: storeInitials(store.name) }}
                onSelect={setSelected} onOpenSearch={noop} />
              <div className="loja__content">
                <section className="loja__section menu-section">
                  <CategorySectionHeading category={category} count={category.products.length} />
                  <fieldset disabled aria-label={`Produtos de ${category.name}`}
                    className={`loja__list menu-dishes${compact ? " loja__list--compact" : wide ? " menu-dishes--photographic" : ""}`}>
                    {category.products.map((product) => (
                      <ProductListItem key={product.id} product={product} categoryIcon={category.icon} compact={compact && !product.imageUrl}
                        closed={closed} quantityInCart={0} onOpen={noop} onQuickAdd={noop} onRemoveOne={noop} />
                    ))}
                  </fieldset>
                </section>
                {illustrative && <div className="appearance-preview__cart" aria-hidden="true">Ver carrinho</div>}
              </div>
            </>
          )}
        </div>
      </div>
      {feed && <p className="appearance-preview__note">Aqui você vê as fotos. Os vídeos publicados em Reels aparecem no cardápio da loja.</p>}
      {logoImage.failed && <p className="appearance-preview__note" role="status">O logotipo não carregou. Confira o endereço ou escolha outro arquivo.</p>}
      {coverImage.failed && <p className="appearance-preview__note" role="status">O banner não carregou. Confira o endereço ou escolha outro arquivo.</p>}
    </section>
  );
}
