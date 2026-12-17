import { printableOrderSchema, sanitizeText, TICKET_SCHEMA_VERSION, type PrintableOrder, type TicketAlteration, type TicketPaymentStatus } from "@meucardapio/shared-types";
import type { PaymentStatus } from "@meucardapio/db";
import { prisma } from "@meucardapio/db";

// API-49 / ADR-0004 D4-6: de novo no renderizador (dados antigos podem ter controle): nada de byte de comando no tíquete.
const clean = (value: string | null | undefined, multiline = false): string | null => (value == null ? null : sanitizeText(value, { multiline }));

// `PAGO` é a única prova de "NÃO COBRAR" no tíquete (ADR-0004 §7). Só sai de pagamento APROVADO — estado que o
// webhook verificado (assinatura, valor, moeda e referência conferidos; API-03) é o único a gravar. Tudo o mais é
// A_COBRAR, inclusive EM_ANALISE, PENDENTE, ESTORNO_PENDENTE e CONTESTADO, e inclusive pedido manual com PIX
// presencial (não tem registro de pagamento: paymentMethod=PIX sozinho NUNCA vira PAGO).
export function ticketPaymentStatus(payment: { status: PaymentStatus } | null | undefined): TicketPaymentStatus {
  if (!payment) return "A_COBRAR";
  if (payment.status === "APROVADO") return "PAGO";
  if (payment.status === "REEMBOLSADO") return "ESTORNADO";
  return "A_COBRAR";
}

// "Nada a cobrar" (API-66): total ZERO e nenhuma cobrança possível. Pagamento aprovado, pendente, em análise, estornado ou contestado
// significa que dinheiro está em jogo; só pagamento morto (rejeitado, expirado, cancelado) ou ausência de pagamento libera.
// Total zero com cupom nasce sem Payment (FUNC-02); um total > 0 NUNCA é "nada a cobrar", seja qual for o desconto.
const DEAD_PAYMENT: ReadonlySet<PaymentStatus> = new Set<PaymentStatus>(["REJEITADO", "EXPIRADO", "CANCELADO"]);
export function nothingToCharge(order: { totalCents: number }, payment: { status: PaymentStatus } | null | undefined): boolean {
  if (order.totalCents !== 0) return false;
  return !payment || DEAD_PAYMENT.has(payment.status);
}

// Linha de uma opção do item no tíquete. Corte SEGURO (por caractere, sem partir par substituto) para a linha caber na largura da impressora e nunca derrubar a
// montagem do tíquete: grupo até 30 e opção até 40 caracteres.
const cutChars = (text: string, max: number) => (Array.from(text).length > max ? `${Array.from(text).slice(0, max - 1).join("")}…` : text);
export const OPTION_GROUP_MAX = 30;
export const OPTION_NAME_MAX = 40;
export const optionLine = (groupName: string, name: string, quantity: number) =>
  `${cutChars(clean(groupName) ?? "", OPTION_GROUP_MAX)}: ${cutChars(clean(name) ?? "", OPTION_NAME_MAX)}${quantity > 1 ? ` x${quantity}` : ""}`;

/** "12" vira "Mesa 12"; quem já chamou de "Mesa 12" fica como está (antes a cozinha lia "Mesa Mesa 12"). */
export const tableLabelOf = (label: string) => (/^mesa\s/iu.test(label) ? label : `Mesa ${label}`);

// API-23 — mesa, rodada e quem pediu. Rodada = posição do pedido entre os pedidos NÃO cancelados da mesa ainda NÃO recebidos (paidAt nulo): recomeça em 1 depois
// que a mesa é recebida (API-24 grava paidAt). "Quem pediu" = nome informado, ou "Aparelho N" pela ordem de chegada dos aparelhos na mesa; nunca sai o token.
async function tableRoundInfo(order: { id: string; storeId: string; tableId: string | null; customerName: string | null; deviceTokenHash: string | null; table: { label: string } | null }) {
  const open = await prisma.order.findMany({
    where: { storeId: order.storeId, tableId: order.tableId, paidAt: null, status: { not: "CANCELADO" } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, deviceTokenHash: true },
  });
  const index = open.findIndex((o) => o.id === order.id);
  const devices: string[] = [];
  for (const o of open) if (o.deviceTokenHash && !devices.includes(o.deviceTokenHash)) devices.push(o.deviceTokenHash);
  const deviceNo = order.deviceTokenHash ? devices.indexOf(order.deviceTokenHash) + 1 : 0;
  return {
    tableLabel: tableLabelOf(order.table!.label),
    round: index >= 0 ? index + 1 : open.length + 1, // pedido cancelado ou já recebido (2ª via): fora da lista, vai para o fim
    requestedBy: order.customerName ?? (deviceNo > 0 ? `Aparelho ${deviceNo}` : null),
  };
}

export type PrintableOptions = {
  // Preenchidos pela fila de impressão (API-12): 2ª via e aviso de cancelamento.
  reprintCount?: number;
  printedAtOriginal?: Date | null;
  cancelNotice?: boolean;
  customerReceipt?: boolean; // comprovante NÃO fiscal do cliente: mesmos dados do tíquete; o cliente desenha o layout de recibo
  alteration?: TicketAlteration; // P6: tíquete de ALTERAÇÃO (o que saiu e o que entrou depois de a cozinha receber o pedido)
};

// P6: resumo da alteração para o print-client ANTIGO, que não conhece o bloco `alteration` e imprime só o `notes` ("OBS: …").
// P9: troca de mesa = "MESA ALTERADA — DE: Mesa 01 — PARA: Mesa 05" (sem itens).
export function alterationSummary(alteration: TicketAlteration, tableTo?: string | null): string {
  const list = (lines: TicketAlteration["removed"]) => lines.map((l) => `${l.quantity}x ${l.productName}`).join(", ");
  if (alteration.tableFrom !== undefined) {
    return ["MESA ALTERADA", `DE: ${tableLabelOf(alteration.tableFrom)}`, tableTo ? `PARA: ${tableLabelOf(tableTo)}` : null].filter(Boolean).join(" — ");
  }
  // P10: "REFAZER — MOTIVO: O cliente devolveu — 1x Pizza" (sem cobrar de novo).
  if (alteration.remake !== undefined) return ["REFAZER", `MOTIVO: ${alteration.remake}`, list(alteration.added)].filter(Boolean).join(" — ");
  return [
    "ALTERAÇÃO",
    alteration.removed.length ? `SAIU: ${list(alteration.removed)}` : null,
    alteration.added.length ? `ENTROU: ${list(alteration.added)}` : null,
  ].filter(Boolean).join(" — ");
}

// Monta o tíquete pronto para impressão a partir do pedido — equivalente ao textSaleNew do original,
// mas como JSON estruturado (o print-client renderiza, não o servidor em HTML).
// A saída passa pelo schema Zod: campo fora do contrato é descartado (nada vaza por acidente).
export async function buildPrintableOrder(orderId: string, options: PrintableOptions = {}): Promise<PrintableOrder | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    // Só os itens ATIVOS: o item cancelado (P6) sai do papel; o tíquete de alteração diz o que saiu.
    include: { store: true, payment: true, coupon: true, table: { select: { label: true } }, items: { where: { canceledAt: null }, orderBy: { id: "asc" }, include: { additionals: true, options: { orderBy: { id: "asc" } } } } },
  });
  if (!order) return null;

  // Aviso de cancelamento: só o necessário para a cozinha reconhecer o tíquete que já saiu — sem itens, valores,
  // contato nem endereço (ADR-0004 §6; contrato do cliente: "imprime só o aviso").
  if (options.cancelNotice) {
    return printableOrderSchema.parse({
      ticketSchemaVersion: TICKET_SCHEMA_VERSION,
      orderId: order.id,
      code: order.code,
      type: order.type,
      storeName: order.store.name,
      customerName: null,
      customerPhone: null,
      address: null,
      notes: null,
      totalCents: 0,
      deliveryFeeCents: 0,
      tipCents: 0,
      paymentMethod: null,
      paymentStatus: "A_COBRAR",
      nothingToCharge: false, // o aviso tem total 0 só porque não leva valores: NUNCA vira "sem cobrança"
      cancelNotice: true,
      reprintCount: 0,
      printedAtOriginal: options.printedAtOriginal ? options.printedAtOriginal.toISOString() : null,
      createdAt: order.createdAt.toISOString(),
      ...(order.table ? { tableLabel: tableLabelOf(order.table.label) } : {}),
      items: [],
    });
  }

  const mesa = order.tableId && order.table ? await tableRoundInfo(order) : null;

  return printableOrderSchema.parse({
    ticketSchemaVersion: TICKET_SCHEMA_VERSION,
    orderId: order.id,
    code: order.code,
    type: order.type,
    storeName: clean(order.store.name) ?? "",
    customerName: clean(order.customerName),
    // Telefone do pedido pelo QR da mesa é só para promoções: não vai para o papel da cozinha (mínimo necessário, como o endereço).
    customerPhone: order.source === "QR_MESA" ? null : order.customerPhone,
    // Endereço só quando o tipo pede (retirada/mesa não levam endereço — D4-2, mínimo necessário).
    address: order.type === "DELIVERY" ? clean(order.address, true) : null,
    // Alteração (P6): o `notes` leva o resumo (cliente antigo) e a observação original vai em `alteration.orderNotes` (cliente novo).
    notes: options.alteration ? clean([alterationSummary(options.alteration, order.table?.label), order.notes ? `OBS: ${order.notes}` : null].filter(Boolean).join(" · "), true) : clean(order.notes, true),
    ...(options.alteration
      ? {
          alteration: {
            removed: options.alteration.removed.map((l) => ({ quantity: l.quantity, productName: clean(l.productName) ?? "" })),
            added: options.alteration.added.map((l) => ({ quantity: l.quantity, productName: clean(l.productName) ?? "" })),
            ...(options.alteration.tableFrom !== undefined ? { tableFrom: tableLabelOf(clean(options.alteration.tableFrom) ?? "") } : {}),
            ...(options.alteration.remake !== undefined ? { remake: clean(options.alteration.remake) ?? "" } : {}),
            orderNotes: clean(order.notes, true),
          },
        }
      : {}),
    subtotalCents: order.subtotalCents,
    discountCents: order.discountCents,
    couponCode: order.coupon?.code ?? null,
    totalCents: order.totalCents,
    deliveryFeeCents: order.deliveryFeeCents,
    tipCents: order.tipCents,
    changeForCents: order.changeForCents ?? null,
    paymentMethod: order.paymentMethod,
    paymentStatus: ticketPaymentStatus(order.payment),
    nothingToCharge: nothingToCharge(order, order.payment),
    ...(mesa ? { tableLabel: mesa.tableLabel, round: mesa.round, requestedBy: mesa.requestedBy } : { tableLabel: null }),
    reprintCount: options.reprintCount ?? 0,
    printedAtOriginal: options.printedAtOriginal ? options.printedAtOriginal.toISOString() : null,
    cancelNotice: options.cancelNotice ?? false,
    ...(options.customerReceipt ? { customerReceipt: true, storeAddress: clean(order.store.address, true), storePhone: order.store.whatsapp ?? null } : {}),
    customerRemoved: order.anonymizedAt !== null,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((item) => {
      // API-15/API-14b: item com GRUPOS DE OPÇÕES guarda as escolhas em `OrderItemOption` (cópias) e `additionals` fica vazio. O contrato do tíquete NÃO muda
      // (o cliente soma `additionals` ao preço unitário e multiplica pela quantidade): as opções saem como linhas "Grupo: opção" e o preço unitário do tíquete é a BASE
      // (o `unitPriceCents` do item já é base + extras). Opção BASE: linha com R$ 0 (o preço dela já é a base); opção SOMA: extra = preço × quantidade da opção.
      const extras = item.options.filter((o) => o.priceMode === "SUM").reduce((sum, o) => sum + o.priceCents * o.quantity, 0);
      return {
        productName: clean(item.weightGrams ? `${item.productName} (${item.weightGrams} g)` : item.productName) ?? "",
        quantity: item.quantity,
        unitPriceCents: item.options.length > 0 ? Math.max(0, item.unitPriceCents - extras) : item.unitPriceCents, // piso 0: item antigo com opções inconsistentes nunca sai negativo
        notes: clean(item.notes, true),
        additionals: [
          ...item.additionals.map((a) => ({ name: clean(a.name) ?? "", priceCents: a.priceCents })),
          ...item.options.map((o) => ({
            name: optionLine(o.groupName, o.name, o.quantity),
            priceCents: o.priceMode === "SUM" ? o.priceCents * o.quantity : 0,
          })),
        ],
      };
    }),
  });
}

// Tíquete do job TEST (teste de impressora): o MÍNIMO e FICTÍCIO — nenhum dado de loja, cliente ou pedido, e NADA que
// pareça cobrança: sem `paymentStatus`, sem forma de pagamento, sem itens e com os totais obrigatórios do schema em zero
// (ADR-0004 §8 itens 2 e 11). O cliente imprime o próprio tíquete de teste ("TESTE DE IMPRESSÃO") e ignora campos de pedido;
// a regra fail-safe do cliente ("sem prova de pagamento, COBRAR NO CAIXA") vale só para pedidos reais.
export function buildTestTicket(jobId: string, now: Date): PrintableOrder {
  return printableOrderSchema.parse({
    ticketSchemaVersion: TICKET_SCHEMA_VERSION,
    orderId: `teste-${jobId}`,
    code: "TESTE",
    type: "BALCAO",
    storeName: "Teste de impressora",
    customerName: null,
    customerPhone: null,
    address: null,
    notes: null,
    totalCents: 0,
    deliveryFeeCents: 0,
    tipCents: 0,
    paymentMethod: null,
    nothingToCharge: false,
    createdAt: now.toISOString(),
    items: [],
  });
}
