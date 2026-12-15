import { useState, type ReactNode } from "react";
import { StoreThemeSwitch } from "@/features/loja/components/StoreThemeSwitch";
import { StoreStatusRibbon } from "./StoreStatusRibbon";
import { StoreWordmark } from "./StoreWordmark";
import "./store-header.css";
import { useBrokenImage } from "../hooks/useBrokenImage";
import type { StoreInfo } from "@/core/domain/storefront";
import { ChatIcon, ClockIcon, CoinIcon, FiltersIcon, InfoIcon, PinIcon, SearchIcon } from "../icons";
import { conditionsLine, isStoreAcceptingOrders, prepTimesLine } from "../storeInfo";

export function StoreHeader({
  store,
  onOpenSearch,
  onViewAllCategories,
  showCategoriesHead,
  searchField,
  reelsControl,
  featuredHero,
  compactCover = false,
  tableLabel,
  qrDisabled = false,
  preview = false,
  onRibbonHeightChange,
}: {
  store: StoreInfo;
  onOpenSearch: () => void;
  onViewAllCategories: () => void;
  // Só há o que escolher com 2 categorias ou mais (mesma regra dos chips).
  showCategoriesHead: boolean;
  searchField?: ReactNode;
  reelsControl?: ReactNode;
  featuredHero?: ReactNode;
  compactCover?: boolean;
  tableLabel?: string;
  qrDisabled?: boolean;
  preview?: boolean;
  onRibbonHeightChange?: (height: number) => void;
}) {
  const [showInfo, setShowInfo] = useState(false);
  const cover = useBrokenImage(store.coverImageUrl);
  const hasCover = Boolean(store.coverImageUrl) && !cover.failed;
  const whatsappLink = store.whatsapp ? `https://wa.me/${store.whatsapp}` : null;
  const conditions = tableLabel || qrDisabled
    ? conditionsLine({ ...store, deliveryEnabled: false, pickupEnabled: false })
    : conditionsLine(store);
  const prepTimes = !qrDisabled && !tableLabel && isStoreAcceptingOrders(store) ? prepTimesLine(store) : "";
  const hasInfo = Boolean(store.address || store.openingHours || conditions || prepTimes || whatsappLink);
  const name = store.name.trim() || (preview ? "Ramenku" : "Cardápio");
  const Title = preview ? "strong" : "h1";

  return (
    <header className="loja__store-header">
      <StoreStatusRibbon store={store} qrDisabled={qrDisabled} tableLabel={tableLabel} preview={preview} onHeightChange={onRibbonHeightChange} />
      <div className="store-masthead">
        <div className="store-masthead__row">
          <div className="store-masthead__identity">
            <Title className="store-masthead__name" aria-label={name}><StoreWordmark name={name} logoUrl={store.logoUrl} /></Title>
            {tableLabel && <p className="mesa-cardapio__label">{tableLabel}</p>}
          </div>
          {!preview && <div className="store-masthead__tools">
            {hasInfo && <button type="button" className="store-masthead__info"
              aria-label={store.openingHours ? "Ver horários e informações da loja" : "Informações da loja"}
              aria-expanded={showInfo} aria-controls="loja-horarios" onClick={() => setShowInfo(!showInfo)}>
              <InfoIcon />
            </button>}
            <StoreThemeSwitch />
          </div>}
        </div>
        {!preview && hasInfo && <section className="store-masthead__details" id="loja-horarios" aria-label="Informações da loja" hidden={!showInfo}>
          <h2>Informações da loja</h2>
          <dl>
            {store.openingHours && <div><dt><ClockIcon />Horários</dt><dd>{store.openingHours}</dd></div>}
            {store.address && <div><dt><PinIcon />Endereço</dt><dd>{store.address}</dd></div>}
            {conditions && <div><dt><CoinIcon />{tableLabel ? "Pedido na mesa" : "Pedidos"}</dt><dd>{conditions}</dd></div>}
            {prepTimes && <div><dt><ClockIcon />Tempo de preparo</dt><dd>{prepTimes}</dd></div>}
          </dl>
          {whatsappLink && <a className="store-masthead__contact" href={whatsappLink} target="_blank" rel="noreferrer" aria-label="Falar com a loja no WhatsApp (abre em outra aba)"><ChatIcon />Conversar no WhatsApp</a>}
        </section>}
      </div>
      <div className={`loja__menu-hero${featuredHero ? " loja__menu-hero--featured" : hasCover ? " loja__menu-hero--with-cover" : ""}`}>
        {featuredHero ? <div className="loja__orbit-stage" id={preview ? undefined : "loja-destaques"}>
          {featuredHero}
        </div> : <div className={`loja__cover${hasCover ? "" : " loja__cover--empty"}${compactCover || !store.coverImageUrl ? " loja__cover--compact" : ""}`}>
          {hasCover && <img ref={cover.ref} src={store.coverImageUrl as string} alt="" width={1408} height={768} loading="eager" onError={cover.onError} />}
        </div>}
        <div className="loja__hero-actions">
          {searchField ?? (preview ? <p className="loja__search">Pesquisar no cardápio</p> : <button type="button" onClick={onOpenSearch} className="loja__search" aria-label="Pesquisar no cardápio">
            <span className="loja__search-icon" aria-hidden="true"><SearchIcon size="md" /></span>
            <span className="loja__search-label">Pesquisar no cardápio</span>
          </button>)}
          {reelsControl}
          {!preview && showCategoriesHead && (
            <div className="loja__category-picker">
              <h2 className="sr-only">Categorias</h2>
              <button type="button" onClick={onViewAllCategories} aria-label="Ver todas as categorias" title="Ver todas as categorias">
                <FiltersIcon />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
