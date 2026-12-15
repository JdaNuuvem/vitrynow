import type { PlatformGrantCourtesyInput, PlatformManualPaymentInput, PlatformPlanOption, PlatformSubscriptionPayment } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { PlatformChallenge } from "../platformApi";

// Contrato de apps/api/src/routes/platformBilling.ts (só ADMIN): planos, pagamento manual e cortesia (senha + código), trocar plano, cancelar e desfazer.
export type ManualPaymentDraft = Omit<PlatformManualPaymentInput, "password" | "idempotencyKey">;
export type CourtesyDraft = Omit<PlatformGrantCourtesyInput, "password">;
export type ManualPaymentResult = { payment: PlatformSubscriptionPayment; currentPeriodEnd?: string | null; idempotent?: boolean };

const http = new FetchHttpClient();
const subscriptionPath = (storeId: string) => `/api/platform/stores/${encodeURIComponent(storeId)}/subscription`;

export const billingApi = {
  plans: () => http.get<{ plans: PlatformPlanOption[] }>("/api/platform/plans"),
  challenge: () => http.post<PlatformChallenge>("/api/platform/mfa/challenge", { purpose: "platform_billing" }),
  verify: (challengeId: string, code: string) => http.post("/api/platform/mfa/verify", { challengeId, code }),
  registerPayment: (storeId: string, draft: ManualPaymentDraft, idempotencyKey: string, password: string, challengeId: string) =>
    http.post<ManualPaymentResult>(`${subscriptionPath(storeId)}/payments`, { ...draft, idempotencyKey, password }, { headers: { "x-mfa-challenge": challengeId } }),
  grantCourtesy: (storeId: string, draft: CourtesyDraft, password: string, challengeId: string) =>
    http.post<{ ok: true; planCode: string; currentPeriodEnd: string }>(`${subscriptionPath(storeId)}/courtesy`, { ...draft, password }, { headers: { "x-mfa-challenge": challengeId } }),
  changePlan: (storeId: string, planCode: string, reason: string) => http.post(`${subscriptionPath(storeId)}/plan`, { planCode, reason }),
  cancel: (storeId: string, reason: string) => http.post(`${subscriptionPath(storeId)}/cancel`, { reason }),
  resume: (storeId: string, reason: string) => http.post(`${subscriptionPath(storeId)}/resume`, { reason }),
};
