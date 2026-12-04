// ONB-AVISOS: para onde levar o usuário quando um erro é de "falta fazer outra coisa antes".
// O texto do erro continua no catálogo (errorMessages.ts); aqui fica só o BOTÃO de resolver, mostrado pelo painel
// junto do erro. Não deixar o usuário travado: todo bloqueio que se resolve em outra tela tem a sua entrada aqui.
import type { errorMessages } from "./errorMessages";

export type ErrorFix = { label: string; href: string };

const PLAN: ErrorFix = { label: "Ver planos", href: "/dashboard/planos" };
const PAY_PLAN: ErrorFix = { label: "Pagar o plano", href: "/dashboard/planos" };
const PAYMENTS: ErrorFix = { label: "Abrir Pagamentos", href: "/dashboard/pagamentos" };
const PRINTERS: ErrorFix = { label: "Abrir Impressoras", href: "/dashboard/impressoras" };

export const ERROR_FIXES = {
  CASH_REQUIRED: { label: "Abrir o caixa", href: "/dashboard/caixa" },
  PRODUCT_NO_RECIPE: { label: "Montar a receita", href: "/dashboard/estoque" },
  EMAIL_NOT_VERIFIED: { label: "Reenviar o e-mail", href: "/dashboard/primeiros-passos" },
  READ_ONLY: PAY_PLAN,
  SUSPENDED: PAY_PLAN,
  STORE_SUSPENDED: PAY_PLAN,
  FEATURE_LOCKED: PLAN,
  LIMIT_REACHED: PLAN,
  VIDEO_LIMIT_REACHED: PLAN,
  PRODUCT_LIMIT_REACHED: PLAN,
  CATEGORY_LIMIT_REACHED: PLAN,
  INGREDIENT_LIMIT_REACHED: PLAN,
  ZONE_LIMIT: PLAN,
  AI_CREDITS_INSUFFICIENT: PLAN,
  PAYMENT_ACCOUNT_NOT_FOUND: PAYMENTS,
  PAYMENTS_DISABLED: PAYMENTS,
  CONTA_DESCONECTADA: PAYMENTS,
  MP_NEEDS_RECONNECT: PAYMENTS,
  QUEUE_WITHOUT_PRINTER: PRINTERS,
  PRINT_MODE_LEGACY: PRINTERS,
  ADDON_IN_USE: { label: "Abrir Grupos de opções", href: "/dashboard/catalogo/opcoes" },
  PENDING_ORDERS: { label: "Ver pedidos", href: "/dashboard/pedidos" },
} as const satisfies Partial<Record<keyof typeof errorMessages, ErrorFix>>;

export function errorFixFor(code: string | undefined): ErrorFix | undefined {
  if (!code || !Object.prototype.hasOwnProperty.call(ERROR_FIXES, code)) return undefined;
  return ERROR_FIXES[code as keyof typeof ERROR_FIXES];
}
