import { STATUS_LABELS } from "@/core/domain/orderLabels";
import type { ChartLevel, ChartModel } from "@/features/plataforma/saude/flowModel";

// Fluxogramas da auditoria (15/12/2026), desenhados com o mesmo componente da Saúde do sistema (/plataforma/saude).
// Cada caixa é um passo que EXISTE no código; "metric" diz quem faz o passo (Cliente, Painel, API, Job, Programa…).
// Níveis na documentação: ok = caminho normal; note = desvio esperado (erro previsto, ramo alternativo);
// warn = passo com achado de atenção; fail = passo com achado de gravidade alta. Os achados ficam em ./achados.ts.
export type Detalhe = { texto: string; onde: string; achados?: readonly string[] };
export type Fluxo = {
  id: string;
  label: string;
  titulo: string;
  resumo: string;
  model: ChartModel;
  detalhes: Record<string, Detalhe>;
  /** Quando o fluxo usa as cores com outro sentido (ex.: "já existe / falta fazer"), a legenda própria aparece acima dele. */
  legenda?: Partial<Record<ChartLevel, string>>;
};

const S = STATUS_LABELS;

const mapa: Fluxo = {
  id: "mapa",
  label: "Mapa do sistema",
  titulo: "Quem fala com quem",
  resumo: "As quatro portas de entrada (cliente, painel, plataforma, parceiro), a API no centro e os serviços de fora. Clique numa caixa para ver onde ela mora no código.",
  model: {
    nodes: [
      { id: "cliente", col: 0, row: 0, title: "Cardápio do cliente", subtitle: "vitryfood.com.br/<loja>", metric: "Navegador", level: "ok", icon: "store" },
      { id: "painel", col: 0, row: 1, title: "Painel da loja", subtitle: "/dashboard · dono e equipe", metric: "Navegador", level: "ok", icon: "home" },
      { id: "plataforma", col: 0, row: 2, title: "Plataforma", subtitle: "/plataforma · equipe Vitry", metric: "Navegador", level: "ok", icon: "settings" },
      { id: "parceiro", col: 0, row: 3, title: "Portal do parceiro", subtitle: "/parceiro · comissões", metric: "Navegador", level: "ok", icon: "team" },
      { id: "borda", col: 1, row: 1, title: "Borda (Caddy)", subtitle: "certificado, limite por IP", metric: "Servidor", level: "ok", icon: "lock" },
      { id: "dominio", col: 1, row: 0, title: "Domínio próprio", subtitle: "certificado sob demanda", metric: "Servidor", level: "fail", icon: "share" },
      { id: "api", col: 2, row: 1, title: "API", subtitle: "sessão, papel, área, plano", metric: "Fastify", level: "ok", icon: "grid" },
      { id: "jobs", col: 2, row: 2, title: "Jobs", subtitle: "16 rotinas no processo da API", metric: "Agendados", level: "ok", icon: "clock" },
      { id: "tempo", col: 2, row: 0, title: "Tempo real", subtitle: "WebSocket painel e impressora", metric: "Memória", level: "warn", icon: "bell" },
      { id: "banco", col: 3, row: 1, title: "Banco de dados", subtitle: "PostgreSQL + Prisma", metric: "Dados", level: "ok", icon: "stock" },
      { id: "impressora", col: 3, row: 0, title: "Programa da impressora", subtitle: "Windows, chave da loja", metric: "Programa", level: "ok", icon: "printer" },
      { id: "mp", col: 3, row: 2, title: "Mercado Pago", subtitle: "Pix e assinatura", metric: "Externo", level: "warn", icon: "payments" },
      { id: "ifood", col: 3, row: 3, title: "iFood", subtitle: "pedidos de fora", metric: "Externo", level: "warn", icon: "delivery" },
      { id: "whatsapp", col: 2, row: 3, title: "WhatsApp (Evolution)", subtitle: "avisos ao cliente", metric: "Externo", level: "warn", icon: "whatsapp" },
    ],
    edges: [
      { from: "cliente", to: "borda", kind: "main" },
      { from: "painel", to: "borda", kind: "main" },
      { from: "plataforma", to: "borda", kind: "main" },
      { from: "parceiro", to: "borda", kind: "main" },
      { from: "dominio", to: "borda", kind: "alt" },
      { from: "borda", to: "api", kind: "main" },
      { from: "api", to: "banco", kind: "main" },
      { from: "api", to: "tempo", kind: "alt" },
      { from: "api", to: "jobs", kind: "alt" },
      { from: "tempo", to: "impressora", kind: "alt" },
      { from: "jobs", to: "mp", kind: "alt" },
      { from: "jobs", to: "ifood", kind: "alt" },
      { from: "jobs", to: "whatsapp", kind: "alt" },
    ],
  },
  detalhes: {
    cliente: { texto: "Página da loja gerada no servidor (cache de 30 s) e carrinho no navegador. Fala com a API por /stores/:slug/*.", onde: "apps/web/app/loja/[slug]; apps/web/features/loja" },
    painel: { texto: "Casca com 6 portas (Início, Pedidos, Cardápio, Mesas, Dinheiro, Minha loja). O menu esconde por papel e área; quem barra de verdade é a API.", onde: "apps/web/features/shell; apps/web/core/navigation/panelNavigation.ts", achados: ["A8"] },
    plataforma: { texto: "Back-office da Vitry: lojas, gestão, cobrança, saúde, auditoria, equipe e parceiros. Entrada em 3 etapas (senha, e-mail, app).", onde: "apps/web/features/plataforma; apps/api/src/routes/platform.ts" },
    parceiro: { texto: "Parceiro vê lojas indicadas, comissões e pagamentos. Entrada por senha + código por e-mail.", onde: "apps/web/features/parceiro; apps/api/src/routes/partnerPortal.ts" },
    borda: { texto: "Caddy manda /api, /auth, /stores, /ws para a API e o resto para o web; limita 120/min por IP no cardápio.", onde: "infra/Caddyfile" },
    dominio: { texto: "O certificado do domínio da loja é emitido, mas o web não traduz domínio → loja e o CORS só aceita a origem do app.", onde: "apps/api/src/modules/storeDomains", achados: ["A1"] },
    api: { texto: "Camadas em ordem: limite de requisições, sessão, plataforma, parceiro, portão da assinatura e portão de áreas da equipe.", onde: "apps/api/src/app.ts:165-181", achados: ["A7", "A32", "A33"] },
    jobs: { texto: "Expirar e verificar Pix, conciliar, reenviar estorno, liberar agendados, avisos e fases da assinatura, iFood, WhatsApp, 3D e reels.", onde: "apps/api/src/jobs/registry.ts" },
    tempo: { texto: "Pub/sub em memória: /ws/panel e /ws/device. Só funciona com uma instância da API.", onde: "apps/api/src/realtime/hub.ts", achados: ["A16", "A17", "A30"] },
    banco: { texto: "Schema único com máquinas de estado validadas na API (pedido, pagamento, impressão, caixa).", onde: "packages/db/prisma/schema.prisma" },
    impressora: { texto: "Busca tíquetes a cada 15 s e escuta /ws/device; imprime e confirma. Instalador servido em /downloads.", onde: "apps/print-client; apps/api/src/modules/printJobs" },
    mp: { texto: "Pix do pedido (conta da loja via OAuth) e Pix da assinatura (conta da plataforma), com webhook assinado.", onde: "apps/api/src/modules/payments; apps/api/src/lib/mercadopago.ts", achados: ["A3"] },
    ifood: { texto: "Eventos buscados a cada 30 s e processados em ordem; mudanças de status voltam por uma fila.", onde: "apps/api/src/modules/ifood; apps/api/src/jobs/ifood.ts", achados: ["A29"] },
    whatsapp: { texto: "Fila de avisos por conversa, até 6 tentativas; aviso com mais de 2 h é descartado.", onde: "apps/api/src/modules/whatsapp", achados: ["A4", "A5"] },
  },
};

const pedidoCliente: Fluxo = {
  id: "pedido-cliente",
  label: "Pedido no cardápio",
  titulo: "Do cardápio ao pedido criado",
  resumo: "O caminho do cliente: abrir o cardápio, montar o carrinho, passar pelos portões da loja, validar preços e criar o pedido. A forma de pagamento decide quando ele vai para a cozinha.",
  model: {
    nodes: [
      { id: "cardapio", col: 0, row: 1, title: "Cardápio público", subtitle: "GET /stores/:slug/menu", metric: "Cliente", level: "ok", icon: "store" },
      { id: "dominio", col: 0, row: 2, title: "Domínio próprio", subtitle: "abre, mas não fecha pedido", metric: "Cliente", level: "fail", icon: "share" },
      { id: "carrinho", col: 1, row: 1, title: "Carrinho e checkout", subtitle: "bairro, cupom, horário", metric: "Cliente", level: "ok", icon: "orders" },
      { id: "portoes", col: 2, row: 1, title: "Portões da loja", subtitle: "assinatura, aberta, Pix", metric: "API", level: "ok", icon: "lock" },
      { id: "fechada", col: 2, row: 0, title: "Loja fechada ou parada", subtitle: "STORE_CLOSED · suspensa", metric: "API", level: "note", icon: "clock" },
      { id: "validacao", col: 3, row: 1, title: "Validação e preço", subtitle: "itens, cupom, frete, agenda", metric: "API", level: "warn", icon: "check" },
      { id: "recusado", col: 3, row: 2, title: "Dados recusados", subtitle: "400 · 409 com motivo", metric: "API", level: "note", icon: "alert" },
      { id: "criado", col: 4, row: 1, title: "Pedido criado", subtitle: `${S.PENDENTE} · uma transação só`, metric: "API", level: "ok", icon: "plus" },
      { id: "whats", col: 4, row: 2, title: "Aviso \"recebemos\"", subtitle: "WhatsApp, se ligado", metric: "Fila", level: "warn", icon: "whatsapp" },
      { id: "pixmp", col: 5, row: 0, title: "Pix Mercado Pago", subtitle: "QR e consulta a cada 3 s", metric: "Cliente", level: "warn", icon: "payments" },
      { id: "pixchave", col: 5, row: 1, title: "Pix pela chave", subtitle: "envia o comprovante", metric: "Cliente", level: "fail", icon: "paperclip" },
      { id: "entrega", col: 5, row: 2, title: "Dinheiro ou cartão", subtitle: "paga na entrega", metric: "Cliente", level: "ok", icon: "wallet" },
      { id: "cozinha", col: 5, row: 3, title: "Cozinha", subtitle: "tíquete e quadro de pedidos", metric: "Painel", level: "ok", icon: "printer" },
    ],
    edges: [
      { from: "cardapio", to: "carrinho", kind: "main" },
      { from: "dominio", to: "cardapio", kind: "alt" },
      { from: "carrinho", to: "portoes", kind: "main", label: "enviar" },
      { from: "portoes", to: "fechada", kind: "fail" },
      { from: "portoes", to: "validacao", kind: "main" },
      { from: "validacao", to: "recusado", kind: "fail" },
      { from: "validacao", to: "criado", kind: "main" },
      { from: "criado", to: "whats", kind: "alt" },
      { from: "criado", to: "pixmp", kind: "main" },
      { from: "criado", to: "pixchave", kind: "main" },
      { from: "criado", to: "entrega", kind: "main" },
      { from: "entrega", to: "cozinha", kind: "main", label: "na hora" },
      { from: "pixchave", to: "cozinha", kind: "alt" },
    ],
  },
  detalhes: {
    cardapio: { texto: "Página gerada no servidor com cache de 30 s; só produtos ativos; esgotados calculados na hora; loja suspensa por assinatura mostra \"indisponível\".", onde: "apps/web/app/loja/[slug]/page.tsx; apps/api/src/routes/storefront.ts:82" },
    dominio: { texto: "O certificado sai, mas não há tradução domínio → loja e o CORS recusa chamadas vindas do domínio da loja.", onde: "apps/api/src/lib/storeMenuUrl.ts", achados: ["A1"] },
    carrinho: { texto: "Bairros, frete grátis pela mesma regra do servidor, horários de 15 em 15 min. Cada tentativa leva uma Idempotency-Key.", onde: "apps/web/features/loja/hooks/useOrderFlow.ts:194" },
    portoes: { texto: "Assinatura ativa, loja aberta (ou agendamento), Pix disponível. Limites: 20/min por IP, 60 pedidos/min por loja, 3 pendentes por telefone, captcha a partir de 2.", onde: "apps/api/src/plugins/subscriptionGate.ts:90; apps/api/src/routes/storefront.ts:118" },
    fechada: { texto: "Respostas STORE_CLOSED, STORE_BUSY, SUBSCRIPTION_INACTIVE ou STORE_SUSPENDED. A tela só recarrega o cardápio em dois desses códigos.", onde: "apps/web/features/loja/LojaPage.tsx:174" },
    validacao: { texto: "Preço só do servidor, opções, pedido mínimo, cupom, bairro e frete (409 se o frete mudou), troco só em dinheiro.", onde: "apps/api/src/routes/storefront.ts:140-286; apps/api/src/lib/quoteOrder.ts", achados: ["A28"] },
    recusado: { texto: "Erros previstos com mensagem; parte deles sem código, o que obriga a tela a adivinhar pelo texto.", onde: "apps/api/src/routes/storefront.ts:112-276", achados: ["A28"] },
    criado: { texto: "Cupom reservado, número do pedido, itens, histórico, registro de pagamento (Pix MP) e tíquete (quando não depende de pagamento).", onde: "apps/api/src/modules/orders/orders.create.ts:32" },
    whats: { texto: "Sai na criação para dinheiro/cartão; para Pix sai na aprovação. Em agendado falha ou sai antes da hora.", onde: "apps/api/src/routes/storefront.ts:336", achados: ["A4"] },
    pixmp: { texto: "Cobrança criada na conta da loja; webhook ou job aprova e libera a cozinha. Expira em 30 min.", onde: "apps/api/src/modules/payments", achados: ["A3", "A27"] },
    pixchave: { texto: "BR Code estático com a chave da loja. O primeiro comprovante libera o pedido. Sem comprovante, o pedido nunca expira e some das listas.", onde: "apps/api/src/routes/paymentProof.ts; apps/api/src/modules/orders/orders.service.ts:884", achados: ["A2"] },
    entrega: { texto: "Sem registro de pagamento; o pedido vai para a cozinha na criação (ou na liberação do agendado).", onde: "apps/api/src/modules/orders/orders.create.ts" },
    cozinha: { texto: "Tíquete ORDER_KITCHEN na fila de impressão e evento order.created no painel.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
  },
};

const cicloPedido: Fluxo = {
  id: "ciclo-pedido",
  label: "Ciclo do pedido",
  titulo: "Status do pedido no painel",
  resumo: "A única tabela de passagens fica na API; os botões do quadro vêm calculados de lá. Entrega passa por \"saiu para entrega\"; retirada e mesa vão direto para concluído.",
  model: {
    nodes: [
      { id: "aguardando", col: 0, row: 0, title: "Aguardando pagamento", subtitle: "Pix ainda não pago", metric: "Fora do quadro", level: "note", icon: "clock" },
      { id: "PENDENTE", col: 0, row: 1, title: S.PENDENTE, subtitle: "faixa Novos", metric: "Aceitar", level: "ok", icon: "bell" },
      { id: "CONFIRMADO", col: 1, row: 1, title: S.CONFIRMADO, subtitle: "faixa Aceitos · baixa estoque", metric: "Preparar", level: "ok", icon: "clock" },
      { id: "EM_PREPARO", col: 2, row: 1, title: S.EM_PREPARO, subtitle: "faixa Em preparo", metric: "Pronto", level: "ok", icon: "orders" },
      { id: "PRONTO", col: 3, row: 1, title: S.PRONTO, subtitle: "faixa Prontos e em entrega", metric: "Avançar", level: "ok", icon: "check" },
      { id: "SAIU_PARA_ENTREGA", col: 4, row: 0, title: S.SAIU_PARA_ENTREGA, subtitle: "só entrega · entregador", metric: "Concluir", level: "ok", icon: "delivery" },
      { id: "CONCLUIDO", col: 5, row: 1, title: S.CONCLUIDO, subtitle: "dinheiro marca pago", metric: "Final", level: "warn", icon: "check" },
      { id: "desfazer", col: 1, row: 0, title: "Desfazer", subtitle: "equipe 2 min · dono sempre", metric: "Painel", level: "note", icon: "arrowUp" },
      { id: "CANCELADO", col: 2, row: 3, title: S.CANCELADO, subtitle: "motivo obrigatório", metric: "Final", level: "warn", icon: "close" },
      { id: "estorno", col: 3, row: 3, title: "Estorno automático", subtitle: "se havia Pix pago", metric: "API + Job", level: "warn", icon: "payments" },
    ],
    edges: [
      { from: "aguardando", to: "PENDENTE", kind: "alt", label: "pago" },
      { from: "PENDENTE", to: "CONFIRMADO", kind: "main" },
      { from: "CONFIRMADO", to: "EM_PREPARO", kind: "main" },
      { from: "EM_PREPARO", to: "PRONTO", kind: "main" },
      { from: "PRONTO", to: "SAIU_PARA_ENTREGA", kind: "main", label: "entrega" },
      { from: "SAIU_PARA_ENTREGA", to: "CONCLUIDO", kind: "main" },
      { from: "PRONTO", to: "CONCLUIDO", kind: "alt", label: "retirada e mesa" },
      { from: "CONFIRMADO", to: "desfazer", kind: "alt" },
      { from: "PENDENTE", to: "CANCELADO", kind: "fail" },
      { from: "CANCELADO", to: "estorno", kind: "alt" },
    ],
  },
  detalhes: {
    aguardando: { texto: "Pedido com Pix aberto não aparece no quadro; fica em Pedidos > Pix pendentes (só os do Mercado Pago).", onde: "apps/api/src/modules/orders/orders.service.ts:126", achados: ["A2"] },
    PENDENTE: { texto: "Nasce aqui pelo cardápio; pelo painel nasce já aceito. Não avança enquanto espera pagamento.", onde: "apps/api/src/lib/orderStateMachine.ts:40" },
    CONFIRMADO: { texto: "Aceitar dá baixa no estoque; pedido do iFood entra na fila de volta ao iFood.", onde: "apps/api/src/modules/orders/orders.service.ts:324-348", achados: ["A18"] },
    EM_PREPARO: { texto: "Passagem simples, com histórico gravado e aviso por WhatsApp.", onde: "apps/api/src/lib/orderStateMachine.ts" },
    PRONTO: { texto: "Entrega vai para \"saiu para entrega\"; retirada e mesa vão direto para concluído.", onde: "apps/api/src/lib/orderStateMachine.ts:40-55" },
    SAIU_PARA_ENTREGA: { texto: "Só pedidos de entrega; o entregador é escolhido no card.", onde: "apps/api/src/lib/deliveries.ts:24-61", achados: ["A18"] },
    CONCLUIDO: { texto: "Pedido em dinheiro é marcado pago aqui, mesmo sem caixa aberto.", onde: "apps/api/src/modules/orders/orders.service.ts:334", achados: ["A13"] },
    desfazer: { texto: "Só a última passagem. Desfazer o aceite devolve o estoque.", onde: "apps/api/src/modules/orders/orders.service.ts:351" },
    CANCELADO: { texto: "Dono e sistema cancelam qualquer pedido aberto; equipe só pendente ou aceito sem dinheiro online; cliente só pendente. Caixa fechado e mesa recebida têm regras próprias.", onde: "apps/api/src/lib/orderStateMachine.ts:71-82", achados: ["A11", "A15"] },
    estorno: { texto: "Pix pago dispara a saga de estorno (dono + código). Há reenvio automático e o selo \"estorno travado\".", onde: "apps/api/src/modules/orders/orders.service.ts:409; apps/api/src/jobs", achados: ["A12", "A16"] },
  },
};

const pagamento: Fluxo = {
  id: "pagamento",
  label: "Pagamento Pix",
  titulo: "Status do pagamento (Mercado Pago)",
  resumo: "Cada passagem é um UPDATE condicional: só quem vence aplica o efeito. Webhook e jobs chegam ao mesmo resultado.",
  model: {
    nodes: [
      { id: "PENDENTE", col: 0, row: 1, title: "Pendente", subtitle: "QR gerado, 30 min", metric: "Cliente", level: "ok", icon: "clock" },
      { id: "EM_ANALISE", col: 1, row: 0, title: "Em análise", subtitle: "provedor revisando", metric: "Provedor", level: "note", icon: "search" },
      { id: "APROVADO", col: 2, row: 1, title: "Aprovado", subtitle: "libera a cozinha", metric: "Webhook", level: "ok", icon: "check" },
      { id: "EXPIRADO", col: 1, row: 2, title: "Expirado ou cancelado", subtitle: "cancela o pedido", metric: "Job", level: "warn", icon: "close" },
      { id: "REJEITADO", col: 1, row: 3, title: "Rejeitado", subtitle: "final", metric: "Provedor", level: "note", icon: "alert" },
      { id: "ESTORNO", col: 3, row: 1, title: "Estorno pendente", subtitle: "pedido cancelado com Pix", metric: "API + Job", level: "ok", icon: "payments" },
      { id: "REEMBOLSADO", col: 4, row: 1, title: "Reembolsado", subtitle: "final", metric: "Provedor", level: "ok", icon: "check" },
      { id: "CONTESTADO", col: 3, row: 0, title: "Contestado", subtitle: "pede conciliação", metric: "Provedor", level: "note", icon: "alert" },
      { id: "webhook", col: 2, row: 3, title: "Webhook + jobs", subtitle: "assinatura HMAC; 60 s", metric: "API", level: "fail", icon: "bell" },
    ],
    edges: [
      { from: "PENDENTE", to: "EM_ANALISE", kind: "alt" },
      { from: "PENDENTE", to: "APROVADO", kind: "main", label: "pago" },
      { from: "EM_ANALISE", to: "APROVADO", kind: "alt" },
      { from: "PENDENTE", to: "EXPIRADO", kind: "fail" },
      { from: "EXPIRADO", to: "REJEITADO", kind: "fail" },
      { from: "EXPIRADO", to: "APROVADO", kind: "alt", label: "pago tarde" },
      { from: "APROVADO", to: "ESTORNO", kind: "main", label: "cancelou" },
      { from: "ESTORNO", to: "REEMBOLSADO", kind: "main" },
      { from: "APROVADO", to: "CONTESTADO", kind: "fail" },
      { from: "webhook", to: "APROVADO", kind: "alt" },
    ],
  },
  detalhes: {
    PENDENTE: { texto: "Cobrança com chave de repetição gerada antes de chamar o provedor. O cliente consulta o status a cada 3 s.", onde: "apps/api/src/lib/paymentStateMachine.ts:5; apps/web/features/loja/paymentStatus.ts" },
    EM_ANALISE: { texto: "Pode virar aprovado, rejeitado ou cancelado.", onde: "apps/api/src/lib/paymentStateMachine.ts" },
    APROVADO: { texto: "Na mesma transação: pedido sai de \"aguardando pagamento\", ganha data de pagamento e tíquete. Agendado espera a liberação.", onde: "apps/api/src/modules/payments/payments.service.ts:194-210", achados: ["A4"] },
    EXPIRADO: { texto: "Job de 60 s expira após 30 min e cancela o pedido. O cliente vê como final, mas o pagamento ainda pode chegar.", onde: "apps/api/src/jobs/paymentExpire.ts:30", achados: ["A27"] },
    REJEITADO: { texto: "Final; cancela o pedido com motivo de sistema.", onde: "apps/api/src/lib/paymentStateMachine.ts" },
    ESTORNO: { texto: "Saga com chave refund-<id>; reenvio automático até o teto, depois o selo de estorno travado para o dono.", onde: "apps/api/src/modules/orders/orders.service.ts:806-848", achados: ["A12"] },
    REEMBOLSADO: { texto: "Final. Se veio do provedor sem pedido nosso, o pedido é cancelado e marcado para conciliação.", onde: "apps/api/src/modules/payments/payments.service.ts" },
    CONTESTADO: { texto: "Marca conciliação e avisa o dono em tempo real (sem tela que mostre).", onde: "apps/api/src/modules/payments/payments.service.ts", achados: ["A16", "A22"] },
    webhook: { texto: "Confere assinatura, consulta o provedor com o token da loja e compara valor e referência. Jobs verificam, conciliam e reenviam estornos.", onde: "apps/api/src/modules/payments/payments.module.ts:71", achados: ["A3"] },
  },
};

const impressao: Fluxo = {
  id: "impressao",
  label: "Impressão",
  titulo: "Do pedido ao tíquete impresso",
  resumo: "A API guarda a fila; o programa da impressora reserva, imprime e confirma. Tíquete preso volta para a fila; o que passa de 12 h fica vencido.",
  model: {
    nodes: [
      { id: "liberado", col: 0, row: 1, title: "Pedido liberado", subtitle: "sem pagamento pendente", metric: "API", level: "ok", icon: "orders" },
      { id: "PENDING", col: 1, row: 1, title: "Na fila", subtitle: "aviso print.available", metric: "API", level: "ok", icon: "clock" },
      { id: "CLAIMED", col: 2, row: 1, title: "Reservado", subtitle: "programa busca a cada 15 s", metric: "Programa", level: "ok", icon: "printer" },
      { id: "PRINTED", col: 3, row: 1, title: "Impresso", subtitle: "grava hora no pedido", metric: "Programa", level: "ok", icon: "check" },
      { id: "STALE", col: 1, row: 0, title: "Vencido (12 h)", subtitle: "\"Imprimir agora\" na fila", metric: "Painel", level: "note", icon: "clock" },
      { id: "CANCELED", col: 1, row: 2, title: "Cancelado", subtitle: "pedido cancelado antes", metric: "API", level: "note", icon: "close" },
      { id: "FAILED", col: 2, row: 2, title: "Falhou", subtitle: "tentativas esgotadas", metric: "API", level: "warn", icon: "alert" },
      { id: "aviso", col: 4, row: 1, title: "Aviso de cancelamento", subtitle: "se já tinha impresso", metric: "API", level: "note", icon: "bell" },
    ],
    edges: [
      { from: "liberado", to: "PENDING", kind: "main" },
      { from: "PENDING", to: "CLAIMED", kind: "main" },
      { from: "CLAIMED", to: "PRINTED", kind: "main" },
      { from: "PENDING", to: "STALE", kind: "alt" },
      { from: "PENDING", to: "CANCELED", kind: "fail" },
      { from: "CLAIMED", to: "FAILED", kind: "fail" },
      { from: "PRINTED", to: "aviso", kind: "alt", label: "cancelou depois" },
    ],
  },
  detalhes: {
    liberado: { texto: "Tíquete ORDER_KITCHEN criado na mesma transação do pedido (ou da aprovação do Pix, ou da liberação do agendado).", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
    PENDING: { texto: "A loja escolhe o modo fila (QUEUE) ou o legado; o comprovante do cliente é opcional (sempre ou só entrega).", onde: "apps/api/src/modules/printJobs/printJobs.service.ts" },
    CLAIMED: { texto: "Reserva com prazo; falha com tentativa sobrando volta para a fila com espera de 15 s, 60 s e 5 min.", onde: "apps/api/src/modules/printJobs/printJobs.service.ts; apps/print-client" },
    PRINTED: { texto: "O programa grava no seu registro local antes de confirmar pela rede, para não imprimir duas vezes.", onde: "apps/print-client (PrintCoordinator)" },
    STALE: { texto: "Mais de 12 h sem imprimir. A fila mostra \"Imprimir agora\".", onde: "apps/web/features/impressoras/PrintQueuePage.tsx" },
    CANCELED: { texto: "Pedido cancelado antes de imprimir: o tíquete é cancelado junto.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts:58-62" },
    FAILED: { texto: "Publica print.job_failed, mas a fila e a tela de impressoras não escutam o tempo real.", onde: "apps/api/src/modules/printJobs/printJobs.service.ts", achados: ["A16"] },
    aviso: { texto: "Tíquete ORDER_CANCEL_NOTICE para a cozinha saber que o pedido impresso foi cancelado.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
  },
};

const caixa: Fluxo = {
  id: "caixa",
  label: "Caixa",
  titulo: "Abrir, movimentar e fechar o caixa",
  resumo: "Um caixa aberto por loja. A equipe tem limite de retirada; o fechamento guarda o retrato e pede motivo acima da tolerância.",
  model: {
    nodes: [
      { id: "abrir", col: 0, row: 1, title: "Abrir caixa", subtitle: "valor inicial", metric: "Painel", level: "ok", icon: "wallet" },
      { id: "aberto", col: 1, row: 1, title: "Caixa aberto", subtitle: "saldo esperado ao vivo", metric: "API", level: "ok", icon: "clock" },
      { id: "movimento", col: 1, row: 0, title: "Suprimento ou sangria", subtitle: "motivo obrigatório", metric: "Painel", level: "warn", icon: "payments" },
      { id: "vendas", col: 0, row: 2, title: "Vendas em dinheiro", subtitle: "mesa e lançamento manual", metric: "Painel", level: "warn", icon: "orders" },
      { id: "devolucao", col: 1, row: 2, title: "Devolução", subtitle: "cancelamento após fechar", metric: "Sistema", level: "note", icon: "arrowUp" },
      { id: "previa", col: 2, row: 1, title: "Prévia do fechamento", subtitle: "valor contado", metric: "Painel", level: "ok", icon: "search" },
      { id: "fechado", col: 3, row: 1, title: "Caixa fechado", subtitle: "não reabre", metric: "API", level: "ok", icon: "lock" },
      { id: "diferenca", col: 3, row: 2, title: "Diferença acima do limite", subtitle: "aviso só ao dono", metric: "Tempo real", level: "warn", icon: "alert" },
    ],
    edges: [
      { from: "abrir", to: "aberto", kind: "main" },
      { from: "aberto", to: "movimento", kind: "alt" },
      { from: "vendas", to: "aberto", kind: "alt" },
      { from: "devolucao", to: "aberto", kind: "alt" },
      { from: "aberto", to: "previa", kind: "main" },
      { from: "previa", to: "fechado", kind: "main" },
      { from: "fechado", to: "diferenca", kind: "fail" },
    ],
  },
  detalhes: {
    abrir: { texto: "Índice único garante um caixa aberto por loja (409 se já houver).", onde: "apps/api/src/routes/cashier.ts:151" },
    aberto: { texto: "Resumo e saldo esperado; aviso de \"aberto há muito tempo\" depois de 20 h.", onde: "apps/api/src/routes/cashier.ts:95" },
    movimento: { texto: "Sangria nunca passa do saldo; a da equipe é limitada pela soma no caixa (o comentário do código diz \"por lançamento\"). O widget chama de Entrada/Saída.", onde: "apps/api/src/routes/cashier.ts:250-317", achados: ["A18"] },
    vendas: { texto: "Mesa e lançamento manual em dinheiro exigem caixa aberto; concluir pedido de entrega em dinheiro não exige.", onde: "apps/api/src/modules/orders/orders.service.ts:334", achados: ["A13"] },
    devolucao: { texto: "Criada só pelo sistema, quando o dono cancela pedido de um caixa já fechado.", onde: "apps/api/src/modules/orders/orders.service.ts:421-457" },
    previa: { texto: "Compara o contado com o esperado antes de fechar.", onde: "apps/api/src/routes/cashier.ts:123" },
    fechado: { texto: "Trava a linha, grava o retrato do resumo e pede motivo acima da tolerância.", onde: "apps/api/src/routes/cashier.ts:182" },
    diferenca: { texto: "Evento só para o dono, mas nenhuma tela o mostra.", onde: "apps/api/src/realtime/hub.ts", achados: ["A16"] },
  },
};

const mesa: Fluxo = {
  id: "mesa",
  label: "Mesa e QR",
  titulo: "Pedido pela mesa até a conta",
  resumo: "O cliente pede pelo QR da mesa, chama o garçom ou pede a conta; a equipe recebe e libera a mesa.",
  model: {
    nodes: [
      { id: "qr", col: 0, row: 1, title: "QR da mesa", subtitle: "/loja/<loja>/m/<token>", metric: "Cliente", level: "ok", icon: "mesa" },
      { id: "pedido", col: 1, row: 1, title: "Pedido pela mesa", subtitle: "limite por mesa e IP", metric: "Cliente", level: "warn", icon: "orders" },
      { id: "aceite", col: 2, row: 0, title: `${S.PENDENTE} (aceite)`, subtitle: "se a loja exige aceite", metric: "Painel", level: "note", icon: "bell" },
      { id: "confirmado", col: 2, row: 1, title: S.CONFIRMADO, subtitle: "tíquete na hora", metric: "API", level: "ok", icon: "printer" },
      { id: "chamar", col: 1, row: 2, title: "Chamar garçom", subtitle: "alerta na mesa", metric: "Cliente", level: "ok", icon: "bell" },
      { id: "receber", col: 3, row: 1, title: "Receber a conta", subtitle: "divide, desconto, dinheiro", metric: "Painel", level: "warn", icon: "wallet" },
      { id: "livre", col: 4, row: 1, title: "Mesa livre", subtitle: "limpa avisos e junção", metric: "API", level: "ok", icon: "check" },
    ],
    edges: [
      { from: "qr", to: "pedido", kind: "main" },
      { from: "pedido", to: "aceite", kind: "alt" },
      { from: "pedido", to: "confirmado", kind: "main" },
      { from: "aceite", to: "confirmado", kind: "alt" },
      { from: "qr", to: "chamar", kind: "alt" },
      { from: "confirmado", to: "receber", kind: "main" },
      { from: "receber", to: "livre", kind: "main" },
    ],
  },
  detalhes: {
    qr: { texto: "Cardápio da mesa com no-referrer; token renovável pelo dono.", onde: "apps/web/app/loja/[slug]/m/[token]; apps/api/src/routes/tables.ts:494" },
    pedido: { texto: "Sem chave de repetição: queda de rede e nova tentativa podem duplicar pedido e tíquete.", onde: "apps/api/src/routes/tables.ts:503-575", achados: ["A6"] },
    aceite: { texto: "Com \"pedido da mesa precisa de aceite\" ligado, nasce pendente.", onde: "apps/api/src/routes/tables.ts:~548", achados: ["A10"] },
    confirmado: { texto: "Sem aceite, nasce aceito e o tíquete sai na hora.", onde: "apps/api/src/routes/tables.ts" },
    chamar: { texto: "Chamar garçom e pedir a conta viram alerta table.alert no painel.", onde: "apps/api/src/routes/tables.ts" },
    receber: { texto: "Recusa com pedido pendente; dinheiro exige caixa aberto; dividir exige o recurso do plano.", onde: "apps/api/src/routes/tables.ts:255", achados: ["A10", "A11"] },
    livre: { texto: "Cria o recibo, grava pagamento nos pedidos, limpa avisos, pessoas e junção.", onde: "apps/api/src/routes/tables.ts:255" },
  },
};

const acesso: Fluxo = {
  id: "acesso",
  label: "Acesso do lojista",
  titulo: "Cadastro, login e segurança",
  resumo: "Cadastro já entra no painel com 14 dias de teste. Login com duas etapas opcional; a API revalida sessão, papel e área em toda chamada.",
  model: {
    nodes: [
      { id: "cadastro", col: 0, row: 0, title: "Cadastro", subtitle: "/cadastro · senha 10+", metric: "Lojista", level: "ok", icon: "store" },
      { id: "conta", col: 1, row: 0, title: "Loja criada", subtitle: "dono + teste de 14 dias", metric: "API", level: "ok", icon: "plus" },
      { id: "assistente", col: 2, row: 0, title: "Assistente da loja", subtitle: "/dashboard/comecar", metric: "Painel", level: "ok", icon: "check" },
      { id: "email", col: 1, row: 1, title: "Verificar e-mail", subtitle: "link de 24 h", metric: "E-mail", level: "ok", icon: "bell" },
      { id: "login", col: 0, row: 2, title: "Login", subtitle: "8/min · trava progressiva", metric: "Lojista", level: "warn", icon: "lock" },
      { id: "duas", col: 1, row: 2, title: "Duas etapas", subtitle: "app, e-mail ou recuperação", metric: "Opcional", level: "warn", icon: "eye" },
      { id: "painel", col: 2, row: 2, title: "Painel", subtitle: "papel e área na API", metric: "Painel", level: "warn", icon: "home" },
      { id: "sensivel", col: 3, row: 2, title: "Ações sensíveis", subtitle: "código de confirmação", metric: "API", level: "fail", icon: "alert" },
      { id: "esqueci", col: 0, row: 3, title: "Esqueci a senha", subtitle: "link de 1 h", metric: "E-mail", level: "ok", icon: "help" },
      { id: "redefinir", col: 1, row: 3, title: "Nova senha", subtitle: "derruba todas as sessões", metric: "API", level: "ok", icon: "lock" },
    ],
    edges: [
      { from: "cadastro", to: "conta", kind: "main" },
      { from: "conta", to: "assistente", kind: "main", label: "já logado" },
      { from: "conta", to: "email", kind: "alt" },
      { from: "login", to: "duas", kind: "alt" },
      { from: "duas", to: "painel", kind: "main" },
      { from: "painel", to: "sensivel", kind: "alt" },
      { from: "esqueci", to: "redefinir", kind: "main" },
      { from: "redefinir", to: "login", kind: "alt", label: "volta ao login" },
    ],
  },
  detalhes: {
    cadastro: { texto: "Endereço da loja conferido antes; código de parceiro na URL vale 30 dias; e-mail único no sistema inteiro (não há troca de loja).", onde: "apps/web/features/auth/RegisterPage.tsx; apps/api/src/routes/auth.ts:43-98", achados: ["A25"] },
    conta: { texto: "Cria loja, dono e assinatura de teste; grava a sessão e envia e-mails de verificação e boas-vindas.", onde: "apps/api/src/routes/auth.ts:43-98", achados: ["A23"] },
    assistente: { texto: "Abre sozinho até o dono concluir; depois vira o checklist de primeiros passos.", onde: "apps/web/features/onboarding" },
    email: { texto: "Token no fragmento do link, uso único. Só o checkout da assinatura exige e-mail verificado.", onde: "apps/api/src/lib/emailVerification.ts" },
    login: { texto: "Compara sempre com um hash (mesmo conta inexistente). Erro do servidor aparece como senha inválida.", onde: "apps/api/src/routes/auth.ts:100-147; apps/web/features/auth/hooks/useLogin.ts", achados: ["A19", "A32"] },
    duas: { texto: "Ticket de 10 min e 5 tentativas; trava da conta com 10 erros em 15 min.", onde: "apps/api/src/routes/twoFactor.ts:62-102", achados: ["A19"] },
    painel: { texto: "O menu esconde por papel e área; a API barra. Páginas só do dono abrem pelo endereço para a equipe.", onde: "apps/web/core/navigation/panelNavigation.ts:78; apps/api/src/plugins", achados: ["A8", "A9"] },
    sensivel: { texto: "Estorno, troca de senha, remover usuário, cancelar assinatura, conectar pagamento. Só pedem código com MFA_ENFORCED=true.", onde: "apps/api/src/lib/mfa.ts:21", achados: ["A7"] },
    esqueci: { texto: "Resposta sempre igual (não revela conta); 3 envios por hora.", onde: "apps/api/src/lib/passwordReset.ts" },
    redefinir: { texto: "Confere o e-mail digitado; consumo do token num único UPDATE; não abre sessão.", onde: "apps/api/src/routes/auth.ts" },
  },
};

const assinatura: Fluxo = {
  id: "assinatura",
  label: "Plano e assinatura",
  titulo: "Fases da assinatura da loja",
  resumo: "Teste de 14 dias, pagamento por Pix (ou manual pela plataforma), e as fases de consulta e suspensão quando vence.",
  model: {
    nodes: [
      { id: "teste", col: 0, row: 1, title: "Teste grátis", subtitle: "14 dias, plano Básico", metric: "TRIAL", level: "ok", icon: "clock" },
      { id: "checkout", col: 1, row: 0, title: "Pagar com Pix", subtitle: "dono + e-mail verificado", metric: "Painel", level: "ok", icon: "payments" },
      { id: "manual", col: 2, row: 0, title: "Pagamento manual", subtitle: "pela plataforma", metric: "Plataforma", level: "ok", icon: "wallet" },
      { id: "ativa", col: 2, row: 1, title: "Assinatura ativa", subtitle: "+30 dias por pagamento", metric: "ACTIVE", level: "warn", icon: "check" },
      { id: "cancelada", col: 3, row: 1, title: "Cancelada no período", subtitle: "usa até o fim", metric: "CANCELED", level: "warn", icon: "close" },
      { id: "consulta", col: 1, row: 2, title: "Somente consulta", subtitle: "7 dias após vencer", metric: "READ_ONLY", level: "warn", icon: "eye" },
      { id: "suspensa", col: 2, row: 2, title: "Suspensa", subtitle: "cardápio indisponível", metric: "SUSPENDED", level: "note", icon: "lock" },
      { id: "comissao", col: 3, row: 0, title: "Comissão do parceiro", subtitle: "5% da mensalidade", metric: "API", level: "warn", icon: "team" },
    ],
    edges: [
      { from: "teste", to: "checkout", kind: "main" },
      { from: "checkout", to: "ativa", kind: "main", label: "webhook" },
      { from: "manual", to: "ativa", kind: "alt" },
      { from: "ativa", to: "cancelada", kind: "alt" },
      { from: "teste", to: "consulta", kind: "fail", label: "venceu" },
      { from: "consulta", to: "suspensa", kind: "fail" },
      { from: "ativa", to: "comissao", kind: "alt" },
    ],
  },
  detalhes: {
    teste: { texto: "Vale o plano Básico. Avisos ao dono em D7, D3 e D1.", onde: "apps/api/src/lib/entitlements.ts:92-103; apps/api/src/jobs/subscriptionNotices.ts", achados: ["A21"] },
    checkout: { texto: "Cria cobrança Pendente e o Pix; a tela consulta a cada 4 s.", onde: "apps/api/src/routes/subscription.ts:54" },
    manual: { texto: "Senha + código; idempotente; trava a assinatura e gera a comissão na mesma transação.", onde: "apps/api/src/routes/platformBilling.ts:78-162", achados: ["A22"] },
    ativa: { texto: "Estorno da mensalidade reverte a comissão, mas não o período pago.", onde: "apps/api/src/modules/payments/payments.service.ts:287", achados: ["A22"] },
    cancelada: { texto: "Continua usando até o fim do período; a faixa do plano não avisa.", onde: "apps/web/features/planos/planBanner.ts", achados: ["A20"] },
    consulta: { texto: "Painel só leitura (fechar caixa ainda funciona); cardápio com aviso, sem pedidos. A faixa diz \"teste terminou\" também para quem pagava.", onde: "apps/api/src/lib/entitlements.ts:42-47", achados: ["A20"] },
    suspensa: { texto: "Painel responde 402 salvo cobrança e exportação; cardápio 503. Suspensão manual da plataforma é outro eixo.", onde: "apps/api/src/plugins/subscriptionGate.ts", achados: ["A33"] },
    comissao: { texto: "Nasce do dinheiro recebido; implementação 30%, mensalidade 5%.", onde: "apps/api/src/lib/partnerCommission.ts", achados: ["A22"] },
  },
};

const plataforma: Fluxo = {
  id: "plataforma",
  label: "Plataforma e parceiros",
  titulo: "Back-office da Vitry e parceiros",
  resumo: "Equipe da plataforma entra em 3 etapas; Suporte cuida das lojas, Admin de dinheiro, equipe e parceiros. O parceiro indica lojas e recebe comissão.",
  model: {
    nodes: [
      { id: "entrada", col: 0, row: 1, title: "Entrada da equipe", subtitle: "senha, e-mail e app", metric: "3 etapas", level: "ok", icon: "lock" },
      { id: "lojas", col: 1, row: 0, title: "Lojas", subtitle: "suspender, reativar, teste", metric: "Suporte", level: "warn", icon: "store" },
      { id: "gestao", col: 1, row: 1, title: "Gestão e saúde", subtitle: "receita, previsão, alertas", metric: "Admin", level: "ok", icon: "reports" },
      { id: "cobranca", col: 1, row: 2, title: "Cobrança", subtitle: "manual, plano, cancelar", metric: "Admin", level: "ok", icon: "payments" },
      { id: "equipe", col: 1, row: 3, title: "Equipe e auditoria", subtitle: "convite, papel, registro", metric: "Admin", level: "ok", icon: "team" },
      { id: "parceiro", col: 2, row: 0, title: "Parceiro cadastrado", subtitle: "código de indicação", metric: "Admin", level: "ok", icon: "team" },
      { id: "indicacao", col: 3, row: 0, title: "Loja indicada", subtitle: "/cadastro?parceiro=", metric: "Lojista", level: "warn", icon: "share" },
      { id: "recebido", col: 3, row: 2, title: "Dinheiro recebido", subtitle: "mensalidade ou implantação", metric: "API", level: "ok", icon: "wallet" },
      { id: "comissao", col: 4, row: 2, title: "Comissão", subtitle: "30% implantação · 5% mês", metric: "API", level: "warn", icon: "profit" },
      { id: "repasse", col: 4, row: 3, title: "Pagamento ao parceiro", subtitle: "total conferido", metric: "Admin", level: "ok", icon: "check" },
      { id: "portal", col: 4, row: 1, title: "Portal do parceiro", subtitle: "senha + código por e-mail", metric: "Parceiro", level: "warn", icon: "eye" },
      { id: "landing", col: 2, row: 1, title: "Site vitryfood.com.br", subtitle: "cotação é simulação", metric: "Landing", level: "warn", icon: "home" },
    ],
    edges: [
      { from: "entrada", to: "lojas", kind: "main" },
      { from: "entrada", to: "gestao", kind: "main" },
      { from: "entrada", to: "cobranca", kind: "main" },
      { from: "entrada", to: "equipe", kind: "main" },
      { from: "lojas", to: "parceiro", kind: "alt" },
      { from: "parceiro", to: "indicacao", kind: "main", label: "link" },
      { from: "cobranca", to: "recebido", kind: "main" },
      { from: "recebido", to: "comissao", kind: "main" },
      { from: "comissao", to: "repasse", kind: "main" },
      { from: "comissao", to: "portal", kind: "alt" },
    ],
  },
  detalhes: {
    entrada: { texto: "Senha, código por e-mail e app autenticador (configurado no primeiro acesso). Sessão de 8 h sem renovação.", onde: "apps/api/src/routes/platform.ts:80-189", achados: ["A34"] },
    lojas: { texto: "Qualquer membro suspende, reativa e estende teste com motivo, sem senha nem código.", onde: "apps/api/src/routes/platform.ts:352-445", achados: ["A24"] },
    gestao: { texto: "Clientes por situação, receita mensal, previsão de 30 dias e saúde do sistema (este fluxograma reaproveita o desenho de lá).", onde: "apps/api/src/routes/platformBusiness.ts; apps/web/features/plataforma/saude" },
    cobranca: { texto: "Pagamento manual, troca de plano, cancelar e desfazer cancelamento; créditos com livro-razão imutável.", onde: "apps/api/src/routes/platformBilling.ts", achados: ["A22"] },
    equipe: { texto: "Toda ação pede senha + código; sempre sobra um Admin; ninguém altera a própria conta. Auditoria imutável.", onde: "apps/api/src/routes/platformTeam.ts; apps/api/src/routes/platformAuditLog.ts" },
    parceiro: { texto: "Criado só pela plataforma; desativar fecha o link de indicação.", onde: "apps/api/src/routes/platformPartners.ts" },
    indicacao: { texto: "Código guardado no navegador por 30 dias e aplicado no cadastro.", onde: "apps/web/features/auth/partnerReferral.ts", achados: ["A25"] },
    recebido: { texto: "Webhook da mensalidade, pagamento manual ou taxa de implantação.", onde: "apps/api/src/lib/partnerCommission.ts" },
    comissao: { texto: "Estorno de mensalidade reverte; implantação e pagamento manual não têm estorno.", onde: "apps/api/src/lib/partnerCommission.ts:61-88", achados: ["A22"] },
    repasse: { texto: "Trava as comissões em aberto e recusa se o total mudou desde a tela.", onde: "apps/api/src/routes/platformPartners.ts" },
    portal: { texto: "Lojas, comissões e pagamentos; o parceiro só muda o telefone. Parceiro desativado continua entrando.", onde: "apps/api/src/routes/partnerPortal.ts", achados: ["A34"] },
    landing: { texto: "Site estático com preços fixos; \"Pedir cotação\" e \"Quero ser parceiro\" não enviam nada.", onde: "apps/landing/site", achados: ["A26"] },
  },
};

const integracoes: Fluxo = {
  id: "integracoes",
  label: "iFood e WhatsApp",
  titulo: "Pedidos de fora e avisos ao cliente",
  resumo: "Pedidos do iFood entram pelo mesmo caminho de criação; mudanças no painel voltam ao iFood e viram aviso de WhatsApp.",
  model: {
    nodes: [
      { id: "poll", col: 0, row: 0, title: "Eventos do iFood", subtitle: "a cada 30 s, com ACK", metric: "Job", level: "ok", icon: "delivery" },
      { id: "criado", col: 1, row: 0, title: "Pedido do iFood", subtitle: "SKU → produto", metric: "Job", level: "warn", icon: "plus" },
      { id: "cardapio", col: 0, row: 2, title: "Pedido do cardápio", subtitle: "ou da mesa e do painel", metric: "Cliente", level: "ok", icon: "store" },
      { id: "quadro", col: 2, row: 1, title: "Quadro de pedidos", subtitle: "mudança de status", metric: "Painel", level: "ok", icon: "orders" },
      { id: "volta", col: 3, row: 0, title: "Volta ao iFood", subtitle: "fila, até 8 tentativas", metric: "Job", level: "ok", icon: "arrowUpRight" },
      { id: "whats", col: 3, row: 2, title: "Fila do WhatsApp", subtitle: "até 6 tentativas", metric: "Job", level: "warn", icon: "whatsapp" },
      { id: "cliente", col: 4, row: 2, title: "Cliente avisado", subtitle: "link do pedido", metric: "WhatsApp", level: "ok", icon: "bell" },
    ],
    edges: [
      { from: "poll", to: "criado", kind: "main" },
      { from: "criado", to: "quadro", kind: "main" },
      { from: "cardapio", to: "quadro", kind: "main" },
      { from: "quadro", to: "volta", kind: "alt", label: "se iFood" },
      { from: "quadro", to: "whats", kind: "main" },
      { from: "whats", to: "cliente", kind: "main" },
    ],
  },
  detalhes: {
    poll: { texto: "Grava cada evento (o id do iFood é a chave) e confirma o recebimento.", onde: "apps/api/src/jobs/ifood.ts" },
    criado: { texto: "Busca detalhes por até 10 min; depois desiste sem alerta. Agendado vai direto para a cozinha.", onde: "apps/api/src/modules/ifood/ifood.events.ts:116-150", achados: ["A29"] },
    cardapio: { texto: "Mesmo caminho de criação (orders.create).", onde: "apps/api/src/modules/orders/orders.create.ts" },
    quadro: { texto: "Cancelar pedido do iFood no painel só pede o cancelamento lá; vira cancelado quando o evento volta.", onde: "apps/api/src/modules/orders/orders.service.ts:911" },
    volta: { texto: "Fila criada na mesma transação da mudança de status; erro 4xx é permanente.", onde: "apps/api/src/modules/ifood/ifood.outbox.ts" },
    whats: { texto: "Só com Evolution configurado, recurso do plano e telefone fora da lista de não contatar. Não olha a origem do pedido.", onde: "apps/api/src/modules/whatsapp/notifications.ts:21-95", achados: ["A4", "A5"] },
    cliente: { texto: "Mensagem com o link do pedido (o token vai no fragmento).", onde: "apps/api/src/lib/orderLink.ts:20" },
  },
};

// "Operação do salão" e "Restaurante completo" entram quando o trabalho do salão (garçom, cozinha, reserva) chegar ao main.
export const FLUXOS: readonly Fluxo[] = [mapa, pedidoCliente, cicloPedido, pagamento, impressao, caixa, mesa, acesso, assinatura, plataforma, integracoes];
