import type { PlatformRoleName, PlatformTeamLinkResult, PlatformTeamList } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { PlatformChallenge } from "../platformApi";

// Contrato de apps/api/src/routes/platformTeam.ts (só ADMIN). Toda mudança leva a senha de quem faz + o código por e-mail
// (propósito "platform_team") no cabeçalho x-mfa-challenge. Criar a senha pelo link é público (página /plataforma/senha).
export type PasswordLinkResult = { purpose: "invite" | "reset"; expiresAt: string; emailSent: boolean };
export type EnableResult = { ok: true; needsLink: boolean };

const http = new FetchHttpClient();
const team = "/api/platform/team";
const memberPath = (id: string) => `${team}/${encodeURIComponent(id)}`;
const proof = (challengeId: string) => ({ headers: { "x-mfa-challenge": challengeId } });

export const teamApi = {
  list: () => http.get<PlatformTeamList>(team),
  challenge: () => http.post<PlatformChallenge>("/api/platform/mfa/challenge", { purpose: "platform_team" }),
  verify: (challengeId: string, code: string) => http.post("/api/platform/mfa/verify", { challengeId, code }),
  invite: (email: string, role: PlatformRoleName, password: string, challengeId: string) =>
    http.post<PlatformTeamLinkResult>(team, { email, role, password }, proof(challengeId)),
  changeRole: (id: string, role: PlatformRoleName, password: string, challengeId: string) =>
    http.post(`${memberPath(id)}/role`, { role, password }, proof(challengeId)),
  disable: (id: string, reason: string, password: string, challengeId: string) =>
    http.post(`${memberPath(id)}/disable`, { reason, password }, proof(challengeId)),
  enable: (id: string, reason: string, password: string, challengeId: string) =>
    http.post<EnableResult>(`${memberPath(id)}/enable`, { reason, password }, proof(challengeId)),
  resetApp: (id: string, reason: string, password: string, challengeId: string) =>
    http.post(`${memberPath(id)}/reset-2fa`, { reason, password }, proof(challengeId)),
  passwordLink: (id: string, password: string, challengeId: string) =>
    http.post<PasswordLinkResult>(`${memberPath(id)}/password-link`, { password }, proof(challengeId)),
  setPassword: (token: string, password: string) => http.post("/api/platform/auth/password", { token, password }),
};
