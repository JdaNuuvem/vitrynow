"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { STORE_SETUP_ESSENTIAL, STORE_SETUP_STEPS, type StoreProfileView, type StoreSetupStep, storeMenuPath } from "@meucardapio/shared-types";
import { useConta } from "@/features/conta/hooks/useConta";
import { AppearanceEditor } from "@/features/conta/aparencia/AppearanceEditor";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, StateMessage } from "@/shared/design/components";
import { Icon } from "@/shared/icons/Icon";
import { profileApi } from "./profileApi";
import { STEP_TITLE, WIZARD_STEPS, firstPendingStep, type WizardStep } from "./setupWizard";
import { AddressStep, HoursStep, PaymentStep, StoreStep, StepActions } from "./steps";
import { NearbyZones } from "@/features/conta/entrega/NearbyZones";
import "@/features/conta/aparencia/appearance.css";
import "./comecar.css";

const STEP_HELP: Record<StoreSetupStep, string> = {
  STORE: "Como a loja aparece para o cliente e o documento de quem vende.",
  ADDRESS: "Digite o CEP e a gente completa o resto. Só falta o número.",
  AREA: "Diga quanto cobra por distância e a gente acha os bairros em volta da loja, já com a taxa.",
  PAYMENT: "Escolha como o dinheiro do Pix chega até você.",
  APPEARANCE: "Logo, banner e a cor dos botões. A prévia ao lado mostra como fica.",
  HOURS: "Quando a loja abre e como o pedido chega ao cliente.",
};

// Assistente da primeira entrada do dono: tela cheia, um passo por vez, cada um com "fazer depois".
// Abre sozinho até o dono passar por ele uma vez; depois, o lembrete do topo traz de volta enquanto faltar o essencial.
export function SetupWizardPage() {
  const role = useCurrentRole();
  const { store, save, loadError } = useConta();
  const [view, setView] = useState<StoreProfileView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<WizardStep | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    void profileApi.get().then((result) => {
      if (!active) return;
      if (!result.ok) { setError(result.error); return; }
      setView(result.data);
      // primeira vez: boas-vindas; voltando pelo lembrete: direto ao que falta
      setStep(result.data.wizard.seenAt ? firstPendingStep(result.data.wizard.steps) : "WELCOME");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => { heading.current?.focus(); }, [step]);

  const go = useCallback((next: WizardStep) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  }, []);
  const next = useCallback(() => {
    setStep((current) => {
      const index = WIZARD_STEPS.indexOf(current ?? "WELCOME");
      return WIZARD_STEPS[Math.min(index + 1, WIZARD_STEPS.length - 1)];
    });
    window.scrollTo({ top: 0 });
  }, []);

  const leave = useCallback(async () => {
    const result = await profileApi.markSeen();
    if (result.ok) setView(result.data);
    // carga inteira (não push): o aviso do topo do painel é lido uma vez por carga e precisa ver o cadastro novo
    window.location.assign("/dashboard");
  }, []);

  const refresh = useCallback(async () => {
    const result = await profileApi.get();
    if (result.ok) setView(result.data);
  }, []);

  if (role === "STAFF") {
    return <div className="comecar"><div className="comecar__body"><StateMessage tone="info" title="Só o dono da loja faz o cadastro inicial">Peça ao dono para entrar no painel e terminar o cadastro.</StateMessage><Link className="ds-button ds-button--secondary" href="/dashboard">Voltar ao painel</Link></div></div>;
  }
  const failed = error ?? loadError;
  if (failed) {
    return <div className="comecar"><div className="comecar__body"><StateMessage tone="danger" title="Não foi possível abrir o cadastro">{failed}</StateMessage><Link className="ds-button ds-button--secondary" href="/dashboard">Voltar ao painel</Link></div></div>;
  }
  if (!view || !store || !step) {
    return <div className="comecar"><div className="comecar__body"><StateMessage title="Abrindo o cadastro…" busy /></div></div>;
  }

  const stepIndex = STORE_SETUP_STEPS.indexOf(step as StoreSetupStep);
  const done = view.wizard.steps;
  const onSaved = (updated: StoreProfileView) => { setView(updated); next(); };

  return (
    <div className="comecar" role="dialog" aria-modal="true" aria-labelledby="comecar-titulo">
      <header className="comecar__topo">
        <div className="comecar__marca">
          {store.logoUrl
            // eslint-disable-next-line @next/next/no-img-element -- logo pequeno da loja (URL pública), não há ganho com next/image
            ? <img src={store.logoUrl} alt="" />
            : <span aria-hidden="true">{store.name.slice(0, 1).toUpperCase()}</span>}
          <strong>{store.name}</strong>
        </div>
        {stepIndex >= 0 && (
          <ol className="comecar__trilha" aria-label="Passos do cadastro">
            {STORE_SETUP_STEPS.map((id, index) => (
              <li key={id} aria-current={id === step ? "step" : undefined} data-done={done[id] || undefined}>
                <button type="button" onClick={() => go(id)}>
                  <span className="comecar__bolinha">{done[id] ? <Icon name="check" size={14} /> : index + 1}</span>
                  <span className="comecar__trilha-nome">{STEP_TITLE[id]}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        <Button variant="quiet" onClick={() => void leave()}>Sair e terminar depois</Button>
      </header>

      <main className="comecar__body">
        {step === "WELCOME" && (
          <section className="comecar__boasvindas">
            <h1 id="comecar-titulo" ref={heading} tabIndex={-1}>Vamos deixar a {store.name} pronta para vender</h1>
            <p>São {STORE_SETUP_STEPS.length} passos rápidos (uns 3 minutos). Você pode pular qualquer um e voltar depois: o aviso no topo do painel lembra o que falta.</p>
            <ul className="comecar__lista">
              {STORE_SETUP_STEPS.map((id) => (
                <li key={id} data-done={done[id] || undefined}>
                  <span className="comecar__bolinha">{done[id] ? <Icon name="check" size={14} /> : STORE_SETUP_STEPS.indexOf(id) + 1}</span>
                  <div><strong>{STEP_TITLE[id]}{STORE_SETUP_ESSENTIAL.includes(id) ? "" : " (opcional)"}</strong><span>{STEP_HELP[id]}</span></div>
                </li>
              ))}
            </ul>
            <div className="comecar__acoes">
              <Button variant="primary" onClick={() => go(firstPendingStep(done) === "DONE" ? "STORE" : firstPendingStep(done))}>Começar</Button>
              <Button variant="quiet" onClick={() => void leave()}>Fazer depois</Button>
            </div>
          </section>
        )}

        {stepIndex >= 0 && (
          <section className="comecar__passo">
            <p className="comecar__contador">Passo {stepIndex + 1} de {STORE_SETUP_STEPS.length}</p>
            <h1 id="comecar-titulo" ref={heading} tabIndex={-1}>{STEP_TITLE[step as StoreSetupStep]}</h1>
            <p className="comecar__ajuda">{STEP_HELP[step as StoreSetupStep]}</p>
            {step === "STORE" && <StoreStep store={store} profile={view.profile} saveSettings={save} onSaved={onSaved} onSkip={next} />}
            {step === "ADDRESS" && <AddressStep profile={view.profile} onSaved={onSaved} onSkip={next} />}
            {step === "AREA" && (
              view.profile.address
                ? <>
                    <NearbyZones intro={false} onAdded={refresh} />
                    <StepActions primaryLabel="Continuar" onPrimary={next} onSkip={next} skipLabel="Fazer depois"
                      hint="Depois dá para mudar a taxa, o prazo ou adicionar bairros em Minha loja, na tela de Entrega." />
                  </>
                : <>
                    <StateMessage tone="info" title="Falta o endereço da loja">A busca de bairros parte do endereço. Preencha o passo anterior e volte aqui.</StateMessage>
                    <StepActions primaryLabel="Preencher o endereço" onPrimary={() => go("ADDRESS")} onSkip={next} />
                  </>
            )}
            {step === "PAYMENT" && <PaymentStep store={store} profile={view.profile} onSaved={onSaved} onSkip={next} onLeaveTo={(href) => { void profileApi.markSeen().then(() => window.location.assign(href)); }} />}
            {step === "APPEARANCE" && (
              <>
                <AppearanceEditor store={store} canEdit readOnly={false} layout={store.menuLayout ?? "CLASSIC"}
                  onSave={async (input) => { const result = await save(input); void refresh(); return result; }} />
                <StepActions primaryLabel="Continuar" onPrimary={next} onSkip={next} skipLabel="Fazer depois" hint="Salve a cor e as imagens antes de continuar." />
              </>
            )}
            {step === "HOURS" && <HoursStep store={store} saveSettings={save} onDone={async () => { await refresh(); next(); }} onSkip={next} />}
          </section>
        )}

        {step === "DONE" && (
          <section className="comecar__fim">
            <span className="comecar__selo" aria-hidden="true"><Icon name="check" size={28} /></span>
            <h1 id="comecar-titulo" ref={heading} tabIndex={-1}>{view.wizard.essentialsDone ? "Tudo pronto para vender!" : "Quase lá!"}</h1>
            <p>{view.wizard.essentialsDone
              ? "Agora é cadastrar os produtos e divulgar o link do cardápio."
              : "Ficou faltando alguma coisa importante. Você pode terminar agora ou depois, pelo aviso no topo do painel."}</p>
            <ul className="comecar__lista">
              {STORE_SETUP_STEPS.map((id) => (
                <li key={id} data-done={done[id] || undefined}>
                  <span className="comecar__bolinha">{done[id] ? <Icon name="check" size={14} /> : "!"}</span>
                  <div><strong>{STEP_TITLE[id]}</strong><span>{done[id] ? "Feito" : STORE_SETUP_ESSENTIAL.includes(id) ? "Falta (importante)" : "Falta (opcional)"}</span></div>
                  <Button variant="quiet" onClick={() => go(id)}>{done[id] ? "Revisar" : "Fazer agora"}</Button>
                </li>
              ))}
            </ul>
            <div className="comecar__acoes">
              <Button variant="primary" onClick={() => void leave()}>Ir para o painel</Button>
              <a className="ds-button ds-button--secondary" href={storeMenuPath(store.slug)} target="_blank" rel="noreferrer">Ver meu cardápio</a>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
