import { BUSINESS_GROUPS, type BusinessGroup, type BusinessSituation, type PlatformAccountRow, type PlatformBusinessOverview } from "@meucardapio/shared-types";
import { whatsappHref } from "@/shared/format/phone";
import { DEFAULT_STORE_TIMEZONE } from "@/shared/format/storeTime";

// GESTÃO (/plataforma/gestao): só exibição. A situação de cada loja vem pronta da API; aqui ficam rótulos, textos e contas de tela.

export type ChipLevel = "ok" | "warn" | "fail" | "idle" | "note";

export const SITUATION_LABEL: Record<BusinessSituation, string> = {
  paying: "Em dia",
  due_soon: "Vence em breve",
  canceling: "Cancelou (período pago corre)",
  overdue: "Devendo",
  suspended: "Suspensa por falta de pagamento",
  trial: "Em teste",
  trial_ending: "Teste acabando",
  trial_expired: "Teste acabou",
  churned: "Saiu",
  blocked: "Bloqueada pela plataforma",
};

/** Cor de situação SEMPRE com ícone e texto (o chip). */
export const SITUATION_LEVEL: Record<BusinessSituation, ChipLevel> = {
  paying: "ok",
  due_soon: "warn",
  canceling: "warn",
  overdue: "fail",
  suspended: "fail",
  trial: "note",
  trial_ending: "warn",
  trial_expired: "idle",
  churned: "idle",
  blocked: "fail",
};

/** Ordem de leitura: o que pede ação primeiro. */
export const SITUATION_ORDER: readonly BusinessSituation[] = [
  "overdue", "suspended", "due_soon", "trial_ending", "canceling", "paying", "trial", "trial_expired", "churned", "blocked",
];

export const GROUP_LABEL: Record<BusinessGroup, string> = {
  overdue: "Devendo",
  due_soon: "Perto de vencer",
  trial: "Em teste",
  paying: "Pagantes",
  inactive: "Inativas",
  blocked: "Bloqueadas",
  all: "Todas",
};

export function groupHint(group: BusinessGroup, dueDays: number): string {
  switch (group) {
    case "overdue": return "Venceram e não pagaram. Até 7 dias ficam em Consulta (ainda podem pagar); depois, a loja é suspensa. Mais antigas primeiro.";
    case "due_soon": return `Pagantes que vencem e testes que acabam em até ${dueDays} ${dueDays === 1 ? "dia" : "dias"}. Mais próximas primeiro.`;
    case "trial": return "Lojas no período de teste. As que acabam primeiro aparecem antes.";
    case "paying": return "Pagam a assinatura, incluindo quem cancelou e ainda tem período pago.";
    case "inactive": return "Teste acabou sem assinar, ou saíram (cancelaram e venceram). Mais recentes primeiro.";
    case "blocked": return "Suspensas à mão pela equipe da plataforma.";
    case "all": return "Todas as lojas, em ordem alfabética.";
  }
}

/** Quantas lojas há em cada aba, a partir da contagem por situação (a mesma regra da API: BUSINESS_GROUPS). */
export function groupCounts(counts: PlatformBusinessOverview["counts"]): Record<BusinessGroup, number> {
  return Object.fromEntries(
    (Object.keys(BUSINESS_GROUPS) as BusinessGroup[]).map((group) => [group, BUSINESS_GROUPS[group].reduce((sum, s) => sum + counts[s], 0)]),
  ) as Record<BusinessGroup, number>;
}

// Back-office: várias lojas, sem "loja aberta" — datas no fuso padrão da operação (o mesmo de PlatformUi).
const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: DEFAULT_STORE_TIMEZONE });
const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: DEFAULT_STORE_TIMEZONE });
export const formatDay = (iso: string | null) => (iso ? day.format(new Date(iso)) : "—");
export const formatClock = (iso: string) => clock.format(new Date(iso));
export const formatCount = (n: number) => n.toLocaleString("pt-BR");

export function formatRate(rate: number | null): string {
  return rate === null ? "—" : `${(rate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
}

export function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTHS_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** "2026-12" → "dez/26". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1] ?? m}/${y.slice(2)}`;
}
/** "2026-12" → "dezembro de 2026". */
export function monthLong(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS_LONG[Number(m) - 1] ?? m} de ${y}`;
}

/** Variação contra o período anterior, em texto (sem cor): "↑ 12% vs nov/26". Sem base no anterior: null. */
export function deltaText(current: number, previous: number, previousLabel: string): string | null {
  if (previous <= 0) return null;
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return `igual a ${previousLabel}`;
  return `${change > 0 ? "↑" : "↓"} ${Math.abs(change).toLocaleString("pt-BR")}% vs ${previousLabel}`;
}

export function relativeDays(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "hoje";
  const n = Math.abs(days);
  return days > 0 ? `em ${plural(n, "dia", "dias")}` : `há ${plural(n, "dia", "dias")}`;
}

/** O que a data de vencimento quer dizer em cada situação. */
export function dueCaption(row: Pick<PlatformAccountRow, "situation" | "daysToDue">): string {
  if (row.daysToDue === null) return "";
  const rel = relativeDays(row.daysToDue);
  const future = row.daysToDue >= 0;
  switch (row.situation) {
    case "trial":
    case "trial_ending": return `teste acaba ${rel}`;
    case "trial_expired": return `teste acabou ${rel}`;
    case "canceling": return `acesso pago acaba ${rel}`;
    case "churned": return `saiu ${rel}`;
    default: return future ? `vence ${rel}` : `venceu ${rel}`;
  }
}

/** Mensagem pronta para o contato no WhatsApp (a pessoa ainda revisa antes de enviar). */
export function contactMessage(row: Pick<PlatformAccountRow, "name" | "situation" | "dueAt">): string {
  const hello = `Olá! Aqui é da equipe Vitry, sobre a loja ${row.name}.`;
  const when = formatDay(row.dueAt);
  switch (row.situation) {
    case "overdue":
    case "suspended": return `${hello} A assinatura venceu em ${when}. Podemos ajudar com a renovação?`;
    case "due_soon": return `${hello} A assinatura vence em ${when}. Qualquer dúvida, estamos por aqui.`;
    case "trial_ending": return `${hello} O período de teste termina em ${when}. Quer ajuda para escolher o plano?`;
    case "trial_expired":
    case "churned": return `${hello} Sentimos sua falta! Quer ajuda para voltar a vender pelo Vitry?`;
    default: return hello;
  }
}

export const contactHref = (row: PlatformAccountRow) => whatsappHref(row.whatsapp, contactMessage(row));

/** Topo "redondo" da escala do gráfico (1; 1,5; 2; 2,5; 3; 4; 5; 6; 8 × 10ⁿ), para a grade cair em valores legíveis sem sobrar muito espaço. */
export function niceMax(value: number): number {
  if (value <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
}
