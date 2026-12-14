"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/shared/icons/Icon";
import "./reel-engagement.css";
import { storeMenuPath } from "@meucardapio/shared-types";

// Nota de exemplo até o catálogo expor a avaliação por produto.
const PREVIEW_RATING = "4.9";

export function ReelRating() {
  const description = "Avaliação ilustrativa de " + PREVIEW_RATING.replace(".", ",") + " de 5";
  return (
    <span className="reel-rating" role="img" aria-label={description} title={description}>
      <Icon name="plan" size={15} fill="currentColor" />
      <span aria-hidden="true">({PREVIEW_RATING})</span>
    </span>
  );
}

const likeEvent = "vitry:reel-like";
const unsavedLikes = new Map<string, boolean>();

function subscribeToLikes(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(likeEvent, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(likeEvent, notify);
  };
}

function isLiked(key: string) {
  if (unsavedLikes.has(key)) return unsavedLikes.get(key) === true;
  try { return window.localStorage.getItem(key) === "1"; }
  catch { return false; }
}

function toggleLike(key: string) {
  const next = !isLiked(key);
  try {
    if (next) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
    unsavedLikes.delete(key);
  } catch {
    unsavedLikes.set(key, next);
  }
  window.dispatchEvent(new Event(likeEvent));
}

type SocialProps = { productId: string; productName: string; storeSlug: string };

export function ReelSocialActions({ productId, productName, storeSlug }: SocialProps) {
  const likeKey = "vitry:reels:like:" + encodeURIComponent(storeSlug) + ":" + encodeURIComponent(productId);
  const liked = useSyncExternalStore(subscribeToLikes, () => isLiked(likeKey), () => false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (manualLink) { input.current?.focus(); input.current?.select(); }
  }, [manualLink]);

  async function share() {
    const url = new URL(storeMenuPath(storeSlug), window.location.origin);
    url.searchParams.set("reel", productId);
    setManualLink("");
    setCopied(false);
    if (navigator.share) {
      try { await navigator.share({ title: productName, url: url.href }); return; }
      catch (error) {
        if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      setManualLink(url.href);
    }
  }

  return (
    <div className="reel-social" role="group" aria-label="Ações do prato">
      <button type="button" className="reel-control reel-social__like" aria-label={`Curtir ${productName}`} aria-pressed={liked}
        title={liked ? "Descurtir prato" : "Curtir prato"} onClick={() => toggleLike(likeKey)}>
        <Icon name="heart" size={23} />
      </button>
      <button type="button" className="reel-control" ref={shareButton} aria-label={`Compartilhar ${productName}`} title="Compartilhar prato" onClick={() => void share()}>
        <Icon name="share" size={23} />
      </button>
      {copied && <span className="reel-social__response" role="status">Link copiado</span>}
      {manualLink && <div className="reel-social__response reel-social__copy">
        <label>Copie o link do prato<input ref={input} readOnly value={manualLink} onFocus={(event) => event.target.select()} /></label>
        <button type="button" className="reel-control" aria-label="Fechar link" onClick={() => { setManualLink(""); shareButton.current?.focus(); }}>
          <Icon name="close" size={16} />
        </button>
      </div>}
    </div>
  );
}
