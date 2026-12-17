"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { SETUP_CHECKS, setupCheckTitle, type SetupScreen } from "@meucardapio/shared-types";
import { Icon } from "@/shared/icons/Icon";
import { issuesFor, loadSetupCheck, onSetupCheckChange, type SetupIssue } from "./setupCheck";
import "./onboarding.css";

const SEVERITY_LABEL = { BLOCK: "Importante", WARN: "Atenção", INFO: "Dica" } as const;

/** Lista de avisos (usada na tela e na página "Por que não aparece?"). */
export function SetupIssueList({ issues, here }: { issues: SetupIssue[]; here?: string | null }) {
  return (
    <ul className="setup-hints">
      {issues.map((issue) => {
        const def = SETUP_CHECKS[issue.id];
        return (
          <li key={issue.id} className={`setup-hint setup-hint--${def.severity.toLowerCase()}`}>
            <div>
              <span className="setup-hint__tag">{SEVERITY_LABEL[def.severity]}</span>
              <strong>{setupCheckTitle(issue.id, issue.count)}</strong>
              <p>{def.detail}</p>
            </div>
            {def.fixHref !== here && <Link className="ds-button ds-button--secondary" href={def.fixHref}>{def.fixLabel}</Link>}
          </li>
        );
      })}
    </ul>
  );
}

// A tela que tem avisos próprios assume também os globais. Nas demais, o shell os mantém no topo.
const HintsContext = createContext<{ local: boolean; setLocal: (value: boolean) => void } | null>(null);

export function SetupHintsProvider({ children }: { children: ReactNode }) {
  const [local, setLocal] = useState(false);
  return <HintsContext.Provider value={{ local, setLocal }}>{children}</HintsContext.Provider>;
}

export function SetupHints({ screen }: { screen: SetupScreen }) {
  const { local, setLocal } = useContext(HintsContext) ?? {};
  useEffect(() => {
    if (screen === "global" || !setLocal) return;
    setLocal(true);
    return () => setLocal(false);
  }, [screen, setLocal]);
  if (screen === "global" && local) return null;
  return <SetupSummary key={screen} screen={screen} />;
}

function SetupSummary({ screen }: { screen: SetupScreen }) {
  const [issues, setIssues] = useState<SetupIssue[]>([]);
  const [pathname, setPathname] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  useEffect(() => {
    let alive = true;
    setPathname(window.location.pathname); // tela atual: não mostra o botão que leva para ela mesma
    let latest = 0;
    const load = () => {
      const request = ++latest; // duas mudanças seguidas: só a última resposta vale
      void loadSetupCheck().then((result) => {
        if (!alive || request !== latest || !result) return;
        setIssues(issuesFor(result).filter(({ id }) => {
          const scopes: readonly SetupScreen[] = SETUP_CHECKS[id].screens;
          return scopes.includes(screen) || scopes.includes("global");
        }));
      });
    };
    load();
    const stop = onSetupCheckChange(load);
    return () => { alive = false; stop(); };
  }, [screen]);
  if (issues.length === 0) return null;
  // Os bloqueios ficam sempre visíveis, com a ação ao lado. Sem bloqueios, destaca o primeiro aviso.
  const blocks = issues.filter(({ id }) => SETUP_CHECKS[id].severity === "BLOCK").length;
  const label = issues.length === 1 ? "1 aviso" : `${issues.length} avisos`;
  return (
    <section className="setup-hints__box" aria-label="Avisos da loja">
      <div className="setup-summary" data-expanded={expanded}>
        <button type="button" className="setup-summary__toggle" aria-expanded={expanded} aria-controls={listId}
          aria-label={`${expanded ? "Recolher" : "Ver"} detalhes de ${label}`} onClick={() => setExpanded(!expanded)}>
          {label} <Icon name="chevronDown" size={16} />
        </button>
        <ul id={listId} className="setup-summary__list">
          {issues.slice(0, expanded ? issues.length : Math.max(1, blocks)).map(({ id, count }) => {
            const def = SETUP_CHECKS[id];
            return (
              <li key={id} data-severity={def.severity}>
                <Icon name={def.severity === "INFO" ? "info" : "alert"} size={18} />
                <div>
                  <strong>
                    <span className="setup-summary__level">{def.severity === "BLOCK" ? "Bloqueio" : SEVERITY_LABEL[def.severity]}</span>
                    {setupCheckTitle(id, count)}
                  </strong>
                  {expanded && <p>{def.detail}</p>}
                </div>
                {def.fixHref !== pathname && (
                  <Link className="setup-summary__action" href={def.fixHref}>
                    {def.fixLabel} <Icon name="chevronRight" size={14} />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        {expanded && <Link className="setup-hints__more" href="/dashboard/por-que-nao-aparece">
          Ver diagnóstico da loja <Icon name="chevronRight" size={15} />
        </Link>}
      </div>
    </section>
  );
}
