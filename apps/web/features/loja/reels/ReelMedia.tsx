"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "@/lib/motion";
import { Icon } from "@/shared/icons/Icon";
import type { PublicReel } from "./useReels";
import "./reel-media.css";

export function ReelArtwork({ poster, photo, eager, fallback }: {
  poster?: string | null; photo?: string | null; eager?: boolean; fallback: ReactNode;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [poster, photo].find((url) => url && !failed.includes(url));
  return src
    ? <img className="reel-artwork" src={src} alt="" loading={eager ? "eager" : "lazy"} onError={() => setFailed((urls) => [...urls, src])} />
    : <div className="reel-artwork reel-artwork--empty" aria-hidden="true">{fallback}</div>;
}

type ReelMediaProps = {
  reel: PublicReel | null;
  imageUrl?: string | null;
  active: boolean;
  near: boolean;
  muted: boolean;
  onToggleSound: () => void;
  fallback: ReactNode;
  onProgress?: (fraction: number) => void;
  /** MÉTRICAS: o vídeo começou a tocar / chegou perto do fim (uma vez a cada vez que fica ativo). */
  onStarted?: () => void;
  onWatched?: () => void;
};

const WATCHED_FRACTION = 0.95;

function ActiveVideo({ reel, muted, onToggleSound, onProgress, onStarted, onWatched }: Pick<ReelMediaProps, "muted" | "onToggleSound" | "onProgress" | "onStarted" | "onWatched"> & { reel: PublicReel }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [failed, setFailed] = useState(false);
  const reported = useRef({ started: false, watched: false });

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    // Uma recusa de autoplay mantém o botão Reproduzir disponível.
    if (!prefersReducedMotion() && !document.hidden) void el.play()?.catch(() => {});
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const pauseOnReduce = () => { if (motion?.matches) el.pause(); };
    const pauseWhenHidden = () => { if (document.hidden) el.pause(); };
    motion?.addEventListener?.("change", pauseOnReduce);
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      motion?.removeEventListener?.("change", pauseOnReduce);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      el.pause();
    };
  }, []);

  function togglePlayback() {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play()?.catch(() => {});
    else el.pause();
  }

  if (failed) return <small role="status" className="reel-media__notice">Vídeo indisponível</small>;

  return <>
    <video className="reel-media__video" style={{ opacity: hasFrame ? 1 : 0 }} ref={video}
      src={reel.videoUrl} muted={muted} loop playsInline preload="metadata"
      aria-label={`Vídeo de ${reel.product.name}`}
      onLoadedData={() => setHasFrame(true)} onPlaying={() => {
        setHasFrame(true);
        setPlaying(true);
        if (!reported.current.started) { reported.current.started = true; onStarted?.(); }
      }}
      onPause={() => setPlaying(false)} onError={() => { setFailed(true); onProgress?.(0); }}
      onTimeUpdate={(event) => {
        const { duration, currentTime } = event.currentTarget;
        if (!(duration > 0 && Number.isFinite(duration))) return;
        onProgress?.(Math.min(1, currentTime / duration));
        if (!reported.current.watched && currentTime / duration >= WATCHED_FRACTION) { reported.current.watched = true; onWatched?.(); }
      }} />
    <div className="reel-media__controls">
      <button type="button" className="reel-control" onClick={togglePlayback} aria-label={playing ? "Pausar vídeo" : "Reproduzir vídeo"}>
        <Icon name={playing ? "pause" : "play"} size={19} />
      </button>
      <button type="button" className="reel-control" onClick={onToggleSound} aria-label={muted ? "Ligar o som" : "Desligar o som"}>
        <Icon name={muted ? "volumeOff" : "volume"} size={19} />
      </button>
    </div>
  </>;
}

export function ReelMedia({ reel, imageUrl, active, near, muted, onToggleSound, fallback, onProgress, onStarted, onWatched }: ReelMediaProps) {
  return <div className="reel-media">
    {(near || active) && <ReelArtwork poster={reel?.posterUrl} photo={imageUrl} eager={active} fallback={fallback} />}
    {active && reel && <ActiveVideo key={reel.videoUrl} reel={reel} muted={muted} onToggleSound={onToggleSound} onProgress={onProgress}
      onStarted={onStarted} onWatched={onWatched} />}
  </div>;
}
