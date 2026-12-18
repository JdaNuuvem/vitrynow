// Avisos de boot dos pagamentos (AbacatePay = cobranças da plataforma; Mercado Pago = Pix e cartão das lojas). NÃO impedem a API de subir (a produção pode rodar sem cobrança online), mas deixam
// claro no log o que fica fora do ar, em vez de a falha aparecer só quando alguém tenta pagar.
export function platformPaymentWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const warnings: string[] = [];
  if (!env.ABACATEPAY_API_KEY?.trim()) {
    warnings.push("ABACATEPAY_API_KEY vazia: a mensalidade pelo Pix responde 503 e a compra de créditos 3D fica escondida (cobranças da plataforma).");
  } else if (!env.ABACATEPAY_WEBHOOK_SECRET?.trim()) {
    warnings.push("ABACATEPAY_WEBHOOK_SECRET vazio: os avisos da AbacatePay são recusados; mensalidade e créditos só confirmam pela conferência periódica (payment.verify), com atraso.");
  }
  if ((env.MP_OAUTH_MODE ?? "off").trim() === "real" && !env.MP_WEBHOOK_SECRET?.trim()) {
    warnings.push("MP_WEBHOOK_SECRET vazio: os avisos do Mercado Pago (Pix e cartão das lojas) são recusados; aprovações chegam só pela conferência periódica, com atraso.");
  }
  if ((env.MP_OAUTH_MODE ?? "off").trim() === "real" && !env.PUBLIC_API_URL?.trim()) {
    warnings.push("MP_OAUTH_MODE=real sem PUBLIC_API_URL: as cobranças das lojas saem sem endereço de aviso.");
  }
  return warnings;
}
