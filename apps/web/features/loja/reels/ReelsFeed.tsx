"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { Modal } from "@/shared/ui/Modal";
import { scrollBehavior } from "@/lib/motion";
import { startingPrice } from "../productOptions";
import { ReelArtwork, ReelMedia } from "./ReelMedia";
import { ReelRating, ReelSocialActions } from "./ReelEngagement";
import type { ReelEventHandler } from "./reelMetrics";
import type { PublicReel } from "./useReels";
import "./reels.css";

export function ReelsStrip({ reels, onOpen }: { reels: PublicReel[]; onOpen: (index: number) => void }) {
  if (!reels.length) return null;
  return (
    <section className="reels-strip" aria-label="Pratos em vídeo">
      <h2 className="reels-strip__title">Veja em vídeo</h2>
      <ul className="reels-strip__list">
        {reels.map((reel, index) => (
          <li key={reel.id}>
            <button type="button" className="reels-strip__item" onClick={() => onOpen(index)} aria-label={`Ver vídeo: ${reel.product.name}`}>
              <span className="reels-strip__cover">
                <ReelArtwork poster={reel.posterUrl} photo={reel.product.imageUrl} fallback={<Icon name="products" />} />
                <span className="reels-strip__play" aria-hidden="true"><Icon name="play" size={15} /></span>
              </span>
              <span className="reels-strip__name">{reel.product.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ViewerProps = {
  reels: (PublicReel & { fromPriceCents?: number | null })[]; startIndex: number; closed: boolean; storeSlug: string;
  onClose: () => void; onOrder: (productId: string) => void;
  /** MÉTRICAS do vídeo: começou, assistiu até o fim, pediu. */
  onReelEvent?: ReelEventHandler;
};

export function ReelsViewer({ reels, startIndex, closed, storeSlug, onClose, onOrder, onReelEvent }: ViewerProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const social = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(startIndex);
  const active = Math.max(0, Math.min(index, reels.length - 1));
  const [muted, setMuted] = useState(true);
  const progressBar = useRef<HTMLSpanElement>(null);
  const titleId = useId();

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    root.scrollTop = root.clientHeight * Math.max(0, Math.min(startIndex, root.children.length - 1));
  }, [startIndex]);

  function selectSlide(target: number) {
    const root = scroller.current;
    if (!root || target < 0 || target >= reels.length || target === active) return;
    if (root.clientHeight && root.scrollTo) root.scrollTo({ top: target * root.clientHeight, behavior: scrollBehavior() });
    else changeIndex(target);
  }

  function changeIndex(target: number) {
    if (target === active) return;
    const losingFocus = scroller.current?.contains(document.activeElement) || social.current?.contains(document.activeElement);
    setIndex(target);
    updateProgress(0);
    if (losingFocus) (target < reels.length - 1 ? next : previous).current?.focus({ preventScroll: true });
  }

  function updateProgress(fraction: number) {
    if (progressBar.current) progressBar.current.style.transform = `scaleX(${fraction})`;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof HTMLInputElement) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    selectSlide(active + (event.key === "ArrowDown" ? 1 : -1));
  }

  const current = reels[active];
  if (!current) return null;
  const product = current.product;
  return (
    <div className="reels-dialog" onKeyDown={onKeyDown}>
      <Modal open onClose={onClose} labelledBy={titleId} width={480}>
        <div className="reels-viewer">
          <header className="reels-viewer__header">
            <button type="button" className="reel-control" onClick={onClose} aria-label="Voltar ao cardápio"><Icon name="chevronLeft" size={22} /></button>
            <h2 id={titleId}>Pratos em vídeo</h2>
            <span className="reels-viewer__count" aria-label={`Prato ${active + 1} de ${reels.length}`}>{active + 1} / {reels.length}</span>
          </header>
          <div className="reels-viewer__scroller" ref={scroller} onScroll={(event) => {
            const root = event.currentTarget;
            if (root.clientHeight) changeIndex(Math.max(0, Math.min(reels.length - 1, Math.round(root.scrollTop / root.clientHeight))));
          }}>
            {reels.map((reel, i) => (
              <div key={reel.id} className="reels-viewer__page" aria-hidden={i !== active}>
                <ReelMedia reel={reel} imageUrl={reel.product.imageUrl} active={i === active} near={Math.abs(active - i) <= 1}
                  fallback={<Icon name="products" size={54} />} muted={muted} onToggleSound={() => setMuted((value) => !value)} onProgress={updateProgress}
                  onStarted={onReelEvent ? () => onReelEvent(reel.id, "view") : undefined}
                  onWatched={onReelEvent ? () => onReelEvent(reel.id, "complete") : undefined} />
              </div>
            ))}
          </div>
          <footer className="reels-viewer__footer">
            <div className="reels-viewer__summary">
              <div className="reels-viewer__info" aria-live="polite" aria-atomic="true">
                <div className="reels-viewer__title"><h3>{product.name}</h3><ReelRating /></div>
                {product.description && <p>{product.description}</p>}
                <strong className="reels-viewer__price">
                  {current.fromPriceCents == null && product.promoCents !== null && <s>{formatCents(product.priceCents)}</s>}
                  {startingPrice({ priceCents: product.priceCents, fromPriceCents: current.fromPriceCents }, product.promoCents)}
                </strong>
              </div>
              <div ref={social} className="reels-viewer__social">
                <ReelSocialActions key={product.id} productId={product.id} productName={product.name} storeSlug={storeSlug} />
              </div>
            </div>
            <div className="reels-viewer__actions">
              <button type="button" className="reels-viewer__order" onClick={() => { onReelEvent?.(current.id, "add"); onOrder(product.id); }} disabled={product.soldOut || closed}>
                {product.soldOut ? "Esgotado" : closed ? "Loja fechada" : "Pedir"}
              </button>
              {reels.length > 1 && <>
                <button type="button" ref={previous} className="reel-control reels-viewer__prev" aria-label="Prato anterior" aria-disabled={active === 0} onClick={() => selectSlide(active - 1)}>
                  <Icon name="chevronDown" size={21} />
                </button>
                <button type="button" ref={next} className="reel-control" aria-label="Próximo prato" aria-disabled={active === reels.length - 1} onClick={() => selectSlide(active + 1)}>
                  <Icon name="chevronDown" size={21} />
                </button>
              </>}
            </div>
            <div className="reels-viewer__progress" aria-hidden="true"><span ref={progressBar} /></div>
          </footer>
        </div>
      </Modal>
    </div>
  );
}
