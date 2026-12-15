import { Resend } from "resend";
import { emailConfigured } from "./emailConfig";
import { brandSubject, emailFrom, emailLayout, escapeHtml } from "./emailLayout";

// Sem RESEND_API_KEY configurado, cai no modo dev: loga o link no console em vez de
// mandar e-mail de verdade. Isso é intencional (não quer gastar quota do Resend em dev
// nem exigir chave pra rodar o projeto localmente).
function client() {
  if (!emailConfigured()) return null;
  return new Resend(process.env.RESEND_API_KEY);
}

// LGPD (ST-62): nos logs de ERRO o destinatário vai mascarado (primeira letra + domínio); o endereço inteiro só no modo de
// desenvolvimento, que o desenvolvedor precisa ver.
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "***";
  return `${address.slice(0, 1)}***${address.slice(at)}`;
}

// Só em desenvolvimento/teste o "modo sem chave" pode escrever no log o que seria o conteúdo do e-mail (link de recuperação,
// código de confirmação): fora disso esse log iria para `docker logs` e para o coletor de logs, e quem lê o log tomaria a
// conta. NODE_ENV ausente conta como produção (mesma regra da SEC-22). `EMAIL_LOG_LINKS=true` é o aceite explícito: quem roda
// local sem NODE_ENV, ou o PALIATIVO de um servidor de teste ainda sem provedor de e-mail (13/12/2026). No compose ele fica vazio
// por padrão e o `check-env.sh --prod` o RECUSA: desligue antes de qualquer cliente real.
function mayLogEmailSecrets(): boolean {
  const env = process.env.NODE_ENV;
  return env === "development" || env === "test" || process.env.EMAIL_LOG_LINKS === "true";
}


// SEC-28b (ST-66): quem pede duas vezes (o 1º e-mail demorou, a caixa de spam) recebe dois e-mails e o primeiro link morre quando o segundo é
// emitido; o texto diz isso para a pessoa não clicar no link velho e achar que o sistema quebrou.
export function passwordResetEmailHtml(resetUrl: string): string {
  return `
      <p>Você pediu para redefinir sua senha.</p>
      <p><a href="${resetUrl}">Clique aqui para criar uma nova senha</a> (válido por 1 hora).</p>
      <p>Se você pediu mais de uma vez, use apenas o e-mail mais recente: os links anteriores deixam de valer.</p>
      <p>Se não foi você, pode ignorar este e-mail.</p>
    `;
}

// Devolve `true` quando o e-mail foi aceito pelo provedor (ou, só em desenvolvimento, quando o link foi para o console) e `false` quando NÃO
// saiu (sem chave fora de dev, ou erro do provedor). O chamador usa isso para devolver a tentativa ao usuário (SEC-28b, ST-65).
export async function sendPasswordResetEmail(input: { to: string; resetUrl: string }): Promise<boolean> {
  const resend = client();
  if (!resend) {
    if (mayLogEmailSecrets()) {
      console.warn(`[email] RESEND_API_KEY não configurado — link de recuperação para ${input.to}: ${input.resetUrl}`);
      return true;
    }
    console.error("[email] RESEND_API_KEY não configurado: o e-mail de recuperação de senha NÃO foi enviado (o link não é registrado no log).");
    return false;
  }

  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject("Recuperação de senha"),
    html: emailLayout(passwordResetEmailHtml(input.resetUrl)),
  });

  if (error) {
    // Não derruba o fluxo de forgot-password por isso — a resposta já é genérica
    // (nunca revela se o e-mail existe), só registramos a falha de envio.
    console.error(`[email] falha ao enviar recuperação de senha para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// EQUIPE DA PLATAFORMA (/plataforma/equipe): link para criar a senha (convite) ou uma senha nova, pedido por um ADMIN. O link é segredo: só
// vai ao log no modo sem chave de desenvolvimento (mesma regra da recuperação de senha). `false` = não saiu; a tela avisa para reenviar.
export async function sendPlatformPasswordLinkEmail(input: { to: string; url: string; purpose: "invite" | "reset"; hours: number }): Promise<boolean> {
  const invite = input.purpose === "invite";
  const resend = client();
  if (!resend) {
    if (mayLogEmailSecrets()) {
      console.warn(`[email] RESEND_API_KEY não configurado — link de ${invite ? "convite" : "senha nova"} da plataforma para ${input.to}: ${input.url}`);
      return true;
    }
    console.error("[email] RESEND_API_KEY não configurado: o link de senha da plataforma NÃO foi enviado (o link não é registrado no log).");
    return false;
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject(invite ? "Convite para a equipe da plataforma" : "Senha nova da plataforma"),
    html: emailLayout(`
      <p>${invite ? "Você foi convidado para a equipe da plataforma Vitry." : "Um administrador da plataforma Vitry pediu uma senha nova para a sua conta."}</p>
      <p><a href="${input.url}">${invite ? "Criar minha senha" : "Criar a senha nova"}</a> (válido por ${input.hours} horas).</p>
      <p>Depois, entre em /plataforma/login com o seu e-mail e a senha. A entrada também pede um código enviado por e-mail e o código do app autenticador.</p>
      <p>Se não esperava este e-mail, ignore e avise a equipe.</p>
    `),
  });
  if (error) {
    console.error(`[email] falha ao enviar link de senha da plataforma para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// Portal do parceiro: convite (a equipe mandou pela ficha do parceiro) ou senha nova ("Esqueci a senha" ou a equipe). O link cria a senha;
// a entrada pede senha + código por e-mail. Sem provedor: o link só vai ao log com EMAIL_LOG_LINKS (paliativo de teste).
export async function sendPartnerPasswordLinkEmail(input: { to: string; url: string; purpose: "invite" | "reset"; hours: number }): Promise<boolean> {
  const invite = input.purpose === "invite";
  const resend = client();
  if (!resend) {
    if (mayLogEmailSecrets()) {
      console.warn(`[email] RESEND_API_KEY não configurado — link de ${invite ? "convite" : "senha nova"} do portal do parceiro para ${input.to}: ${input.url}`);
      return true;
    }
    console.error("[email] RESEND_API_KEY não configurado: o link do portal do parceiro NÃO foi enviado (o link não é registrado no log).");
    return false;
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject(invite ? "Seu acesso ao portal do parceiro" : "Senha nova do portal do parceiro"),
    html: emailLayout(`
      <p>${invite ? "A equipe Vitry liberou o seu acesso ao portal do parceiro: lá você acompanha as lojas que trouxe, as comissões e os pagamentos." : "Recebemos um pedido de senha nova para o portal do parceiro Vitry."}</p>
      <p><a href="${input.url}">${invite ? "Criar minha senha" : "Criar a senha nova"}</a> (válido por ${input.hours} horas).</p>
      <p>Depois, entre em /parceiro/entrar com o seu e-mail e a senha. A entrada também pede um código enviado por e-mail.</p>
      <p>Se não foi você que pediu, ignore este e-mail: a senha atual continua valendo.</p>
    `),
  });
  if (error) {
    console.error(`[email] falha ao enviar link do portal do parceiro para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// Aviso a quem teve o app autenticador zerado por um ADMIN (celular perdido): sem segredo, só o que aconteceu e o próximo passo.
export async function sendPlatformAppResetEmail(input: { to: string }): Promise<boolean> {
  const resend = client();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY não configurado — aviso de app autenticador zerado para ${mayLogEmailSecrets() ? input.to : maskEmail(input.to)}`);
    return mayLogEmailSecrets();
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject("App autenticador desligado na plataforma"),
    html: emailLayout(`
      <p>Um administrador da plataforma Vitry desligou o app autenticador da sua conta. As sessões abertas foram encerradas.</p>
      <p>Na próxima entrada, depois da senha e do código do e-mail, aparece um QR novo para ler no app.</p>
      <p>Se você não pediu isso, avise a equipe agora.</p>
    `),
  });
  if (error) {
    console.error(`[email] falha ao enviar aviso de app zerado para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// A34: `false` = o código NÃO saiu (sem provedor fora do modo de log, ou erro do provedor); a rota responde 503 EMAIL_NOT_SENT.
export async function sendMfaCodeEmail(input: { to: string; code: string; purposeLabel: string }): Promise<boolean> {
  const resend = client();
  if (!resend) {
    if (mayLogEmailSecrets()) {
      console.warn(`[email] RESEND_API_KEY não configurado — código de confirmação (${input.purposeLabel}) para ${input.to}: ${input.code}`);
      return true;
    }
    console.error("[email] RESEND_API_KEY não configurado: o código de confirmação NÃO foi enviado (o código não é registrado no log).");
    return false;
  }

  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject("Código de confirmação"),
    html: emailLayout(`
      <p>Seu código para confirmar a ação <b>${input.purposeLabel}</b>:</p>
      <p style="font-size:24px;letter-spacing:4px"><b>${input.code}</b></p>
      <p>Ele vale por 10 minutos. Se não foi você, ignore este e-mail.</p>
    `),
  });
  if (error) {
    console.error(`[email] falha ao enviar código de confirmação para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// SEC-20 / ST-33: aviso ao dono quando a conta recebe muitas tentativas de senha errada (de vários IPs).
// Texto genérico: não traz IP, horário exato nem qualquer dado que ajude um atacante.
export async function sendLoginAlertEmail(input: { to: string }) {
  const resend = client();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY não configurado — aviso de tentativas de login para ${mayLogEmailSecrets() ? input.to : maskEmail(input.to)}`);
    return;
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject("Tentativas de entrada na sua conta"),
    html: emailLayout(`
      <p>Detectamos várias tentativas de entrada na sua conta com senha incorreta.</p>
      <p>Se foi você, pode ignorar. Se não foi, use "Esqueci a senha" para trocar a sua senha agora e,
      depois de entrar, escolha "Sair de todos os dispositivos".</p>
    `),
  });
  if (error) console.error(`[email] falha ao enviar aviso de tentativas de login para ${maskEmail(input.to)}:`, error);
}

// API-07 (ADR-0001 §3.4): a conta do Mercado Pago da loja pede reconexão. Sem isso o PIX some do cardápio e o dono não sabe.
// Texto fixo, sem dado do vendedor nem do provedor.
export async function sendPaymentReconnectEmail(input: { to: string }) {
  const resend = client();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY não configurado — aviso de reconexão do Mercado Pago para ${input.to}`);
    return;
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject("Reconecte seu Mercado Pago"),
    html: emailLayout(`
      <p>O PIX da sua loja foi desligado porque a conexão com o seu Mercado Pago precisa ser refeita.</p>
      <p>Entre no painel, abra <b>Pagamentos</b> e conecte de novo. Pedidos já pagos continuam sendo conciliados.</p>
    `),
  });
  if (error) console.error(`[email] falha ao enviar aviso de reconexão para ${input.to}:`, error);
}

// API-10 (RN-A-06): aviso de assinatura ao dono (7/3/1 dias antes do vencimento, entrada em Consulta e em Suspensão). Texto FIXO por tipo
// (lib/subscriptionNotices.ts): sem plano, valor, pagamento nem dado da loja. Devolve `true` quando saiu (ou, só em dev, quando foi ao console)
// e `false` quando NÃO saiu: o job só marca o aviso como enviado quando saiu, para tentar de novo no próximo ciclo.
export async function sendSubscriptionNoticeEmail(input: { to: string; subject: string; lines: string[] }): Promise<boolean> {
  const resend = client();
  if (!resend) {
    if (!mayLogEmailSecrets()) {
      console.warn("[email] RESEND_API_KEY não configurado fora de desenvolvimento: aviso de assinatura NÃO enviado");
      return false;
    }
    console.warn(`[email] RESEND_API_KEY não configurado — aviso de assinatura para ${input.to}: ${input.subject}`);
    return true;
  }
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject(input.subject),
    html: emailLayout(input.lines.map((line) => `<p>${line}</p>`).join("")),
  });
  if (error) {
    console.error(`[email] falha ao enviar aviso de assinatura para ${maskEmail(input.to)}:`, error);
    return false;
  }
  return true;
}

// API-25 (ADR-0015 §3D): aviso de concessão/ajuste de créditos. Vai ao OWNER da loja e, se PLATFORM_ALERT_EMAIL estiver definido, ao responsável
// da plataforma. Texto escapado; sem dado de pagamento além da referência curta já sanitizada.

export async function sendCreditChangeEmail(input: {
  to: string;
  storeName: string;
  credits: number;
  reason: string;
  note: string;
  externalRef?: string | null;
  actor: string;
  audience: "owner" | "platform";
}) {
  const resend = client();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY não configurado — aviso de créditos (${input.audience}) para ${maskEmail(input.to)}`);
    return;
  }
  const signal = input.credits > 0 ? "+" : "";
  const { error } = await resend.emails.send({
    from: emailFrom(),
    to: input.to,
    subject: brandSubject(`Créditos de IA da loja ${input.storeName}`),
    html: emailLayout(`
      <p>Loja: <b>${escapeHtml(input.storeName)}</b></p>
      <p>Alteração: <b>${signal}${input.credits}</b> crédito(s) (${escapeHtml(input.reason)})</p>
      <p>Motivo: ${escapeHtml(input.note)}</p>
      ${input.externalRef ? `<p>Referência: ${escapeHtml(input.externalRef)}</p>` : ""}
      <p>Registrado por: ${escapeHtml(input.actor)}</p>
    `),
  });
  if (error) console.error(`[email] falha ao enviar aviso de créditos para ${maskEmail(input.to)}:`, error);
}
