"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { tableDisplayName } from "../publicPaths";

// Linktree da mesa: mostra o nome da mesa ("Mesa 12"). Mesa desativada ou código trocado: avisa para chamar a equipe.
export function TableBadge({ slug, token }: { slug: string; token: string }) {
  const [state, setState] = useState<{ label: string } | "missing" | null>(null);
  useEffect(() => {
    let alive = true;
    void apiFetch(`/stores/${encodeURIComponent(slug)}/tables/${encodeURIComponent(token)}`)
      .then(async (response) => {
        if (!alive) return;
        if (response.status === 404) return setState("missing");
        if (response.ok) setState(((await response.json()) as { table: { label: string } }).table);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [slug, token]);
  if (state === null) return null;
  if (state === "missing") return <p className="linktree__bio" role="alert">Esta mesa está indisponível. Peça o código atualizado à equipe.</p>;
  return <p className="linktree__bio"><strong>{tableDisplayName(state.label)}</strong></p>;
}
