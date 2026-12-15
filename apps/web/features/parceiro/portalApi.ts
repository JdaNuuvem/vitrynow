import type { PartnerPortalSession, PartnerPortalView } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

// PORTAL DO PARCEIRO (/parceiro): sessão própria (cookie mc_partner_session), separada do painel da loja e do back-office.

export type PartnerChallenge = { challengeId: string; maskedEmail: string };

const http = new FetchHttpClient();
const api = "/api/partner";

export const portalApi = {
  /** Senha certa ainda não abre a sessão: manda um código por e-mail. */
  login: (email: string, password: string) => http.post<PartnerChallenge>(`${api}/auth/login`, { email, password }),
  verify: (challengeId: string, code: string) => http.post<{ ok: true }>(`${api}/auth/verify`, { challengeId, code }),
  logout: () => http.post(`${api}/auth/logout`),
  /** Link do convite ou de senha nova (token do fragmento #token=…). Não abre sessão. */
  setPassword: (token: string, password: string) => http.post<{ ok: true }>(`${api}/auth/password`, { token, password }),
  /** Sempre a mesma resposta, tenha ou não acesso o e-mail. */
  forgot: (email: string) => http.post<{ ok: true }>(`${api}/auth/forgot`, { email }),
  me: () => http.get<PartnerPortalSession>(`${api}/me`),
  portal: () => http.get<PartnerPortalView>(`${api}/portal`),
  /** "" tira o telefone. A chave Pix só a equipe muda. */
  phone: (phone: string) => http.post<{ phone: string | null }>(`${api}/phone`, { phone }),
};
