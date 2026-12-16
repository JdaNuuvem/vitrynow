// SAÚDE DA PLATAFORMA — CAMINHO DO PEDIDO: do cardápio ao fim, cada passo com as rotas REAIS que o atendem (modelo registrado no Fastify).
// Fonte única do fluxograma da tela /plataforma/saude. O teste `platform-health.test.ts` reprova se uma rota daqui deixar de existir na API
// (rota renomeada sem atualizar o mapa = passo cinza para sempre) e se um job citado não estiver registrado.
import { IFOOD_ENABLED } from "@meucardapio/shared-types";

export type FlowActor = "cliente" | "loja" | "impressora" | "provedor" | "sistema";

/** Número de negócio (do banco) mostrado no passo, além do tráfego HTTP. */
export type FlowBusinessKey =
  | "created_storefront"
  | "created_table"
  | "created_panel"
  | "created_ifood"
  | "awaiting_payment"
  | "paid"
  | "pending_acceptance"
  | "print_pending"
  | "print_failed"
  | "concluded"
  | "canceled"
  | "refund_stuck";

export type FlowNodeDef = {
  id: string;
  label: string;
  detail: string;
  actor: FlowActor;
  routes: readonly string[]; // "MÉTODO /modelo", exatamente como o Fastify registra
  jobs?: readonly string[];
  realtime?: "panel" | "device";
  business?: FlowBusinessKey;
};

export type FlowStageDef = { id: string; title: string; nodes: readonly FlowNodeDef[] };
export type FlowEdgeDef = { from: string; to: string; label?: string; kind?: "main" | "alt" | "fail" };

export const ORDER_FLOW_STAGES: readonly FlowStageDef[] = [
  {
    id: "monta",
    title: "1. Cliente monta",
    nodes: [
      { id: "menu", label: "Abre o cardápio", detail: "Loja online carrega produtos, preços e horário", actor: "cliente", routes: ["GET /stores/:slug/menu"] },
      { id: "zones", label: "Calcula o frete", detail: "Bairros e taxas de entrega da loja", actor: "cliente", routes: ["GET /stores/:slug/delivery-zones"] },
      { id: "tableMenu", label: "Cardápio da mesa", detail: "Cliente leu o QR da mesa", actor: "cliente", routes: ["GET /stores/:slug/tables/:qrToken/menu"] },
    ],
  },
  {
    id: "chega",
    title: "2. Pedido chega",
    nodes: [
      { id: "createStorefront", label: "Pedido da loja online", detail: "Servidor recalcula preço, frete e cupom e grava", actor: "cliente", routes: ["POST /stores/:slug/orders"], business: "created_storefront" },
      { id: "createTable", label: "Pedido da mesa", detail: "Pedido feito pelo celular na mesa", actor: "cliente", routes: ["POST /stores/:slug/tables/:qrToken/orders"], business: "created_table" },
      { id: "createPanel", label: "Pedido lançado no painel", detail: "Balcão ou telefone, pela equipe", actor: "loja", routes: ["POST /api/orders"], business: "created_panel" },
      // iFood: o passo só aparece com a chave `IFOOD_ENABLED` (shared-types) ligada; desligada, os jobs nem são registrados.
      ...(IFOOD_ENABLED ? [{ id: "ifood", label: "Pedido do iFood", detail: "Busca pedidos novos no iFood", actor: "provedor", routes: [], jobs: ["ifood.poll"], business: "created_ifood" } satisfies FlowNodeDef] : []),
    ],
  },
  {
    id: "paga",
    title: "3. Pagamento",
    nodes: [
      { id: "payStatus", label: "Cliente espera o PIX", detail: "Tela do QR consulta se já pagou", actor: "cliente", routes: ["GET /stores/:slug/orders/:orderId/payment-status"], business: "awaiting_payment" },
      { id: "webhook", label: "Mercado Pago avisa", detail: "Aviso de pagamento (assinatura conferida)", actor: "provedor", routes: ["POST /api/payments/webhook"], business: "paid" },
      { id: "reconcile", label: "Confere pagamentos", detail: "Pergunta ao provedor se o aviso se perdeu, retoma efeitos parados e repete cancelamento que falhou", actor: "sistema", routes: [], jobs: ["payment.reconcile", "payment.verify"] },
      { id: "expire", label: "Vence PIX não pago", detail: "Cancela o pedido quando o PIX expira", actor: "sistema", routes: [], jobs: ["payment.expire"] },
      { id: "pixManual", label: "Loja confirma o PIX", detail: "Conferir agora / PIX recebido", actor: "loja", routes: ["POST /api/orders/:id/payment/check", "POST /api/orders/:id/pix-received"] },
    ],
  },
  {
    id: "painel",
    title: "4. Painel recebe",
    nodes: [
      { id: "panelLive", label: "Painel ao vivo", detail: "Conexão em tempo real do painel (/ws/panel)", actor: "loja", routes: [], realtime: "panel", business: "pending_acceptance" },
      { id: "panelList", label: "Lista e detalhe", detail: "Quadro de pedidos e tela do pedido", actor: "loja", routes: ["GET /api/orders", "GET /api/orders/:id", "GET /api/orders/awaiting-payment"] },
      { id: "scheduled", label: "Agendados liberados", detail: "Pedido agendado entra na hora certa", actor: "sistema", routes: ["GET /api/orders/scheduled"], jobs: ["schedule.release"] },
    ],
  },
  {
    id: "imprime",
    title: "5. Cozinha imprime",
    nodes: [
      { id: "deviceLive", label: "Impressora conectada", detail: "Programa de impressão ligado (/ws/device)", actor: "impressora", routes: [], realtime: "device" },
      { id: "claim", label: "Pega o tíquete", detail: "Reserva o próximo trabalho da fila", actor: "impressora", routes: ["POST /api/device/print-jobs/claim", "GET /api/device/orders/pending"], business: "print_pending" },
      { id: "printable", label: "Monta o tíquete", detail: "Itens, observações e endereço", actor: "impressora", routes: ["GET /api/device/orders/:id/printable"] },
      { id: "ack", label: "Confirma impressão", detail: "Impresso ou falhou (sem papel, offline)", actor: "impressora", routes: ["POST /api/device/print-jobs/:id/ack", "POST /api/device/orders/:id/printed"], business: "print_failed" },
      { id: "queueWatch", label: "Vigia a fila", detail: "Avisa a loja se a fila parar", actor: "sistema", routes: [], jobs: ["print.queue_watch"] },
    ],
  },
  {
    id: "prepara",
    title: "6. Preparo e entrega",
    nodes: [
      { id: "transition", label: "Aceitar e avançar", detail: "Confirmado, em preparo, pronto, saiu, concluído", actor: "loja", routes: ["POST /api/orders/:id/transition"] },
      { id: "undo", label: "Desfazer", detail: "Volta a última etapa (até 2 min)", actor: "loja", routes: ["POST /api/orders/:id/undo"] },
      { id: "deliverer", label: "Escolhe entregador", detail: "Manual ou distribuição automática", actor: "loja", routes: ["POST /api/orders/:id/deliverer", "POST /api/deliveries/auto-assign"] },
      { id: "issue", label: "Problema na entrega", detail: "Registrar e resolver ocorrência", actor: "loja", routes: ["POST /api/orders/:id/delivery-issue", "POST /api/orders/:id/delivery-issue/resolve"] },
    ],
  },
  {
    id: "acompanha",
    title: "7. Cliente acompanha",
    nodes: [
      { id: "tracking", label: "Acompanha o pedido", detail: "Página de acompanhamento do cliente", actor: "cliente", routes: ["GET /stores/:slug/orders/:orderId/tracking"] },
      { id: "tableOrders", label: "Pedidos da mesa", detail: "O que já foi pedido na mesa", actor: "cliente", routes: ["GET /stores/:slug/tables/:qrToken/my-orders", "POST /stores/:slug/tables/:qrToken/call-waiter", "POST /stores/:slug/tables/:qrToken/ask-bill"] },
      { id: "customerCancel", label: "Cliente cancela", detail: "Enquanto a loja não aceitou", actor: "cliente", routes: ["POST /stores/:slug/orders/:orderId/cancel"] },
      { id: "whatsapp", label: "Avisos no WhatsApp", detail: "Mensagens de andamento ao cliente", actor: "sistema", routes: [], jobs: ["whatsapp.outbox"] },
    ],
  },
  {
    id: "fim",
    title: "8. Fim",
    nodes: [
      { id: "done", label: "Concluído", detail: "Pedido entregue ou retirado", actor: "loja", routes: [], business: "concluded" },
      { id: "cancel", label: "Loja cancela", detail: "Com motivo; devolve estoque e cupom", actor: "loja", routes: ["POST /api/orders/:id/cancel"], business: "canceled" },
      { id: "refund", label: "Estorno", detail: "Devolve o PIX pago (automático ou manual)", actor: "sistema", routes: ["POST /api/orders/:id/refund/retry", "POST /api/orders/:id/refund/manual", "POST /api/orders/:id/refund/abandon"], jobs: ["refund.retry"], business: "refund_stuck" },
      { id: "tableClose", label: "Fecha a mesa", detail: "Recebe e encerra a conta", actor: "loja", routes: ["POST /api/tables/:id/receive"] },
    ],
  },
];

export const ORDER_FLOW_EDGES: readonly FlowEdgeDef[] = [
  { from: "menu", to: "createStorefront", kind: "main" },
  { from: "zones", to: "createStorefront", kind: "alt" },
  { from: "tableMenu", to: "createTable", kind: "main" },
  { from: "createStorefront", to: "payStatus", label: "PIX", kind: "main" },
  { from: "createStorefront", to: "panelLive", label: "na entrega", kind: "alt" },
  { from: "createTable", to: "panelLive", kind: "alt" },
  { from: "createPanel", to: "panelLive", kind: "alt" },
  ...(IFOOD_ENABLED ? [{ from: "ifood", to: "panelLive", kind: "alt" } satisfies FlowEdgeDef] : []),
  { from: "payStatus", to: "webhook", kind: "main" },
  { from: "webhook", to: "panelLive", label: "pago", kind: "main" },
  { from: "reconcile", to: "panelLive", label: "pago", kind: "alt" },
  { from: "pixManual", to: "panelLive", kind: "alt" },
  { from: "expire", to: "cancel", label: "não pagou", kind: "fail" },
  { from: "panelLive", to: "transition", kind: "main" },
  { from: "panelList", to: "transition", kind: "alt" },
  { from: "scheduled", to: "panelLive", kind: "alt" },
  { from: "panelLive", to: "claim", label: "tíquete", kind: "main" },
  { from: "deviceLive", to: "claim", kind: "alt" },
  { from: "claim", to: "printable", kind: "main" },
  { from: "printable", to: "ack", kind: "main" },
  { from: "transition", to: "deliverer", kind: "alt" },
  { from: "transition", to: "tracking", label: "status", kind: "main" },
  { from: "transition", to: "whatsapp", kind: "alt" },
  { from: "deliverer", to: "issue", kind: "fail" },
  { from: "tracking", to: "done", kind: "main" },
  { from: "customerCancel", to: "refund", label: "se pago", kind: "fail" },
  { from: "cancel", to: "refund", label: "se pago", kind: "fail" },
  { from: "tableOrders", to: "tableClose", kind: "alt" },
];

export const ORDER_FLOW_NODES: readonly FlowNodeDef[] = ORDER_FLOW_STAGES.flatMap((stage) => stage.nodes);
