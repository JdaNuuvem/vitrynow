import type { CepLookupView, StoreProfileView, UpdateStoreProfileInput } from "@meucardapio/shared-types";
import { FetchHttpClient } from "@/core/http/FetchHttpClient";
import type { Interval } from "./setupWizard";

const http = new FetchHttpClient();

export type StoredSchedule = { week: Interval[][]; exceptions: { date: string; closed: boolean; intervals?: Interval[] }[]; cutoffMinutes: number };
type HoursView = { hours: { schedule: StoredSchedule | null } };

// Rotas do assistente (perfil da loja, CEP e horário). Nome, WhatsApp, aparência e entrega usam o useConta de sempre.
export const profileApi = {
  get: () => http.get<StoreProfileView>("/api/store/profile"),
  save: (body: UpdateStoreProfileInput) => http.post<StoreProfileView>("/api/store/profile", body),
  markSeen: () => http.post<StoreProfileView>("/api/store/profile/wizard-seen", {}),
  cep: (cep: string) => http.get<CepLookupView>(`/api/cep/${cep}`),
  hours: () => http.get<HoursView>("/api/store/hours"),
  /** Troca só a semana: feriados e o "para de aceitar X min antes" de uma grade que já existia ficam como estavam. */
  saveWeek: (week: Interval[][], previous: StoredSchedule | null) =>
    http.post<HoursView>("/api/store/hours", { schedule: { week, exceptions: previous?.exceptions ?? [], cutoffMinutes: previous?.cutoffMinutes ?? 0 } }),
};
