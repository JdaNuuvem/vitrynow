// Provedor de e-mail ativo (RESEND_API_KEY definida). Fonte única para quem decide algo pelo envio (A7: confirmação por código).
// Fica fora de email.ts porque vários testes trocam email.ts inteiro por um mock.
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}
