import type { TwoFactorAppSetupView, TwoFactorEmailSetupView, TwoFactorRecoveryCodesView, TwoFactorStatusView } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

const http = new FetchHttpClient();

// Verificação em duas etapas da PRÓPRIA conta (dono ou equipe). Tudo que liga, desliga ou troca códigos pede a senha de novo.
export const twoFactorApi = {
  status: () => http.get<TwoFactorStatusView>("/api/account/2fa"),
  startApp: (password: string) => http.post<TwoFactorAppSetupView>("/api/account/2fa/app/start", { password }),
  confirmApp: (code: string) => http.post<TwoFactorRecoveryCodesView>("/api/account/2fa/app/confirm", { code }),
  startEmail: (password: string) => http.post<TwoFactorEmailSetupView>("/api/account/2fa/email/start", { password }),
  confirmEmail: (challengeId: string, code: string) => http.post<TwoFactorRecoveryCodesView>("/api/account/2fa/email/confirm", { challengeId, code }),
  disable: (password: string) => http.post<TwoFactorStatusView>("/api/account/2fa/disable", { password }),
  newCodes: (password: string) => http.post<TwoFactorRecoveryCodesView>("/api/account/2fa/recovery-codes", { password }),
};
