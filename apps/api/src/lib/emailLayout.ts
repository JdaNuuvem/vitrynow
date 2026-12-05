// Visual ÚNICO dos e-mails (Resend): marca Vitry, uma coluna, cores fixas em linha (cliente de e-mail ignora CSS externo e variável).
// Os textos de cada e-mail continuam em quem envia; aqui só a moldura, o assunto com a marca e o remetente.

export const EMAIL_BRAND = "Vitry";
/** Remetente. Em produção: um endereço do domínio verificado no Resend (ex.: "Vitry <nao-responda@vitry.com.br>"). */
export const emailFrom = () => process.env.EMAIL_FROM ?? `${EMAIL_BRAND} <onboarding@resend.dev>`;
export const brandSubject = (text: string) => `${text} — ${EMAIL_BRAND}`;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Já está na moldura? (o envio genérico não embrulha duas vezes) */
export const isWrapped = (html: string) => html.includes("data-vitry-email");

/** Moldura: cabeçalho com a marca, o conteúdo (HTML já escapado por quem chama) e o rodapé. */
export function emailLayout(body: string): string {
  if (isWrapped(body)) return body;
  return `<!doctype html>
<html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f1ec">
<table data-vitry-email role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec;padding:24px 12px">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f1a17">
      <tr><td style="padding:20px 28px;background:#1f1a17;color:#fbf6ee;font-size:20px;font-weight:700;letter-spacing:.02em">${EMAIL_BRAND}</td></tr>
      <tr><td style="padding:28px;font-size:15px;line-height:1.55">${body}</td></tr>
      <tr><td style="padding:16px 28px 24px;font-size:12px;line-height:1.5;color:#6b625b;border-top:1px solid #eee6dc">
        Você recebeu este e-mail porque tem uma conta no ${EMAIL_BRAND}. Nunca pedimos a sua senha nem códigos por telefone ou WhatsApp.
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}
