"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorFixFor, type ErrorFix } from "@meucardapio/shared-types";
import "./onboarding.css";

/** Evento que o cliente HTTP solta quando a API recusa por falta de outra coisa (ex.: caixa fechado). */
export const ERROR_FIX_EVENT = "vitry:error-fix";
const VISIBLE_MS = 20_000;

/** Chamado pelo FetchHttpClient a cada erro com código: só avisa quando o código tem "onde resolver". */
export function announceErrorFix(code: string | undefined, message: string) {
  if (typeof window === "undefined" || !errorFixFor(code)) return;
  window.dispatchEvent(new CustomEvent(ERROR_FIX_EVENT, { detail: { code, message } }));
}

// ONB-AVISOS: o erro continua aparecendo na tela como sempre; este cartão acrescenta o "como resolver", com o botão
// que leva direto ao lugar certo. Um só no painel inteiro (montado no shell), então nenhuma tela precisa mudar.
export function ErrorFixToast() {
  const [current, setCurrent] = useState<{ fix: ErrorFix; message: string } | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const onFix = (event: Event) => {
      const { code, message } = (event as CustomEvent<{ code: string; message: string }>).detail;
      const fix = errorFixFor(code);
      if (!fix || window.location.pathname === fix.href) return; // já está na tela que resolve
      setCurrent({ fix, message });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCurrent(null), VISIBLE_MS);
    };
    window.addEventListener(ERROR_FIX_EVENT, onFix);
    return () => { window.removeEventListener(ERROR_FIX_EVENT, onFix); window.clearTimeout(timer); };
  }, []);
  if (!current) return null;
  return (
    <aside className="error-fix" role="status" aria-live="polite">
      <div>
        <strong>Como resolver</strong>
        <p>{current.message}</p>
      </div>
      <div className="error-fix__actions">
        <Link className="ds-button ds-button--primary" href={current.fix.href} onClick={() => setCurrent(null)}>{current.fix.label}</Link>
        <button type="button" className="ds-button ds-button--quiet" onClick={() => setCurrent(null)}>Fechar</button>
      </div>
    </aside>
  );
}
