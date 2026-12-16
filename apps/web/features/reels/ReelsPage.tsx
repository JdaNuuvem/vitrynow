"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { storeMenuPath, type ReelStatsView, type ReelView } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { useStore, useStoreActions, useStoreCatalog } from "@/features/shell/StoreProvider";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { Button, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { Icon } from "@/shared/icons/Icon";
import { Modal } from "@/shared/ui/Modal";
import "./reels-panel.css";
import { SetupHints } from "@/features/onboarding/SetupHints";

// REELS (tela nova do painel): um vídeo vertical de até 30 s por produto. Envia → prepara (1–2 min) → o dono confere → publica.
// No cardápio, os vídeos publicados aparecem como "Veja em vídeo" (estilo Reels).
const http = new FetchHttpClient();
const enc = encodeURIComponent;
const ACCEPT = "video/mp4,video/quicktime,.mp4,.mov";
const MAX_BYTES = 50 * 1024 * 1024;
const POLL_MS = 8000;

const STATUS: Record<ReelView["status"], { tone: "neutral" | "success" | "warning" | "danger" | "info"; label: string }> = {
  PROCESSING: { tone: "info", label: "Preparando…" },
  READY: { tone: "warning", label: "Pronto para publicar" },
  PUBLISHED: { tone: "success", label: "No cardápio" },
  FAILED: { tone: "danger", label: "Falha no preparo" },
};

type Row = { id: string; name: string; category: string; priceCents: number; imageUrl: string | null; reel: ReelView | null };

// MÉTRICAS dos últimos 30 dias (fuso da loja): começou a tocar, assistiu até o fim, tocou em pedir; "na mesa" = cardápio da mesa.
const STATS_DAYS = 30;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
function statsLine(stat: ReelStatsView | undefined): string {
  if (!stat || stat.views + stat.adds === 0) return `Sem visualizações nos últimos ${STATS_DAYS} dias`;
  const table = stat.tableViews || stat.tableAdds ? ` · na mesa: ${plural(stat.tableViews, "visualização", "visualizações")}, ${plural(stat.tableAdds, "pedido", "pedidos")}` : "";
  return `${STATS_DAYS} dias: ${plural(stat.views, "visualização", "visualizações")} · ${stat.completions.toLocaleString("pt-BR")} até o fim · ${plural(stat.adds, "toque em pedir", "toques em pedir")}${table}`;
}

export function ReelsPage() {
  const router = useRouter();
  const role = useCurrentRole();
  const owner = role === "OWNER";
  const store = useStore();
  const { categories, error: catalogError } = useStoreCatalog();
  const { refreshCatalog } = useStoreActions();
  const reducedMotion = useReducedMotion();
  const [reels, setReels] = useState<ReelView[] | null>(null);
  const [stats, setStats] = useState<Map<string, ReelStatsView>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(pending.current);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [preview, setPreview] = useState<Row | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<string | null>(null);
  const lastRead = useRef(0);

  const loadReels = useCallback(async () => {
    const request = ++lastRead.current;
    const r = await http.get<{ reels: ReelView[] }>("/api/reels");
    if (request !== lastRead.current) return;
    if (!r.ok) {
      if (r.status === 401) router.push("/login");
      if (r.status === 402 || r.status === 404) setLocked(r.status === 402 ? "plan" : "off");
      else setReadError(r.error);
      return;
    }
    setReadError(null);
    setLocked(null);
    setReels(r.data.reels);
    // métricas são extras: se falharem, a lista continua (sem a linha de números)
    const s = await http.get<{ stats: ReelStatsView[] }>(`/api/reels/stats?days=${STATS_DAYS}`);
    if (s.ok && Array.isArray(s.data?.stats) && request === lastRead.current) setStats(new Map(s.data.stats.map((stat) => [stat.reelId, stat])));
  }, [router]);

  useEffect(() => {
    void loadReels();
    return () => { ++lastRead.current; };
  }, [loadReels]);

  const processing = reels?.some((r) => r.status === "PROCESSING") ?? false;
  useEffect(() => {
    if (!processing) return;
    const t = window.setInterval(() => void loadReels(), POLL_MS);
    return () => window.clearInterval(t);
  }, [processing, loadReels]);

  const rows: Row[] = useMemo(() => {
    const byProduct = new Map((reels ?? []).filter((r) => r.productId).map((r) => [r.productId!, r]));
    const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
    const term = normalize(search.trim());
    return (categories ?? []).flatMap((c) =>
      c.products
        .filter((p) => normalize(p.name).includes(term))
        .map((p) => ({ id: p.id, name: p.name, category: c.name, priceCents: p.priceCents, imageUrl: p.imageUrl, reel: byProduct.get(p.id) ?? null }))
        .filter((row) => filter === "all" || (filter === "empty" ? !row.reel : row.reel?.status === filter)),
    );
  }, [categories, reels, search, filter]);

  async function act(key: string, action: () => Promise<{ ok: boolean; error?: string; status?: number }>) {
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setBusy(new Set(pending.current));
    setError(null);
    try {
      const r = await action();
      if (!r.ok) setError(r.error || "Não foi possível atualizar este vídeo.");
      await loadReels();
    } finally {
      pending.current.delete(key);
      setBusy(new Set(pending.current));
    }
  }

  async function upload(productId: string, file: File) {
    if (file.size > MAX_BYTES) return setError("O vídeo passa de 50 MB. Grave mais curto ou em qualidade menor.");
    const form = new FormData();
    form.append("file", file);
    await act(productId, () => http.post(`/api/reels?productId=${enc(productId)}`, form));
  }

  if (locked) {
    return (
      <main className="reels-panel">
        <PageHeading title="Reels" />
        {locked === "plan" ? (
          <StateMessage tone="info" title="Os Reels fazem parte dos planos pagos" action={<Link className="ds-button ds-button--primary" href="/dashboard/planos">Ver planos</Link>}>
            Mostre seus pratos em vídeos curtos, como nas redes sociais, direto no cardápio.
          </StateMessage>
        ) : (
          <StateMessage tone="warning" title="Os Reels ainda não estão ligados">A plataforma ainda não ligou os vídeos neste servidor.</StateMessage>
        )}
      </main>
    );
  }

  const used = (reels ?? []).filter((r) => r.status !== "FAILED");
  const usedMb = used.reduce((s, r) => s + r.bytes, 0) / (1024 * 1024);
  const published = reels?.some((reel) => reel.status === "PUBLISHED");

  return (
    <main className="reels-panel">
      <PageHeading
        title="Reels"
        description="Envie um vídeo do prato, confira a prévia e publique no cardápio."
        actions={published && store ? <Link className="ds-button" href={`${storeMenuPath(store.slug)}?reels=1`}>Ver vídeos no cardápio <Icon name="chevronRight" size={16} /></Link> : undefined}
      />
      <SetupHints screen="reels" />
      {error ? <StateMessage tone="danger" title="Algo deu errado">{error}</StateMessage> : null}
      <div className="reels-panel__guide">
        <div><strong>Vídeos verticais</strong><p>MP4 ou MOV · até 30 segundos · até 50 MB por envio</p>
          <details><summary>Dicas de gravação</summary><p>Filme o prato de perto, com boa luz. Evite mostrar rostos de clientes e usar músicas de terceiros.</p></details>
        </div>
        {reels && <div className="reels-panel__usage"><strong>{used.length} de 10 vídeos</strong><p>{usedMb.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 300 MB usados</p></div>}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && uploadFor.current) void upload(uploadFor.current, file);
        }}
      />

      <Panel title="Seus pratos">
        <div className="reels-panel__filters">
          <label>Buscar prato<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome do prato" /></label>
          <label>Situação<select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">Todas</option>
            <option value="empty">Sem vídeo</option>
            {Object.entries(STATUS).map(([key, state]) => <option key={key} value={key}>{state.label}</option>)}
          </select></label>
        </div>
        {(readError || catalogError) && <StateMessage tone="danger" title="Falha ao atualizar os pratos" action={<Button onClick={() => { void refreshCatalog(); void loadReels(); }}>Tentar novamente</Button>}>{readError || catalogError}</StateMessage>}
        {!categories || !reels ? (
          !readError && !catalogError && <StateMessage busy title="Carregando…" />
        ) : rows.length === 0 ? (
          search || filter !== "all"
            ? <StateMessage title="Nenhum prato encontrado" action={<Button onClick={() => { setSearch(""); setFilter("all"); }}>Limpar filtros</Button>} />
            : <StateMessage title="Nenhum prato cadastrado">Cadastre produtos em <Link href="/dashboard/catalogo">Produtos</Link>.</StateMessage>
        ) : (
          <ul className="reels-panel__list">
            {rows.map((row) => {
              const st = row.reel ? STATUS[row.reel.status] : null;
              const rowBusy = busy.has(row.id);
              return (
                <li key={row.id} className="reels-panel__item">
                  <div className="reels-panel__thumb">
                    {row.reel?.posterUrl || row.imageUrl ? <img src={row.reel?.posterUrl || row.imageUrl!} alt="" loading="lazy" /> : <Icon name="products" size={24} />}
                  </div>
                  <div className="reels-panel__info">
                    <strong>{row.name}</strong>
                    <span className="reels-panel__muted">{row.category} · {formatCents(row.priceCents)}</span>
                    {row.reel?.status === "FAILED" && row.reel.errorMessage ? <span className="reels-panel__error">{row.reel.errorMessage}</span> : null}
                    {row.reel?.status === "PUBLISHED" || (row.reel && stats.has(row.reel.id)) ? <span className="reels-panel__muted">{statsLine(stats.get(row.reel.id))}</span> : null}
                  </div>
                  {st ? <StatusBadge tone={st.tone}>{st.label}</StatusBadge> : <StatusBadge>Sem vídeo</StatusBadge>}
                  <div className="reels-panel__actions">
                    {row.reel?.videoUrl ? <Button onClick={() => setPreview(row)}>Ver vídeo</Button> : null}
                    {owner && row.reel?.status === "READY" ? (
                      <Button variant="primary" busy={rowBusy} onClick={() => void act(row.id, () => http.post(`/api/reels/${enc(row.reel!.id)}/publish`, {}))}>Publicar no cardápio</Button>
                    ) : null}
                    {owner && row.reel?.status === "PUBLISHED" ? (
                      <Button busy={rowBusy} onClick={() => void act(row.id, () => http.post(`/api/reels/${enc(row.reel!.id)}/unpublish`, {}))}>Tirar do cardápio</Button>
                    ) : null}
                    {!row.reel ? (
                      <Button variant="primary" busy={rowBusy} onClick={() => { uploadFor.current = row.id; fileInput.current?.click(); }}>Enviar vídeo</Button>
                    ) : null}
                    {owner && row.reel && row.reel.status !== "PROCESSING" ? (
                      <Button
                        variant="quiet"
                        busy={rowBusy}
                        onClick={() => {
                          if (window.confirm(`Remover o vídeo de "${row.name}"? Ele sai do cardápio e o arquivo é apagado.`)) void act(row.id, () => http.post(`/api/reels/${enc(row.reel!.id)}/remove`, {}));
                        }}
                      >
                        {row.reel.status === "FAILED" ? "Remover e enviar outro" : "Remover"}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {preview?.reel?.videoUrl ? (
        <Modal open onClose={() => setPreview(null)} width={420} labelledBy="reels-preview-title" sheetOnMobile fitContent>
          <div className="reels-panel__dialog">
            <div className="reels-panel__dialog-head">
              <h2 id="reels-preview-title">{preview.name}</h2>
              <Button variant="quiet" onClick={() => setPreview(null)}>Fechar</Button>
            </div>
            <video className="reels-panel__video" src={preview.reel.videoUrl} poster={preview.reel.posterUrl ?? undefined} controls autoPlay={!reducedMotion} playsInline />
            <p className="reels-panel__muted">{preview.reel.status === "PUBLISHED" ? "Este vídeo está no cardápio." : "Confira antes de publicar."}</p>
          </div>
        </Modal>
      ) : null}
    </main>
  );
}
