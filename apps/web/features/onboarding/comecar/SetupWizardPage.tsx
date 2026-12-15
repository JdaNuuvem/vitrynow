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
  STORE: "Confira o nome que aparece no cardápio e informe o documento de quem vende.",
  ADDRESS: "Digite o CEP para buscar o endereço. Confira os dados e complete o número.",
  AREA: "Defina a taxa por distância. A Vitry sugere os bairros próximos e o valor da entrega.",
  PAYMENT: "Escolha como receber o Pix dos pedidos.",
  APPEARANCE: "Escolha o logo, a capa e a cor dos botões. Confira o resultado na prévia.",
  HOURS: "Defina quando a loja aceita pedidos e se oferece entrega, retirada ou as duas.",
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
  const dialog = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    // A área rolável é o assistente, não a página do painel que fica atrás dele.
    if (dialog.current) dialog.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const go = useCallback((next: WizardStep) => {
    setStep(next);
  }, []);
  const next = useCallback(() => {
    setStep((current) => {
      const index = WIZARD_STEPS.indexOf(current ?? "WELCOME");
      return WIZARD_STEPS[Math.min(index + 1, WIZARD_STEPS.length - 1)];
    });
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
    <div className="comecar" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="comecar-titulo">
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
                <button type="button" onClick={() => go(id)} aria-label={`Passo ${index + 1}, ${STEP_TITLE[id]}${done[id] ? ", concluído" : ""}`}>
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
            <h1 id="comecar-titulo" ref={heading} tabIndex={-1}>Prepare sua loja para receber pedidos</h1>
            <p>São {STORE_SETUP_STEPS.length} passos para configurar {store.name} em cerca de 3 minutos. Você pode pular qualquer etapa e voltar pelo aviso no topo do painel.</p>
            <ul className="comecar__lista">
              {STORE_SETUP_STEPS.map((id, index) => (
                <li key={id} data-done={done[id] || undefined}>
                  <span className="comecar__bolinha">{done[id] ? <Icon name="check" size={16} /> : index + 1}</span>
                  <div>
                    <strong>{STEP_TITLE[id]}{done[id] && <span className="sr-only"> concluído</span>}</strong>
                    <span>{STEP_HELP[id]}</span>
                  </div>
                  {!STORE_SETUP_ESSENTIAL.includes(id) && <span className="comecar__opcional">Opcional</span>}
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
          <section className="comecar__passo" key={step}>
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
                      hint="Depois, abra Entrega em Minha loja para ajustar taxas, prazos ou bairros." />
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
            <span className="comecar__selo" data-pending={!view.wizard.essentialsDone || undefined} aria-hidden="true">
              <Icon name={view.wizard.essentialsDone ? "check" : "clock"} size={28} />
            </span>
            <h1 id="comecar-titulo" ref={heading} tabIndex={-1}>{view.wizard.essentialsDone ? "O essencial está pronto" : "Faltam dados da loja"}</h1>
            <p>{view.wizard.essentialsDone
              ? "Agora, cadastre os produtos no painel e compartilhe o link do cardápio com seus clientes."
              : "Complete as etapas essenciais agora ou retome pelo aviso no topo do painel."}</p>
            <ul className="comecar__lista">
              {STORE_SETUP_STEPS.map((id) => (
                <li key={id} data-done={done[id] || undefined}>
                  <span className="comecar__bolinha"><Icon name={done[id] ? "check" : "clock"} size={16} /></span>
                  <div><strong>{STEP_TITLE[id]}</strong><span>{done[id] ? "Concluído" : STORE_SETUP_ESSENTIAL.includes(id) ? "Pendente · Essencial" : "Pendente · Opcional"}</span></div>
                  <Button variant="quiet" onClick={() => go(id)} aria-label={`${done[id] ? "Revisar" : "Fazer agora"} — ${STEP_TITLE[id]}`}>{done[id] ? "Revisar" : "Fazer agora"}</Button>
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
