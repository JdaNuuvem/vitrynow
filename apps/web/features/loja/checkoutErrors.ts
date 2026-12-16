// A28: erros do envio do pedido na loja.
// 1) Cupom recusado: pelo CÓDIGO quando a API manda (COUPON_*); sem código (API antiga), continua a detecção pelo texto.
// 2) Validação sem código vem como "campo: mensagem" (extractErrorMessage); o cliente vê o nome do campo em português, nunca o técnico.
export function isCouponError(error: string | null, code: string | null | undefined): boolean {
  if (!error) return false;
  if (code) return code.startsWith("COUPON_");
  return /cupom/i.test(error);
}

const FIELD_LABELS: Record<string, string> = {
  type: "Forma de receber",
  customerName: "Nome",
  customerPhone: "Telefone",
  address: "Endereço",
  notes: "Observação",
  items: "Itens do pedido",
  couponCode: "Cupom",
  paymentMethod: "Forma de pagamento",
  changeForCents: "Troco",
  tipCents: "Gorjeta",
  neighborhoodId: "Bairro",
  scheduledFor: "Horário agendado",
};

export function checkoutErrorText(error: string | null): string | null {
  if (!error) return error;
  const match = /^([A-Za-z][\w.]*): ([\s\S]+)$/.exec(error);
  if (!match) return error;
  const field = match[1].split(".")[0];
  const label = FIELD_LABELS[field];
  return label ? `${label}: ${match[2]}` : match[2];
}
