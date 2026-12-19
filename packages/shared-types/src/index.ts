import { z } from "zod";
import { textField } from "./text";
import { tableLayoutSchema } from "./floor";
export * from "./text";
export * from "./importProducts";

import { PHONE_INVALID_MESSAGE, PHONE_MAX_INPUT, isValidBrPhone } from "./phone";
export * from "./phone";

// Telefone do Brasil (SSOT D9, regra em ./phone): DDD + 10/11 dígitos, DDI 55 opcional, pontuação comum aceita.
// Antes só contava caracteres (8-20) e "11948539593503953242" (20 dígitos) passava.
export const phoneSchema = z
  .string()
  .trim()
  .min(8, PHONE_INVALID_MESSAGE)
  .max(PHONE_MAX_INPUT, PHONE_INVALID_MESSAGE)
  .refine(isValidBrPhone, PHONE_INVALID_MESSAGE);

export const orderTypeSchema = z.enum(["MESA", "DELIVERY", "BALCAO"]);

// ---- Status do pedido e papeis do painel (SSOT D3/D4): listas em ./constants (sem zod, o web importa direto) ----
import { ORDER_STATUSES, PANEL_ROLES, STAFF_AREAS, STAFF_FUNCTIONS, STORE_TIMEZONES } from "./constants";
export * from "./constants";
export * from "./quote"; // SSOT D5: cotação do pedido (servidor decide, vitrine prevê)
export const panelRoleSchema = z.enum(PANEL_ROLES);

// ---- Dinheiro / mensagens (SSOT D11) ----
export function formatCents(cents: number): string {
  // Espaço não-quebrável (U+00A0) do Intl trocado por espaço comum: o texto ao cliente (cancelamento, cupom) é o mesmo de antes.
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
}

export function couponMinOrderMessage(minOrderCents: number): string {
  return `pedido mínimo para este cupom é ${formatCents(minOrderCents)}`;
}

export function minOrderMessage(minOrderCents: number): string {
  return `pedido mínimo é ${formatCents(minOrderCents)}`;
}
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const createOrderItemSchema = z.object({
  productId: z.string().min(1).max(100),
  quantity: z.number().int().positive().max(100),
  notes: textField({ max: 150, multiline: true }).optional(), // RN-TXT-02: observação do item
  additionalIds: z.array(z.string().min(1).max(100)).max(50).optional(),
  optionSelections: z.array(z.object({ optionId: z.string().min(1).max(150), quantity: z.number().int().min(1).max(99) })).max(300).optional(),
  expectedUnitPriceCents: z.number().int().nonnegative().max(2_147_483_647).optional(),
  // Produto detalhado (venda por peso): peso ESCOLHIDO em gramas inteiras; o servidor valida minimo/passo/maximo e calcula o valor da linha (quantity tem de ser 1).
  weightGrams: z.number().int().positive().max(100_000).optional(),
  // API-15 parte 2 (B8): opções escolhidas por id, com quantidade (padrão 1). O servidor é a ÚNICA fonte do preço (RN-B8-03).
  options: z.array(z.object({ optionId: z.string().min(1), quantity: z.number().int().positive().max(20).optional() })).max(60).optional(),
});
export type CreateOrderItem = z.infer<typeof createOrderItemSchema>;

// "CARTAO" é o valor legado do checkout antigo e vale como CREDITO.
export const paymentMethodSchema = z.enum(["PIX", "DINHEIRO", "CARTAO", "CREDITO", "DEBITO", "VR", "VA"]);
// Cupom digitado no pedido: sem espaços nas pontas (o código salvo nunca tem espaço), 1 a 50 caracteres.
export const couponCodeInput = z.string().trim().min(1).max(50);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const createOrderSchema = z.object({
  type: orderTypeSchema,
  customerName: textField({ max: 80, min: 1 }).optional(),
  customerPhone: phoneSchema.optional(),
  address: textField({ max: 280, multiline: true }).optional(), // rua+número 200 e complemento 80 (RN-TXT-02)
  notes: textField({ max: 300, multiline: true }).optional(), // observação do pedido
  items: z.array(createOrderItemSchema).min(1).max(100),
  couponCode: couponCodeInput.optional(),
  paymentMethod: paymentMethodSchema.optional(),
  changeForCents: z.number().int().positive().max(100_000_000).optional(),
  tipCents: z.number().int().nonnegative().max(10_000_000).optional(),
  neighborhoodId: z.string().min(1).max(50).optional(), // API-16: bairro escolhido (só entrega)
  expectedDeliveryFeeCents: z.number().int().nonnegative().max(10_000_000).optional(), // taxa que o cliente viu (RN-B9-03)
  scheduledFor: z.string().datetime({ offset: true }).optional(), // API-40 (PRO): pedido agendado, instante ISO com fuso; 30 min a 7 dias à frente
  // Cartão de crédito PAGO AGORA pelo site (Mercado Pago da loja). Só com paymentMethod CREDITO (ou o legado CARTAO); sem isto, crédito = na entrega.
  payOnline: z.literal(true).optional(),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

// Cartão online: o que o formulário do Mercado Pago (Card Payment Brick) devolve no navegador. Número e CVV NUNCA chegam aqui: só o token.
export const CARD_MAX_INSTALLMENTS = 12;
export const CARD_MAX_ATTEMPTS = 5; // tentativas por pedido (recusa conta); depois, novo pedido ou Pix
export const cardPaymentSchema = z.object({
  attemptId: z.string().uuid(), // gerado no navegador a cada envio; repetir o mesmo envio não cobra duas vezes
  token: z.string().min(8).max(200),
  paymentMethodId: z.string().regex(/^[a-z0-9_]{2,30}$/),
  issuerId: z.union([z.string().regex(/^\d{1,12}$/), z.number().int().positive()]).optional().nullable(),
  installments: z.number().int().min(1).max(CARD_MAX_INSTALLMENTS),
  payer: z.object({
    email: z.string().trim().email().max(120),
    identification: z.object({ type: z.enum(["CPF", "CNPJ"]), number: z.string().regex(/^\d{11,14}$/) }).optional(),
  }),
});
export type CardPaymentInput = z.infer<typeof cardPaymentSchema>;

// API-22 — mesa e pedido pelo QR (ADR-0002 nível 1). O cliente não manda preço nem forma de pagamento: paga ao receber a mesa (API-24).
// Telefone (16/12/2026): OPCIONAL e só para receber promoções e cupons da loja; quem manda autoriza (fica a data do consentimento no pedido).
export const createTableOrderSchema = z.object({
  customerName: textField({ max: 60, min: 1 }).optional(),
  customerPhone: phoneSchema.optional(),
  notes: textField({ max: 500, multiline: true }).optional(),
  items: z.array(createOrderItemSchema).min(1).max(100),
});
export type CreateTableOrderInput = z.infer<typeof createTableOrderSchema>;
export const tableLabelSchema = z.string().trim().min(1).max(40);
export const createTableSchema = z.object({ label: tableLabelSchema, position: z.number().int().min(0).max(10_000).optional() });
export const updateTableSchema = z.object({ label: tableLabelSchema.optional(), active: z.boolean().optional(), position: z.number().int().min(0).max(10_000).optional(), ...tableLayoutSchema.shape }).refine((v) => Object.keys(v).length > 0, "nada para alterar");
export const qrSettingsSchema = z.object({
  qrOrderingEnabled: z.boolean().optional(),
  qrOrdersNeedApproval: z.boolean().optional(),
  confirmNoApproval: z.boolean().optional(), // RN-MB-01: desligar o aceite exige confirmar o aviso
  serviceFeePercent: z.number().int().min(0).max(30).optional(), // taxa de serviço sugerida no fechamento (0 = não cobra)
}).refine((v) => v.qrOrderingEnabled !== undefined || v.qrOrdersNeedApproval !== undefined || v.serviceFeePercent !== undefined, "nada para alterar");

// API-24/42/43 — receber a mesa. O servidor soma a conta; o total do cliente só confere.
// Todos os planos: taxa de serviço opcional (percentual da loja) e desconto em R$ (STAFF até o limite da loja).
// PRO (`tab_service`): `payments` divide o total em 2 a 10 formas; senão, UMA forma em `paymentMethod`.
export const receivePaymentPartSchema = z.object({
  method: paymentMethodSchema,
  amountCents: z.number().int().positive().max(1_000_000_000),
  changeForCents: z.number().int().positive().max(100_000_000).optional(), // só dinheiro: "troco para" desta parte
}).strict();
// Motivo de desconto em LISTA FECHADA (sem texto livre: o atendente poderia digitar dado do cliente). Mesma lista no pedido manual
// (RN-B2-06) e no fechamento da mesa (P2 da auditoria de exceções).
export const MANUAL_DISCOUNT_REASONS = ["CORTESIA", "ERRO_DO_PEDIDO", "CLIENTE_FREQUENTE", "PROMOCAO_DO_DIA", "OUTRO"] as const;
export type DiscountReasonCode = (typeof MANUAL_DISCOUNT_REASONS)[number];
export const receiveTableSchema = z.object({
  paymentMethod: paymentMethodSchema.optional(),
  changeForCents: z.number().int().positive().max(100_000_000).optional(), // dinheiro: "troco para"
  payments: z.array(receivePaymentPartSchema).min(2).max(10).optional(),
  includeServiceFee: z.boolean().optional(), // padrão: sem taxa
  discountCents: z.number().int().nonnegative().max(1_000_000_000).optional(),
  discountReason: z.enum(MANUAL_DISCOUNT_REASONS).optional(), // P2: obrigatório quando há desconto (vai só o código para a auditoria)
  expectedTotalCents: z.number().int().positive().max(1_000_000_000).optional(), // o que a tela mostrava como CONTA (antes de taxa/desconto): se mudou, 409 TOTAL_CHANGED
}).strict().refine((v) => (v.paymentMethod !== undefined) !== (v.payments !== undefined), { message: "informe paymentMethod OU payments", path: ["paymentMethod"] })
  .refine((v) => v.payments === undefined || v.changeForCents === undefined, { message: "com payments, o troco vai em cada parte", path: ["changeForCents"] })
  .refine((v) => !v.discountCents || v.discountReason !== undefined, { message: "escolha o motivo do desconto", path: ["discountReason"] });
export type ReceiveTableInput = z.infer<typeof receiveTableSchema>;

// API-13 — pedido lançado no PAINEL (atendente). O servidor calcula todo preço (RN-B2-01); a tela manda só ids e quantidades. Sem MESA no BASICO (RN-B2-13).
export const manualOrderChannelSchema = z.enum(["TELEFONE", "WHATSAPP", "BALCAO", "OUTRO"]);
export const createManualOrderSchema = z.object({
  type: z.enum(["DELIVERY", "BALCAO", "MESA"]), // MESA (salão 3D): lança na conta da mesa; paga no fechamento
  tableId: z.string().min(1).max(50).optional(),
  customerName: textField({ max: 150, min: 1 }).optional(),
  customerPhone: phoneSchema.optional(),
  address: textField({ max: 500, multiline: true }).optional(),
  notes: textField({ max: 500, multiline: true }).optional(),
  items: z.array(createOrderItemSchema).min(1).max(100),
  couponCode: couponCodeInput.optional(),
  forceCoupon: z.boolean().optional(), // só OWNER: aceita cupom esgotado (RN-B2-05)
  confirmSoldOut: z.boolean().optional(), // P12 (D4): o funcionário viu o aviso de produto esgotado e lança mesmo assim
  paymentMethod: paymentMethodSchema.optional(),
  alreadyPaid: z.boolean().optional(), // "já pago": o dinheiro foi recebido agora (em dinheiro exige caixa aberto, RN-B2-07)
  changeForCents: z.number().int().positive().max(100_000_000).optional(),
  tipCents: z.number().int().nonnegative().max(10_000_000).optional(),
  discount: z.object({ percent: z.number().int().min(1).max(100), reason: z.enum(MANUAL_DISCOUNT_REASONS) }).optional(), // RN-B2-06: motivo em LISTA FECHADA (sem texto livre: o atendente poderia digitar dado do cliente)
  channel: manualOrderChannelSchema.optional(),
});
export type CreateManualOrderInput = z.infer<typeof createManualOrderSchema>;
// P6 (auditoria de exceções): acrescentar itens a um pedido já feito. Os mesmos itens do pedido manual (o servidor decide o preço).
// `confirmSoldOut` (P12, D4): o funcionário viu o aviso de produto esgotado e confirmou lançar mesmo assim.
export const addOrderItemsSchema = z.object({ items: z.array(createOrderItemSchema).min(1).max(50), confirmSoldOut: z.boolean().optional() }).strict();
export type AddOrderItemsInput = z.infer<typeof addOrderItemsSchema>;

// ST-34: e-mail sempre normalizado na entrada (sem espaços nas pontas e em minúsculas), para "VITIMA@x" e
// "vitima@x" nunca virarem duas contas. Vale para login, cadastro, convite e esqueci-a-senha.
export const emailField = z.string().trim().toLowerCase().email().max(200);

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

// SEC-29: senha nova com no mínimo 10 caracteres, SEM exigir composição (maiúscula, número, símbolo): comprimento vale mais que regra de
// composição e a pessoa usa uma frase. Vale para cadastro, convite de equipe, troca e redefinição. O LOGIN não tem mínimo: contas antigas
// (com 6 a 9 caracteres) continuam entrando, e a troca delas é voluntária.
export const MIN_PASSWORD_LENGTH = 10;
export const PASSWORD_TOO_SHORT_MESSAGE = "A senha precisa ter pelo menos 10 caracteres.";
const newPasswordField = z.string().min(MIN_PASSWORD_LENGTH, PASSWORD_TOO_SHORT_MESSAGE).max(200);

export const createStaffUserSchema = z.object({
  email: emailField,
  password: newPasswordField,
  role: z.enum(["OWNER", "STAFF"]).optional(),
  // Equipe com funções: nome de exibição e o acesso já no cadastro. Sem função = Gerente (todas as áreas), como antes.
  displayName: z.string().trim().min(1).max(40).nullable().optional(),
  staffFunction: z.enum(STAFF_FUNCTIONS).optional(),
  areas: z.array(z.enum(STAFF_AREAS)).max(STAFF_AREAS.length).optional(),
});

/** Acesso de um funcionário (PUT /api/users/:id/access): a função e as áreas marcadas (pelo menos uma). */
export const staffAccessSchema = z
  .object({ staffFunction: z.enum(STAFF_FUNCTIONS), areas: z.array(z.enum(STAFF_AREAS)).min(1).max(STAFF_AREAS.length) })
  .strict();
export type StaffAccessInput = z.infer<typeof staffAccessSchema>;
export type CreateStaffUserInput = z.infer<typeof createStaffUserSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: newPasswordField,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({ email: emailField });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

// SEC-29 (ST-67): além do token, quem redefine DIGITA o e-mail da conta; o servidor o compara com o da conta do token. Sem isto, o link da
// conta de um atacante, mandado à vítima, redefineria a conta DELE com a senha que a vítima reutiliza.
export const resetPasswordSchema = z.object({
  token: z.string().min(1).max(200),
  email: emailField,
  newPassword: newPasswordField,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

// SEC-29 (ST-63): a página de redefinição pergunta DE QUAL CONTA é o token antes de a pessoa digitar a senha nova. Não consome o token.
export const inspectResetTokenSchema = z.object({ token: z.string().min(1).max(512) });
export type InspectResetTokenInput = z.infer<typeof inspectResetTokenSchema>;

/** Endereço da loja: letras minúsculas, números e hífen; começa e termina com letra ou número (vira também o subdomínio). */
export const STORE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const STORE_SLUG_MESSAGE = "Use só letras minúsculas, números e hífen no endereço da loja, sem hífen no começo ou no fim.";

export const registerStoreSchema = z.object({
  storeName: textField({ max: 150, min: 1 }),
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(STORE_SLUG_PATTERN, STORE_SLUG_MESSAGE),
  code: z.string().min(1).max(30).optional(), // RN-ONB-01: não é pedido ao usuário; o servidor gera quando ausente
  email: emailField,
  password: newPasswordField,
  /** Código do link do parceiro (`/cadastro?parceiro=CODIGO`). Inválido, desativado ou estranho: ignorado, nunca impede o cadastro. */
  partnerCode: z.string().max(64).optional().catch(undefined),
});
export type RegisterStoreInput = z.infer<typeof registerStoreSchema>;

// Mensagens trocadas no canal WS do print-client (um canal por loja, autenticado por device token).
export const wsServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("order.created"), orderId: z.string() }),
  z.object({ type: z.literal("order.updated"), orderId: z.string() }),
  z.object({ type: z.literal("order.cancel_notice"), orderId: z.string() }),
  z.object({ type: z.literal("payment.refund_pending"), orderId: z.string() }),
  z.object({ type: z.literal("payment.refund_done"), orderId: z.string() }),
  // API-69 (RN-REF-01): o estorno cruzou o teto de tentativas automáticas. SÓ o id do pedido (sem valor, regra do canal); sai UMA vez.
  z.object({ type: z.literal("payment.refund_stuck"), orderId: z.string() }),
  z.object({ type: z.literal("payment.reconcile_needed"), orderId: z.string() }),
  // Fila de impressão (ADR-0004): só "acorde e peça job"; nenhum dado de pedido ou cliente no canal.
  z.object({ type: z.literal("print.available") }),
  // N8: eventos do PAINEL (só ids, contagens e código fechado; nenhum dado de pedido, cliente ou texto livre). O device NÃO os recebe (hub.publishToPanel).
  z.object({ type: z.literal("print.job_failed"), jobId: z.string(), code: z.enum(["PRINTER_OFFLINE", "NO_PAPER", "DRIVER_ERROR", "PRINTER_NOT_FOUND", "OTHER"]).optional() }),
  z.object({ type: z.literal("print.claimed"), jobId: z.string() }),
  z.object({ type: z.literal("print.printed"), jobId: z.string(), orderId: z.string().optional() }),
  z.object({ type: z.literal("print.stale"), count: z.number().int().positive() }),
  // Caixa (CA-CX-28): o STAFF fechou com diferença ACIMA da tolerância. SÓ o id do caixa (sem valor, papel nem motivo; o dono busca o detalhe na tela do caixa fechado). Entregue só a conexões de OWNER (realtime/hub.ts).
  z.object({ type: z.literal("cashier.difference_over_tolerance"), sessionId: z.string() }),
  // PC-24: alerta de dispositivo para o painel do dono. Só o CÓDIGO (a frase sai do código no painel); nada de pedido, cliente ou texto livre.
  z.object({ type: z.literal("device.alert"), code: z.string() }),
  // API-22 (mesa): chamar garçom / pedir a conta / rajada de pedidos do QR. Só ids e o tipo; nada de dado do cliente. Painel (ADR-0002 D2-5).
  z.object({ type: z.literal("table.alert"), tableId: z.string(), kind: z.enum(["CALL_WAITER", "ASK_BILL", "BURST"]) }),
  z.object({ type: z.literal("table.updated"), tableId: z.string() }), // SALÃO 3D: aviso atendido, planta ou mesa alterada
  // Estoque: o saldo do insumo CRUZOU o mínimo (LOW) ou ficou negativo (NEGATIVE). Só o id e o tipo; o painel busca o resto. Uma vez por cruzamento.
  z.object({ type: z.literal("stock.low"), ingredientId: z.string(), kind: z.enum(["LOW", "NEGATIVE"]) }),
  z.object({ type: z.literal("ping") }),
]);
export type WsServerMessage = z.infer<typeof wsServerMessageSchema>;

// API-47 / ADR-0009 §2: CADA tipo declara a audiência. `device` (print-client) recebe SÓ `print.available` e `ping`; o resto é do painel.
// Record completo: tipo novo sem audiência não compila (e o teste de contrato confere o runtime).
export type WsAudience = "panel" | "device" | "both";
export const WS_AUDIENCE: Record<WsServerMessage["type"], WsAudience> = {
  "order.created": "panel",
  "order.updated": "panel",
  "order.cancel_notice": "panel",
  "payment.refund_pending": "panel",
  "payment.refund_done": "panel",
  "payment.refund_stuck": "panel", // API-69 x API-47 (lote 1): so orderId; o hub o entrega SO ao OWNER (OWNER_ONLY_TYPES)
  "table.updated": "panel",
  "table.alert": "panel", // API-22 x API-47 (lote 2): chamar atendente/pedir conta; sem dado pessoal; so o painel (nunca o aparelho)
  "payment.reconcile_needed": "panel",
  "print.available": "both",
  "print.job_failed": "panel",
  "print.claimed": "panel",
  "print.printed": "panel",
  "print.stale": "panel",
  "cashier.difference_over_tolerance": "panel",
  "device.alert": "panel",
  "stock.low": "panel", // estoque: só id do insumo e tipo; nunca o aparelho de impressão
  ping: "both",
};

// PC-24: alertas que o CLIENTE de impressão pode mandar (lista FECHADA). `QUEUE_WITHOUT_PRINTER` é só do servidor: o cliente nunca o envia.
export const DEVICE_ALERT_CLIENT_CODES = [
  "NOTHING_TO_CHARGE_CONFLICT",
  "NOTHING_TO_CHARGE_INVALID",
  "EMPTY_ZERO_TICKET",
  "MODE_UNCONFIRMED",
  "MODE_RECOVERED",
] as const;
// Alertas de DINHEIRO (regra de não cobrar / total zero): o aviso em tempo real vai SÓ ao OWNER (decisão do Leonardo e do Atlas); o hub aplica o filtro.
export const DEVICE_ALERT_MONEY_CODES: readonly string[] = ["NOTHING_TO_CHARGE_CONFLICT", "NOTHING_TO_CHARGE_INVALID", "EMPTY_ZERO_TICKET"];
// Corpo ESTRITO: chave desconhecida é recusada (nenhum texto livre cabe aqui). `orderId` é frouxo de propósito (o formato é conferido no
// serviço, que NÃO recusa: grava sem o id e responde igual); `clientVersion` só com a lista curta de caracteres.
export const deviceAlertBodySchema = z
  .object({
    code: z.enum(DEVICE_ALERT_CLIENT_CODES),
    orderId: z.string().max(64).optional(),
    clientVersion: z.string().regex(/^[0-9A-Za-z._-]{1,20}$/).optional(),
  })
  .strict();
export type DeviceAlertBody = z.infer<typeof deviceAlertBodySchema>;

// Tíquete pronto para impressão — contrato entre API e print-client (equivalente ao
// textSaleNew do original, mas como JSON estruturado em vez de HTML pronto para GDI+).
export const orderPaymentMethodSchema = z.enum(["DINHEIRO", "PIX", "CREDITO", "DEBITO", "VR", "VA"]);
export type OrderPaymentMethod = z.infer<typeof orderPaymentMethodSchema>;

// Contrato do tíquete (ADR-0004 §6/§7). `PAGO` é a ÚNICA prova de "NÃO COBRAR": só a API emite, e só com pagamento
// aprovado e verificado (webhook com valor/referência conferidos). Nenhum token, QR, e-mail nem id do provedor aqui.
export const ticketPaymentStatusSchema = z.enum(["PAGO", "A_COBRAR", "ESTORNADO"]);
export type TicketPaymentStatus = z.infer<typeof ticketPaymentStatusSchema>;
export const TICKET_SCHEMA_VERSION = 6; // 6 = `alteration.tableFrom` (P9: tíquete MESA ALTERADA) e `alteration.remake` (P10: tíquete REFAZER); 5 = `alteration` (P6: tíquete de alteração do pedido); 4 = mesa: `tableLabel`, `round` e `requestedBy` preenchidos (API-23); 1 = contrato anterior (sem os campos do B4); 2 = B4; 3 = `nothingToCharge` (API-66). O print-client antigo ignora o que não conhece

// P6 (fase 2 da auditoria de exceções, D6): o que SAIU e o que ENTROU num pedido que a cozinha já tinha recebido. Só quantidade e nome
// (o nome como no tíquete, com o peso). Guardado no job (PrintJob.alteration) e enviado no tíquete com `orderNotes` (a observação original:
// o `notes` do tíquete de alteração leva o resumo para o print-client antigo, que não conhece este bloco).
const ticketAlterationLineSchema = z.object({ quantity: z.number().int().positive(), productName: z.string().max(200) });
// P9: `tableFrom` = rótulo da mesa de onde o pedido saiu (tíquete MESA ALTERADA; a mesa nova é a `tableLabel` do tíquete). Sem itens.
// P10: `remake` = motivo de REFAZER (rótulo); os pratos a refazer vão em `added` (não são cobrados de novo).
export const ticketAlterationSchema = z.object({
  removed: z.array(ticketAlterationLineSchema).max(100),
  added: z.array(ticketAlterationLineSchema).max(100),
  tableFrom: z.string().max(80).optional(),
  remake: z.string().max(80).optional(),
});
export type TicketAlteration = z.infer<typeof ticketAlterationSchema>;

export const printableOrderSchema = z.object({
  orderId: z.string(),
  code: z.string(),
  type: orderTypeSchema,
  storeName: z.string(),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  address: z.string().nullable(),
  notes: z.string().nullable(),
  totalCents: z.number().int(),
  deliveryFeeCents: z.number().int(),
  tipCents: z.number().int(),
  paymentMethod: orderPaymentMethodSchema.nullable(),
  createdAt: z.string(),
  // ---- B4 (API-14) ----
  ticketSchemaVersion: z.number().int().optional(),
  paymentStatus: ticketPaymentStatusSchema.optional(),
  tableLabel: z.string().nullable().optional(), // "Mesa 12" (API-22/23); só em pedido de mesa
  round: z.number().int().positive().nullable().optional(), // API-23: nº da rodada da mesa (1, 2, 3...) desde o último recebimento; só em pedido de mesa
  requestedBy: z.string().nullable().optional(), // API-23: quem pediu — o nome informado ou "Aparelho N" (N = ordem do aparelho na mesa); nunca o token
  subtotalCents: z.number().int().optional(),
  discountCents: z.number().int().optional(),
  couponCode: z.string().nullable().optional(),
  changeForCents: z.number().int().nullable().optional(),
  reprintCount: z.number().int().nonnegative().optional(),
  printedAtOriginal: z.string().nullable().optional(), // ISO UTC, só na 2ª via
  cancelNotice: z.boolean().optional(), // true = imprime o aviso de cancelamento (sem itens/valores/endereço)
  customerReceipt: z.boolean().optional(), // true = imprime o comprovante NÃO fiscal do cliente (mesmos dados do tíquete, layout de recibo)
  storeAddress: z.string().nullable().optional(), // só no comprovante: endereço da loja como no cardápio
  storePhone: z.string().nullable().optional(), // só no comprovante: WhatsApp da loja (só dígitos, com DDI); o cliente formata
  // API-66: o SERVIDOR diz se não há nada a cobrar (fonte única; o cliente não decide sozinho). true só com total = 0 E nenhuma cobrança possível
  // (sem pagamento aprovado, pendente ou estornado). Em pedido real nunca sai ausente; no aviso de cancelamento e no teste é false.
  nothingToCharge: z.boolean().optional(),
  // API-52c (LGPD): true = os dados do cliente foram removidos a pedido (`Order.anonymizedAt`). O tíquete imprime a linha fixa
  // "Dados do cliente removidos" no lugar de nome/telefone/endereço. Aditivo: o print-client antigo ignora e imprime só o que vier (nada).
  customerRemoved: z.boolean().optional(),
  // v5 (P6): presente = tíquete de ALTERAÇÃO ("ALTERAÇÃO DO PEDIDO", o que saiu e o que entrou, e o pedido como ficou). Aditivo.
  alteration: ticketAlterationSchema.extend({ orderNotes: z.string().nullable() }).optional(),
  items: z.array(
    z.object({
      productName: z.string(),
      quantity: z.number().int(),
      unitPriceCents: z.number().int(),
      notes: z.string().nullable(),
      additionals: z.array(z.object({ name: z.string(), priceCents: z.number().int() })),
    }),
  ),
});
export type PrintableOrder = z.infer<typeof printableOrderSchema>;

// ---- Catálogo (painel) ----

export const createCategorySchema = z.object({
  name: textField({ max: 50, min: 1 }),
  icon: z.string().max(8).optional().or(z.literal("")),
  position: z.number().int().optional(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const productAdditionalInputSchema = z.object({
  id: z.string().optional(), // presente ao editar um adicional existente
  name: textField({ max: 60, min: 1 }),
  priceCents: z.number().int().nonnegative().max(100_000_000),
});

// SEC-14 (ST-18): domínio próprio da loja = NOME DE HOST puro, em minúsculas (sem esquema, porta, caminho, espaço, IP nem 'localhost'). Quando o roteamento
// por domínio existir, `customDomain` decide de qual loja é a requisição: texto livre e repetido permitiria uma loja tomar o domínio de outra.
const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
export const customDomainSchema = z
  .string()
  .transform((v) => v.trim().toLowerCase().replace(/\.$/, ""))
  .pipe(
    z
      .string()
      .max(253, "domínio longo demais")
      .refine((host) => {
        const labels = host.split(".");
        if (labels.length < 2 || !labels.every((label) => HOST_LABEL.test(label))) return false;
        if (/^\d+$/.test(labels[labels.length - 1])) return false; // 1.2.3.4 e afins: IP não é domínio
        return /^[a-z]{2,63}$|^xn--[a-z0-9-]{1,59}$/.test(labels[labels.length - 1]);
      }, "use só o nome do domínio, ex. cardapio.minhaloja.com.br (sem http://, porta ou caminho)"),
  );

// Domínios da loja (rotas /api/store/domains): status fechado de verificação DNS do host.
// PENDING = cadastrado, aguardando o registro TXT `_vitrynow.<host>` no DNS do cliente; VERIFIED = TXT conferido pela API.
export const storeDomainStatusSchema = z.enum(["PENDING", "VERIFIED"]);
export type StoreDomainStatus = z.infer<typeof storeDomainStatusSchema>;
// O que a tela recebe por domínio: nome/valor do TXT (o dono cola no painel de DNS dele) e quando verificou.
export const storeDomainViewSchema = z.object({
  id: z.string(),
  host: z.string(),
  status: storeDomainStatusSchema,
  verifyName: z.string(), // `_vitrynow.<host>` — nome do registro TXT
  verifyValue: z.string(), // `vitrynow-verify-<48 hex>` — valor do TXT
  verifiedAt: z.string().nullable(),
});
export type StoreDomainView = z.infer<typeof storeDomainViewSchema>;
// Resposta de GET /api/store/domains: os hosts do cliente + o subdomínio padrão da plataforma (derivado do slug; null se a base não está configurada no servidor).
export const storeDomainsPayloadSchema = z.object({
  domains: z.array(storeDomainViewSchema),
  platform: z
    .object({
      host: z.string(), // `<slug>.<base>`, ex. minhaloja.vitrynow.com.br
      url: z.string(), // endereço completo servido nesse subdomínio
    })
    .nullable(),
});
export type StoreDomainsPayload = z.infer<typeof storeDomainsPayloadSchema>;

// ST-17 / NG-07: URL de imagem só em https, sem usuário/senha e sem esquema estranho (javascript:, data:, file:, http:).
// O CSP do web (img-src) já recusa http:// no navegador; recusar aqui dá ao lojista a mensagem na hora em vez de
// uma foto que some sozinha. Até o upload próprio (B12), o lojista cola uma URL https.
export const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => {
      // Prefixo literal "https://": "https:host/x" o parser aceita, mas o navegador o trata como relativo.
      if (!/^https:\/\//i.test(value)) return false;
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname !== "" && url.username === "" && url.password === "";
      } catch {
        return false;
      }
    },
    { message: "use um endereço que comece com https://" },
  );

const localMediaUrl = /^\/media\/stores\/[A-Za-z0-9_-]{1,64}\/[a-f0-9-]{36}-\d{2,5}\.webp$/;
const mediaImageUrl = z.string().trim().max(500).refine((value) => {
  if (httpsUrl.safeParse(value).success) return true;
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
  return env?.NODE_ENV === "development" && env.STORAGE_PUBLIC_BASE_URL === "/media" && localMediaUrl.test(value);
}, "use um endereço que comece com https://");

// Produto detalhado, extras (PD-800000). Tags: lista FECHADA (selos do cardápio); SKU: código interno do dono, 1 a 30 caracteres, único na loja, sempre em maiúsculas.
export const PRODUCT_TAGS = ["VEGANO", "VEGETARIANO", "SEM_GLUTEN", "SEM_LACTOSE", "PICANTE", "FIT"] as const;
export type ProductTag = (typeof PRODUCT_TAGS)[number];
export const productSkuSchema = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9_-]{1,30}$/, "Use de 1 a 30 caracteres: letras sem acento, números, hífen ou sublinhado."));
export const productTagsSchema = z.array(z.enum(PRODUCT_TAGS)).max(PRODUCT_TAGS.length).transform((tags) => [...new Set(tags)]);

export const createProductSchema = z.object({
  categoryId: z.string().min(1), // obrigatório (RN-CT-07, API-56): produto sem categoria nunca aparece na vitrine
  name: textField({ max: 80, min: 1 }), // API-49: sanitiza e limita (o 150 era o limite antigo, anterior a API-49)
  description: textField({ max: 300, multiline: true }).optional(),
  imageUrl: mediaImageUrl.optional().or(z.literal("")),
  priceCents: z.number().int().nonnegative().max(100_000_000), // preço NORMAL (real); em produto por peso é o preço do QUILO
  // Produto detalhado (PD): promoção e vigência (datas no FUSO DA LOJA; o servidor converte para instantes UTC), tipo, unidade de venda, prato único. Todos opcionais.
  promoCents: z.number().int().positive().max(100_000_000).nullable().optional(),
  promoStartsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  promoEndsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  kind: z.enum(["PRATO", "ADICIONAL"]).optional(),
  sellAlone: z.boolean().optional(),
  saleUnit: z.enum(["UN", "KG", "HG"]).optional(),
  minGrams: z.number().int().min(1).max(100_000).optional(),
  stepGrams: z.number().int().min(1).max(100_000).optional(),
  maxGrams: z.number().int().min(1).max(100_000).optional(),
  isSingleDish: z.boolean().optional(),
  sku: productSkuSchema.nullable().optional(),
  tags: productTagsSchema.optional(),
  portionGrams: z.number().int().min(1).max(5000).nullable().optional(),
  serves: z.number().int().min(1).max(20).nullable().optional(),
  active: z.boolean().optional(),
  // Seleção editorial do cardápio público, editável no catálogo do CRM.
  featured: z.boolean().optional(),
  position: z.number().int().optional(),
  additionals: z.array(productAdditionalInputSchema).max(50).optional(),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema.partial();

export const moveProductsSchema = z.object({ toCategoryId: z.string().min(1) });
export const reorderCategoriesSchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(200) });
export const reorderProductsSchema = z.object({ categoryId: z.string().min(1), ids: z.array(z.string().min(1)).min(1).max(1000) });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

// ---- Esgotado hoje (API-17 / B11) ----
export const SOLD_OUT_DURATIONS = ["TODAY", "MANUAL"] as const; // até o fim de hoje (padrão) | até eu reativar
export const setSoldOutSchema = z.object({
  soldOut: z.boolean(),
  duration: z.enum(SOLD_OUT_DURATIONS).optional(),
});
export type SetSoldOutInput = z.infer<typeof setSoldOutSchema>;

// ---- Histórico de pedidos e observação interna (API-54) ----
export const HISTORY_PERIODS = ["today", "yesterday", "7d", "30d", "custom"] as const;
export const HISTORY_STATUS_FILTERS = ["ALL", "ABERTO", "CONCLUIDO", "CANCELADO", "AGUARDANDO_PAGAMENTO", "PAGAMENTO_EXPIRADO"] as const;
export const orderHistoryQuerySchema = z.object({
  q: z.string().max(100).optional(),
  period: z.enum(HISTORY_PERIODS).optional(),
  from: z.string().max(10).optional(), // AAAA-MM-DD no fuso da loja (period=custom)
  to: z.string().max(10).optional(),
  status: z.enum(HISTORY_STATUS_FILTERS).optional(),
  type: orderTypeSchema.optional(),
  paymentMethod: z.string().max(20).optional(),
  refundPending: z.enum(["true", "false"]).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const orderInternalNoteSchema = z.object({ note: textField({ max: 500, multiline: true }).nullable() });
// ---- Grupos de opções (B8) ----
// Regras de negócio (mínimo/máximo coerentes, BASE = 1..1, limites) ficam na API (optionGroups.domain); aqui só o formato.

export const optionInputSchema = z.object({
  id: z.string().min(1).optional(), // presente ao editar uma opção existente
  name: textField({ max: 150, min: 1 }),
  priceCents: z.number().int().min(0).max(100_000_000),
  active: z.boolean().optional(),
  // RN-PD-12: aponta para um produto ADICIONAL da mesma loja. INHERIT (padrão ao ligar) = nome e preço do adicional; OWN = preço próprio só aqui.
  productId: z.string().min(1).max(150).nullish(),
  priceSource: z.enum(["OWN", "INHERIT"]).optional(),
});

export const optionGroupInputSchema = z.object({
  name: textField({ max: 150, min: 1 }),
  helpText: textField({ max: 300, multiline: true }).nullish().transform((v) => (v ? v : null)),
  minSelect: z.number().int().min(0).max(100).default(0),
  maxSelect: z.number().int().min(1).max(100).nullable().default(1), // null = sem limite
  maxPerOption: z.number().int().min(1).max(99).default(1),
  priceMode: z.enum(["SUM", "BASE"]).default("SUM"),
  options: z.array(optionInputSchema).max(60),
});
export type OptionGroupInput = z.infer<typeof optionGroupInputSchema>;

export const productOptionGroupsSchema = z.object({ groupIds: z.array(z.string().min(1)).max(50) });
/** Tela do grupo: os produtos que devem usar este grupo (lista completa). */
export const groupProductsSchema = z.object({ productIds: z.array(z.string().min(1)).max(1000) });

// ---- Caixa (painel) ----

export const openCashSessionSchema = z.object({
  openingBalanceCents: z.number().int().nonnegative().max(100_000_000), // teto da RN-CX-12 (R$ 1.000.000,00)
  notes: textField({ max: 300, multiline: true }).optional(),
});
export type OpenCashSessionInput = z.infer<typeof openCashSessionSchema>;

// `closingBalanceCents` ausente/nulo NUNCA vira 0 por omissão: o servidor responde 400 CASH_COUNTED_REQUIRED (zero digitado de propósito vale).
// `reason`/`reasonText` são validados pelo servidor contra a lista fechada (CASH_REASON_REQUIRED / CASH_REASON_INVALID).
export const closeCashSessionSchema = z.object({
  closingBalanceCents: z.number().int().nonnegative().max(100_000_000).nullable().optional(),
  sessionId: z.string().min(1).max(128).optional(),
  expectedBalanceCents: z.number().int().safe().optional(),
  notes: textField({ max: 300, multiline: true }).optional(),
  reason: z.string().max(40).nullable().optional(),
  reasonText: textField({ max: 400 }).nullable().optional(), // limpa aqui; o limite de 200 do motivo OUTRO é regra do servidor (CASH_REASON_INVALID, API-27)
});
export type CloseCashSessionInput = z.infer<typeof closeCashSessionSchema>;

export const cashMovementTypeSchema = z.enum(["SUPRIMENTO", "SANGRIA"]);

// Motivo OBRIGATÓRIO em toda movimentação (RN-CX-07): o servidor valida `reason` contra a lista do TIPO; `notes` NÃO substitui `reason`.
export const createCashMovementSchema = z.object({
  type: cashMovementTypeSchema,
  amountCents: z.number().int().positive().max(100_000_000),
  notes: textField({ max: 300, multiline: true }).optional(),
  reason: z.string().max(40).nullable().optional(),
  reasonText: textField({ max: 400 }).nullable().optional(), // limpa aqui; o limite de 200 do motivo OUTRO é regra do servidor (CASH_REASON_INVALID, API-27)
});
export const setCashStaffLimitSchema = z.object({ limitCents: z.number().int().nonnegative().max(100_000_000) });
export type CreateCashMovementInput = z.infer<typeof createCashMovementSchema>;

// ---- Cupons (painel + storefront) ----

export const couponDiscountTypeSchema = z.enum(["PERCENT", "FIXED"]);

export const createCouponSchema = z.object({
  // RN-CP-08: 3 a 20 caracteres, só letras sem acento, números, hífen e sublinhado; guardado em maiúsculas.
  code: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9_-]{3,20}$/, "use de 3 a 20 caracteres: letras sem acento, números, hífen ou sublinhado")),
  discountType: couponDiscountTypeSchema,
  discountValue: z.number().int().positive().max(100_000_000),
  active: z.boolean().optional(),
  maxUses: z.number().int().positive().max(1_000_000).optional(),
  minOrderCents: z.number().int().nonnegative().max(100_000_000).optional(),
  // Validade: "AAAA-MM-DD" (vale até 23:59 desse dia, no fuso da loja) ou um instante ISO. Que não seja passado é regra do servidor.
  expiresAt: z
    .string()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isNaN(Date.parse(v)), "data inválida")
    .optional(),
});
export type CreateCouponInput = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = createCouponSchema.partial();
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;

// ---- Conta / personalização da loja ----

export const updateStoreSettingsSchema = z.object({
  name: textField({ max: 150, min: 1 }).optional(),
  logoUrl: mediaImageUrl.optional().or(z.literal("")),
  coverImageUrl: mediaImageUrl.optional().or(z.literal("")),
  primaryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "use um hex de cor, ex. #16a34a")
    .optional()
    .or(z.literal("")),
  customDomain: customDomainSchema.optional().or(z.literal("")), // SEC-14
  address: textField({ max: 300, multiline: true }).optional(), // API-49
  whatsapp: z
    .string()
    .regex(/^[0-9]{10,15}$/, "confira o WhatsApp: DDD e número, ex. (21) 99999-9999")
    .optional()
    .or(z.literal("")),
  instagramUrl: httpsUrl.optional().or(z.literal("")),
  facebookUrl: httpsUrl.optional().or(z.literal("")),
  tiktokUrl: httpsUrl.optional().or(z.literal("")),
  websiteUrl: httpsUrl.optional().or(z.literal("")),
  openingHours: textField({ max: 200 }).optional(),
  minOrderCents: z.number().int().nonnegative().max(100_000_000).optional(),
  deliveryEnabled: z.boolean().optional(),
  pickupEnabled: z.boolean().optional(),
  tableEnabled: z.boolean().optional(), // atendimento nas mesas (garçom ou QR)
  hideSoldOutProducts: z.boolean().optional(),
  menuLayout: z.enum(["CLASSIC", "REELS"]).optional(), // modelo do cardápio público
  deliveryFeeCents: z.number().int().nonnegative().max(10_000_000).optional(),
  timezone: z.enum(STORE_TIMEZONES).optional(), // SSOT D1: lista fechada; fora dela a rota responde TIMEZONE_INVALID
});
export type UpdateStoreSettingsInput = z.infer<typeof updateStoreSettingsSchema>;

// ---- Entregadores ----

// Entregador: cadastro completo. Valores de remuneração só o DONO altera (a rota recusa para a equipe).
export const DELIVERER_BONDS = ["PROPRIO", "TERCEIRIZADO", "OUTRO"] as const;
export const DELIVERER_PAY_MODES = ["POR_ENTREGA", "DIARIA", "DIARIA_MAIS_ENTREGA", "PERSONALIZADO"] as const;
const payCents = z.number().int().nonnegative().max(10_000_000);
export const createDelivererSchema = z.object({
  name: textField({ max: 80, min: 1 }),
  phone: phoneSchema.optional(),
  document: textField({ max: 30, min: 1 }).nullable().optional(),
  vehicle: textField({ max: 120, min: 1 }).nullable().optional(),
  note: textField({ max: 300, min: 1 }).nullable().optional(),
  bond: z.enum(DELIVERER_BONDS).optional(),
  payMode: z.enum(DELIVERER_PAY_MODES).optional(),
  perDeliveryCents: payCents.optional(),
  dailyCents: payCents.optional(),
  available: z.boolean().optional(),
});
export type CreateDelivererInput = z.infer<typeof createDelivererSchema>;
export const DELIVERER_PAY_FIELDS = ["payMode", "perDeliveryCents", "dailyCents"] as const;

export const updateDelivererSchema = createDelivererSchema.partial().extend({
  active: z.boolean().optional(),
});
export type UpdateDelivererInput = z.infer<typeof updateDelivererSchema>;

export const assignDelivererSchema = z.object({
  delivererId: z.string().min(1).nullable(),
});
export type AssignDelivererInput = z.infer<typeof assignDelivererSchema>;

// ---- Chaves de impressora (device tokens) ----

export const createDeviceTokenSchema = z.object({
  label: textField({ max: 100 }).optional(),
});
export type CreateDeviceTokenInput = z.infer<typeof createDeviceTokenSchema>;

// Login do programa da impressora pelo navegador (PKCE S256, RFC 7636): o painel autoriza com o `challenge`; o programa troca o
// código pela chave mostrando o `verifier`, que nunca saiu do computador dele.
export const authorizePrinterLinkSchema = createDeviceTokenSchema.extend({
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  replaceTokenId: z.string().min(1).max(40).optional(),
});
export type AuthorizePrinterLinkInput = z.infer<typeof authorizePrinterLinkSchema>;
export const exchangePrinterLinkSchema = z.object({
  code: z.string().min(20).max(100),
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});
export type ExchangePrinterLinkInput = z.infer<typeof exchangePrinterLinkSchema>;

// ---- Feedback do painel ----

export const createFeedbackSchema = z.object({
  message: textField({ max: 2000, min: 1, multiline: true }),
});
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;

// ---- Privacidade: anonimizar cliente (API-52, RN-PV-01..10) ----
// Motivo por CÓDIGO, nunca texto livre (a auditoria não pode guardar dado pessoal): quem pediu a anonimização.
export const ANONYMIZE_REASONS = ["HOLDER_REQUEST", "STORE_DECISION", "ACCOUNT_CLOSURE"] as const;
export const anonymizeTargetSchema = z
  .object({
    phone: z.string().trim().min(8).max(30).optional(),
    orderCode: z.string().trim().min(1).max(20).optional(),
  })
  .refine((v) => Boolean(v.phone) !== Boolean(v.orderCode), { message: "Informe o telefone OU o código do pedido." });
export const anonymizeCustomerSchema = z
  .object({
    phone: z.string().trim().min(8).max(30).optional(),
    orderCode: z.string().trim().min(1).max(20).optional(),
    reason: z.enum(ANONYMIZE_REASONS),
    // A confirmação REPETE o efeito: quantos pedidos o dono viu na prévia. Se o número mudou, nada é feito (409).
    expectedOrders: z.number().int().min(1).max(10_000),
    // Reautenticação SEM MFA ativa (com MFA vale o código no header x-mfa-challenge). Nunca é registrada.
    currentPassword: z.string().min(1).max(200).optional(),
  })
  .refine((v) => Boolean(v.phone) !== Boolean(v.orderCode), { message: "Informe o telefone OU o código do pedido." });
export const exportCustomerSchema = z
  .object({
    phone: z.string().trim().min(8).max(30).optional(),
    orderCode: z.string().trim().min(1).max(20).optional(),
    currentPassword: z.string().min(1).max(200).optional(),
  })
  .refine((v) => Boolean(v.phone) !== Boolean(v.orderCode), { message: "Informe o telefone OU o código do pedido." });
export type ExportCustomerInput = z.infer<typeof exportCustomerSchema>;
export type AnonymizeCustomerInput = z.infer<typeof anonymizeCustomerSchema>;

// ---- Loja disponível/fechada ----

export const storeAvailabilitySchema = z.object({ acceptingOrders: z.boolean() });
export type StoreAvailabilityInput = z.infer<typeof storeAvailabilitySchema>;

// ---- Horário de funcionamento (B5) ----
// Dia 0 = domingo (como Date#getDay). "24:00" só vale como fim. Validações de sobreposição ficam na API.

const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM");
const hhmmEndSchema = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "use HH:MM");
export const scheduleIntervalSchema = z.object({ start: hhmmSchema, end: hhmmEndSchema });
export const storeScheduleSchema = z.object({
  week: z.array(z.array(scheduleIntervalSchema).max(6)).length(7),
  exceptions: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD"),
        closed: z.boolean(),
        intervals: z.array(scheduleIntervalSchema).max(6).optional(),
      }),
    )
    .max(200)
    .default([]),
  cutoffMinutes: z.number().int().min(0).max(240).default(0),
});
export type StoreScheduleInput = z.infer<typeof storeScheduleSchema>;
export const updateStoreHoursSchema = z.object({ schedule: storeScheduleSchema.nullable() });
// PR-03/a2: sugestão de grade a partir do texto. `text` ausente = usa o texto LEGADO da loja. Não grava nada.
export const suggestHoursSchema = z.object({ text: textField({ max: 500, multiline: true }).optional() }).strict();
// Tempo médio de preparo por modalidade (RN-PZ-01): 5 a 240 minutos; null limpa (sem previsão; nada é inventado).
const prepMinutesSchema = z.number().int().min(5).max(240).nullable();
export const updatePrepTimesSchema = z.object({ deliveryMinutes: prepMinutesSchema, pickupMinutes: prepMinutesSchema });
export type UpdatePrepTimesInput = z.infer<typeof updatePrepTimesSchema>;
export const storeStatusActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("PAUSE"), minutes: z.union([z.literal(15), z.literal(30), z.literal(60)]) }),
  z.object({ action: z.literal("CLOSE_TODAY") }),
  z.object({ action: z.literal("RESUME") }),
]);
export type StoreStatusAction = z.infer<typeof storeStatusActionSchema>;
// Modo ocupado (g1, RN-OCU-01/05): 15, 30, 60 ou 120 min (máx. 4 h seguidas); prazo extra opcional de 10, 20 ou 30 min.
export const BUSY_MAX_MINUTES = 240;
export const busyRequestSchema = z.object({
  minutes: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(120)]),
  extraMinutes: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
});
export type BusyRequest = z.infer<typeof busyRequestSchema>;
// Motivo de a loja não receber pedido agora (`hours.reason` e `store.reason` do cardápio público): o web lê pelo enum, não por texto.
export const storeClosedReasonSchema = z.enum(["SWITCHED_OFF", "PAUSED", "CLOSED_TODAY", "OUTSIDE_HOURS", "BUSY"]);
export type StoreClosedReason = z.infer<typeof storeClosedReasonSchema>;

// ---- Planos e assinatura ----

export const checkoutPlanSchema = z.object({ planCode: z.string().min(1).max(50) });
export type CheckoutPlanInput = z.infer<typeof checkoutPlanSchema>;

// ---- Avisos da plataforma ----

export const createNoticeSchema = z.object({
  title: textField({ max: 150, min: 1 }),
  body: textField({ max: 2000, min: 1, multiline: true }),
  imageUrl: httpsUrl.optional(), // SEC-14: so https
  expiresAt: z.string().datetime().optional(),
});
export type CreateNoticeInput = z.infer<typeof createNoticeSchema>;

// ---- Confirmação de segurança (MFA por e-mail) ----

// SEC-13: ações irreversíveis ou de controle de acesso. Cada uma exige um código de uso único com ESTA finalidade (MFA_ENFORCED).
export const MFA_PURPOSES = ["refund", "change_password", "delete_user", "connect_payment", "disconnect_payment", "device_token_create", "device_token_revoke", "cancel_subscription", "invite_owner", "anonymize_customer", "export_customer"] as const;
export const mfaPurposeSchema = z.enum(MFA_PURPOSES);
export type MfaPurpose = z.infer<typeof mfaPurposeSchema>;

export const mfaChallengeSchema = z.object({ purpose: mfaPurposeSchema });
export type MfaChallengeInput = z.infer<typeof mfaChallengeSchema>;

export const mfaVerifySchema = z.object({
  challengeId: z.string().min(1).max(100),
  code: z.string().regex(/^\d{6}$/, "o código tem 6 dígitos"),
});
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

// ---- Fila de impressão (ADR-0004 §8) ----
// Corpo do ack que o print-client envia. `code` e `error` vêm do computador da loja: NÃO são confiáveis (a API normaliza
// o código para a lista fechada e sanitiza o texto); aqui só se limita o tamanho aceito.
export const printAckSchema = z.object({
  status: z.enum(["PRINTED", "FAILED"]),
  code: z.string().max(40).optional(),
  error: z.string().max(2000).optional(),
});
export type PrintAckInput = z.infer<typeof printAckSchema>;

// Modo de impressão da loja (ADR-0004 §8.12). Só o OWNER altera.
export const printModeSchema = z.enum(["LEGACY", "QUEUE"]);
export type PrintModeValue = z.infer<typeof printModeSchema>;
export const setPrintModeSchema = z.object({ mode: printModeSchema });
export const customerReceiptModeSchema = z.enum(["OFF", "ALWAYS", "DELIVERY"]);
export type CustomerReceiptModeValue = z.infer<typeof customerReceiptModeSchema>;
export const setCustomerReceiptSchema = z.object({ mode: customerReceiptModeSchema }).strict();

// ---- Taxa de entrega por bairro (API-16 / B9) ----
export const DELIVERY_ZONE_LIMIT = 300; // RN-B9-09
const zoneMinutes = z.number().int().min(1).max(1440);
export const deliveryZoneFieldsSchema = z.object({
  name: textField({ max: 100, min: 1 }),
  feeCents: z.number().int().nonnegative().max(10_000_000),
  etaMinMinutes: zoneMinutes.nullable().optional(),
  etaMaxMinutes: zoneMinutes.nullable().optional(),
  freeFromCents: z.number().int().positive().max(100_000_000).nullable().optional(),
  active: z.boolean().optional(),
  // Entregas: cidade/UF (bairros de mesmo nome em cidades diferentes), região, pedido mínimo, observação e pausa.
  city: textField({ max: 80 }).nullable().optional(),
  state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a sigla do estado (ex.: SP).").nullable().optional(),
  region: textField({ max: 60 }).nullable().optional(),
  minOrderCents: z.number().int().positive().max(100_000_000).nullable().optional(),
  notes: textField({ max: 300 }).nullable().optional(),
  pausedUntil: z.string().datetime().nullable().optional(),
});

/** Situação do bairro para o cliente: atendido, pausado (até `pausedUntil`) ou desativado. Mesma regra na API e no painel. */
export type DeliveryZoneStatus = "ATIVO" | "PAUSADO" | "INATIVO";
export function deliveryZoneStatus(zone: { active: boolean; pausedUntil?: Date | string | null }, now: Date = new Date()): DeliveryZoneStatus {
  if (!zone.active) return "INATIVO";
  if (zone.pausedUntil && new Date(zone.pausedUntil).getTime() > now.getTime()) return "PAUSADO";
  return "ATIVO";
}
export const DELIVERY_ZONE_STATUS_LABEL: Record<DeliveryZoneStatus, string> = { ATIVO: "Atendido", PAUSADO: "Pausado", INATIVO: "Desativado" };
export function zoneMinOrderMessage(minOrderCents: number): string {
  return `Para entregar neste bairro, o pedido mínimo é ${formatCents(minOrderCents)}.`;
}
export const createDeliveryZoneSchema = deliveryZoneFieldsSchema.refine(
  (v) => v.etaMinMinutes == null || v.etaMaxMinutes == null || v.etaMinMinutes <= v.etaMaxMinutes,
  { message: "o prazo mínimo não pode passar do máximo", path: ["etaMinMinutes"] },
);
export type CreateDeliveryZoneInput = z.infer<typeof createDeliveryZoneSchema>;
export const updateDeliveryZoneSchema = deliveryZoneFieldsSchema.partial();
export type UpdateDeliveryZoneInput = z.infer<typeof updateDeliveryZoneSchema>;

export const importDeliveryZonesSchema = z.object({
  text: z.string().max(60_000), // uma linha por bairro: "nome; taxa"
  dryRun: z.boolean().optional(), // true = só pré-visualiza (nada é gravado)
});
export type ImportDeliveryZonesInput = z.infer<typeof importDeliveryZonesSchema>;

export const DELIVERY_OUTSIDE_MODES = ["REFUSE", "DEFAULT_FEE"] as const;
export const deliveryZonesConfigSchema = z.object({
  outsideMode: z.enum(DELIVERY_OUTSIDE_MODES).optional(),
  freeShippingFromCents: z.number().int().positive().max(100_000_000).nullable().optional(),
});
export type DeliveryZonesConfigInput = z.infer<typeof deliveryZonesConfigSchema>;
// ---- Onboarding e verificação de e-mail (API-26 / ONB) ----
// RN-ONB-02: endereços do cardápio que a plataforma usa para ela mesma (lista inicial; a final fecha com o Atlas).
export const RESERVED_SLUGS = [
  "admin", "api", "app", "loja", "lojas", "dashboard", "painel", "login", "logout", "cadastro", "registro", "register", "auth",
  "www", "mail", "suporte", "ajuda", "help", "status", "health", "static", "assets", "public", "pedido", "pedidos", "mesa",
  "cardapio", "meucardapio", "plataforma", "termos", "privacidade", "planos", "preco", "precos", "blog", "docs", "webhook", "webhooks",
  // Rotas e pastas de topo do web e da borda: a loja fica na RAIZ do site (storeMenuPath), então nenhum slug pode ter o nome de
  // uma delas (guarda: apps/web/core/routing/storeRoutes.test.ts).
  "media", "dev", "esqueci-senha", "reset-senha", "verificar-email", "stores", "ws", "campanhas", "fonts", "local-ramenku",
  "icon", "apple-icon", "opengraph-image", "twitter-image", "sitemap", "robots", "manifest", "favicon", "parceiro", "parceiros",
  "downloads", "conectar-impressora",
] as const;
export const isReservedSlug = (slug: string): boolean => (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase()) || slug.startsWith("_");

/**
 * Endereço público do cardápio: a loja fica na RAIZ do site (ex.: app.vitryfood.com.br/pizzaria; 14/12/2026, a pedido do dono).
 * O Next serve /<slug> pela rota /loja/<slug> e redireciona o endereço antigo /loja/<slug> para cá (apps/web/next.config.mjs).
 * Pedido, mesa e página de links continuam em /loja/<slug>/... (QR das mesas e links de pedido já impressos seguem valendo).
 */
export const storeMenuPath = (slug: string): string => `/${encodeURIComponent(slug)}`;

export const verifyEmailSchema = z.object({ token: z.string().min(1).max(200) });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const ONBOARDING_STEPS = ["STORE_DATA", "HOURS", "FIRST_PRODUCT", "DELIVERY", "PAYMENTS", "PRINTER", "TEST_ORDER", "SHARE"] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
export const onboardingStepStatusSchema = z.object({ status: z.enum(["DONE", "SKIPPED", "PENDING"]) });
export type OnboardingStepStatusInput = z.infer<typeof onboardingStepStatusSchema>;
// ---- Back-office da plataforma (API-25) ----

const platformReason = z.string().trim().min(5, "informe o motivo (mínimo 5 caracteres)").max(300);

export const platformLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export const platformMfaVerifySchema = z.object({
  challengeId: z.string().min(1).max(100),
  code: z.string().regex(/^\d{6}$/, "o código tem 6 dígitos"),
});

// Terceira etapa da entrada da equipe (13/12/2026, back-office aberto à internet): o código do APP AUTENTICADOR, com o ticket que o
// /api/platform/auth/verify devolveu quando o código do e-mail conferiu. Só esta etapa abre a sessão.
export const platformTotpSchema = z.object({
  ticket: z.string().min(20).max(200),
  code: z.string().regex(/^\d{6}$/, "o código tem 6 dígitos"),
});
/** Resposta do /api/platform/auth/verify: falta o código do app (`totp`) ou ligar o app pela primeira vez, lendo o QR (`totp_setup`). */
export type PlatformVerifyResult =
  | { step: "totp"; ticket: string }
  | { step: "totp_setup"; ticket: string; secret: string; otpauthUrl: string };

export const PLATFORM_MFA_PURPOSES = ["platform_login", "platform_credit_grant", "platform_billing", "platform_team", "platform_partner"] as const;
export const platformMfaChallengeSchema = z.object({ purpose: z.enum(PLATFORM_MFA_PURPOSES).exclude(["platform_login"]) });

export const platformStoreListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  availability: z.enum(["available", "suspended"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const platformReasonSchema = z.object({ reason: platformReason });
export const platformExtendTrialSchema = z.object({ days: z.number().int().min(1).max(60), reason: platformReason });

export const platformCreateNoticeSchema = createNoticeSchema;

/** Teto de um lançamento de créditos. O servidor pode baixar com CREDIT_GRANT_MAX, nunca passar daqui. */
export const CREDIT_GRANT_HARD_MAX = 20_000;
/** Saldo máximo de créditos de uma loja (decisão do dono, 18/12/2026). Concessão e compra que passariam daqui são recusadas. */
export const AI_CREDIT_BALANCE_MAX = 20_000;

/** COMPRA DE CRÉDITOS pelo painel (Pix): pacote à venda. Os pacotes vêm de CREDIT_PACKAGES no servidor; sem ele, não há venda. */
export type CreditPackage = { credits: number; priceCents: number };
export const creditPurchaseSchema = z.object({ credits: z.number().int().min(1).max(AI_CREDIT_BALANCE_MAX) });
export type CreditPurchaseInput = z.infer<typeof creditPurchaseSchema>;
export const platformCreditGrantSchema = z
  .object({
    reason: z.enum(["PURCHASE", "GRANT", "ADJUST"]),
    credits: z.number().int().min(-CREDIT_GRANT_HARD_MAX).max(CREDIT_GRANT_HARD_MAX).refine((value) => value !== 0, "a quantidade não pode ser zero"),
    note: platformReason,
    externalRef: z.string().trim().min(3).max(120).regex(/^[\w .\-/#:]+$/, "referência com caracteres inválidos").optional(),
    priceCents: z.number().int().min(0).max(100_000_000).optional(),
    expiresAt: z.string().datetime().optional(),
    idempotencyKey: z.string().trim().min(8).max(100),
    password: z.string().min(1).max(200),
  })
  .superRefine((value, ctx) => {
    if (value.reason !== "ADJUST" && value.credits < 0) ctx.addIssue({ code: "custom", path: ["credits"], message: "só o ajuste (ADJUST) pode ser negativo" });
    if (value.reason === "PURCHASE" && !value.externalRef) ctx.addIssue({ code: "custom", path: ["externalRef"], message: "compra exige a referência do pagamento recebido" });
    if (value.credits < 0 && (value.priceCents !== undefined || value.externalRef !== undefined)) ctx.addIssue({ code: "custom", path: ["priceCents"], message: "ajuste negativo não leva preço nem referência de pagamento" });
  });
export type PlatformCreditGrantInput = z.infer<typeof platformCreditGrantSchema>;

// COBRANÇA DA LOJA pelo back-office (14/12/2026, só ADMIN): pagamento recebido FORA do Mercado Pago, troca de plano, cancelar e desfazer.
/** Formas de um pagamento manual (exibição no web: features/plataforma/cobranca/billingModel.ts). */
export const MANUAL_PAYMENT_METHODS = ["PIX", "TRANSFERENCIA", "DINHEIRO", "BOLETO", "CARTAO", "OUTRO"] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
/** Meses que um registro pode cobrir (cada mês soma 30 dias ao período, como uma cobrança paga). */
export const MANUAL_PAYMENT_MAX_PERIODS = 12;
const planCodeField = z.string().trim().min(1).max(40);
export const platformManualPaymentSchema = z.object({
  planCode: planCodeField,
  periods: z.number().int().min(1).max(MANUAL_PAYMENT_MAX_PERIODS),
  amountCents: z.number().int().min(1).max(10_000_000),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  /** Quando o dinheiro entrou (não pode ser no futuro nem de mais de um ano atrás: conferido no servidor). */
  paidAt: z.string().datetime(),
  reference: z.string().trim().min(3).max(120).regex(/^[\w .\-/#:]+$/, "referência com caracteres inválidos").optional(),
  note: platformReason,
  idempotencyKey: z.string().trim().min(8).max(100),
  password: z.string().min(1).max(200),
});
export type PlatformManualPaymentInput = z.infer<typeof platformManualPaymentSchema>;
export const platformChangePlanSchema = z.object({ planCode: planCodeField, reason: platformReason });
/** Cortesia (só ADMIN): a loja fica no plano escolhido, sem cobrança, até `until`. Limite de 5 anos a partir de hoje. */
export const COURTESY_MAX_DAYS = 5 * 366;
export const platformGrantCourtesySchema = z.object({
  planCode: planCodeField,
  /** Fim da cortesia (o painel manda o fim do dia escolhido). Conferido no servidor: no futuro, depois do período já pago, até 5 anos. */
  until: z.string().datetime(),
  reason: platformReason,
  password: z.string().min(1).max(200),
});
export type PlatformGrantCourtesyInput = z.infer<typeof platformGrantCourtesySchema>;

// EQUIPE DA PLATAFORMA (/plataforma/equipe, só ADMIN, 14/12/2026): convidar, trocar o papel, tirar/devolver o acesso, zerar o app autenticador
// e mandar link de senha nova. Toda mudança pede a senha de quem faz + código por e-mail (propósito "platform_team"). Ninguém muda a
// própria conta por aqui (peça a outro ADMIN; a primeira conta e as emergências seguem no script create-platform-admin.ts).
export const PLATFORM_ROLES = ["ADMIN", "SUPPORT"] as const;
export type PlatformRoleName = (typeof PLATFORM_ROLES)[number];
/** Senha da equipe: mais longa que a das lojas (a mesma regra do script create-platform-admin.ts). */
export const PLATFORM_MIN_PASSWORD_LENGTH = 12;
export const PLATFORM_PASSWORD_TOO_SHORT_MESSAGE = `A senha precisa ter pelo menos ${PLATFORM_MIN_PASSWORD_LENGTH} caracteres.`;
/** Validade do link de convite ou de senha nova. */
export const PLATFORM_PASSWORD_LINK_HOURS = 24;
const confirmPassword = z.string().min(1).max(200);
export const platformTeamInviteSchema = z.object({ email: emailField, role: z.enum(PLATFORM_ROLES), password: confirmPassword });
export const platformTeamRoleSchema = z.object({ role: z.enum(PLATFORM_ROLES), password: confirmPassword });
/** Tirar ou devolver o acesso e zerar o app: sempre com motivo. */
export const platformTeamReasonSchema = z.object({ reason: platformReason, password: confirmPassword });
export const platformTeamConfirmSchema = z.object({ password: confirmPassword });
/** Página pública /plataforma/senha (o token vem do link do e-mail). */
export const platformSetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(PLATFORM_MIN_PASSWORD_LENGTH, PLATFORM_PASSWORD_TOO_SHORT_MESSAGE).max(200),
});

/**
 * Situação de cada pessoa: `invited` = convite válido, ainda sem senha; `invite_expired` = convite venceu (mande outro);
 * `needs_app` = já tem senha, falta a primeira entrada com o app autenticador; `active`; `disabled` = sem acesso.
 */
export type PlatformTeamStatus = "invited" | "invite_expired" | "needs_app" | "active" | "disabled";
export type PlatformTeamMember = {
  id: string;
  email: string;
  role: PlatformRoleName;
  status: PlatformTeamStatus;
  createdAt: string;
  /** Última entrada completa (senha + e-mail + app); null = nunca entrou. */
  lastLoginAt: string | null;
  /** Link de senha ainda válido (convite ou senha nova) e até quando vale. */
  pendingLink: { purpose: "invite" | "reset"; expiresAt: string } | null;
  /** É a conta de quem está vendo: a tela não oferece mudança nela. */
  you: boolean;
};
export type PlatformTeamList = { members: PlatformTeamMember[] };
/** Resposta das ações que mandam e-mail (convite, link de senha): `emailSent: false` = o registro foi feito, mas o e-mail não saiu. */
export type PlatformTeamLinkResult = { member: PlatformTeamMember; emailSent: boolean };

export type PlatformPlanOption = { code: string; name: string; priceCents: number; active: boolean };
/** Cobrança da assinatura como o back-office vê (Mercado Pago ou manual). */
export type PlatformSubscriptionPayment = {
  id: string;
  planCode: string;
  /** Nome do plano para a tela (null se o plano não existir mais). */
  planName: string | null;
  status: string;
  amountCents: number;
  createdAt: string;
  paidAt: string | null;
  manual: boolean;
  method: ManualPaymentMethod | null;
  reference: string | null;
  note: string | null;
  periods: number;
  /** E-mail de quem da equipe registrou (só no manual). */
  recordedBy: string | null;
};

// PARCEIROS (/plataforma/parceiros, só ADMIN, 14/12/2026): vendedores que trazem lojas. O parceiro ganha uma parte da TAXA DE
// IMPLEMENTAÇÃO (combinada com cada loja e registrada aqui quando recebida) e de cada MENSALIDADE paga, enquanto a loja pagar. A comissão
// nasce do dinheiro RECEBIDO e grava o percentual da época. Toda mudança pede a senha + código por e-mail (propósito "platform_partner";
// a taxa de implementação, como o pagamento manual, usa "platform_billing").
/** Percentuais da comissão em centésimos de ponto (3000 = 30%). Mudar aqui vale para o dinheiro que entrar depois. */
export const PARTNER_COMMISSION_RATE_BPS = { IMPLEMENTATION: 3000, MONTHLY: 500 } as const;
/** Comissão de um valor recebido, arredondada ao centavo (meio centavo sobe). */
export const partnerCommissionCents = (baseCents: number, rateBps: number) => Math.round((baseCents * rateBps) / 10_000);
/** Percentual para a tela: 3000 → "30%", 250 → "2,5%". */
export const formatRateBps = (rateBps: number) => `${(rateBps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
/** Parâmetro do link de indicação: `/cadastro?parceiro=CODIGO`. */
export const PARTNER_REFERRAL_PARAM = "parceiro";
/** Caminho do link de indicação (a API soma a origem do app; o cadastro lê o parâmetro). */
export const partnerReferralPath = (code: string) => `/cadastro?${PARTNER_REFERRAL_PARAM}=${encodeURIComponent(code)}`;
/** Código do parceiro: 3 a 24 caracteres, letras MAIÚSCULAS sem acento, números e hífen (não começa com hífen). */
export const PARTNER_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,23}$/;
export const normalizePartnerCode = (raw: string) => raw.trim().toUpperCase();
const partnerCodeField = z.string().trim().toUpperCase().regex(PARTNER_CODE_PATTERN, "o código tem de 3 a 24 letras, números ou hífen");
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => (value ? value : undefined));
const partnerFields = {
  name: z.string().trim().min(2, "informe o nome").max(120),
  email: emailField,
  phone: z.union([phoneSchema, z.literal("")]).optional().transform((value) => (value ? value : undefined)),
  pixKey: optionalText(140),
  note: optionalText(300),
};
/** Código opcional: sem ele, o servidor gera um a partir do nome. Depois de criado, o código não muda (os links já foram divulgados). */
export const platformPartnerCreateSchema = z.object({ ...partnerFields, code: partnerCodeField.optional(), password: confirmPassword });
export const platformPartnerUpdateSchema = z.object({ ...partnerFields, password: confirmPassword });
/** Desativar (fecha o link de indicação; as lojas dele continuam gerando comissão) ou reativar: sempre com motivo. */
export const platformPartnerStatusSchema = z.object({ reason: platformReason, password: confirmPassword });
/** Vincular a loja a um parceiro (`partnerId`) ou tirar o vínculo (`null`). Só vale para o dinheiro que entrar depois. */
export const platformStorePartnerSchema = z.object({ partnerId: z.string().trim().min(1).max(64).nullable(), reason: platformReason, password: confirmPassword });
const paymentReference = z.string().trim().min(3).max(120).regex(/^[\w .\-/#:]+$/, "referência com caracteres inválidos").optional();
/** Taxa de implementação recebida de uma loja (valor combinado com ela). */
export const platformImplementationPaymentSchema = z.object({
  amountCents: z.number().int().min(1).max(100_000_000),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  paidAt: z.string().datetime(),
  reference: paymentReference,
  note: platformReason,
  idempotencyKey: z.string().trim().min(8).max(100),
  password: confirmPassword,
});
export type PlatformImplementationPaymentInput = z.infer<typeof platformImplementationPaymentSchema>;
/**
 * Pagamento ao parceiro: quita TODAS as comissões em aberto ganhas até `until`. `expectedCents` é o total que a pessoa revisou na tela:
 * se mudou no meio do caminho (entrou ou saiu comissão), o servidor recusa e a tela mostra o valor novo.
 */
export const platformPartnerPayoutSchema = z.object({
  until: z.string().datetime(),
  expectedCents: z.number().int().min(1).max(100_000_000),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  paidAt: z.string().datetime(),
  reference: paymentReference,
  note: optionalText(300),
  idempotencyKey: z.string().trim().min(8).max(100),
  password: confirmPassword,
});
export type PlatformPartnerPayoutInput = z.infer<typeof platformPartnerPayoutSchema>;

export type PartnerCommissionKindName = "IMPLEMENTATION" | "MONTHLY" | "REVERSAL";
/** `pending` = a pagar; `paid` = entrou num pagamento ao parceiro; `canceled` = o cliente teve o dinheiro devolvido antes do pagamento. */
export type PartnerCommissionStatus = "pending" | "paid" | "canceled";
export type PartnerLinkSource = "SIGNUP" | "PLATFORM";
export type PlatformPartnerSummary = {
  id: string;
  name: string;
  email: string;
  code: string;
  disabled: boolean;
  createdAt: string;
  /** Lojas vinculadas hoje. */
  storeCount: number;
  /** Soma das comissões em aberto (pode incluir estornos negativos). */
  pendingCents: number;
  /** Total já pago ao parceiro. */
  paidCents: number;
};
export type PlatformPartnerList = { partners: PlatformPartnerSummary[] };
export type PlatformPartnerStore = {
  id: string;
  name: string;
  slug: string;
  linkedAt: string | null;
  source: PartnerLinkSource | null;
  planName: string | null;
  subscriptionStatus: string | null;
};
export type PlatformPartnerCommission = {
  id: string;
  kind: PartnerCommissionKindName;
  status: PartnerCommissionStatus;
  /** null = a loja foi apagada depois. */
  storeId: string | null;
  storeName: string | null;
  baseCents: number;
  rateBps: number;
  amountCents: number;
  earnedAt: string;
  payoutId: string | null;
  cancelReason: string | null;
};
export type PlatformPartnerPayout = {
  id: string;
  amountCents: number;
  method: ManualPaymentMethod;
  paidAt: string;
  reference: string | null;
  note: string | null;
  recordedBy: string | null;
  commissionCount: number;
};
export type PlatformPartnerDetail = {
  partner: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    pixKey: string | null;
    note: string | null;
    code: string;
    disabledAt: string | null;
    createdAt: string;
    /** Link de indicação pronto para mandar ao parceiro. */
    referralUrl: string;
  };
  stores: PlatformPartnerStore[];
  /** Todas as comissões em aberto e as últimas pagas/canceladas, da mais nova para a mais antiga. */
  commissions: PlatformPartnerCommission[];
  payouts: PlatformPartnerPayout[];
  totals: { pendingCents: number; paidCents: number };
  portal: PlatformPartnerPortal;
};
export type PlatformImplementationPayment = {
  id: string;
  amountCents: number;
  method: ManualPaymentMethod;
  paidAt: string;
  reference: string | null;
  note: string;
  recordedBy: string | null;
  /** Comissão gerada para o parceiro (null = a loja não tinha parceiro quando o dinheiro entrou). */
  commissionCents: number | null;
};
/** Painel "Parceiro e implementação" da ficha da loja no back-office. */
export type PlatformStorePartner = {
  partner: { id: string; name: string; code: string; disabled: boolean } | null;
  linkedAt: string | null;
  source: PartnerLinkSource | null;
  implementationPayments: PlatformImplementationPayment[];
  commissions: PlatformPartnerCommission[];
};

// ---- Portal do parceiro (/parceiro, 14/12/2026) ----
// O parceiro acompanha as lojas que trouxe, as comissões e os pagamentos. Entra com e-mail + senha + código por e-mail (como a equipe, sem o
// app autenticador). O acesso nasce de um convite mandado pela equipe na ficha do parceiro; o link cria a senha. Ele só muda o TELEFONE: a
// chave Pix (para onde vai o dinheiro) só a equipe troca, para uma senha roubada não desviar o pagamento.
export const PARTNER_PORTAL_PATH = "/parceiro";
/** Validade do link de convite ou de senha nova do portal. */
export const PARTNER_PASSWORD_LINK_HOURS = 24;
export const partnerLoginSchema = platformLoginSchema;
export const partnerVerifySchema = platformMfaVerifySchema;
/** Página pública /parceiro/senha (o token vem do link do e-mail). Mesma regra de senha das lojas (10+ caracteres). */
export const partnerSetPasswordSchema = z.object({ token: z.string().min(20).max(200), password: newPasswordField });
/** "Esqueci a senha": manda o link só a quem já tem acesso ao portal (a resposta é a mesma para qualquer e-mail). */
export const partnerForgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
/** O parceiro atualiza o próprio telefone ("" = tirar). */
export const partnerPhoneSchema = z.object({
  phone: z.union([phoneSchema, z.literal("")]).transform((value) => (value ? value : null)),
});
/** Back-office: mandar o convite (ou um link de senha nova) para o portal. */
export const platformPartnerAccessSchema = z.object({ password: confirmPassword });
/** Back-office: tirar o acesso ao portal (sempre com motivo). */
export const platformPartnerRevokeSchema = z.object({ reason: platformReason, password: confirmPassword });

/** `none` = sem acesso; `invited` = convite válido, ainda sem senha; `invite_expired` = convite venceu; `active` = tem senha. */
export type PartnerPortalStatus = "none" | "invited" | "invite_expired" | "active";
export type PlatformPartnerPortal = { status: PartnerPortalStatus; linkExpiresAt: string | null; lastLoginAt: string | null };

/** Situação da loja para o parceiro: a da Gestão, resumida (sem detalhe interno da plataforma). */
export const PARTNER_STORE_SITUATIONS = ["paying", "due_soon", "canceling", "overdue", "trial", "trial_expired", "churned", "off"] as const;
export type PartnerStoreSituation = (typeof PARTNER_STORE_SITUATIONS)[number];
export type PartnerPortalSession = { name: string; email: string };
export type PartnerPortalStore = { name: string; planName: string | null; linkedAt: string | null; situation: PartnerStoreSituation };
export type PartnerPortalCommission = {
  id: string;
  kind: PartnerCommissionKindName;
  status: PartnerCommissionStatus;
  storeName: string | null;
  baseCents: number;
  rateBps: number;
  amountCents: number;
  earnedAt: string;
  cancelReason: string | null;
};
export type PartnerPortalPayout = { id: string; amountCents: number; method: ManualPaymentMethod; paidAt: string; reference: string | null; commissionCount: number };
export type PartnerPortalView = {
  partner: { name: string; email: string; phone: string | null; pixKey: string | null; code: string; referralUrl: string; since: string; disabled: boolean };
  totals: { pendingCents: number; paidCents: number };
  stores: PartnerPortalStore[];
  /** Todas as comissões em aberto e as últimas pagas/canceladas, da mais nova para a mais antiga. */
  commissions: PartnerPortalCommission[];
  payouts: PartnerPortalPayout[];
};

// Campanha principal do cardápio (CONTRATO-CAMPANHA). O rascunho pode ter texto vazio; a publicação exige título e, havendo ação, rótulo e destino (conferidos no servidor).
export const CAMPAIGN_IMAGE_LAYOUTS = ["photo", "cutout"] as const;
export const CAMPAIGN_IMAGE_POSITIONS = ["center", "center top", "center bottom", "left center", "right center"] as const;
export const campaignContentSchema = z
  .object({
    title: textField({ max: 80 }),
    description: textField({ max: 250, multiline: true }),
    imageUrl: z.string().trim().max(500), // vazio, https sem usuário/senha, ou endereço gerenciado da PRÓPRIA loja (conferido no servidor)
    imageLayout: z.enum(CAMPAIGN_IMAGE_LAYOUTS),
    imagePosition: z.enum(CAMPAIGN_IMAGE_POSITIONS),
    action: z.object({ label: textField({ max: 35 }), target: z.object({ kind: z.enum(["category", "product"]), id: z.string().min(1).max(100) }).strict() }).strict().nullable(),
  })
  .strict();
export type CampaignContent = z.infer<typeof campaignContentSchema>;
export const campaignRevisionSchema = z.object({ revision: z.number().int().nonnegative() }).strict();
export const campaignSaveSchema = z.object({ revision: z.number().int().nonnegative(), draft: campaignContentSchema }).strict();

export * from "./errorMessages";
export * from "./stock";
export * from "./deliveries";
export * from "./dish3d";
export * from "./floor";
export * from "./savings"; // "quanto você economizou ao usar a Vitry"
export * from "./platformBusiness"; // gestão da plataforma (/plataforma/gestao)
export * from "./platformAudit"; // auditoria da equipe da plataforma (/plataforma/auditoria)
export * from "./onboardingGuide"; // guia de uso do painel (trilhas, textos e telas)
export * from "./setupChecks"; // "Por que não aparece?" e avisos de dependência
export * from "./errorFixes"; // botão "onde resolver" para erros de pré-requisito
export * from "./tutorials"; // passo a passo das telas complexas
export * from "./staffLimits"; // o que o funcionário não pode fazer em cada tela
export * from "./storeProfile"; // documento, endereço com CEP, chave PIX e o "copia e cola" do PIX
export * from "./twoFactor"; // verificação em duas etapas na entrada do painel
export * from "./deliveryArea"; // bairros ao redor: faixas de km, distância e taxa por distância
// ── Reels (ADR-0021, REEL-1): vídeo vertical de até 30 s por produto ──
export const REEL_STATUSES = ["PROCESSING", "READY", "FAILED", "PUBLISHED"] as const;
export const reelStatusSchema = z.enum(REEL_STATUSES);
export type ReelStatus = z.infer<typeof reelStatusSchema>;
/** Textos do catálogo de erros (spec RN-REEL §5): uma fonte só para a API e a tela. */
export const REEL_ERRORS = {
  VIDEO_TOO_LONG: { status: 400, message: "O vídeo passa de 30 segundos." },
  VIDEO_TOO_LARGE: { status: 413, message: "O vídeo passa do tamanho máximo permitido." },
  VIDEO_FORMAT_INVALID: { status: 400, message: "Use um vídeo MP4 ou MOV." },
  VIDEO_LIMIT_REACHED: { status: 402, message: "Você chegou ao limite de vídeos do plano." },
  VIDEO_PROCESSING_FAILED: { status: 500, message: "Não conseguimos preparar este vídeo. Envie outro." },
  VIDEO_NOT_READY: { status: 409, message: "O vídeo ainda está sendo preparado." },
  VIDEO_STORAGE_FULL: { status: 413, message: "O espaço de vídeos da sua loja acabou. Remova um vídeo." },
} as const;
export type ReelErrorCode = keyof typeof REEL_ERRORS;
/** Entrada do envio (`POST /api/reels?productId=`); o arquivo vai no corpo multipart. */
export const reelUploadSchema = z.object({ productId: z.string().trim().min(1).max(64) }).strict();
export type ReelUploadInput = z.infer<typeof reelUploadSchema>;
/** Métrica pública de um vídeo: começou a tocar, assistiu até o fim ou pôs o prato no carrinho; no cardápio da loja ou da mesa. */
export const REEL_EVENT_TYPES = ["view", "complete", "add"] as const;
export const REEL_EVENT_SOURCES = ["MENU", "TABLE"] as const;
export type ReelEventType = (typeof REEL_EVENT_TYPES)[number];
export type ReelEventSource = (typeof REEL_EVENT_SOURCES)[number];
export const reelEventSchema = z.object({ type: z.enum(REEL_EVENT_TYPES), source: z.enum(REEL_EVENT_SOURCES) }).strict();
/** Totais de um vídeo no período (painel). */
export type ReelStatsView = { reelId: string; views: number; completions: number; adds: number; tableViews: number; tableAdds: number };
export const reelSchema = z
  .object({
    id: z.string(),
    productId: z.string().nullable(),
    status: reelStatusSchema,
    durationMs: z.number().int().nonnegative().nullable(),
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
    bytes: z.number().int().nonnegative(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
    videoUrl: z.string().nullable(), // só PRONTO ou PUBLICADO (o dono vê a prévia antes de publicar)
    posterUrl: z.string().nullable(),
    createdAt: z.string(),
    publishedAt: z.string().nullable(),
  })
  .strict();
export type ReelView = z.infer<typeof reelSchema>;
export const reelUploadResultSchema = z.object({ reelId: z.string(), status: z.literal("PROCESSING") }).strict();

// iFood (modules/ifood): ligar a loja (ID da loja no iFood) e pausar/retomar o recebimento de pedidos de lá.
export const ifoodLinkSchema = z.object({ merchantId: z.string().trim().uuid("Informe o ID da loja no iFood (formato 00000000-0000-0000-0000-000000000000).") });
export const ifoodActiveSchema = z.object({ active: z.boolean() });

// Linha do tempo do pedido no detalhe do painel (P1 da auditoria de exceções): uma linha por mudança (avançar, desfazer, cancelar,
// sistema), do começo ao fim. `by` = nome de exibição de quem fez na equipe; sem nome cadastrado, null e a tela mostra só o papel
// (o e-mail nunca aparece). `reasonText` = nota da loja (só em OUTRO), que já aparece no detalhe do cancelamento.
// P7 (fase 2): o pedido de cancelamento entra na linha do tempo como CANCEL_REQUEST (quem pediu e o motivo), CANCEL_REQUEST_KITCHEN
// (a resposta da cozinha: `reasonCode` = PREPARADO ou NAO_COMECEI) e CANCEL_REQUEST_REJECTED (`reasonText` = motivo da recusa). A
// aprovação é o próprio CANCEL. Nessas linhas `status` é o status do pedido naquele momento quando conhecido, senão "".
export type OrderTimelineEntry = {
  at: string;
  status: string;
  kind: "ADVANCE" | "UNDO" | "CANCEL" | "SYSTEM" | "CANCEL_REQUEST" | "CANCEL_REQUEST_KITCHEN" | "CANCEL_REQUEST_REJECTED" | "ITEM_CANCEL" | "ITEM_ADD" | "TABLE_MOVE" | "REMAKE";
  source: "PANEL" | "CUSTOMER" | "SYSTEM" | "WEBHOOK";
  by: string | null;
  byRole: "OWNER" | "STAFF" | null;
  reasonCode: string | null;
  reasonText: string | null;
  /** P6: o item cancelado ("1× Pizza") ou os itens acrescentados de uma vez ("2× Coca, 1× Pastel"). P9: a troca de mesa ("01 → 05").
   *  P10: os pratos mandados refazer ("1× Pizza"). */
  item?: string | null;
};
/** Teto de linhas da linha do tempo (as primeiras; um pedido normal tem de 3 a 6). */
export const ORDER_TIMELINE_CAP = 60;

// P7 da auditoria de exceções (fase 2): pedido de cancelamento. Quem não pode cancelar PEDE (com o mesmo motivo do cancelamento);
// a cozinha responde se já preparou; o dono ou o gerente (decisão D1) cancela pelo fluxo normal ou recusa com motivo. O cliente do
// QR não pede (D5). `by` = nome de exibição de quem pediu (sem nome, null: a tela mostra "Equipe"); o e-mail nunca sai.
export const CANCEL_REQUEST_KITCHEN_ANSWERS = ["PREPARADO", "NAO_COMECEI"] as const;
export type CancelRequestKitchenAnswer = (typeof CANCEL_REQUEST_KITCHEN_ANSWERS)[number];
export const CANCEL_REQUEST_KITCHEN_LABELS: Record<CancelRequestKitchenAnswer, string> = {
  PREPARADO: "Já preparado",
  NAO_COMECEI: "Ainda não começou",
};
export const CANCEL_REQUEST_REJECT_TEXT_MAX = 200;
export type OrderCancelRequestView = {
  id: string;
  at: string;
  by: string | null;
  reasonCode: string;
  reasonText: string | null;
  kitchenAnswer: CancelRequestKitchenAnswer | null;
  kitchenAnsweredAt: string | null;
};

// Desfazer a última etapa de um pedido (P2 da auditoria de exceções). O "Desfazer" do aviso logo depois do toque manda TOQUE_ERRADO
// sozinho; desfazer depois (pelo cartão ou pelo detalhe) pede o motivo. Passado o prazo de desfazer (só o dono pode), o motivo é
// obrigatório na API. O texto livre só existe em OUTRO e fica no histórico do pedido, nunca na auditoria (ADR-0014).
export const UNDO_REASON_CODES = ["TOQUE_ERRADO", "ANTES_DA_HORA", "CLIENTE_MUDOU", "OUTRO"] as const;
export type UndoReasonCode = (typeof UNDO_REASON_CODES)[number];
export const UNDO_REASON_LABELS: Record<UndoReasonCode, string> = {
  TOQUE_ERRADO: "Toque errado",
  ANTES_DA_HORA: "Marcado antes da hora",
  CLIENTE_MUDOU: "Cliente mudou o pedido",
  OUTRO: "Outro",
};
export const UNDO_REASON_TEXT_MAX = 200;

// P9 (auditoria de exceções): mudar o pedido de mesa (lançado na mesa errada ou o cliente mudou de lugar). Quem trabalha em Mesas.
// Motivo em lista fechada; o texto livre só em OUTRO (fica no histórico da troca, nunca na auditoria, ADR-0014).
export const TABLE_MOVE_REASON_CODES = ["MESA_ERRADA", "CLIENTE_MUDOU", "OUTRO"] as const;
export type TableMoveReasonCode = (typeof TABLE_MOVE_REASON_CODES)[number];
export const TABLE_MOVE_REASON_LABELS: Record<TableMoveReasonCode, string> = {
  MESA_ERRADA: "Lançado na mesa errada",
  CLIENTE_MUDOU: "O cliente mudou de mesa",
  OUTRO: "Outro",
};
// P10 (auditoria de exceções): REFAZER prato de mesa (faltou, foi para a mesa errada ou o cliente devolveu). Dono e gerente. O pedido
// volta para "Em preparo" com os pratos escolhidos marcados, sem cobrar de novo; a cozinha recebe o tíquete REFAZER. `stockWasted` = o
// prato feito se perdeu (os insumos do que se refaz contam como desperdício, PEDIDO_REFEITO).
export const REMAKE_REASON_CODES = ["PRATO_FALTOU", "MESA_ERRADA", "VOLTOU", "OUTRO"] as const;
export type RemakeReasonCode = (typeof REMAKE_REASON_CODES)[number];
export const REMAKE_REASON_LABELS: Record<RemakeReasonCode, string> = {
  PRATO_FALTOU: "Prato faltou na mesa",
  MESA_ERRADA: "Foi para a mesa errada",
  VOLTOU: "O cliente devolveu",
  OUTRO: "Outro",
};
export const remakeOrderSchema = z
  .object({
    itemIds: z.array(z.string().trim().min(1).max(64)).min(1).max(100),
    reason: z.object({ code: z.enum(REMAKE_REASON_CODES), text: textField({ max: UNDO_REASON_TEXT_MAX }).optional() }).strict(),
    stockWasted: z.boolean().optional(),
  })
  .strict();
export const moveOrderTableSchema = z
  .object({
    tableId: z.string().trim().min(1).max(64),
    reason: z.object({ code: z.enum(TABLE_MOVE_REASON_CODES), text: textField({ max: UNDO_REASON_TEXT_MAX }).optional() }).strict(),
  })
  .strict();

// P8 (auditoria de exceções): estornar o recebimento da mesa e reabrir a conta. Só o dono, com o código de segurança ("refund").
// Motivo em lista fechada; o texto livre só em OUTRO (fica no recebimento, nunca na auditoria, ADR-0014).
export const RECEIPT_REVERSE_REASON_CODES = ["FORMA_ERRADA", "VALOR_ERRADO", "MESA_ERRADA", "VAI_CONSUMIR_MAIS", "OUTRO"] as const;
export type ReceiptReverseReasonCode = (typeof RECEIPT_REVERSE_REASON_CODES)[number];
export const RECEIPT_REVERSE_REASON_LABELS: Record<ReceiptReverseReasonCode, string> = {
  FORMA_ERRADA: "Forma de pagamento errada",
  VALOR_ERRADO: "Valor ou desconto errado",
  MESA_ERRADA: "Recebido na mesa errada",
  VAI_CONSUMIR_MAIS: "O cliente vai pedir mais",
  OUTRO: "Outro",
};
export const reverseReceiptSchema = z
  .object({ reason: z.object({ code: z.enum(RECEIPT_REVERSE_REASON_CODES), text: textField({ max: UNDO_REASON_TEXT_MAX }).optional() }).strict() })
  .strict();

// Modo cozinha (Pedidos › Modo cozinha): só o que a cozinha precisa para preparar. Sem telefone, endereço, valores nem pagamento.
// Os botões continuam vindo do servidor (`allowedTransitions`, a mesma regra do quadro); a tela não decide o fluxo.
// `canceled` (P6): item cancelado depois do pedido feito; a cozinha vê riscado ("não fazer"). Ausente = ativo.
export type KitchenItemView = { id: string; quantity: number; name: string; notes: string | null; extras: string[]; canceled?: boolean };
export type KitchenOrderView = {
  id: string;
  code: string;
  type: "MESA" | "DELIVERY" | "BALCAO";
  status: "CONFIRMADO" | "EM_PREPARO";
  tableLabel: string | null;
  customerName: string | null;
  notes: string | null;
  createdAt: string;
  statusChangedAt: string;
  items: KitchenItemView[];
  allowedTransitions: { to: string; label: string; kind: "ADVANCE" | "CANCEL"; primary?: boolean }[];
  /** P7: pedido de cancelamento em aberto (a cozinha responde "Já preparado" ou "Ainda não começou"). */
  cancelRequest: OrderCancelRequestView | null;
  /** P10: o pedido voltou para REFAZER estes pratos ("1× Pizza"); null = preparo normal. */
  remake?: string | null;
};
/** Pedido que a cozinha estava fazendo (aceito ou em preparo) e foi CANCELADO há pouco (P4 da auditoria de exceções): em vez de sumir
 *  da tela, fica riscado por `KITCHEN_CANCELED_WINDOW_MIN` minutos para ninguém continuar preparando. `reasonCode` = código do motivo
 *  (nunca o texto livre); `wasStatus` = onde ele estava na cozinha. Sem contato, valores nem pagamento, como os outros. */
export type KitchenCanceledView = {
  id: string;
  code: string;
  type: "MESA" | "DELIVERY" | "BALCAO";
  tableLabel: string | null;
  customerName: string | null;
  canceledAt: string;
  wasStatus: "CONFIRMADO" | "EM_PREPARO";
  reasonCode: string | null;
  items: KitchenItemView[];
};
/** Resposta de GET /api/orders/kitchen. `waitingAccept` = pedidos novos que o balcão ainda não aceitou (a cozinha só vê o número).
 *  `canceled` é opcional só para a tela nova conviver com uma API antiga durante o deploy (sem ele = lista vazia). */
export type KitchenBoardView = { orders: KitchenOrderView[]; canceled?: KitchenCanceledView[]; waitingAccept: number; capped: boolean; serverNow: string };
/** Por quantos minutos o pedido cancelado continua na tela da cozinha, e quantos no máximo (os mais recentes). */
export const KITCHEN_CANCELED_WINDOW_MIN = 10;
export const KITCHEN_CANCELED_CAP = 20;
/** Teto de pedidos na tela da cozinha (os mais antigos primeiro); acima disso `capped` avisa. */
export const KITCHEN_ORDERS_CAP = 60;

// Aviso ao garçom (Salão 3D e Mesas): pedidos de MESA que a cozinha marcou como Pronto e ainda não foram entregues.
// `mine` = a mesa é do garçom que está olhando (garçom responsável). `serve` = o passo que o servidor libera ("Entregue na mesa").
export type ServeOrderView = {
  id: string;
  code: string;
  tableId: string;
  tableLabel: string;
  waiterName: string | null;
  mine: boolean;
  customerName: string | null;
  readySince: string;
  items: { id: string; quantity: number; name: string }[];
  serve: { to: string; label: string } | null;
};
/** Resposta de GET /api/orders/ready-to-serve: quem espera há mais tempo primeiro; as mesas do próprio garçom antes das outras. */
export type ServeBoardView = { orders: ServeOrderView[]; serverNow: string };
export const SERVE_ORDERS_CAP = 50;

// MODO GARÇOM (/dashboard/mesas/garcom): o que o garçom tem para atender agora. Pratos prontos (os mesmos do aviso) e os
// chamados do QR da mesa ainda não atendidos: "Chamar atendente" (CALL_WAITER) e "Pedir a conta" (ASK_BILL).
export type WaiterCallKind = "CALL_WAITER" | "ASK_BILL";
export type WaiterCallView = {
  tableId: string;
  tableLabel: string;
  kind: WaiterCallKind;
  since: string;
  waiterName: string | null;
  mine: boolean;
};
/** Resposta de GET /api/orders/waiter: as mesas do próprio garçom primeiro; dentro de cada grupo, quem espera há mais tempo. */
export type WaiterBoardView = ServeBoardView & { calls: WaiterCallView[] };
