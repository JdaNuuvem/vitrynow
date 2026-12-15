import type {
  PlatformImplementationPayment,
  PlatformImplementationPaymentInput,
  PlatformPartnerDetail,
  PlatformPartnerList,
  PlatformPartnerPayout,
  PlatformPartnerPayoutInput,
  PlatformPartnerSummary,
  PlatformStorePartner,
} from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { PlatformChallenge } from "../platformApi";

// Contrato de apps/api/src/routes/platformPartners.ts (só ADMIN). Toda escrita leva a senha no corpo e o comprovante do código por e-mail no
// cabeçalho `x-mfa-challenge` ("platform_partner"; a taxa de implementação usa "platform_billing", como o pagamento manual).
export type PartnerFields = { name: string; email: string; phone?: string; pixKey?: string; note?: string };
export type ImplementationDraft = Omit<PlatformImplementationPaymentInput, "password" | "idempotencyKey">;
export type PayoutDraft = Omit<PlatformPartnerPayoutInput, "password" | "idempotencyKey">;
export type ReauthPurpose = "platform_partner" | "platform_billing";
/** Convite (sem senha ainda) ou link de senha nova (já tem acesso) do portal do parceiro. */
export type PortalAccessResult = { purpose: "invite" | "reset"; expiresAt: string; emailSent: boolean };

const http = new FetchHttpClient();
const partnerPath = (id: string) => `/api/platform/partners/${encodeURIComponent(id)}`;
const storePath = (id: string) => `/api/platform/stores/${encodeURIComponent(id)}`;
const proofHeader = (challengeId: string) => ({ headers: { "x-mfa-challenge": challengeId } });

export const partnersApi = {
  list: () => http.get<PlatformPartnerList>("/api/platform/partners"),
  detail: (id: string) => http.get<PlatformPartnerDetail>(partnerPath(id)),
  storePartner: (storeId: string) => http.get<PlatformStorePartner>(`${storePath(storeId)}/partner`),
  challenge: (purpose: ReauthPurpose) => http.post<PlatformChallenge>("/api/platform/mfa/challenge", { purpose }),
  verify: (challengeId: string, code: string) => http.post("/api/platform/mfa/verify", { challengeId, code }),
  create: (fields: PartnerFields & { code?: string }, password: string, challengeId: string) =>
    http.post<{ partner: PlatformPartnerSummary }>("/api/platform/partners", { ...fields, password }, proofHeader(challengeId)),
  update: (id: string, fields: PartnerFields, password: string, challengeId: string) =>
    http.post<{ partner: PlatformPartnerSummary }>(`${partnerPath(id)}/update`, { ...fields, password }, proofHeader(challengeId)),
  setStatus: (id: string, action: "disable" | "enable", reason: string, password: string, challengeId: string) =>
    http.post(`${partnerPath(id)}/${action}`, { reason, password }, proofHeader(challengeId)),
  payout: (id: string, draft: PayoutDraft, idempotencyKey: string, password: string, challengeId: string) =>
    http.post<{ payout: PlatformPartnerPayout; idempotent?: boolean }>(`${partnerPath(id)}/payouts`, { ...draft, idempotencyKey, password }, proofHeader(challengeId)),
  linkStore: (storeId: string, partnerId: string | null, reason: string, password: string, challengeId: string) =>
    http.post(`${storePath(storeId)}/partner`, { partnerId, reason, password }, proofHeader(challengeId)),
  portalAccess: (id: string, password: string, challengeId: string) =>
    http.post<PortalAccessResult>(`${partnerPath(id)}/portal-access`, { password }, proofHeader(challengeId)),
  portalRevoke: (id: string, reason: string, password: string, challengeId: string) =>
    http.post(`${partnerPath(id)}/portal-revoke`, { reason, password }, proofHeader(challengeId)),
  implementation: (storeId: string, draft: ImplementationDraft, idempotencyKey: string, password: string, challengeId: string) =>
    http.post<{ payment: PlatformImplementationPayment; idempotent?: boolean }>(
      `${storePath(storeId)}/implementation-payments`, { ...draft, idempotencyKey, password }, proofHeader(challengeId)),
};
