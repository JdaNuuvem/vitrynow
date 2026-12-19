// Pedido de login que o programa da impressora põe no endereço (RFC 8252: aplicativo de computador + navegador do sistema).
// O retorno é SEMPRE para 127.0.0.1 (o próprio computador); só a porta vem de fora, e nada do endereço vira destino livre.
export type PrinterLoginRequest = { port: number; state: string; challenge: string; computer: string };

export function parsePrinterLogin(search: string): PrinterLoginRequest | null {
  const params = new URLSearchParams(search);
  const rawPort = params.get("porta") ?? "";
  const port = /^\d{4,5}$/.test(rawPort) ? Number(rawPort) : 0;
  const state = params.get("estado") ?? "";
  const challenge = params.get("desafio") ?? "";
  if (port < 1024 || port > 65535) return null;
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return null;
  // Nome do computador no Windows: só para mostrar e nomear a chave.
  const computer = (params.get("computador") ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 60);
  return { port, state, challenge, computer: computer || "Computador da impressora" };
}

export function printerLoginReturnUrl(request: PrinterLoginRequest, result: { code: string } | { error: "access_denied" }): string {
  return `http://127.0.0.1:${request.port}/retorno?${new URLSearchParams({ ...result, state: request.state })}`;
}
