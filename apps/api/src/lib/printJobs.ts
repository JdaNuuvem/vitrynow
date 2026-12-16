// Regras puras da fila de impressão (ADR-0004 §2, §5 e §8). Sem banco, sem relógio implícito.

export const DEFAULT_LEASE_SECONDS = 120; // lease relativa, pelo relógio do BANCO (ADR-0004 §8.1)
export const DEFAULT_MAX_ATTEMPTS = 3; // por job; configurável por loja numa evolução (ADR-0004 §8.6)
export const BACKOFF_SECONDS = [15, 60, 300] as const; // recuo depois de FAILED: 15 s, 60 s, 5 min (§8.3)
export const MAX_REPRINTS_PER_ORDER = 10; // limite por pedido (D4-5)

// N6 / RN-IMP-20: janela de retomada. Job mais velho que isto NÃO sai sozinho: vira STALE e o painel oferece "Imprimir agora".
export const DEFAULT_STALE_HOURS = 12;
export function staleWindowSeconds(): number {
  const configured = Number(process.env.PRINT_STALE_HOURS);
  const hours = Number.isFinite(configured) && configured > 0 && configured <= 168 ? configured : DEFAULT_STALE_HOURS;
  return Math.round(hours * 3600);
}

// Impressões antigas (15/12/2026): só sai sozinho o pedido que ficou imprimível DENTRO da janela de retomada. Vale para a lista do
// modo antigo (LEGACY), para a virada LEGACY→QUEUE e para a conferência dela. Assim a 1ª impressora de uma loja (ou a troca de modo)
// não despeja na cozinha o histórico de pedidos nunca impressos. "Ficou imprimível" = criado, ou com hora marcada, dentro da janela
// (o agendado é solto perto da hora marcada, então um agendado criado há dias e solto agora ainda sai).
export function printableSince(now: Date): Date {
  return new Date(now.getTime() - staleWindowSeconds() * 1000);
}
export function printableRecentlyWhere(now: Date) {
  const since = printableSince(now);
  return { OR: [{ createdAt: { gte: since } }, { scheduledFor: { gte: since } }] };
}

export function leaseSeconds(): number {
  const configured = Number(process.env.PRINT_LEASE_SECONDS);
  return Number.isFinite(configured) && configured >= 1 && configured <= 900 ? Math.floor(configured) : DEFAULT_LEASE_SECONDS;
}

// Recuo antes de o job voltar a ser entregue, dado quantas tentativas já foram gastas (1ª falha ⇒ 15 s…).
export function backoffSeconds(attemptsSpent: number): number {
  const index = Math.min(Math.max(attemptsSpent, 1), BACKOFF_SECONDS.length) - 1;
  return BACKOFF_SECONDS[index];
}

// Códigos de falha que o cliente pode mandar (ADR-0004 §8.8). O cliente NUNCA manda ex.Message de terceiros.
export const FAILURE_CODES = ["PRINTER_OFFLINE", "NO_PAPER", "DRIVER_ERROR", "PRINTER_NOT_FOUND", "OTHER"] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

// Frase mostrada ao DONO (nunca o texto recebido do cliente). Português, sem detalhe técnico.
export const FAILURE_MESSAGES: Record<FailureCode, string> = {
  PRINTER_OFFLINE: "A impressora está desligada ou sem conexão.",
  NO_PAPER: "A impressora está sem papel.",
  DRIVER_ERROR: "Erro no driver da impressora.",
  PRINTER_NOT_FOUND: "Impressora não encontrada no computador.",
  OTHER: "Não foi possível imprimir.",
};

// Fora da lista vira OTHER (cliente antigo, bug ou adulteração não escolhe a frase mostrada ao dono).
export function normalizeFailureCode(code: unknown): FailureCode {
  return typeof code === "string" && (FAILURE_CODES as readonly string[]).includes(code) ? (code as FailureCode) : "OTHER";
}

// `error` do ack é dado NÃO CONFIÁVEL: remove controles C0 e C1, separadores de linha/parágrafo e marcas bidi
// (inclusive o BOM), colapsa espaços e trunca em 200. Resultado só para auditoria interna; nunca em log, HTML ou WhatsApp.
const CONTROL_AND_BIDI = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
export function sanitizeDeviceText(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(CONTROL_AND_BIDI, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return cleaned.length > 0 ? cleaned : null;
}

// Chave de deduplicação: 1 job por (pedido, tipo) para o tíquete original e o aviso de cancelamento.
export function dedupeKeyFor(orderId: string, kind: "ORDER_KITCHEN" | "ORDER_CANCEL_NOTICE" | "ORDER_CUSTOMER_RECEIPT"): string {
  return `${orderId}:${kind}`;
}

// P13 — saúde da impressão para quem opera (GET /api/print-jobs/health). Sem chave de impressora a loja não imprime e NÃO há alarme;
// impressora sem resposta vem antes de tíquete parado (é a causa provável: nada vai sair enquanto ela não voltar).
export type PrintHealthStatus = "NO_PRINTER" | "OK" | "OFFLINE" | "FAILING";
export const PRINT_HEALTH_HOURS = 24; // só tíquetes das últimas 24 h: pedido esquecido aberto não vira alarme eterno
export const PRINT_HEALTH_MAX_ORDERS = 50; // teto de ids devolvidos (a marca "não impresso" do quadro)
export function printHealthStatus(c: { printers: number; printersOnline: number; failed: number; stale: number; waiting: number }): PrintHealthStatus {
  if (c.printers <= 0) return "NO_PRINTER";
  if (c.printersOnline <= 0) return "OFFLINE";
  return c.failed + c.stale + c.waiting > 0 ? "FAILING" : "OK";
}
