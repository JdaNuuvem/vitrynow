import type { Dish3dProductRow } from "@/core/domain/dish3d";

// PRATO 3D — em que ETAPA cada prato está e qual é o próximo passo. Fonte única da tela: etiqueta, cor, dica e filtro
// saem daqui (função pura, testada). A regra de negócio continua na API; isto só traduz o que ela devolve.

export type Dish3dStage = "none" | "generating" | "failed" | "needsSize" | "draft" | "published";
export type StageTone = "neutral" | "success" | "warning" | "danger" | "info";

export function stageOf(p: Dish3dProductRow): Dish3dStage {
  if (p.generating) return "generating";
  if (p.model3dUrl && p.published) return "published";
  if (p.model3dUrl) return p.widthMm ? "draft" : "needsSize";
  if (p.lastError) return "failed";
  return "none";
}

export const STAGE_INFO: Record<Dish3dStage, { label: string; tone: StageTone; next: string }> = {
  none: { label: "Sem 3D", tone: "neutral", next: "Crie o 3D com 1 a 4 fotos do prato." },
  generating: { label: "Montando o 3D", tone: "info", next: "Leva de 2 a 5 minutos. Pode sair desta tela: avisamos aqui quando ficar pronto." },
  failed: { label: "Não deu certo", tone: "danger", next: "Os créditos voltaram. Tente de novo com fotos mais claras." },
  needsSize: { label: "Pronto para conferir", tone: "warning", next: "Confira como ficou e informe a largura do prato." },
  draft: { label: "Pronto para publicar", tone: "warning", next: "Publique para os clientes verem no cardápio." },
  published: { label: "No cardápio", tone: "success", next: "Os clientes já veem este prato em 3D." },
};

/** Falhas que são da plataforma (conta do serviço de 3D sem saldo ou chave recusada): não adianta a loja trocar as fotos. */
export const DISH3D_PLATFORM_ERRORS = new Set(["PROVIDER_NO_BALANCE", "PROVIDER_AUTH"]);

/** Próximo passo de um prato que falhou: falha da plataforma pede para avisar o suporte; as outras, tentar com outras fotos. */
export function failureNext(lastError: string | null | undefined): string {
  return lastError && DISH3D_PLATFORM_ERRORS.has(lastError)
    ? "Os créditos voltaram. O problema é da Vitry, não das suas fotos: avise o suporte da Vitry antes de tentar de novo."
    : STAGE_INFO.failed.next;
}

export type Dish3dFilter = "all" | "todo" | "running" | "review" | "published" | "failed";

export const FILTERS: { id: Dish3dFilter; label: string; stages: Dish3dStage[] | null }[] = [
  { id: "all", label: "Todos", stages: null },
  { id: "todo", label: "Sem 3D", stages: ["none"] },
  { id: "running", label: "Em andamento", stages: ["generating"] },
  { id: "review", label: "Para revisar", stages: ["needsSize", "draft"] },
  { id: "published", label: "No cardápio", stages: ["published"] },
  { id: "failed", label: "Com erro", stages: ["failed"] },
];

export function countByFilter(products: readonly Dish3dProductRow[]): Record<Dish3dFilter, number> {
  const out = { all: products.length, todo: 0, running: 0, review: 0, published: 0, failed: 0 } as Record<Dish3dFilter, number>;
  for (const p of products) {
    const s = stageOf(p);
    for (const f of FILTERS) if (f.stages?.includes(s)) out[f.id] += 1;
  }
  return out;
}

const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "");

export function filterProducts(products: readonly Dish3dProductRow[], filter: Dish3dFilter, search: string) {
  const stages = FILTERS.find((f) => f.id === filter)?.stages ?? null;
  const term = norm(search);
  return products.filter((p) => (!stages || stages.includes(stageOf(p))) && (!term || norm(p.name).includes(term) || norm(p.category ?? "").includes(term)));
}

/** Pratos com o MESMO nome (em categorias diferentes): id → categorias dos outros, para a tela diferenciar. */
export function sameNameHints(products: readonly Dish3dProductRow[]): Map<string, string[]> {
  const byName = new Map<string, Dish3dProductRow[]>();
  for (const p of products) byName.set(norm(p.name), [...(byName.get(norm(p.name)) ?? []), p]);
  const out = new Map<string, string[]>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (const p of group) out.set(p.id, group.filter((o) => o.id !== p.id).map((o) => o.category ?? "Sem categoria"));
  }
  return out;
}

/** Pratos que estavam montando e agora terminaram (para avisar "ficou pronto" / "não deu certo"). */
export function finishedSince(before: readonly Dish3dProductRow[], after: readonly Dish3dProductRow[]) {
  const was = new Set(before.filter((p) => p.generating).map((p) => p.id));
  return after.filter((p) => was.has(p.id) && !p.generating);
}

/** Quantos pratos o saldo ainda paga. */
export function dishesAffordable(balance: number, cost: number) {
  return cost > 0 ? Math.max(0, Math.floor(balance / cost)) : 0;
}
