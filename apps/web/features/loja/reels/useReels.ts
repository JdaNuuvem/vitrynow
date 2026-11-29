"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

// REELS (cardápio estilo Reels): vídeos publicados pela loja, cada um ligado a um produto. Lista vazia = a faixa nem aparece.
export type PublicReel = {
  id: string;
  videoUrl: string;
  posterUrl: string;
  durationMs: number | null;
  product: { id: string; name: string; description: string | null; priceCents: number; promoCents: number | null; imageUrl: string | null; soldOut: boolean };
};

export function useReels(slug: string, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ slug: string; reels: PublicReel[] } | null>(null);
  useEffect(() => {
    setLoaded(null);
    if (!enabled) return;
    let alive = true;
    void apiFetch(`/stores/${encodeURIComponent(slug)}/reels`)
      .then((r) => (r.ok ? r.json() : { reels: [] }))
      .then((data: { reels?: PublicReel[] }) => {
        if (alive) setLoaded({ slug, reels: Array.isArray(data.reels) ? data.reels : [] });
      })
      .catch(() => { if (alive) setLoaded({ slug, reels: EMPTY_REELS }); });
    return () => {
      alive = false;
    };
  }, [slug, enabled]);
  const result = enabled && loaded?.slug === slug ? loaded : null;
  return { reels: result?.reels ?? EMPTY_REELS, ready: !enabled || result !== null };
}

const EMPTY_REELS: PublicReel[] = [];
