import { announceErrorFix } from "@/features/onboarding/ErrorFixToast";
import { API_URL } from "@/lib/api";

// Chamadas do painel do robô a /api/store/whatsapp/bot* (a API é outra origem: caminho relativo daria 404).
export type ApiResult<T> = { ok: boolean; status: number; data?: T; error?: string; code?: string };

export async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  // Caminho relativo iria para o servidor do site (404): a API é outra origem.
  const response = await fetch(`${API_URL}${url}`, {
    credentials: "include",
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...(init.headers ?? {}) } : undefined,
  });
  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = typeof payload?.error === "string" ? payload.error : "Não foi possível falar com o servidor. Tente de novo.";
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    announceErrorFix(code, error); // "Como resolver" (ex.: plano vencido), igual ao resto do painel
    return { ok: false, status: response.status, error, code };
  }
  return { ok: true, status: response.status, data: payload as T };
}
