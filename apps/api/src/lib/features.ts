// Registro dos recursos que um plano pode liberar (ADR-0003 §2.1, RN-B10-08).
//
// `released` só vira `true` quando o recurso JÁ existe e está testado. Um recurso não entregue
// nunca é liberado a plano algum, mesmo que a chave esteja gravada em `Plan.features`: o
// `planFeatures` o ignora e o teste de contrato (tests/entitlements.test.ts, CA-B10-08) falha
// se alguém o gravar. Quem entrega o recurso troca `released` para `true` na mesma branch.
//
// Planos (10/12/2026): Básico R$ 180 = tudo menos o 3D; Premium (código PRO) R$ 250 = Básico + floor_3d e dish_3d.
// `tier` diz em que plano o recurso nasce: "BASICO" (já faz parte do plano de entrada, mesmo que
// ainda não entregue) ou "PRO". Só recurso do PRO aceita "Quero ser avisado" (RN-B10-05).
export const FEATURE_REGISTRY = {
  multi_user: { released: true, tier: "BASICO" }, // equipe (já existe: modules/users)
  table_qr: { released: true, tier: "BASICO" }, // QR de mesa — entregue com API-22/24 (routes/tables.ts)
  tab_service: { released: true, tier: "BASICO" }, // comanda (conta da mesa) com pagamento dividido — API-42/43 (routes/tables.ts /receive)
  scheduled_orders: { released: true, tier: "BASICO" }, // pedido agendado — API-40 (storefront scheduledFor + job schedule.release)
  whatsapp_auto: { released: true, tier: "BASICO" }, // WhatsApp automático — API-41 (modules/whatsapp); sem EVOLUTION_API_URL a loja roda em modo fake (só log)
  dish_3d: { released: true, tier: "PRO" }, // PRATO 3D (routes/dish3d.ts); sem DISH3D_PROVIDER configurado a rota responde 503 DISH3D_UNAVAILABLE; em STAND-BY pela chave DISH3D_ENABLED (shared-types, 18/12/2026): fica no plano gravado, mas não vale nem aparece (entitlements.isOnStandBy)
  floor_3d: { released: true, tier: "PRO" }, // SALÃO 3D: mapa e planta (GET/PUT /api/floor em routes/tables.ts)
  reels: { released: true, tier: "BASICO" }, // Reels de até 30 s (ADR-0021); além do plano, a chave geral REELS_ENABLED (desligada por padrão)
  advanced_reports: { released: true, tier: "BASICO" }, // relatórios avançados — API-45 (GET /api/reports/advanced)
} as const satisfies Record<string, { released: boolean; tier: "BASICO" | "PRO" }>;

export type Feature = keyof typeof FEATURE_REGISTRY;

export const FEATURES = Object.keys(FEATURE_REGISTRY) as Feature[];

export const RELEASED_FEATURES: Feature[] = FEATURES.filter((feature) => FEATURE_REGISTRY[feature].released);

export function isFeature(value: string): value is Feature {
  return Object.prototype.hasOwnProperty.call(FEATURE_REGISTRY, value);
}

export function isReleased(feature: Feature): boolean {
  return FEATURE_REGISTRY[feature].released;
}

export function isProFeature(feature: Feature): boolean {
  return FEATURE_REGISTRY[feature].tier === "PRO";
}
