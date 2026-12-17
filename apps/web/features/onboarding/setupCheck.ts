import { SETUP_CHECKS, type HiddenProductReason, type SetupCheckId, type SetupScreen, type SetupSeverity } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

// ONB-AVISOS: cliente do GET /api/setup-check. Várias telas pedem ao mesmo tempo (aviso + tela "Por que não aparece?"):
// uma consulta só por vez e reaproveitada por alguns segundos, para não bater na API a cada troca de tela.
export type SetupIssue = { id: SetupCheckId; count: number };
export type HiddenProduct = { id: string; name: string; categoryName: string | null; reasons: HiddenProductReason[] };
export type SetupCheckResult = { issues: SetupIssue[]; hiddenProducts: HiddenProduct[]; visibleProducts: number };

const http = new FetchHttpClient();
const FRESH_MS = 15_000;
let cache: { at: number; promise: Promise<SetupCheckResult | null> } | null = null;

export function loadSetupCheck(force = false): Promise<SetupCheckResult | null> {
  if (!force && cache && Date.now() - cache.at < FRESH_MS) return cache.promise;
  const promise = http.get<SetupCheckResult>("/api/setup-check").then((result) => (result.ok ? result.data : null));
  cache = { at: Date.now(), promise };
  return promise;
}

// Quem está com os avisos na tela: relê quando algo que eles conferem muda (categoria, produto).
const listeners = new Set<() => void>();

export function onSetupCheckChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A resposta guardada ficou velha: joga fora e avisa a tela (ex.: depois de criar a primeira categoria). */
export function refreshSetupCheck(): void {
  cache = null;
  listeners.forEach((listener) => listener());
}

const ORDER: Record<SetupSeverity, number> = { BLOCK: 0, WARN: 1, INFO: 2 };

/** Avisos da tela, do mais grave para o mais leve. */
export function issuesFor(result: SetupCheckResult, screen?: SetupScreen): SetupIssue[] {
  // resposta fora do formato (API antiga, proxy, teste com resposta genérica): sem aviso, nunca erro na tela
  const issues: SetupIssue[] = Array.isArray(result?.issues) ? result.issues : [];
  return issues
    .filter((issue) => issue.id in SETUP_CHECKS && (!screen || (SETUP_CHECKS[issue.id].screens as readonly string[]).includes(screen)))
    .sort((a, b) => ORDER[SETUP_CHECKS[a.id].severity] - ORDER[SETUP_CHECKS[b.id].severity]);
}
