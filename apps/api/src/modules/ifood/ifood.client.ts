// Cliente da Merchant API do iFood (app CENTRALIZADO: grant client_credentials, sem refresh token).
// Docs: developer.ifood.com.br › Authentication / Events / Order. Só HTTPS; o token vale `expiresIn` segundos (renovamos
// só quando vence ou quando a API responde 401: a homologação reprova quem pede token antes da hora).
import { IFOOD_ENABLED } from "@meucardapio/shared-types";

export type IfoodConfig = { baseUrl: string; clientId: string; clientSecret: string };

/** null = iFood desligado: chave `IFOOD_ENABLED` (shared-types) em false OU sem as credenciais. */
export function ifoodConfig(env: NodeJS.ProcessEnv = process.env, enabled: boolean = IFOOD_ENABLED): IfoodConfig | null {
  if (!enabled) return null;
  const clientId = env.IFOOD_CLIENT_ID?.trim();
  const clientSecret = env.IFOOD_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { baseUrl: (env.IFOOD_API_URL?.trim() || "https://merchant-api.ifood.com.br").replace(/\/+$/, ""), clientId, clientSecret };
}

export type IfoodEventPayload = {
  id: string;
  code: string;
  fullCode: string;
  orderId: string;
  merchantId: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
};

export type IfoodAction = "confirm" | "startPreparation" | "readyToPickup" | "dispatch" | "requestCancellation";

export class IfoodHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly path: string,
  ) {
    super(`iFood ${path} respondeu ${status}`);
  }
}

type Fetch = typeof fetch;

/** Limite do header x-polling-merchants (docs: no máximo 100 por requisição). */
export const POLLING_MERCHANTS_PER_REQUEST = 100;

export class IfoodClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly config: IfoodConfig,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private async accessToken(force = false): Promise<string> {
    if (!force && this.token && this.token.expiresAt > this.now()) return this.token.value;
    const body = new URLSearchParams({ grantType: "client_credentials", clientId: this.config.clientId, clientSecret: this.config.clientSecret });
    const res = await this.fetchImpl(`${this.config.baseUrl}/authentication/v1.0/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: body.toString(),
    });
    const text = await res.text();
    if (!res.ok) throw new IfoodHttpError(res.status, text.slice(0, 500), "/oauth/token");
    const json = JSON.parse(text) as { accessToken: string; expiresIn: number };
    // Margem de 60 s para o relógio: o token não pode vencer no meio de uma chamada.
    this.token = { value: json.accessToken, expiresAt: this.now() + Math.max(60, json.expiresIn - 60) * 1000 };
    return json.accessToken;
  }

  private async request(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; text: string }> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.accessToken(attempt > 0);
      const res = await this.fetchImpl(`${this.config.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
          ...opts.headers,
        },
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
      const text = await res.text();
      if (res.status === 401 && attempt === 0) {
        this.token = null; // token vencido/revogado: pede outro UMA vez
        continue;
      }
      if (res.status >= 400) throw new IfoodHttpError(res.status, text.slice(0, 500), path);
      return { status: res.status, text };
    }
    throw new IfoodHttpError(401, "", path);
  }

  /** GET /events:polling — só eventos ainda sem ACK. 204 = nada novo. */
  async poll(merchantIds: readonly string[]): Promise<IfoodEventPayload[]> {
    if (merchantIds.length === 0) return [];
    if (merchantIds.length > POLLING_MERCHANTS_PER_REQUEST) throw new Error("poll: no máximo 100 lojas por requisição");
    const res = await this.request("GET", "/events/v1.0/events:polling?categories=ALL", { headers: { "x-polling-merchants": merchantIds.join(",") } });
    if (res.status === 204 || !res.text) return [];
    return JSON.parse(res.text) as IfoodEventPayload[];
  }

  /** POST /events/acknowledgment — no máximo 2000 ids por chamada (critério de homologação). */
  async acknowledge(eventIds: readonly string[]): Promise<void> {
    for (let i = 0; i < eventIds.length; i += 2000) {
      await this.request("POST", "/events/v1.0/events/acknowledgment", { body: eventIds.slice(i, i + 2000).map((id) => ({ id })) });
    }
  }

  /** GET /orders/{id}. 404 logo depois do PLACED é normal (os detalhes chegam depois): quem chama tenta de novo. */
  async orderDetails(orderId: string): Promise<unknown | null> {
    try {
      const res = await this.request("GET", `/order/v1.0/orders/${encodeURIComponent(orderId)}`);
      return JSON.parse(res.text) as unknown;
    } catch (error) {
      if (error instanceof IfoodHttpError && error.status === 404) return null;
      throw error;
    }
  }

  async cancellationReasons(orderId: string): Promise<Array<{ cancelCodeId: string; description: string }>> {
    const res = await this.request("GET", `/order/v1.0/orders/${encodeURIComponent(orderId)}/cancellationReasons`);
    if (res.status === 204 || !res.text) return [];
    const json = JSON.parse(res.text) as unknown;
    const list = Array.isArray(json) ? json : ((json as { reasons?: unknown[] }).reasons ?? []);
    return list.map((r) => {
      const row = r as { cancelCodeId?: string; code?: string; description?: string };
      return { cancelCodeId: String(row.cancelCodeId ?? row.code ?? ""), description: String(row.description ?? "") };
    });
  }

  /** Ações de status. Respondem 202: o resultado chega depois como evento (CONFIRMED, CANCELLED, CANCELLATION_REQUEST_FAILED…). */
  async action(orderId: string, action: IfoodAction, body?: unknown): Promise<void> {
    await this.request("POST", `/order/v1.0/orders/${encodeURIComponent(orderId)}/${action}`, body === undefined ? {} : { body });
  }

  async merchants(): Promise<Array<{ id: string; name: string }>> {
    const res = await this.request("GET", "/merchant/v1.0/merchants");
    if (!res.text) return [];
    return (JSON.parse(res.text) as Array<{ id: string; name: string }>).map((m) => ({ id: m.id, name: m.name }));
  }
}

let shared: IfoodClient | null | undefined;
/** Cliente único do processo (o token é reaproveitado entre jobs e rotas). null = iFood não configurado. */
export function ifoodClient(): IfoodClient | null {
  if (shared === undefined) {
    const config = ifoodConfig();
    shared = config ? new IfoodClient(config) : null;
  }
  return shared;
}
/** Só testes. */
export function setIfoodClientForTests(client: IfoodClient | null | undefined) {
  shared = client;
}
