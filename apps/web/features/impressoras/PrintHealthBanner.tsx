"use client";

import Link from "next/link";
import { StateMessage } from "@/shared/design/components";
import { printHealthLink, printHealthNotice, type PrintHealth } from "./printHealth";

// P13: faixa "a cozinha não recebeu o papel" para as telas de operação (Pedidos, Modo cozinha). Só desenha: quem monta busca a saúde
// com usePrintHealth (e chama reload nos eventos print.*/device.*). Loja sem impressora ou tudo certo ⇒ nada na tela.
// `owner`: o dono vai para Impressoras quando a impressora não responde; a equipe sempre para a Fila de impressão.
export function PrintHealthBanner({ health, owner = false }: { health: PrintHealth | null | undefined; owner?: boolean }) {
  const notice = printHealthNotice(health);
  if (!notice) return null;
  const link = printHealthLink(health, owner);
  return (
    <StateMessage
      tone={notice.tone}
      title={notice.text}
      action={<Link className="ds-button ds-button--secondary" href={link.href}>{link.label}</Link>}
    />
  );
}
