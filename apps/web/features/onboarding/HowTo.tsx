"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TUTORIALS, type Tutorial, type TutorialId } from "@meucardapio/shared-types";
import { API_URL } from "@/lib/api";
import { Icon } from "@/shared/icons/Icon";
import "./onboarding.css";

const seenKey = (id: TutorialId) => `vitry.howto.${id}.seen`;

function wasSeen(id: TutorialId): boolean {
  try { return window.localStorage.getItem(seenKey(id)) === "1"; } catch { return true; }
}
function markSeen(id: TutorialId) {
  try { window.localStorage.setItem(seenKey(id), "1"); } catch { /* sem armazenamento: só não lembra */ }
}

// ONB-TUTORIAL: "Como fazer" passo a passo nas telas com várias etapas ou que dependem de outra tela.
// Abre sozinho na PRIMEIRA visita à tela; depois fica recolhido num botão (a tela continua limpa).
// Textos: fonte única em @meucardapio/shared-types (TUTORIALS).
export function HowTo({ id }: { id: TutorialId }) {
  const tutorial: Tutorial = TUTORIALS[id];
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!wasSeen(id)) { setOpen(true); markSeen(id); }
  }, [id]);

  return (
    <details className="howto" open={open} onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <Icon className="howto__icon" name="help" size={22} /> {tutorial.title}
        <Icon className="howto__chevron" name="chevronDown" size={18} />
      </summary>
      <div className="howto__body">
        <p>{tutorial.intro}</p>
        <ol className="howto__steps">
          {tutorial.steps.map((step, index) => (
            <li key={index}>
              <span className="howto__number" aria-hidden="true">{index + 1}</span>
              <div>
                <p>{step.text.replace("{apiUrl}", API_URL)}</p>
                {"href" in step && step.href && <Link className="howto__link" href={step.href}>{step.linkLabel ?? "Ir para lá"}</Link>}
              </div>
            </li>
          ))}
        </ol>
        {tutorial.example && <p className="howto__example"><strong>Exemplo:</strong> {tutorial.example}</p>}
        <button className="ds-button ds-button--secondary howto__close" type="button" onClick={() => setOpen(false)}>Entendi, fechar</button>
      </div>
    </details>
  );
}
