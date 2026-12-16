import { errorMessages } from "@meucardapio/shared-types/errors";
import { catalogMessage } from "@/shared/errors/catalogMessage";

// A19: o login separava só 429 do resto, e servidor ocupado, fora do ar ou sem internet aparecia como "E-mail ou senha inválidos".
// Só 401 (e 400, e-mail em formato inválido) é senha errada; o resto diz o que aconteceu.
export const INVALID_CREDENTIALS_MESSAGE = "E-mail ou senha inválidos.";
export const SERVER_UNAVAILABLE_MESSAGE = "Não conseguimos falar com o servidor agora. Confira a internet e tente de novo em instantes.";
const TOO_MANY_FALLBACK = errorMessages.RATE_LIMITED.message; // fonte única (SSOT D6)

export type LoginFailure = { status: number; error?: string; code?: string };

export function loginErrorMessage(failure: LoginFailure | null): string {
  if (!failure) return SERVER_UNAVAILABLE_MESSAGE; // a chamada nem completou (rede)
  if (failure.status === 401 || failure.status === 400) return INVALID_CREDENTIALS_MESSAGE;
  if (failure.status === 429) return catalogMessage(failure.code) ?? failure.error ?? TOO_MANY_FALLBACK;
  if (failure.status === 0 || failure.status >= 500) return catalogMessage(failure.code) ?? SERVER_UNAVAILABLE_MESSAGE;
  return failure.error || SERVER_UNAVAILABLE_MESSAGE;
}

// Segunda etapa: com o ticket vencido ou trancado não há código que sirva; a pessoa volta para a senha (e não fica presa na etapa).
export const TICKET_DEAD_CODES: readonly string[] = ["TWO_FACTOR_TICKET_EXPIRED", "TWO_FACTOR_LOCKED"];
export const ticketIsDead = (code?: string) => !!code && TICKET_DEAD_CODES.includes(code);
