import { DEFAULT_STORE_TIMEZONE } from "@/shared/format/storeTime";

// FACIL: o dono escreve a hora como fala ("11h", "9", "9:30", "11h30", "1130") e o campo vira "HH:MM" ao sair dele.
// O que não der para entender fica como está (o próprio campo avisa o formato).
export function normalizeTime(raw: string): string {
  const value = raw.trim().toLowerCase().replace(/\s+/g, "");
  const match = /^(\d{1,2})(?:[:h.](\d{2})?)?h?$/.exec(value) ?? /^(\d{2})(\d{2})$/.exec(value);
  if (!match) return raw;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes > 0)) return raw;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Fuso em palavras: o dono conhece "horário de Brasília", não o nome técnico do fuso (IANA). */
export function timezoneLabel(timezone: string): string {
  const known: Record<string, string> = {
    [DEFAULT_STORE_TIMEZONE]: "horário de Brasília",
    "America/Manaus": "horário do Amazonas",
    "America/Cuiaba": "horário de Mato Grosso",
    "America/Campo_Grande": "horário de Mato Grosso do Sul",
    "America/Porto_Velho": "horário de Rondônia",
    "America/Boa_Vista": "horário de Roraima",
    "America/Rio_Branco": "horário do Acre",
    "America/Noronha": "horário de Fernando de Noronha",
    "America/Fortaleza": "horário de Brasília",
    "America/Recife": "horário de Brasília",
    "America/Bahia": "horário de Brasília",
    "America/Belem": "horário de Brasília",
  };
  return known[timezone] ?? `fuso ${timezone}`;
}
