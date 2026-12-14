import { PLATFORM_PASSWORD_LINK_HOURS, type PlatformRoleName, type PlatformTeamMember, type PlatformTeamStatus } from "@meucardapio/shared-types";
import { ROLE_LABEL } from "../auditoria/auditModel";
import { platformDate } from "../PlatformUi";

// EQUIPE DA PLATAFORMA: textos e regras de TELA. Quem decide de verdade é a API (routes/platformTeam.ts); aqui só não se oferece o
// que ela recusaria (mudar a própria conta, zerar o app de quem não tem, link para quem está sem acesso).

export { ROLE_LABEL };

export const ROLE_HINT: Record<PlatformRoleName, string> = {
  ADMIN: "Faz tudo: créditos, cobrança, Gestão, Saúde do sistema, auditoria e esta tela.",
  SUPPORT: "Atende as lojas: consulta, suspende, reativa, estende o teste grátis e publica avisos.",
};

export const STATUS_LABEL: Record<PlatformTeamStatus, string> = {
  invited: "Convite enviado",
  invite_expired: "Convite vencido",
  needs_app: "Falta a primeira entrada",
  active: "Ativo",
  disabled: "Sem acesso",
};

export const STATUS_TONE: Record<PlatformTeamStatus, "success" | "warning" | "danger" | "neutral"> = {
  invited: "warning",
  invite_expired: "danger",
  needs_app: "warning",
  active: "success",
  disabled: "neutral",
};

/** Linha de apoio embaixo da situação: o que falta e até quando vale o link. */
export function statusNote(member: PlatformTeamMember): string | null {
  const until = member.pendingLink ? platformDate(member.pendingLink.expiresAt) : null;
  switch (member.status) {
    case "invited":
      return until ? `O link vale até ${until}.` : null;
    case "invite_expired":
      return "O link venceu antes de a pessoa criar a senha. Mande outro convite.";
    case "needs_app":
      return "Já criou a senha. Na primeira entrada, liga o app autenticador.";
    case "active":
      return member.pendingLink?.purpose === "reset" && until ? `Link de senha nova vale até ${until}.` : null;
    default:
      return null;
  }
}

export type TeamAction = "role" | "password_link" | "reset_2fa" | "disable" | "enable";

/** O que a tela oferece para cada pessoa (nada para a própria conta). */
export function actionsFor(member: PlatformTeamMember): TeamAction[] {
  if (member.you) return [];
  switch (member.status) {
    case "disabled":
      return ["enable"];
    case "active":
      return ["role", "password_link", "reset_2fa", "disable"];
    default:
      return ["password_link", "role", "disable"];
  }
}

const isInvite = (member: PlatformTeamMember) => member.status === "invited" || member.status === "invite_expired";

export function actionTitle(action: TeamAction, member: PlatformTeamMember): string {
  switch (action) {
    case "role":
      return "Trocar o papel";
    case "password_link":
      return isInvite(member) ? "Reenviar convite" : "Mandar link de senha nova";
    case "reset_2fa":
      return "Zerar o app autenticador";
    case "disable":
      return "Tirar o acesso";
    case "enable":
      return "Devolver o acesso";
  }
}

export function actionHint(action: TeamAction, member: PlatformTeamMember): string {
  switch (action) {
    case "role":
      return `Hoje: ${ROLE_LABEL[member.role]}. Vale na hora, sem sair da conta.`;
    case "password_link":
      return isInvite(member)
        ? `Um link novo por e-mail, válido por ${PLATFORM_PASSWORD_LINK_HOURS} horas. O anterior deixa de valer.`
        : `Para quem esqueceu a senha. A senha atual vale até a pessoa criar a nova; aí as sessões abertas caem.`;
    case "reset_2fa":
      return "Para celular perdido ou trocado. Encerra as sessões; na próxima entrada a pessoa lê um QR novo.";
    case "disable":
      return "Encerra as sessões na hora e bloqueia a entrada. Dá para devolver depois.";
    case "enable":
      return "A pessoa volta a entrar com a mesma senha e o mesmo app.";
  }
}

/** Ações que pedem motivo (fica na auditoria). */
export const NEEDS_REASON: readonly TeamAction[] = ["disable", "enable", "reset_2fa"];

export const REASON_PLACEHOLDER: Partial<Record<TeamAction, string>> = {
  disable: "Ex.: saiu da empresa",
  enable: "Ex.: voltou das férias",
  reset_2fa: "Ex.: perdeu o celular, pediu pelo WhatsApp do time",
};

export function linkSentMessage(email: string, emailSent: boolean, invite: boolean): string {
  if (!emailSent) return `${invite ? "O convite" : "O link"} para ${email} foi criado, mas o e-mail não saiu. Tente reenviar daqui a pouco.`;
  return `${invite ? "Convite enviado" : "Link de senha nova enviado"} para ${email}. Vale por ${PLATFORM_PASSWORD_LINK_HOURS} horas.`;
}
