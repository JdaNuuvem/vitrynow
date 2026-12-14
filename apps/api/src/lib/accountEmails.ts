import { storeMenuPath } from "@meucardapio/shared-types";
import { brandSubject, EMAIL_BRAND, escapeHtml } from "./emailLayout";
import { getEmailSender } from "./emailSender";

// E-mails da CONTA (boas-vindas, código de entrada, avisos da verificação em duas etapas). Saem pelo EmailSender (Resend em produção,
// caixa falsa em dev/teste) e nunca derrubam a ação que os disparou: quem chama decide se a falha importa.

const panelUrl = (path = "/dashboard") => `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}${path}`;
const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${href}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#1f1a17;color:#fbf6ee;text-decoration:none;font-weight:700">${label}</a></p>`;

/** Boas-vindas ao criar a loja: os primeiros passos, na ordem em que o painel pede. */
export function welcomeEmailHtml(storeName: string, slug: string): string {
  const name = escapeHtml(storeName);
  return `
    <h1 style="margin:0 0 12px;font-size:22px">Bem-vindo ao ${EMAIL_BRAND}, ${name}!</h1>
    <p>A sua loja já existe. Para começar a vender, faltam poucos passos:</p>
    <ol style="padding-left:20px">
      <li><b>Termine o cadastro</b>: documento, endereço e como receber o Pix (uns 3 minutos).</li>
      <li><b>Cadastre os produtos</b>: categoria, foto e preço.</li>
      <li><b>Escolha os bairros de entrega</b> e os horários.</li>
      <li><b>Divulgue o link</b> do cardápio no WhatsApp e no Instagram.</li>
    </ol>
    ${button(panelUrl("/dashboard/comecar"), "Abrir o painel")}
    <p>O endereço do seu cardápio: <b>${escapeHtml(panelUrl(storeMenuPath(slug)))}</b></p>
    <p>Dica de segurança: ligue a <b>verificação em duas etapas</b> em Minha loja. Assim, mesmo quem descobrir a sua senha não entra.</p>
  `;
}

export async function sendWelcomeEmail(input: { to: string; storeName: string; slug: string }): Promise<boolean> {
  return getEmailSender().send({ to: input.to, subject: brandSubject("Sua loja foi criada"), html: welcomeEmailHtml(input.storeName, input.slug) });
}

/** Código de 6 números para ENTRAR no painel (verificação por e-mail ou reserva de quem usa o app). */
export async function sendLoginCodeEmail(input: { to: string; code: string }): Promise<boolean> {
  return getEmailSender().send({
    to: input.to,
    subject: brandSubject("Seu código para entrar"),
    oneTimeCode: input.code,
    html: `
      <p>Use este código para entrar no painel:</p>
      <p style="font-size:28px;letter-spacing:6px;margin:16px 0"><b>${input.code}</b></p>
      <p>Ele vale por 10 minutos e só funciona uma vez.</p>
      <p><b>Não foi você?</b> Alguém sabe a sua senha: troque a senha agora em "Esqueci minha senha".</p>
    `,
  });
}

export type TwoFactorNotice = "ENABLED_APP" | "ENABLED_EMAIL" | "DISABLED" | "RECOVERY_USED" | "CODES_REGENERATED";

const NOTICE: Record<TwoFactorNotice, { subject: string; text: string }> = {
  ENABLED_APP: { subject: "Verificação em duas etapas ligada", text: "A partir de agora, além da senha, o painel pede o código do app autenticador. Guarde os códigos de recuperação em lugar seguro." },
  ENABLED_EMAIL: { subject: "Verificação em duas etapas ligada", text: "A partir de agora, além da senha, o painel pede um código que mandamos para este e-mail. Guarde os códigos de recuperação em lugar seguro." },
  DISABLED: { subject: "Verificação em duas etapas desligada", text: "A verificação em duas etapas foi desligada. Agora basta a senha para entrar no painel." },
  RECOVERY_USED: { subject: "Código de recuperação usado", text: "Alguém entrou no painel com um dos seus códigos de recuperação. Ele não vale mais." },
  CODES_REGENERATED: { subject: "Novos códigos de recuperação", text: "Os códigos de recuperação foram trocados. Os antigos não valem mais." },
};

/** Aviso de segurança: toda mudança na verificação (e o uso de um código de recuperação) avisa o dono da conta. */
export async function sendTwoFactorNoticeEmail(input: { to: string; notice: TwoFactorNotice }): Promise<boolean> {
  const { subject, text } = NOTICE[input.notice];
  return getEmailSender().send({
    to: input.to,
    subject: brandSubject(subject),
    html: `
      <p>${text}</p>
      <p><b>Não foi você?</b> Troque a senha agora em "Esqueci minha senha" e, depois de entrar, use "Sair de todos os aparelhos" em Minha loja.</p>
      ${button(panelUrl("/dashboard/conta#seguranca"), "Ver a segurança da conta")}
    `,
  });
}
