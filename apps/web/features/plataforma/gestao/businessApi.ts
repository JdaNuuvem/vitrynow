import type { BusinessGroup, PlatformAccountsPage, PlatformBusinessOverview } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";

// Contrato de GET /api/platform/business e /business/accounts (apps/api/src/routes/platformBusiness.ts). Só a equipe ADMIN.
export type AccountsQuery = { group: BusinessGroup; dueDays: number; q: string; page: number };

const http = new FetchHttpClient();
export const businessApi = {
  overview: (dueDays: number) => http.get<PlatformBusinessOverview>(`/api/platform/business?dueDays=${dueDays}`),
  accounts: ({ group, dueDays, q, page }: AccountsQuery) => {
    const params = new URLSearchParams({ group, dueDays: String(dueDays), page: String(page) });
    if (q) params.set("q", q);
    return http.get<PlatformAccountsPage>(`/api/platform/business/accounts?${params}`);
  },
};
