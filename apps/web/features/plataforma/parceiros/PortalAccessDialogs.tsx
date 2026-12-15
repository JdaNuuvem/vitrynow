"use client";

import { PARTNER_PASSWORD_LINK_HOURS, type PlatformPartnerDetail } from "@meucardapio/shared-types";
import { useState, type FormEvent } from "react";
import { Button } from "@/shared/design/components";
import { Modal } from "@/shared/ui/Modal";
import { formatClock, formatDay } from "../gestao/businessModel";
import { partnersApi, type PortalAccessResult } from "./partnersApi";
import { ReauthForm } from "./ReauthForm";

// ACESSO AO PORTAL DO PARCEIRO (/parceiro), pela ficha do parceiro: mandar o convite (ou um link de senha nova) e tirar o acesso.
// Os dois pedem a senha de quem faz + código por e-mail, como o resto da ficha.

type Detail = PlatformPartnerDetail;

/** Convite (sem senha ainda) ou link de senha nova (já tem acesso). O link anterior deixa de valer. */
export function PortalAccessDialog({ partner, portal, onClose, onDone }: {
  partner: Detail["partner"];
  portal: Detail["portal"];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const reset = portal.status === "active";
  const title = reset ? "Mandar link de senha nova" : "Mandar convite para o portal";
  const what = reset
    ? `O parceiro recebe um link, válido por ${PARTNER_PASSWORD_LINK_HOURS} horas, para criar uma senha nova. A senha atual vale até ele criar a nova.`
    : `O parceiro recebe um link, válido por ${PARTNER_PASSWORD_LINK_HOURS} horas, para criar a senha. Depois ele entra em /parceiro com o e-mail, a senha e um código enviado por e-mail.`;

  function message(result: PortalAccessResult) {
    const until = `${formatDay(result.expiresAt)} às ${formatClock(result.expiresAt)}`;
    if (!result.emailSent) return `O link foi criado, mas o e-mail para ${partner.email} não saiu. Tente de novo em alguns minutos.`;
    return result.purpose === "invite" ? `Convite enviado para ${partner.email}. O link vale até ${until}.` : `Link de senha nova enviado para ${partner.email}. Vale até ${until}.`;
  }

  return <Modal open onClose={onClose} labelledBy="platform-portal-access-title" width={520} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-portal-access-title">{title}</h2><p>{partner.name} · {partner.code}</p></header>
      <ReauthForm
        purpose="platform_partner"
        confirmLabel={reset ? "Mandar link" : "Mandar convite"}
        summary={<dl className="platform-details" aria-label="Resumo do envio">
          <div><dt>Para</dt><dd>{partner.email}</dd></div>
          <div><dt>O que acontece</dt><dd>{what}</dd></div>
        </dl>}
        onBack={onClose}
        submit={(password, proof) => partnersApi.portalAccess(partner.id, password, proof)}
        onSuccess={(result) => onDone(message(result))}
      />
    </div>
  </Modal>;
}

/** Tirar o acesso (ou cancelar o convite): apaga a senha e os links e encerra as sessões. Comissões e pagamentos continuam. */
export function PortalRevokeDialog({ partner, portal, onClose, onDone }: {
  partner: Detail["partner"];
  portal: Detail["portal"];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invite = portal.status !== "active";
  const title = invite ? "Cancelar convite do portal" : "Tirar acesso ao portal";

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (text.length < 5) return setError("Escreva o motivo com pelo menos cinco caracteres.");
    setError(null);
    setReason(text);
  }

  return <Modal open onClose={onClose} labelledBy="platform-portal-revoke-title" width={520} closeOnScrim={false}>
    <div className="platform-dialog">
      <header><h2 id="platform-portal-revoke-title">{title}</h2><p>{partner.name} · {partner.code}</p></header>
      {reason === null ? <form className="platform-form" onSubmit={review} noValidate>
        <p className="platform-muted">
          {invite ? "O link do convite deixa de valer." : "O parceiro sai do portal na hora e não entra mais, nem pelo \"Esqueci a senha\"."} As comissões e os
          pagamentos dele continuam. Para devolver o acesso, mande um convite novo.
        </p>
        <label className="platform-field">Motivo<textarea name="reason" rows={2} minLength={5} maxLength={300} required placeholder="Ex.: parceria encerrada" /></label>
        {error && <p className="platform-message platform-message--error" role="alert">{error}</p>}
        <div className="platform-actions"><Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary">Continuar</Button></div>
      </form> : <ReauthForm
        purpose="platform_partner"
        confirmLabel={invite ? "Cancelar convite" : "Tirar acesso"}
        danger
        summary={<dl className="platform-details" aria-label="Resumo da mudança">
          <div><dt>O que muda</dt><dd>{title}</dd></div>
          <div><dt>Motivo</dt><dd>{reason}</dd></div>
        </dl>}
        onBack={() => setReason(null)}
        submit={(password, proof) => partnersApi.portalRevoke(partner.id, reason, password, proof)}
        onSuccess={() => onDone(invite ? `O convite de ${partner.name} foi cancelado.` : `${partner.name} não tem mais acesso ao portal.`)}
      />}
    </div>
  </Modal>;
}
