// SSOT D3/D4 — fonte única dos STATUS do pedido e dos PAPÉIS do painel, SEM zod: o web importa por
// "@meucardapio/shared-types/constants" e não leva os schemas inteiros para o navegador. O index reexporta tudo.

/** Ordem de vida do pedido (também a ordem das colunas do quadro, menos CANCELADO). */
export const ORDER_STATUSES = ["PENDENTE", "CONFIRMADO", "EM_PREPARO", "PRONTO", "SAIU_PARA_ENTREGA", "CONCLUIDO", "CANCELADO"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Status em que o pedido não anda mais (sai do "em andamento"). */
export const FINAL_ORDER_STATUSES = ["CONCLUIDO", "CANCELADO"] as const satisfies readonly OrderStatus[];

export const isFinalOrderStatus = (status: string): boolean => (FINAL_ORDER_STATUSES as readonly string[]).includes(status);

/** Em andamento = todo status que não é final (histórico, "pedidos em aberto"). Derivado: um status novo entra sozinho. */
export const OPEN_ORDER_STATUSES = ORDER_STATUSES.filter((status) => !isFinalOrderStatus(status)) as readonly Exclude<OrderStatus, (typeof FINAL_ORDER_STATUSES)[number]>[];

/** Ainda na fila da cozinha (não ficou pronto): é o que conta no limite de pedidos abertos por mesa no QR. */
export const QUEUED_ORDER_STATUSES = ["PENDENTE", "CONFIRMADO", "EM_PREPARO"] as const satisfies readonly OrderStatus[];

// SSOT D1 — fusos que o produto aceita (Brasil, os 4 offsets em uso). Lista FECHADA: a loja só escolhe daqui; `Store.timezone`
// guarda o IANA. Antes o campo aceitava qualquer texto (1-64 caracteres). Herdado do PR #165 (fechado na triagem de 25/11).
export const STORE_TIMEZONES = [
  "America/Sao_Paulo", // UTC−3 (padrão do produto)
  "America/Bahia",
  "America/Fortaleza",
  "America/Recife",
  "America/Belem",
  "America/Maceio",
  "America/Araguaina",
  "America/Santarem",
  "America/Campo_Grande", // UTC−4
  "America/Cuiaba",
  "America/Manaus",
  "America/Porto_Velho",
  "America/Boa_Vista",
  "America/Rio_Branco", // UTC−5
  "America/Eirunepe",
  "America/Noronha", // UTC−2
] as const;
export type StoreTimezone = (typeof STORE_TIMEZONES)[number];
export const isStoreTimezone = (value: unknown): value is StoreTimezone => typeof value === "string" && (STORE_TIMEZONES as readonly string[]).includes(value);

/**
 * CHAVE ÚNICA do iFood no produto (decisão do dono, 16/12/2026: "tirar a integração com o iFood; fica para o futuro").
 * `false` = some do painel (menu, Minha loja, página /dashboard/conta/ifood), do diagrama de Saúde da plataforma, e a API
 * não registra os jobs `ifood.poll`/`ifood.sync` nem liga a loja (o cliente do iFood fica nulo mesmo com credenciais).
 * O código da integração continua inteiro. Para RELIGAR: mude para `true` aqui (web e API leem esta mesma constante) e
 * configure IFOOD_CLIENT_ID/IFOOD_CLIENT_SECRET na API. Pedidos antigos do iFood continuam mostrando a origem.
 */
export const IFOOD_ENABLED: boolean = false;

/**
 * CHAVE ÚNICA do PRATO 3D no produto (decisão do dono, 18/12/2026: "deixar a feature de prato 3D off, em stand by").
 * `false` = some do painel (menu, busca e a página /dashboard/pratos-3d, que volta ao início), do guia de uso, do checklist de
 * configuração e da lista de recursos dos planos; o cardápio para de mostrar "Ver em 3D" (a API não manda o modelo) e as rotas do
 * 3D (gerar, publicar, comprar créditos) respondem 503 DISH3D_UNAVAILABLE. Modelos e créditos já gravados ficam no banco, intactos.
 * Para RELIGAR: mude para `true` aqui (web e API leem esta mesma constante); o provedor continua em DISH3D_PROVIDER/FAL_KEY.
 */
export const DISH3D_ENABLED: boolean = false;

export const PANEL_ROLES = ["OWNER", "STAFF"] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

// ---- Modalidades de atendimento (docs/ANALISE-MODALIDADES.md) ----
// Cada loja liga as que quiser; a API resolve a lista (`serviceModes` em /api/store/settings e no cardápio público) e recusa pedido
// novo de modalidade desligada. A tela só lê a lista. `orderType` é o tipo gravado no pedido.
export const SERVICE_MODES = ["DELIVERY", "PICKUP", "TABLE"] as const;
export type ServiceMode = (typeof SERVICE_MODES)[number];
export const SERVICE_MODE_INFO = {
  DELIVERY: { label: "Entrega", orderType: "DELIVERY" },
  PICKUP: { label: "Retirada", orderType: "BALCAO" },
  TABLE: { label: "Mesa", orderType: "MESA" },
} as const satisfies Record<ServiceMode, { label: string; orderType: string }>;

/** Chaves da loja que ligam cada modalidade. */
export type ServiceModeSwitches = { deliveryEnabled: boolean; pickupEnabled: boolean; tableEnabled: boolean };

/** Modalidades ligadas na loja, na ordem de exibição. */
export const serviceModesOf = (store: ServiceModeSwitches): ServiceMode[] => {
  const on: Record<ServiceMode, boolean> = { DELIVERY: store.deliveryEnabled, PICKUP: store.pickupEnabled, TABLE: store.tableEnabled };
  return SERVICE_MODES.filter((mode) => on[mode]);
};

// ---- Funções e áreas da equipe (EQUIPE-FUNCOES) ----
// O funcionário (STAFF) só usa as ÁREAS marcadas para ele. A FUNÇÃO é um ponto de partida que já marca as áreas; o dono pode
// ajustar pessoa a pessoa. O dono (OWNER) usa tudo. O servidor bloqueia por área (plugins/staffAreaGate); o painel só esconde.
export const STAFF_AREAS = ["PEDIDOS", "MESAS", "CARDAPIO", "CAIXA", "ESTOQUE", "ENTREGAS", "RELATORIOS"] as const;
export type StaffArea = (typeof STAFF_AREAS)[number];
export const isStaffArea = (value: unknown): value is StaffArea => typeof value === "string" && (STAFF_AREAS as readonly string[]).includes(value);

export const STAFF_AREA_LABELS: Record<StaffArea, { label: string; hint: string }> = {
  PEDIDOS: { label: "Pedidos", hint: "Quadro de pedidos, novo pedido, histórico, Pix e fila de impressão" },
  MESAS: { label: "Mesas e salão", hint: "Mesas, QR, salão, reservas e pedidos na mesa" },
  CARDAPIO: { label: "Cardápio", hint: "Produtos, opções, cupons, reels e aparência" },
  CAIXA: { label: "Caixa", hint: "Abrir e fechar o caixa, sangria e suprimento" },
  ESTOQUE: { label: "Estoque", hint: "Ingredientes, receitas, compras e perdas" },
  ENTREGAS: { label: "Entregas", hint: "Entregadores, entregas e áreas de entrega" },
  RELATORIOS: { label: "Relatórios", hint: "Início com o faturamento e os relatórios de vendas" },
};

export const STAFF_FUNCTIONS = ["GARCOM", "COZINHA", "CAIXA", "ENTREGADOR", "GERENTE"] as const;
export type StaffFunction = (typeof STAFF_FUNCTIONS)[number];
export const isStaffFunction = (value: unknown): value is StaffFunction => typeof value === "string" && (STAFF_FUNCTIONS as readonly string[]).includes(value);

export const STAFF_FUNCTION_PRESETS: Record<StaffFunction, { label: string; areas: readonly StaffArea[] }> = {
  GARCOM: { label: "Garçom", areas: ["MESAS", "PEDIDOS"] },
  COZINHA: { label: "Cozinha", areas: ["PEDIDOS", "ESTOQUE"] },
  CAIXA: { label: "Caixa", areas: ["CAIXA", "PEDIDOS", "MESAS"] },
  ENTREGADOR: { label: "Entregador", areas: ["ENTREGAS"] },
  GERENTE: { label: "Gerente", areas: STAFF_AREAS },
};

/**
 * Quem pode pausar, fechar por hoje, parar os pedidos e reabrir a loja (BUG-060, decisão do dono em 17/12/2026): o garçom não pode,
 * mesmo com a área Pedidos. Vale para a função GARCOM; as outras funções com a área Pedidos seguem podendo.
 */
export const mayPauseStore = (staffFunction: string | null | undefined): boolean => staffFunction !== "GARCOM";

/** Áreas na ordem canônica e sem repetição (o que o banco guarda). */
export const normalizeStaffAreas = (areas: readonly string[]): StaffArea[] => STAFF_AREAS.filter((area) => areas.includes(area));

/** As áreas são exatamente as da função? Se não, o painel mostra "personalizado". */
export const matchesStaffPreset = (fn: StaffFunction, areas: readonly string[]): boolean => {
  const preset = STAFF_FUNCTION_PRESETS[fn].areas;
  return preset.length === normalizeStaffAreas(areas).length && preset.every((area) => areas.includes(area));
};
