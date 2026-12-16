"use client";

import { normalizePartnerCode, PARTNER_CODE_PATTERN, PARTNER_REFERRAL_PARAM } from "@meucardapio/shared-types";
import { useEffect, useState } from "react";

// LINK DO PARCEIRO (`/cadastro?parceiro=CODIGO`): o código vai junto no cadastro e a loja nasce vinculada ao parceiro. Fica guardado no
// navegador por 30 dias: quem abre o link, sai e volta depois para se cadastrar continua indicado. O servidor confere o código (inválido ou de
// parceiro desativado é ignorado, sem impedir o cadastro).
const STORAGE_KEY = "vitry:parceiro";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export function readPartnerReferral(search: string, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null, now = Date.now()): string | null {
  const fromUrl = new URLSearchParams(search).get(PARTNER_REFERRAL_PARAM);
  if (fromUrl) {
    const code = normalizePartnerCode(fromUrl);
    if (!PARTNER_CODE_PATTERN.test(code)) return null;
    try { storage?.setItem(STORAGE_KEY, JSON.stringify({ code, at: now })); } catch { /* navegador sem armazenamento: vale só nesta visita */ }
    return code;
  }
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null") as { code?: unknown; at?: unknown } | null;
    if (saved && typeof saved.code === "string" && typeof saved.at === "number" && now - saved.at < KEEP_MS && PARTNER_CODE_PATTERN.test(saved.code)) return saved.code;
    if (saved) storage?.removeItem(STORAGE_KEY);
  } catch {
    /* guardado corrompido ou sem armazenamento: sem indicação */
  }
  return null;
}

/** A25: cadastro concluído, a indicação sai do navegador (um segundo cadastro no mesmo navegador não herda o parceiro). */
export function clearPartnerReferral(storage: Pick<Storage, "removeItem"> | null = browserStorage()): void {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* sem armazenamento: nada guardado */ }
}

function browserStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** Código de parceiro desta visita (da URL ou guardado), lido só no navegador. */
export function usePartnerReferral(): string | null {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { storage = null; }
    setCode(readPartnerReferral(window.location.search, storage));
  }, []);
  return code;
}
