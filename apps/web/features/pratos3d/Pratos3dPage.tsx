"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DISH3D_FAILURE_LABELS, DISH3D_MAX_PHOTOS, DISH3D_SIZE_MAX_CM, DISH3D_SIZE_MIN_CM } from "@meucardapio/shared-types";
import type { Dish3dList, Dish3dProductRow } from "@/core/domain/dish3d";
import { dish3dApi } from "@/core/gateways/http/dish3d";
import type { HttpResult } from "@/core/http/HttpClient";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { Dish3dViewer, formatRealSize } from "@/shared/dish3d/Dish3dViewer";
import "./pratos3d.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";
import { GenerateWizard } from "./GenerateWizard";
import { BuyCreditsDialog } from "./BuyCreditsDialog";
import { useCreditPurchase } from "./useCreditPurchase";
import { PixCheckoutModal } from "@/features/planos/components/PixCheckoutModal";
import "@/features/planos/planos.css"; // estilos da janela do Pix (a mesma do plano)
import { FILTERS, STAGE_INFO, countByFilter, dishesAffordable, failureNext, filterProducts, finishedSince, sameNameHints, stageOf, type Dish3dFilter } from "./stages";

// PRATO 3D (tela nova): o dono envia 1 a 5 fotos do prato, a geração roda em segundo plano (~2 a 5 min),
// o modelo chega como RASCUNHO e só vai ao cardápio quando o dono confere, informa o tamanho e publica.
// A tela guia por ETAPAS (stages.ts): cada prato mostra onde está e UM botão principal com o próximo passo.
const POLL_MS = 10_000;

const HOW_IT_WORKS = [
  { title: "Escolha o prato", text: "Na lista abaixo, toque em \"Criar 3D\"." },
  { title: "Envie as fotos", text: `De 1 a ${DISH3D_MAX_PHOTOS} fotos, de ângulos diferentes.` },
  { title: "Aguarde", text: "De 2 a 5 minutos. Pode sair da tela." },
  { title: "Confira e publique", text: "Informe o tamanho e publique no cardápio." },
];

type Notice = { tone: "success" | "danger" | "info"; text: string };

export function Pratos3dPage() {
  const router = useRouter();
  const owner = useCurrentRole() === "OWNER";
  const [data, setData] = useState<Dish3dList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Dish3dFilter>("all");
  const [generating, setGenerating] = useState<Dish3dProductRow | null>(null);
  const [viewing, setViewing] = useState<Dish3dProductRow | null>(null);
  const [removing, setRemoving] = useState<Dish3dProductRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const version = useRef(0);
  const last = useRef<Dish3dProductRow[]>([]);
  // COMPRA DE CRÉDITOS: escolha do pacote -> Pix (janela do plano) -> o webhook confirma e a lista recarrega com o saldo novo
  const [buying, setBuying] = useState(false);
  const [lastPackage, setLastPackage] = useState<number | null>(null);

  const reload = useCallback(async () => {
    const current = ++version.current;
    const result = await dish3dApi.list();
    if (current !== version.current) return null;
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      setError(result.error);
      return null;
    }
    setError(null);
    // avisa quando um prato que estava montando terminou (pronto ou falhou)
    const done = finishedSince(last.current, result.data.products);
    last.current = result.data.products;
    if (done.length) {
      const ok = done.filter((p) => p.model3dUrl && !p.lastError);
      setNotice(ok.length
        ? { tone: "success", text: `O 3D de ${ok.map((p) => p.name).join(", ")} ficou pronto. Confira como ficou e publique.` }
        : { tone: "danger", text: `Não deu certo montar o 3D de ${done.map((p) => p.name).join(", ")}. Os créditos voltaram.` });
    }
    setData(result.data);
    return result.data;
  }, [router]);

  useEffect(() => {
    if (owner) void reload();
  }, [owner, reload]);

  const purchase = useCreditPurchase(useCallback(() => { void reload(); }, [reload]));
  async function buy(credits: number) {
    setLastPackage(credits);
    if (await purchase.start(credits)) setBuying(false);
  }

  // enquanto algum prato estiver montando, consulta de novo a cada 10 s
  const anyRunning = data?.products.some((p) => p.generating) ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => void reload(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [anyRunning, reload]);

  async function act(product: Dish3dProductRow, action: () => Promise<HttpResult<unknown>>, success: string) {
    setBusy(product.id);
    setNotice(null);
    const result = await action();
    setBusy(null);
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      setNotice({ tone: "danger", text: result.error });
      return false;
    }
    setNotice({ tone: "success", text: success });
    const fresh = await reload();
    // a janela do 3D aberta acompanha o estado novo (ex.: publicado)
    if (fresh && viewing?.id === product.id) setViewing(fresh.products.find((p) => p.id === product.id) ?? null);
    return true;
  }

  const all = useMemo(() => data?.products ?? [], [data]);
  const counts = useMemo(() => countByFilter(all), [all]);
  const products = useMemo(() => filterProducts(all, filter, search), [all, filter, search]);
  const twins = useMemo(() => sameNameHints(all), [all]);

  if (!owner) {
    return (
      <main className="pratos3d">
        <PageHeading title="Pratos 3D" />
        <StateMessage tone="warning" title="Só o dono da loja cria pratos 3D">Criar um prato 3D usa créditos da loja.</StateMessage>
      </main>
    );
  }

  const credits = data?.credits;
  const enough = credits ? credits.balance >= credits.cost : false;
  const canGenerate = Boolean(data?.available && enough);
  const affordable = credits ? dishesAffordable(credits.balance, credits.cost) : 0;
  const packages = credits?.packages ?? [];
  const canBuy = packages.length > 0;
  const openBuy = () => { purchase.reset(); setBuying(true); };
  const publish = (p: Dish3dProductRow) => act(p, () => dish3dApi.publish(p.id), `Pronto! "${p.name}" já aparece em 3D no cardápio.`);

  return (
    <main className="pratos3d">
      <PageHeading
        title="Pratos 3D"
        description="O cliente pode girar o prato no cardápio e usar a câmera do celular para ver como ele fica na mesa, em tamanho real."
      />
      <SetupHints screen="pratos3d" />

      <section className="pratos3d-top" aria-label="Como funciona e créditos">
        <ol className="pratos3d-how">
          {HOW_IT_WORKS.map((s, i) => (
            <li key={s.title}>
              <span className="pratos3d-how__n" aria-hidden="true">{i + 1}</span>
              <div><strong>{s.title}</strong><span>{s.text}</span></div>
            </li>
          ))}
        </ol>
        {credits ? (
          <div className="pratos3d-credits" data-low={!enough || undefined}>
            <span className="pratos3d-credits__label"><Icon name="wallet" size={16} /> Seus créditos</span>
            <strong className="pratos3d-credits__value">{credits.balance}</strong>
            <span className="pratos3d-credits__hint">
              Cada prato usa <strong>{credits.cost}</strong>.{" "}
              {enough ? `Dá para criar ${affordable} ${affordable === 1 ? "prato" : "pratos"}.` : `Faltam ${credits.cost - credits.balance} para criar um prato.`}
            </span>
            {canBuy ? <Button variant={enough ? "secondary" : "primary"} icon="plus" onClick={openBuy}>Comprar créditos</Button> : null}
          </div>
        ) : null}
      </section>

      <HowTo id="pratos3d" />

      {error ? <StateMessage tone="danger" title="Não foi possível carregar os pratos">{error}</StateMessage> : null}
      {data && !data.available ? (
        <StateMessage tone="warning" title="O prato 3D ainda não está ligado">A plataforma ainda não configurou o serviço de 3D neste ambiente. Você ainda pode ver e publicar os 3D que já tem.</StateMessage>
      ) : null}
      {data && data.available && !enough ? (
        <StateMessage tone="warning" title="Créditos insuficientes" action={canBuy ? <Button variant="primary" onClick={openBuy}>Comprar créditos</Button> : undefined}>
          Criar um prato usa {credits!.cost} créditos e você tem {credits!.balance}. {canBuy ? "Compre créditos aqui mesmo, por Pix." : "Fale com o suporte para comprar créditos."} Os 3D que você já tem continuam funcionando.
        </StateMessage>
      ) : null}
      {notice ? (
        <div className={`pratos3d-notice pratos3d-notice--${notice.tone}`} role={notice.tone === "danger" ? "alert" : "status"}>
          <Icon name={notice.tone === "danger" ? "alert" : "check"} size={18} />
          <span>{notice.text}</span>
          <button type="button" className="pratos3d__close" aria-label="Fechar aviso" onClick={() => setNotice(null)}><Icon name="close" size={16} /></button>
        </div>
      ) : null}

      <section className="pratos3d-panel" aria-labelledby="pratos3d-list-title">
        <div className="pratos3d-panel__head">
          <h2 id="pratos3d-list-title">Seus pratos</h2>
          <label className="pratos3d-search">
            <Icon name="search" size={16} />
            <span className="sr-only">Buscar prato</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome ou categoria" />
          </label>
        </div>
        {data && all.length ? <div className="pratos3d-filters" role="group" aria-label="Mostrar">
          {FILTERS.map((f) => (counts[f.id] || f.id === "all" || f.id === filter ? (
            <button key={f.id} type="button" className="pratos3d-filter" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label} <span className="pratos3d-filter__n">{counts[f.id]}</span>
            </button>
          ) : null))}
        </div> : null}

        {!data ? (
          // Sem lista por erro (ex.: fora do plano): o motivo já está acima; nada de "carregando" eterno.
          error ? null : <StateMessage busy title="Carregando pratos…" />
        ) : all.length === 0 ? (
          <StateMessage title="Você ainda não tem produtos" action={<Link className="ds-button ds-button--primary" href="/dashboard/catalogo">Cadastrar produtos</Link>}>
            Os pratos 3D são feitos a partir dos produtos do seu cardápio.
          </StateMessage>
        ) : products.length === 0 ? (
          <StateMessage title="Nenhum prato aqui" action={<Button onClick={() => { setSearch(""); setFilter("all"); }}>Ver todos</Button>}>
            {search.trim() ? `Nada encontrado para "${search.trim()}".` : "Nenhum prato nesta situação."}
          </StateMessage>
        ) : (
          <ul className="pratos3d__list">
            {products.map((p) => (
              <DishRow
                key={p.id}
                product={p}
                twins={twins.get(p.id)}
                busy={busy === p.id}
                canGenerate={canGenerate}
                cost={credits?.cost ?? 0}
                onGenerate={() => { setNotice(null); setGenerating(p); }}
                onView={() => setViewing(p)}
                onPublish={() => void publish(p)}
                onUnpublish={() => void act(p, () => dish3dApi.unpublish(p.id), `"${p.name}" saiu do cardápio. O 3D continua guardado aqui.`)}
                onRemove={() => setRemoving(p)}
              />
            ))}
          </ul>
        )}
      </section>

      {generating && credits ? (
        <GenerateWizard
          product={generating}
          cost={credits.cost}
          balance={credits.balance}
          onClose={() => setGenerating(null)}
          onSent={async () => { await reload(); }}
        />
      ) : null}

      {credits && canBuy ? (
        <BuyCreditsDialog
          open={buying}
          cost={credits.cost}
          balance={credits.balance}
          max={credits.max ?? 0}
          room={credits.room ?? 0}
          packages={packages}
          starting={purchase.starting}
          error={purchase.error}
          errorCode={purchase.errorCode}
          onClose={() => setBuying(false)}
          onBuy={(n) => void buy(n)}
        />
      ) : null}
      <PixCheckoutModal
        payment={purchase.payment}
        status={purchase.status}
        doneMessage="Os créditos já estão na sua conta. Agora é só criar o prato 3D."
        onClose={purchase.reset}
        onRetry={() => lastPackage && void purchase.start(lastPackage)}
      />

      {viewing && viewing.model3dUrl ? (
        <ModelDialog
          product={viewing}
          busy={busy === viewing.id}
          onClose={() => setViewing(null)}
          onSaved={async (row) => { setViewing(row); await reload(); }}
          onPublish={() => void publish(viewing)}
          onRegenerate={canGenerate ? () => { setViewing(null); setGenerating(viewing); } : null}
        />
      ) : null}

      {removing ? (
        <ConfirmDialog
          title={`Apagar o 3D de "${removing.name}"?`}
          confirm="Apagar o 3D"
          busy={busy === removing.id}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const p = removing;
            if (await act(p, () => dish3dApi.remove(p.id), `O 3D de "${p.name}" foi apagado.`)) setRemoving(null);
          }}
        >
          <p>O 3D sai do cardápio e é apagado. <strong>Os créditos usados não voltam</strong>: para ter o 3D de novo, será preciso criar outro.</p>
          <p className="pratos3d__muted">Só quer esconder dos clientes por um tempo? Use &quot;Tirar do cardápio&quot;.</p>
        </ConfirmDialog>
      ) : null}
    </main>
  );
}

function DishRow({ product: p, twins, busy, canGenerate, cost, onGenerate, onView, onPublish, onUnpublish, onRemove }: {
  product: Dish3dProductRow;
  twins?: string[];
  busy: boolean;
  canGenerate: boolean;
  cost: number;
  onGenerate: () => void;
  onView: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onRemove: () => void;
}) {
  const stage = stageOf(p);
  const info = STAGE_INFO[stage];
  const hasModel = Boolean(p.model3dUrl);

  const primary = {
    none: <Button variant="primary" icon="plus" disabled={!canGenerate} onClick={onGenerate}>Criar 3D</Button>,
    failed: <Button variant="primary" disabled={!canGenerate} onClick={onGenerate}>Tentar de novo</Button>,
    generating: null,
    needsSize: <Button variant="primary" icon="eye" onClick={onView}>Conferir 3D</Button>,
    draft: <Button variant="primary" busy={busy} onClick={onPublish}>Publicar no cardápio</Button>,
    published: <Button icon="eye" onClick={onView}>Ver 3D</Button>,
  }[stage];

  // ações que não são o próximo passo ficam no "Mais"
  const more: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }[] = [];
  if (stage === "draft") more.push({ label: "Ver 3D", onClick: onView });
  if (stage === "published") more.push({ label: "Tirar do cardápio", onClick: onUnpublish });
  if (hasModel && !p.generating) more.push({ label: `Criar de novo (${cost} créditos)`, onClick: onGenerate, disabled: !canGenerate });
  if (hasModel) more.push({ label: "Apagar o 3D", onClick: onRemove, danger: true });

  return (
    <li className="pratos3d__item" data-stage={stage}>
      <div className="pratos3d__thumb">{p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" /> : <Icon name="image" size={22} />}</div>
      <div className="pratos3d__info">
        <strong>{p.name}</strong>
        <span className="pratos3d__muted">
          {p.category ?? "Sem categoria"}
          {hasModel && p.widthMm ? ` · ${formatRealSize(p.widthMm)} de largura` : ""}
        </span>
        {twins?.length ? <span className="pratos3d__twin"><Icon name="info" size={13} /> Tem outro prato com este nome em {twins.join(", ")}</span> : null}
      </div>
      <div className="pratos3d__state">
        <StatusBadge tone={info.tone}>{stage === "generating" ? <span className="pratos3d__spinner" aria-hidden="true" /> : null}{info.label}</StatusBadge>
        {stage === "none" ? null : <span className="pratos3d__next">
          {stage === "failed" && p.lastError ? `${DISH3D_FAILURE_LABELS[p.lastError] ?? "A montagem falhou."} ` : ""}
          {stage === "failed" ? failureNext(p.lastError) : info.next}
        </span>}
        {stage === "generating" ? <span className="pratos3d__progress" aria-hidden="true" /> : null}
      </div>
      <div className="pratos3d__actions">
        {primary}
        {more.length ? (
          <details className="pratos3d-more">
            <summary className="ds-button ds-button--quiet" aria-label={`Mais ações para ${p.name}`}>Mais</summary>
            <div className="pratos3d-more__menu" role="menu">
              {more.map((m) => (
                <button key={m.label} type="button" role="menuitem" className="pratos3d-more__item" data-danger={m.danger || undefined} disabled={m.disabled || busy}
                  onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); m.onClick(); }}>
                  {m.label}
                </button>
              ))}
            </div>
          </details>
        ) : null}
      </div>
    </li>
  );
}

/** Ver o 3D + conferir + tamanho + publicar, tudo na mesma janela, com as etapas à vista. */
function ModelDialog({ product, busy, onClose, onSaved, onPublish, onRegenerate }: {
  product: Dish3dProductRow;
  busy: boolean;
  onClose: () => void;
  onSaved: (row: Dish3dProductRow) => Promise<void>;
  onPublish: () => void;
  onRegenerate: (() => void) | null;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const checks = [
    { label: "3D pronto", done: true },
    { label: "Tamanho informado", done: Boolean(product.widthMm) },
    { label: "No cardápio", done: product.published },
  ];
  return (
    <div className="pratos3d__overlay" role="presentation" onClick={onClose}>
      <div className="pratos3d__dialog pratos3d__dialog--wide" role="dialog" aria-modal="true" aria-label={`3D de ${product.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="pratos3d__dialog-head">
          <div>
            <p className="pratos3d__eyebrow">{product.published ? "No cardápio" : "Confira antes de publicar"}</p>
            <h2>{product.name}</h2>
          </div>
          <button type="button" className="pratos3d__close" aria-label="Fechar" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <ol className="pratos3d-checks" aria-label="Situação">
          {checks.map((c) => (
            <li key={c.label} data-done={c.done || undefined}><span aria-hidden="true">{c.done ? <Icon name="check" size={14} /> : null}</span>{c.label}<span className="sr-only">{c.done ? ": feito" : ": falta"}</span></li>
          ))}
        </ol>
        <Dish3dViewer key={product.model3dUrl} src={product.model3dUrl!} alt={`Prato ${product.name} em 3D`} poster={product.imageUrl} ar={false} realWidthMm={product.widthMm} />
        <p className="pratos3d__muted">Arraste para girar. Ficou estranho ou faltando pedaço? Crie de novo com fotos mais claras.</p>
        <RealSizeForm product={product} onSaved={onSaved} />
        <div className="pratos3d__dialog-actions">
          {onRegenerate ? <Button variant="quiet" onClick={onRegenerate}>Criar de novo</Button> : <span />}
          {product.published ? (
            <span className="pratos3d__ok"><Icon name="check" size={16} /> Os clientes já veem este prato em 3D.</span>
          ) : (
            <Button variant="primary" busy={busy} disabled={!product.widthMm} onClick={onPublish}>
              {product.widthMm ? "Publicar no cardápio" : "Informe o tamanho para publicar"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// TAMANHO REAL: o cliente vê o prato pela câmera, em cima da mesa, do tamanho de verdade. A medida é a LARGURA (maior medida
// vista de cima); a altura acompanha a proporção do modelo. Sem a medida, o 3D não vai ao cardápio.
function RealSizeForm({ product, onSaved }: { product: Dish3dProductRow; onSaved: (row: Dish3dProductRow) => Promise<void> }) {
  const [value, setValue] = useState(product.widthMm ? String(product.widthMm / 10).replace(".", ",") : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const cm = Number(value.replace(",", "."));
  const changed = value.trim() !== "" && Math.round(cm * 10) !== product.widthMm;

  async function save() {
    if (!Number.isFinite(cm) || cm < DISH3D_SIZE_MIN_CM || cm > DISH3D_SIZE_MAX_CM) return setError(`Informe de ${DISH3D_SIZE_MIN_CM} a ${DISH3D_SIZE_MAX_CM} cm.`);
    setSaving(true);
    setError(null);
    const result = await dish3dApi.setSize(product.id, cm);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    setSaved(true);
    const model = result.data.model;
    await onSaved({ ...product, model3dUrl: model?.url ?? product.model3dUrl, widthMm: model?.widthMm ?? null, heightMm: model?.heightMm ?? null });
  }

  return (
    <form className="pratos3d__size" data-missing={!product.widthMm || undefined} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label>
        Largura real do prato
        <span className="pratos3d__unit">
          <input inputMode="decimal" value={value} onChange={(e) => { setValue(e.target.value); setError(null); setSaved(false); }} placeholder="Ex.: 18" aria-describedby="pratos3d-size-help" disabled={saving} />
          <span>cm</span>
        </span>
      </label>
      <Button type="submit" variant={product.widthMm ? "secondary" : "primary"} busy={saving} disabled={!changed}>Salvar tamanho</Button>
      <p id="pratos3d-size-help" className="pratos3d__muted">
        Meça com uma régua a <strong>maior medida do prato visto de cima</strong>, já servido. Na câmera, o cliente vê o prato desse tamanho em cima da mesa.
        {product.widthMm && product.heightMm ? ` Agora: ${formatRealSize(product.widthMm)} de largura e ${formatRealSize(product.heightMm)} de altura.` : ""}
      </p>
      {saved && !changed ? <p className="pratos3d__ok" role="status"><Icon name="check" size={14} /> Tamanho salvo.</p> : null}
      {error ? <p className="pratos3d__error" role="alert">{error}</p> : null}
    </form>
  );
}

function ConfirmDialog({ title, confirm, busy, onCancel, onConfirm, children }: {
  title: string; confirm: string; busy: boolean; onCancel: () => void; onConfirm: () => void; children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  return (
    <div className="pratos3d__overlay" role="presentation">
      <div className="pratos3d__dialog pratos3d__dialog--small" role="alertdialog" aria-modal="true" aria-labelledby="pratos3d-confirm-title">
        <h2 id="pratos3d-confirm-title">{title}</h2>
        {children}
        <div className="pratos3d__dialog-actions">
          <Button autoFocus onClick={onCancel} disabled={busy}>Cancelar</Button>
          <Button variant="danger" busy={busy} onClick={onConfirm}>{confirm}</Button>
        </div>
      </div>
    </div>
  );
}
