// Volta para a página que mandou a pessoa entrar. Só existe para a página aberta pelo programa da impressora: a lista é fechada
// (nada de endereço livre, que viraria redirecionamento aberto) e o pedido vence junto com a espera do programa.
const KEY = "vitry:voltar-depois-do-login";
const MAX_AGE_MS = 10 * 60 * 1000;
const ALLOWED = /^\/conectar-impressora\?[^#\\]*$/;

export function rememberReturnAfterLogin(path: string): void {
  if (!ALLOWED.test(path)) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // sem armazenamento (janela restrita): o login segue para o Início, como sempre
  }
}

/** Destino depois de entrar; lê uma vez e apaga. Sem pedido válido: o Início do painel. */
export function takeReturnAfterLogin(): string {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { path?: unknown; at?: unknown }) : null;
    if (typeof saved?.path === "string" && ALLOWED.test(saved.path) && typeof saved.at === "number" && Date.now() - saved.at < MAX_AGE_MS) return saved.path;
  } catch {
    // valor estragado: segue para o Início
  }
  return "/dashboard";
}
