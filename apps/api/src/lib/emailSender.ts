import { Resend } from "resend";
import { emailFrom, emailLayout } from "./emailLayout";

// API-26: provedor de e-mail. Com RESEND_API_KEY, sai pelo Resend (produção); sem chave, em dev/teste, fica na caixa falsa
// (nada sai pela rede); sem chave fora de dev, não sai e não registra o conteúdo.
// PALIATIVO sem provedor (13/12/2026): EMAIL_LOG_LINKS=true escreve no LOG o link ou o código de cada e-mail (quem lê o log entra na conta).
export type OutgoingEmail = { to: string; subject: string; html: string; link?: string; oneTimeCode?: string };

export interface EmailSender {
  // `true` = aceito para entrega; `false` = NÃO saiu (o chamador devolve a tentativa ao usuário).
  send(email: OutgoingEmail): Promise<boolean>;
}

// Guarda as mensagens na memória (caixa de saída de teste). Nunca fala com a rede.
export class FakeEmailSender implements EmailSender {
  readonly outbox: OutgoingEmail[] = [];
  /** `logSecrets`: fora dos testes (dev, ou o paliativo EMAIL_LOG_LINKS) o link/código vai para o log, senão ninguém o veria. */
  constructor(private readonly logSecrets = false) {}
  async send(email: OutgoingEmail): Promise<boolean> {
    this.outbox.push(email);
    if (this.outbox.length > 200) this.outbox.shift();
    if (this.logSecrets) {
      const secret = [email.link && `link: ${email.link}`, email.oneTimeCode && `código: ${email.oneTimeCode}`].filter(Boolean).join(" | ");
      console.warn(`[email] sem RESEND_API_KEY: "${email.subject}" para ${email.to}${secret ? ` — ${secret}` : ""}`);
    }
    return true;
  }
  last(to: string): OutgoingEmail | undefined {
    return [...this.outbox].reverse().find((m) => m.to === to);
  }
}

// Resend de verdade: moldura Vitry (emailLayout) e o remetente do EMAIL_FROM. `false` quando o provedor recusa (o chamador decide).
export class ResendEmailSender implements EmailSender {
  private readonly client: Resend;
  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }
  async send(email: OutgoingEmail): Promise<boolean> {
    const { error } = await this.client.emails.send({ from: emailFrom(), to: email.to, subject: email.subject, html: emailLayout(email.html) });
    if (error) console.error("[email] o Resend recusou o envio:", error.name ?? "erro");
    return !error;
  }
}

// Sem provedor configurado fora de dev/teste: não envia e não registra o conteúdo (o link vale como senha da conta).
class UnconfiguredEmailSender implements EmailSender {
  async send(): Promise<boolean> {
    console.error("[email] RESEND_API_KEY não configurado: e-mail NÃO enviado (o conteúdo não é registrado no log).");
    return false;
  }
}

function defaultSender(): EmailSender {
  if (process.env.RESEND_API_KEY) return new ResendEmailSender(process.env.RESEND_API_KEY);
  const env = process.env.NODE_ENV;
  const dev = env === "development" || env === "test" || process.env.EMAIL_LOG_LINKS === "true";
  return dev ? new FakeEmailSender(env !== "test") : new UnconfiguredEmailSender();
}

let current: EmailSender = defaultSender();
export const getEmailSender = (): EmailSender => current;
export function setEmailSender(sender: EmailSender): void {
  current = sender;
}
