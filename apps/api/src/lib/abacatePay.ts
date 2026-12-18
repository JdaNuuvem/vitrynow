import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaymentStatus } from "@meucardapio/db";

// ABACATEPAY: cobranças da PLATAFORMA (a Vitry cobrando as lojas): mensalidade do plano, créditos de prato 3D e o que mais a
// plataforma vender. O Mercado Pago fica só para as LOJAS cobrarem os clientes delas (Pix e cartão no cardápio).
// API v2, Pix transparente: POST /transparents/create e GET /transparents/check (https://docs.abacatepay.com).
// O ambiente (teste ou produção) vem da CHAVE (ABACATEPAY_API_KEY), não da URL; com chave de teste, a cobrança nasce `devMode`.

const BASE_URL = "https://api.abacatepay.com/v2";
const TIMEOUT_MS = 15_000;

/** Chave pública e global da AbacatePay para a assinatura HMAC do corpo do webhook (publicada na documentação, igual para todas as contas;
 * prova a integridade do corpo, não a origem: a origem quem prova é o `webhookSecret`). Sobrescrevível caso a AbacatePay a troque. */
const ABACATEPAY_SIGNATURE_PUBLIC_KEY_DOCS =
  "t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9";

export const abacatePayConfigured = (env: NodeJS.ProcessEnv = process.env) => Boolean(env.ABACATEPAY_API_KEY?.trim());

export class AbacatePayError extends Error {
  constructor(readonly status: number | null, message: string) {
    super(message);
    this.name = "AbacatePayError";
  }
}

export type PlatformPixInput = {
  /** Nosso id (assinatura ou compra): vira o `externalId`. Repetir com Pix pendente devolve o MESMO Pix (sem segunda cobrança). */
  externalId: string;
  amountCents: number;
  description: string;
  expiresInSeconds: number;
  metadata?: Record<string, string>;
};

export type PlatformPix = {
  providerPaymentId: string;
  status: string;
  pixQrCode: string;
  /** Só o base64 da imagem (sem o prefixo `data:`), como as telas já esperam. */
  pixQrCodeBase64: string | null;
  expiresAt: Date | null;
};

type Envelope<T> = { data: T | null; success?: boolean; error: string | null };

async function call<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }, env: NodeJS.ProcessEnv): Promise<T> {
  const key = env.ABACATEPAY_API_KEY?.trim();
  if (!key) throw new AbacatePayError(null, "ABACATEPAY_API_KEY não configurada");
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new AbacatePayError(null, "AbacatePay fora do ar ou sem resposta");
  }
  const payload = (await response.json().catch(() => null)) as Envelope<T> | null;
  // Nunca a mensagem crua do provedor no erro (pode ecoar dados): só o status HTTP e um texto nosso.
  if (!response.ok || !payload || payload.error || payload.data == null) throw new AbacatePayError(response.status, `AbacatePay recusou a chamada (HTTP ${response.status})`);
  return payload.data;
}

// A AbacatePay recusa emoji e alguns caracteres especiais na descrição (até 140): fica só o texto comum.
export function safeDescription(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[—–]/g, "-")
    .replace(/[^\p{L}\p{N} .,:;()#/+\-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

const stripDataUri = (value: string | null | undefined) => (value ? value.replace(/^data:image\/[a-z]+;base64,/i, "") : null);

export async function createPlatformPix(input: PlatformPixInput, env: NodeJS.ProcessEnv = process.env): Promise<PlatformPix> {
  const data = await call<{ id: string; status: string; brCode: string; brCodeBase64?: string | null; expiresAt?: string | null }>(
    "/transparents/create",
    {
      method: "POST",
      body: {
        method: "PIX",
        data: {
          amount: input.amountCents,
          description: safeDescription(input.description),
          expiresIn: Math.max(300, Math.round(input.expiresInSeconds)),
          externalId: input.externalId,
          ...(input.metadata ? { metadata: input.metadata } : {}),
        },
      },
    },
    env,
  );
  return {
    providerPaymentId: data.id,
    status: data.status,
    pixQrCode: data.brCode,
    pixQrCodeBase64: stripDataUri(data.brCodeBase64),
    expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
  };
}

/** Estado atual do Pix na AbacatePay. O webhook só ACORDA a conferência: o estado vale o que esta consulta disser. */
export async function checkPlatformPix(id: string, env: NodeJS.ProcessEnv = process.env): Promise<{ id: string; status: string }> {
  const data = await call<{ id: string; status: string }>(`/transparents/check?id=${encodeURIComponent(id)}`, { method: "GET" }, env);
  return { id: data.id, status: data.status };
}

/** Estado da AbacatePay no nosso. `null` = desconhecido (não aplica nada; fica para a próxima conferência). */
export function mapAbacateStatus(status: string | null | undefined): PaymentStatus | null {
  switch (status) {
    case "PENDING":
      return "PENDENTE";
    case "PAID":
    case "APPROVED":
      return "APROVADO";
    case "EXPIRED":
      return "EXPIRADO";
    case "CANCELLED":
      return "CANCELADO";
    case "FAILED":
      return "REJEITADO";
    case "REFUNDED":
      return "REEMBOLSADO";
    case "UNDER_DISPUTE":
      return "CONTESTADO";
    default:
      return null;
  }
}

const safeEqual = (a: string, b: string) => {
  const A = Buffer.from(a, "utf8");
  const B = Buffer.from(b, "utf8");
  return A.length === B.length && timingSafeEqual(A, B);
};

/**
 * Os DOIS mecanismos que a AbacatePay manda usar: o `webhookSecret` (na URL cadastrada, ou no cabeçalho X-Webhook-Secret) prova a ORIGEM;
 * a assinatura HMAC-SHA256 (base64) do corpo CRU, no X-Webhook-Signature, prova que o corpo não foi alterado. Sem segredo configurado, recusa tudo.
 */
export function verifyAbacateWebhook(
  input: { rawBody: string; signature: string | undefined; secret: string | undefined },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const expectedSecret = env.ABACATEPAY_WEBHOOK_SECRET?.trim();
  if (!expectedSecret || !input.secret || !safeEqual(input.secret, expectedSecret)) return false;
  if (!input.signature) return false;
  const key = env.ABACATEPAY_SIGNATURE_PUBLIC_KEY?.trim() || ABACATEPAY_SIGNATURE_PUBLIC_KEY_DOCS;
  const expected = createHmac("sha256", key).update(input.rawBody).digest("base64");
  return safeEqual(expected, input.signature.trim());
}

/** Só para testes: assina um corpo como a AbacatePay faria. */
export function signAbacateBody(rawBody: string, env: NodeJS.ProcessEnv = process.env): string {
  const key = env.ABACATEPAY_SIGNATURE_PUBLIC_KEY?.trim() || ABACATEPAY_SIGNATURE_PUBLIC_KEY_DOCS;
  return createHmac("sha256", key).update(rawBody).digest("base64");
}
