import type { LoginResult, LoginTwoFactorInput } from "@meucardapio/shared-types";
import type { HttpResult, RequestOptions } from "../http/HttpClient";

// Quem está logado (GET /auth/me). O papel só serve para esconder o que o servidor já recusaria (WEB-24);
// a barreira de verdade continua sendo a API.
// SSOT D4: papéis do painel vêm de shared-types (os mesmos da API).
export type { PanelRole } from "@meucardapio/shared-types/constants";
import type { PanelRole } from "@meucardapio/shared-types/constants";
export type CurrentUser = { userId: string; storeId: string; role: PanelRole; areas?: string[]; staffFunction?: string | null };

export interface AuthGateway {
  me(): Promise<HttpResult<{ user: CurrentUser }>>;
  /** Com a verificação em duas etapas ligada, a resposta traz `twoFactorRequired` e o ticket da segunda etapa (sem sessão ainda). */
  login(email: string, password: string): Promise<HttpResult<LoginResult>>;
  /** Segunda etapa: código do app, do e-mail ou de recuperação. Certo = sessão aberta. */
  loginSecondStep(input: LoginTwoFactorInput): Promise<HttpResult<LoginResult>>;
  /** "Receber o código por e-mail" na segunda etapa. */
  loginEmailCode(ticket: string): Promise<HttpResult<{ sent: boolean; maskedEmail: string }>>;
  logout(): Promise<HttpResult<unknown>>;
  /** Encerra a sessão em TODOS os aparelhos (sobe a versão da sessão); este aparelho recebe uma sessão nova e segue logado. */
  logoutAll(): Promise<HttpResult<{ ok: true }>>;
  changePassword(currentPassword: string, newPassword: string, options?: RequestOptions): Promise<HttpResult<unknown>>;
  forgotPassword(email: string): Promise<HttpResult<unknown>>;
  // SEC-29 parte 2 (ST-67): `email` é o e-mail DIGITADO pela pessoa; o servidor compara com o da conta do token (trim e caixa, tempo
  // constante) e recusa com o MESMO erro de token inválido, sem consumir o token, se não bater.
  resetPassword(token: string, newPassword: string, email: string): Promise<HttpResult<unknown>>;
  // SEC-29 / ST-63: confere o token SEM consumi-lo e devolve o e-mail mascarado ("m***@gmail.com"). Inválido, vencido, usado e
  // malformado dão o MESMO `{ valid: false }`; o corpo nunca traz id, loja nem papel.
  inspectResetToken(token: string): Promise<HttpResult<{ valid: boolean; email?: string }>>;
}
