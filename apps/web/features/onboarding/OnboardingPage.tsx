"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ONBOARDING_GUIDE, storeMenuPath } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { useStore } from "@/features/shell/StoreProvider";
import { Icon } from "@/shared/icons/Icon";
import "./onboarding.css";

const http = new FetchHttpClient();
type Status = "DONE" | "PENDING" | "SKIPPED";
type GuideStep = { id: string; status: Status; automatic: boolean; optional: boolean; available: boolean };
type Onboarding = {
  emailVerified: boolean;
  progress: { done: number; total: number };
  readyToShare: boolean;
  guide: { id: string; steps: GuideStep[]; progress: { done: number; total: number } }[];
};

const statusLabel: Record<Status, string> = { DONE: "Concluído", PENDING: "Pendente", SKIPPED: "Pulado" };
// Textos do guia: fonte única em @meucardapio/shared-types (ONBOARDING_GUIDE); a API só devolve o estado.
const trackDef = new Map(ONBOARDING_GUIDE.map((track) => [track.id, track]));
const stepDef = new Map(ONBOARDING_GUIDE.flatMap((track) => track.steps).map((step) => [step.id, step]));
// Passos que levam ao cardápio público, além da tela do painel.
const OPENS_MENU = new Set(["TEST_ORDER", "SHARE"]);

export function OnboardingPage() {
  const store = useStore();
  const { auth } = usePanelServices();
  const [data, setData] = useState<Onboarding | null>(null);
  const [owner, setOwner] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const publicHref = store ? storeMenuPath(store.slug) : undefined;

  const load = useCallback(async () => {
    const result = await http.get<Onboarding>("/api/onboarding");
    if (result.ok) setData(result.data);
    else setError(result.error);
  }, []);

  useEffect(() => {
    void load();
    void auth.me().then((result) => { if (result.ok) setOwner(result.data.user.role === "OWNER"); });
  }, [auth, load]);

  async function resend() {
    setPending(true);
    setMessage(null);
    setError(null);
    const result = await http.post<{ alreadyVerified?: boolean }>("/api/auth/verify-email/resend");
    if (!result.ok) setError(result.error);
    else if (result.data.alreadyVerified) await load();
    else setMessage("Recebemos seu pedido. Confira a caixa de entrada e a pasta de spam.");
    setPending(false);
  }

  async function update(step: string, status: Status) {
    setPending(true);
    setError(null);
    const result = await http.post(`/api/onboarding/steps/${step}`, { status });
    if (result.ok) await load();
    else setError(result.error);
    setPending(false);
  }

  const statusById = new Map((data?.guide ?? []).flatMap((track) => track.steps).map((step) => [step.id, step.status]));
  // Sugere a ordem sem bloquear: lista os passos "de antes" que ainda não foram feitos nem pulados.
  const missingBefore = (id: string) =>
    (stepDef.get(id)?.after ?? []).filter((before) => statusById.get(before) === "PENDING").map((before) => stepDef.get(before)?.title ?? before);

  return (
    <main className="setup">
      <h1>Primeiros passos</h1>
      <p className="setup__intro">Siga as etapas para montar o cardápio e receber pedidos. Cada botão abre a tela certa. Você pode pular o que não usa e retomar depois.</p>
      {error && <p className="setup__error" role="alert">{error}</p>}
      {!data && (error ? <button className="setup__button" type="button" onClick={() => { setError(null); void load(); }}>Tentar novamente</button> : <p role="status">Carregando configuração…</p>)}
      {data && (
        <>
          {/* A assinatura é do dono: o funcionário não tem o que confirmar aqui. */}
          {owner && !data.emailVerified && (
            <section className="setup__mail">
              <div>
                <h2>Confirme seu e-mail</h2>
                <p>Abra o link que enviamos por e-mail para liberar a assinatura da loja.</p>
              </div>
              <button className="setup__button" type="button" disabled={pending} onClick={() => void resend()}>Reenviar e-mail</button>
            </section>
          )}
          {message && <p role="status">{message}</p>}
          <section className="setup__steps">
            <header><h2>Configuração da loja</h2><p>{data.progress.done} de {data.progress.total} etapas essenciais concluídas</p></header>
            <progress aria-label="Etapas concluídas" value={data.progress.done} max={data.progress.total} />
            {data.readyToShare && <p className="setup__ready"><Icon name="check" size={16} /> Seu cardápio está pronto para compartilhar.</p>}
          </section>

          {data.guide.map((track, trackIndex) => {
            const def = trackDef.get(track.id);
            if (!def) return null;
            return (
              <section key={track.id} className="setup__steps" aria-labelledby={`trilha-${track.id}`}>
                <header>
                  <div className="setup__track-title">
                    <h2 id={`trilha-${track.id}`}><span className="setup__track-number">{trackIndex + 1}</span> {def.title}</h2>
                    <p>{def.summary}</p>
                  </div>
                  <p>{track.progress.done} de {track.progress.total}</p>
                </header>
                <ol className="setup__list">
                  {track.steps.map((step) => {
                    const info = stepDef.get(step.id);
                    if (!info) return null;
                    const before = step.status === "PENDING" ? missingBefore(step.id) : [];
                    return (
                      <li key={step.id} className={step.available ? undefined : "setup__step--locked"}>
                        <div>
                          <strong>{info.title}{step.optional && <span className="setup__optional"> · opcional</span>}</strong>
                          <p>{info.why}</p>
                          {before.length > 0 && <p className="setup__before">Recomendamos começar por {before.join(", ")}.</p>}
                          {step.available
                            ? <span className={`setup__status setup__status--${step.status.toLowerCase()}`}>
                                {step.status === "DONE" && <Icon name="check" size={15} />}
                                {statusLabel[step.status]}
                              </span>
                            : <span className="setup__status"><Icon name="lock" size={15} /> Disponível nos planos pagos</span>}
                        </div>
                        <div className="setup__actions">
                          {step.available
                            ? <Link className={step.status === "PENDING" ? "setup__button setup__button--next" : "setup__button"} href={info.href}>{info.linkLabel}</Link>
                            : <Link className="setup__button" href="/dashboard/planos">Ver planos</Link>}
                          {step.available && OPENS_MENU.has(step.id) && publicHref && <Link className="setup__button" href={publicHref} target="_blank">Abrir cardápio</Link>}
                          {owner && step.available && step.status === "SKIPPED" && <button className="setup__button" type="button" disabled={pending} onClick={() => void update(step.id, "PENDING")}>Retomar</button>}
                          {owner && step.available && step.status === "PENDING" && !step.automatic && <button className="setup__button" type="button" disabled={pending} onClick={() => void update(step.id, "DONE")}>Marcar concluído</button>}
                          {owner && step.available && step.status === "PENDING" && <button className="setup__button" type="button" disabled={pending} onClick={() => void update(step.id, "SKIPPED")}>Pular</button>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
