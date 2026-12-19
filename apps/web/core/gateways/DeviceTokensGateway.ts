import type { HttpResult, RequestOptions } from "../http/HttpClient";
import type { DeviceToken } from "../domain/deviceTokens";

export interface DeviceTokensGateway {
  list(): Promise<HttpResult<{ tokens: DeviceToken[] }>>;
  create(label?: string, options?: RequestOptions): Promise<HttpResult<{ token: DeviceToken }>>;
  /** Login do programa da impressora: o dono autoriza e recebe um código de uso único (a chave vai direto para o programa). */
  authorizeLink(input: { challenge: string; label?: string; replaceTokenId?: string }, options?: RequestOptions): Promise<HttpResult<{ code: string; expiresAt: string }>>;
  revoke(id: string, options?: RequestOptions): Promise<HttpResult<unknown>>;
}
