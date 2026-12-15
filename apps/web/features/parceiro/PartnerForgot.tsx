"use client";

import { PARTNER_PASSWORD_LINK_HOURS } from "@meucardapio/shared-types";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { PartnerAuthFrame } from "./PartnerAuthFrame";
import { portalApi } from "./portalApi";

// ESQUECI A SENHA (/parceiro/esqueci): a resposta é a mesma para qualquer e-mail (não conta quem é parceiro).
// O link só sai para quem já tem acesso ao portal; quem nunca entrou pede o convite à equipe.

export function PartnerForgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    const result = await portalApi.forgot(email.trim());
    submitting.current = false;
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(result.error);
  }

  return <PartnerAuthFrame>
    <header><h1>Esqueci a senha</h1>
      {!sent && <p>Digite o e-mail cadastrado na parceria. Mandamos um link para criar uma senha nova.</p>}
    </header>
    {sent ? <>
      <p role="status">Se este e-mail tiver acesso ao portal, o link chega em alguns minutos. Ele vale por {PARTNER_PASSWORD_LINK_HOURS} horas.
        Confira também a caixa de spam. Ainda não recebeu o convite? Fale com a equipe Vitry.</p>
      <Link className="ds-button ds-button--secondary" href="/parceiro/entrar">Voltar para a entrada</Link>
    </> : <form className="platform-form" onSubmit={submit} aria-busy={busy}>
      <label className="platform-field">E-mail
        <input type="email" name="email" autoComplete="username" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
      </label>
      {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
      <Button variant="primary" type="submit" busy={busy}>{busy ? "Aguarde…" : "Mandar link"}</Button>
      <Link className="partner-auth__link" href="/parceiro/entrar">Voltar para a entrada</Link>
    </form>}
  </PartnerAuthFrame>;
}
