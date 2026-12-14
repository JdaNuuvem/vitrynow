import type { PlatformAuditPage } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { AuditFilters } from "./auditModel";

// Contrato de GET /api/platform/audit (apps/api/src/routes/platformAuditLog.ts). Só a equipe ADMIN; abrir também fica registrado.
const http = new FetchHttpClient();

export const auditApi = {
  list: ({ kind, action, adminId, storeId, from, to, page }: AuditFilters) => {
    const params = new URLSearchParams({ kind, page: String(page) });
    if (action) params.set("action", action);
    if (adminId) params.set("adminId", adminId);
    if (storeId) params.set("storeId", storeId);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return http.get<PlatformAuditPage>(`/api/platform/audit?${params}`);
  },
};
