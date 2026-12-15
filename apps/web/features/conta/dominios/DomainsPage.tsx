"use client";

import { API_URL } from "@/lib/api";
import { announceErrorFix } from "@/features/onboarding/ErrorFixToast";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, Field, PageHeading, Panel, StateMessage, StatusBadge } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import "./domains.css";
import { SetupHints } from "@/features/onboarding/SetupHints";
import { HowTo } from "@/features/onboarding/HowTo";

// Domínio próprio da loja (tela nova criada pelo lado backend — proposta em docs/PARA-O-FRONTEND.md §3l).
// Fala direto com a API /api/store/domains (cookie de sessão do painel); não altera o serviço `useConta`.

type DomainRow = {
  id: string;
  host: string;
  status: "PENDING" | "VERIFIED";
  verifyName: string;
  verifyValue: string;
  verifiedAt: string | null;
};
type DomainsPayload = { domains: DomainRow[]; platform: { host: string; url: string } | null; menuUrl?: string };
type ApiResult<T> = { ok: boolean; status: number; data?: T; error?: string; code?: string };

async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const response = await fetch(`${API_URL}${url}`, {
    credentials: "include",
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...(init.headers ?? {}) } : undefined,
  });
  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null; // corpo vazio (204/205) é sucesso sem dados
  }
  if (!response.ok) {
    const error = typeof payload?.error === "string" ? payload.error : "Não foi possível falar com o servidor. Tente de novo.";
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    announceErrorFix(code, error); // "Como resolver" (ex.: plano vencido), igual ao resto do painel
    return { ok: false, status: response.status, error, code };
  }
  return { ok: true, status: response.status, data: payload as T };
}

const FORBIDDEN_TEXT = "Essa ação é restrita ao dono da loja.";

export function DomainsPage() {
  const router = useRouter();
  const role = useCurrentRole();
  const canEdit = role === "OWNER";
  const [payload, setPayload] = useState<DomainsPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hostInput, setHostInput] = useState("");
  const [hostError, setHostError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [busyAdd, setBusyAdd] = useState(false);
  const [busyVerifyId, setBusyVerifyId] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<{ id: string; text: string; tone: "success" | "info" } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const version = useRef(0);

  const reload = useCallback(async () => {
    const request = ++version.current;
    setLoadError(null);
    const result = await api<DomainsPayload>("/api/store/domains");
    if (request !== version.current) return;
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      else setLoadError(result.error ?? "Não foi possível carregar os domínios.");
      return;
    }
    setPayload(result.data!);
  }, [router]);

  useEffect(() => {
    void reload();
    return () => { version.current += 1; };
  }, [reload]);

  async function addDomain() {
    const host = hostInput.trim();
    if (!host || busyAdd) return;
    setBusyAdd(true);
    setHostError(null);
    setFormMessage(null);
    const result = await api<{ domain: DomainRow; created: boolean }>("/api/store/domains", { method: "POST", body: JSON.stringify({ host }) });
    setBusyAdd(false);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      if (result.status === 403) return setHostError(FORBIDDEN_TEXT);
      if (result.code === "CUSTOM_DOMAIN_TAKEN" || result.code === "CUSTOM_DOMAIN_PLATFORM_ZONE") return setHostError(result.error ?? "Esse domínio não pode ser usado.");
      const flat = (result.error as { fieldErrors?: Record<string, string[]> } | null)?.fieldErrors;
      return setHostError(flat?.host?.[0] ?? result.error ?? "Confira o endereço digitado.");
    }
    version.current += 1;
    setPayload((current) => (current ? { ...current, domains: [...current.domains, result.data!.domain] } : current));
    setHostInput("");
    setFormMessage(result.data!.created ? "Domínio adicionado. Coloque o registro TXT no seu DNS e verifique." : "Esse domínio já estava na sua lista.");
  }

  async function verifyDomain(row: DomainRow) {
    if (busyVerifyId) return;
    setBusyVerifyId(row.id);
    setVerifyNotice(null);
    const result = await api<{ domain: DomainRow; verified: boolean }>(`/api/store/domains/${row.id}/verify`, { method: "POST" });
    setBusyVerifyId(null);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      return setVerifyNotice({ id: row.id, text: result.status === 403 ? FORBIDDEN_TEXT : result.error ?? "Não foi possível verificar agora.", tone: "info" });
    }
    version.current += 1;
    setPayload((current) => (current ? { ...current, domains: current.domains.map((d) => (d.id === row.id ? result.data!.domain : d)) } : current));
    setVerifyNotice(
      result.data!.verified
        ? { id: row.id, text: "Registro encontrado no DNS. Domínio verificado.", tone: "success" }
        : { id: row.id, text: "O registro TXT ainda não apareceu no DNS. Publique os dados abaixo no provedor dele e tente de novo em alguns minutos.", tone: "info" },
    );
  }

  async function removeDomain(row: DomainRow) {
    if (removingId) return;
    if (!window.confirm(`Remover ${row.host} da lista? O domínio deixará de ser ativado.`)) return;
    setRemovingId(row.id);
    const result = await api<{ deleted: true }>(`/api/store/domains/${row.id}`, { method: "DELETE" });
    setRemovingId(null);
    if (!result.ok) {
      if (result.status === 401) return router.push("/login");
      return setVerifyNotice({ id: row.id, text: result.status === 403 ? FORBIDDEN_TEXT : result.error ?? "Não foi possível remover.", tone: "info" });
    }
    version.current += 1;
    setPayload((current) => (current ? { ...current, domains: current.domains.filter((d) => d.id !== row.id) } : current));
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000);
    } catch {
      // sem permissão de clipboard: o texto segue visível para copiar à mão
    }
  }

  if (!payload && loadError) {
    return (
      <main className="domains">
        <PageHeading title="Domínio próprio" description="Conecte um domínio seu ao cardápio da loja." />
        <StateMessage tone="danger" title="Não foi possível carregar" action={<Button onClick={() => void reload()}>Tentar novamente</Button>}>
          {loadError}
        </StateMessage>
      </main>
    );
  }

  // Destino do apontamento: o endereço da plataforma desta loja (já chega no nosso servidor). Sem ele, não há o que mostrar.
  const platformHost = payload?.platform ? hostOf(payload.platform.url) : null;

  return (
    <main className="domains">
      <PageHeading title="Domínio próprio" description="Seu cardápio já tem um endereço na Vitry. Se você comprou um domínio próprio, conecte-o aqui." actions={canEdit && (
        <Link className="ds-button ds-button--secondary" href="/dashboard/conta" aria-label="Voltar a Minha loja">
          <Icon name="chevronLeft" aria-hidden="true" />
          Voltar a Minha loja
        </Link>
      )} />
      <SetupHints screen="dominios" />
      <HowTo id="dominios" />

      {!payload ? <StateMessage title="Carregando domínios" busy /> : (
        <>
          <Panel title="Endereço do seu cardápio" className="domains__platform">
            {payload.platform || payload.menuUrl ? (
              <>
                <p className="domains__platform-text">Todo cardápio já funciona nesse endereço — sem configurar nada:</p>
                <div className="domains__urlrow">
                  <code className="domains__url">{payload.platform?.url ?? payload.menuUrl}</code>
                  <a className="ds-button ds-button--secondary" href={payload.platform?.url ?? payload.menuUrl} target="_blank" rel="noopener noreferrer">
                    <Icon name="eye" aria-hidden="true" />
                    Abrir
                  </a>
                </div>
              </>
            ) : (
              <p className="domains__platform-text">O endereço do cardápio aparece aqui assim que a loja carregar. Tente atualizar a página.</p>
            )}
          </Panel>

          <Panel title="Domínios seus" className="domains__own">
            {canEdit ? (
              <form
                className="domains__add"
                onSubmit={(event) => { event.preventDefault(); void addDomain(); }}
              >
                <Field id="domain-host" label="Domínio" hint="Só o endereço, sem http://. Ex.: cardapio.sualoja.com.br" error={hostError ?? undefined}>
                  <input id="domain-host" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="cardapio.sualoja.com.br" value={hostInput} aria-invalid={hostError ? true : undefined} onChange={(event) => { setHostInput(event.target.value); setHostError(null); setFormMessage(null); }} />
                </Field>
                <Button type="submit" variant="primary" icon="store" busy={busyAdd}>Adicionar domínio</Button>
              </form>
            ) : (
              <p className="domains__staff-note">Só o dono da loja adiciona e remove domínios.</p>
            )}
            {formMessage && <p className="domains__form-message" role="status">{formMessage}</p>}

            {payload.domains.length === 0 ? (
              <StateMessage tone="neutral" title="Nenhum domínio seu por enquanto" />
            ) : (
              <ul className="domains__list">
                {payload.domains.map((row) => (
                  <li key={row.id} className={"domains__item" + (row.status === "VERIFIED" ? " domains__item--verified" : "")}>
                    <div className="domains__item-head">
                      <code className="domains__host">{row.host}</code>
                      <StatusBadge tone={row.status === "VERIFIED" ? "success" : "warning"}>{row.status === "VERIFIED" ? "Verificado" : "Esperando confirmação"}</StatusBadge>
                      {canEdit && (
                        <div className="domains__item-actions">
                          {row.status !== "VERIFIED" && (
                            <Button variant="secondary" icon="check" busy={busyVerifyId === row.id} onClick={() => void verifyDomain(row)}>Verificar registro</Button>
                          )}
                          <Button variant="quiet" disabled={removingId === row.id} onClick={() => void removeDomain(row)}>Remover</Button>
                        </div>
                      )}
                    </div>

                    {row.status !== "VERIFIED" && (
                      <div className="domains__txt">
                        <p className="domains__txt-title">1. Adicione um registro TXT no painel do DNS de {row.host} com estes dados:</p>
                        <div className="domains__txt-row">
                          <span className="domains__txt-label">Nome</span>
                          <code>{row.verifyName}</code>
                          <button type="button" className="domains__copy" onClick={() => void copyText(`name-${row.id}`, row.verifyName)}>
                            <Icon name={copiedKey === `name-${row.id}` ? "check" : "copy"} aria-hidden="true" />
                            {copiedKey === `name-${row.id}` ? "Copiado" : "Copiar"}
                          </button>
                        </div>
                        <div className="domains__txt-row">
                          <span className="domains__txt-label">Valor</span>
                          <code>{row.verifyValue}</code>
                          <button type="button" className="domains__copy" onClick={() => void copyText(`value-${row.id}`, row.verifyValue)}>
                            <Icon name={copiedKey === `value-${row.id}` ? "check" : "copy"} aria-hidden="true" />
                            {copiedKey === `value-${row.id}` ? "Copiado" : "Copiar"}
                          </button>
                        </div>
                        <p className="domains__txt-note">2. Salve lá e clique em “Verificar registro”. Pode levar de alguns minutos a algumas horas para funcionar.</p>
                        {platformHost && <PointingStep host={row.host} target={platformHost} step={3} />}
                      </div>
                    )}
                    {row.status === "VERIFIED" && platformHost && <PointingStep host={row.host} target={platformHost} />}

                    {verifyNotice && verifyNotice.id === row.id && (
                      <p className={"domains__notice domains__notice--" + verifyNotice.tone} role="status">{verifyNotice.text}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </main>
  );
}

function hostOf(url: string): string | null {
  try { return new URL(url).host; } catch { return null; }
}

// ONB-TUTORIAL: sem este passo o domínio é verificado mas o cardápio não abre nele. O domínio precisa APONTAR para a
// plataforma: um registro CNAME com o nome do domínio e, como destino, o endereço da plataforma desta loja.
function PointingStep({ host, target, step }: { host: string; target: string; step?: number }) {
  return (
    <p className="domains__txt-note">
      {step ? `${step}. ` : ""}Para o cardápio abrir em <strong>{host}</strong>, crie também no DNS um registro do tipo <strong>CNAME</strong> com o nome <code>{host}</code> apontando para <code>{target}</code>.
    </p>
  );
}
