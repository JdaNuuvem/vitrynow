"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SETUP_CHECKS, setupCheckTitle, type SetupScreen } from "@meucardapio/shared-types";
import { issuesFor, loadSetupCheck, type SetupIssue } from "./setupCheck";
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

// ONB-AVISOS: faixa no topo da tela com o que falta para a função funcionar ("avisar antes, não dar erro depois").
// Não aparece nada quando está tudo certo (ou quando a consulta falha: o aviso nunca atrapalha a tela).
export function SetupHints({ screen }: { screen: SetupScreen }) {
  const [issues, setIssues] = useState<SetupIssue[]>([]);
  const [pathname, setPathname] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setPathname(window.location.pathname); // tela atual: não mostra o botão que leva para ela mesma
    void loadSetupCheck().then((result) => { if (alive && result) setIssues(issuesFor(result, screen)); });
    return () => { alive = false; };
  }, [screen]);
  if (issues.length === 0) return null;
  return (
    <section className="setup-hints__box" aria-label="Avisos desta tela">
      <SetupIssueList issues={issues} here={pathname} />
      <Link className="setup-hints__more" href="/dashboard/por-que-nao-aparece">Ver tudo em &quot;Por que não aparece?&quot;</Link>
    </section>
  );
}
