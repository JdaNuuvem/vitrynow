import { STORE_SETUP_STEPS, type StoreSetupStep } from "@meucardapio/shared-types";

// Assistente da primeira entrada ("Começar"): ordem das telas e a grade simples de horário.
// As regras de documento, CEP e chave PIX ficam em shared-types/storeProfile (a API usa as mesmas).

export type WizardStep = "WELCOME" | StoreSetupStep | "DONE";
export const WIZARD_STEPS: readonly WizardStep[] = ["WELCOME", ...STORE_SETUP_STEPS, "DONE"];

export const STEP_TITLE: Record<StoreSetupStep, string> = {
  STORE: "Sua loja",
  ADDRESS: "Endereço",
  AREA: "Bairros de entrega",
  PAYMENT: "Como receber",
  APPEARANCE: "Aparência",
  HOURS: "Horários e entrega",
};

/** Primeiro passo ainda não feito (para "continuar de onde parou"); tudo feito = tela final. */
export function firstPendingStep(steps: Record<StoreSetupStep, boolean>): WizardStep {
  return STORE_SETUP_STEPS.find((step) => !steps[step]) ?? "DONE";
}

export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
export type Interval = { start: string; end: string };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "9" → "09:00", "18h30" → "18:30", "1830" → "18:30". Texto que não vira hora volta como está (a tela acusa). */
export function normalizeClock(raw: string): string {
  const v = raw.trim().toLowerCase().replace("h", ":").replace(/:$/, "");
  const digits = v.replace(/\D/g, "");
  let h: string, m: string;
  if (v.includes(":")) [h, m] = [v.split(":")[0], v.split(":")[1] || "00"];
  else if (digits.length <= 2) [h, m] = [digits, "00"];
  else [h, m] = [digits.slice(0, -2), digits.slice(-2)];
  const out = `${h.padStart(2, "0")}:${m.padEnd(2, "0")}`;
  return HHMM.test(out) ? out : raw;
}

/**
 * Grade da semana a partir de "dias abertos + abre às + fecha às". Fechar depois da meia-noite (18:00 às 02:00)
 * vira dois pedaços: 18:00–24:00 no dia e 00:00–02:00 no dia seguinte.
 * `null` = hora inválida ou abre e fecha na mesma hora.
 */
export function weekFromSimpleHours(openDays: readonly boolean[], open: string, close: string): Interval[][] | null {
  if (!HHMM.test(open) || !HHMM.test(close) || open === close) return null;
  const week: Interval[][] = Array.from({ length: 7 }, () => []);
  openDays.forEach((isOpen, day) => {
    if (!isOpen) return;
    if (close > open) {
      week[day].push({ start: open, end: close });
      return;
    }
    week[day].push({ start: open, end: "24:00" });
    if (close !== "00:00") week[(day + 1) % 7].push({ start: "00:00", end: close });
  });
  for (const day of week) day.sort((a, b) => a.start.localeCompare(b.start));
  return week;
}
