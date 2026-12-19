// Regras puras da tela do robô de WhatsApp (sem React): estado geral, textos e formatação do número/código.
import { phoneDigits, withBrazilCountryCode } from "@/shared/format/phone";

export type ConnectionState = "open" | "close" | "connecting" | null;

export type BotStatus = {
  feature: { available: boolean };
  serverConfigured: boolean;
  provisionable: boolean;
  instanceName: string;
  connection: {
    state: ConnectionState;
    /** WhatsApp cadastrado em Minha loja (só dígitos, com 55). */
    number: string | null;
    /** Número que está de fato conectado ao robô (só quando state = "open"). */
    connectedNumber: string | null;
    profileName: string | null;
    /** false = o celular conectado não é o de Minha loja; null = não dá para saber. */
    sameNumber: boolean | null;
  };
  testMode?: { enabled: boolean; numbers: string[] };
};

export type ConnectMethod = "qrcode" | "code";
export type ConnectResult = { instanceName: string; qrcode: string | null; pairingCode: string | null; status: string };

/** O QR do WhatsApp vence em ~40 s: renovamos antes disso enquanto a pessoa estiver na tela. */
export const QR_REFRESH_MS = 30_000;
/** Depois disso paramos de renovar e oferecemos "Gerar de novo" (evita pedir conexão para sempre com a aba aberta). */
export const CONNECT_WAIT_MS = 3 * 60_000;
export const STATUS_POLL_MS = 3_000;

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";

export function overallBadge(status: BotStatus): { tone: Tone; label: string } {
  if (!status.feature.available) return { tone: "neutral", label: "Indisponível no plano" };
  if (!status.serverConfigured) return { tone: "warning", label: "Aguardando servidor" };
  if (status.connection.state === "open") return { tone: "success", label: "Conectado" };
  if (status.connection.state === "connecting") return { tone: "info", label: "Conectando" };
  return { tone: "danger", label: "Desconectado" };
}

/** "5521999999999" → "(21) 99999-9999"; fora do padrão do Brasil devolve "+dígitos". */
export function formatWhatsappNumber(value: string | null | undefined): string {
  const digits = phoneDigits(value);
  if (!digits) return "";
  const local = digits.startsWith("55") && (digits.length === 12 || digits.length === 13) ? digits.slice(2) : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return `+${digits}`;
}

/** "WZYEH1YY" → "WZYE-H1YY" (é como o WhatsApp mostra o campo). */
export function formatPairingCode(code: string | null | undefined): string {
  const clean = (code ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

/** Número digitado no teste de envio: aceita com ou sem 55 e com máscara. Vazio/curto demais → null. */
export function testDestination(value: string): string | null {
  const digits = phoneDigits(value);
  if (digits.length < 10) return null;
  return withBrazilCountryCode(digits);
}

/** Segundos restantes até a próxima troca do QR (para o "novo código em 12 s"). */
export function secondsUntil(target: number, now: number): number {
  return Math.max(0, Math.ceil((target - now) / 1000));
}
