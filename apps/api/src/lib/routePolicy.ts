// Lista CENTRAL de como cada rota se comporta na Consulta e na Suspensão (ADR-0003 §2.3,
// CA-B17-08, RN-A-01..03). Um só lugar: nada de `if` espalhado pelas rotas. O plugin
// `plugins/subscriptionGate.ts` aplica esta tabela; `tests/route-policy.test.ts` falha se uma rota
// de escrita nova não estiver classificada aqui (nem rota listada que deixou de existir).
//
// Chave: "MÉTODO /caminho/registrado/no/fastify" (com os :parâmetros).

/**
 * Painel (rota com `requirePanelAuth`).
 * - `blocked`  — escrita de cadastro/config/pedido novo: Consulta ⇒ 403 READ_ONLY; Suspensão ⇒ 402 SUSPENDED.
 * - `finish`   — encerra o que JÁ foi recebido (RN-A-01): liberada na Consulta enquanto `access.canFinishInProgress`
 *                (decisão do Claudio, reversível); Suspensão ⇒ 402.
 * - `allowed`  — liberada na Consulta (leitura, ações pessoais); Suspensão ⇒ 402.
 * - `billing`  — liberada na Consulta E na Suspensão (pagar, ver a conta, sair).
 * - `export`   — exportação de dados do próprio lojista (CSV; decisão do Atlas, ADR-0003 §5): liberada na Consulta e
 *                também na Suspensão, mas na Suspensão SÓ para OWNER. O limite de uso (rate limit), a auditoria e
 *                "não guardar o arquivo" são da rota; nenhuma outra rota do painel abre por causa disso.
 * Leitura (GET) sem entrada aqui vale `allowed`; escrita sem entrada vale `blocked` e reprova o teste de contrato.
 */
export type PanelPolicy = "blocked" | "finish" | "allowed" | "billing" | "export";

export const PANEL_ROUTE_POLICY: Record<string, PanelPolicy> = {
  // — Pedidos já recebidos (RN-A-01: aceitar, recusar, avançar, concluir, cancelar, estornar) —
  "POST /api/orders/:id/transition": "finish", // API-02: avançar
  "POST /api/orders/:id/cancel": "finish", // API-02: cancelar/recusar com motivo (e estorno em saga)
  "POST /api/orders/:id/refund/retry": "finish", // API-02: tentar o estorno de novo
  "POST /api/orders/:id/undo": "finish", // API-02: desfazer dentro da janela
  "POST /api/orders/:id/cancel-request": "finish", // P7: pedir o cancelamento de pedido já recebido (quem não pode cancelar)
  "POST /api/orders/:id/cancel-request/kitchen": "finish", // P7: a cozinha diz se já preparou
  "POST /api/orders/:id/cancel-request/reject": "finish", // P7: o dono ou o gerente recusa o pedido de cancelamento
  "POST /api/orders/:id/remake": "finish", // P10: refazer prato de mesa (sem cobrar de novo; corrige a entrega)
  "POST /api/orders/:id/move-table": "finish", // P9: mudar o pedido de mesa corrige onde ele está (nada é cobrado)
  "POST /api/orders/:id/items/:itemId/cancel": "finish", // P6: cancelar UM item de pedido já recebido (encerra parte dele)
  "POST /api/orders/:id/pix-received": "finish", // Pix pela chave da loja: confirmar o dinheiro de pedido JÁ recebido
  "POST /api/orders/:id/status": "finish", // legado (alias deprecated até WEB-05)
  "POST /api/orders/:id/refund": "finish",
  "POST /api/orders/:id/payment/check": "finish", // conferir o pagamento de pedido JA recebido (PIX aguardando); nao cria pedido novo
  "POST /api/orders/:id/deliverer": "finish",
  "POST /api/deliveries/auto-assign": "finish", // distribuir os pedidos já recebidos entre os entregadores
  "POST /api/orders/:id/delivery-issue": "finish", // ocorrência numa entrega em curso
  "POST /api/orders/:id/delivery-issue/resolve": "finish",
  "POST /api/orders/:id/refund/abandon": "finish", // API-61: encerrar sem estorno é desfecho de pedido JÁ recebido
  "POST /api/print-jobs/:id/print-now": "allowed", // N6: reimprimir tíquete parado (STALE) ou que falhou (FAILED, P13) reduz prejuízo; vale na Consulta (decisão da main, mantida)
  "POST /api/orders/:id/customer-receipt": "finish", // comprovante do cliente de pedido JÁ recebido (mesma regra da 2ª via)
  "POST /api/orders/:id/reprint": "finish", // API-12b: 2ª via de pedido JÁ recebido (STAFF só até 24 h; a regra é da rota)
  "POST /api/orders/:id/internal-note": "blocked", // API-54: anotação da equipe é cadastro, não encerra pedido
  "POST /api/orders": "blocked", // API-13: pedido MANUAL é pedido novo (RN-B2-13): Consulta 403 READ_ONLY, Suspensão 402
  "POST /api/orders/:id/items": "blocked", // P6: acrescentar itens é venda nova (mesma regra do pedido manual)

  // — Caixa: fechar pode (RN-A-01); abrir e movimentar não —
  "POST /api/cashier/close": "finish",
  "POST /api/cashier/open": "blocked",
  "POST /api/cashier/movements": "blocked",
  "PUT /api/cashier/staff-withdrawal-limit": "blocked", // API-27: configuração do caixa
  "POST /api/cashier/notices/:id/dismiss": "allowed", // API-27: dispensar um aviso é ação pessoal, não cria nem altera dado de negócio

  // — Cadastro e configuração: nada disso na Consulta —
  "POST /api/catalog/categories": "blocked",
  "POST /api/catalog/categories/:id": "blocked",
  "POST /api/catalog/categories/:id/delete": "blocked",
  "POST /api/catalog/products": "blocked",
  "POST /api/catalog/products/:id": "blocked",
  "POST /api/catalog/products/:id/delete": "blocked",
  "POST /api/coupons": "blocked",
  "POST /api/coupons/:id": "blocked",
  "POST /api/coupons/:id/delete": "blocked",
  "POST /api/deliverers": "blocked",
  "POST /api/deliverers/:id": "blocked",
  "POST /api/deliverers/:id/delete": "blocked",
  "PUT /api/deliveries/rules": "blocked",
  "POST /api/deliverers/:id/payouts": "blocked", // pagar entregador (dinheiro: só com a conta em dia)
  "POST /api/deliverer-payouts/:id/cancel": "blocked",
  "POST /api/store/settings": "blocked",
  "POST /api/store/profile": "blocked", // assistente da 1a entrada: documento, endereço e chave PIX
  "POST /api/store/profile/wizard-seen": "allowed", // só marca que o dono já viu o assistente (não muda dado de negócio)
  "POST /api/store/availability": "blocked",
  "POST /api/store/hours": "blocked",
  "POST /api/store/hours/suggest": "allowed", // PR-03/a2: só SUGERE (não grava nada)
  "POST /api/store/prep-times": "blocked",
  "PUT /api/store/menu-campaign": "blocked", // campanha do cardapio: rascunho, publicar e retirar sao configuracao (nada na Consulta)
  "POST /api/store/menu-campaign/publish": "blocked",
  "POST /api/store/menu-campaign/unpublish": "blocked",
  "POST /api/store/busy": "blocked", // g1: Consulta/Suspensão já não recebem pedido (CA-OCU-06)
  "DELETE /api/store/busy": "blocked",
  "POST /api/store/status": "blocked", // pausar/fechar por hoje: na Consulta já não há pedido novo para pausar
  "POST /api/store/domains": "blocked", // conectar um domínio seu é configuração (DNS, verificação)
  "POST /api/store/domains/:id/verify": "blocked", // verificação de TXT é configuração
  "DELETE /api/store/domains/:id": "blocked", // remover domínio é configuração
  "POST /api/store/whatsapp/bot/test": "blocked", // API-41: teste do robô de WhatsApp é ação de configuração (como o teste de impressora)
  "POST /api/store/whatsapp/bot/connect": "blocked", // API-41: parear/conectar o robô (cria a instância Evolution + QR) é configuração
  "PUT /api/store/whatsapp/bot/test-mode": "blocked", // API-41: modo teste do robô (lista de números) é configuração
  "POST /api/store/whatsapp/bot/disconnect": "blocked", // API-41: desconectar o número da loja do robô é configuração
  "PUT /api/store/whatsapp/bot/messages/:kind": "blocked", // API-41: Personalização das mensagens do robô é configuração
  "PUT /api/store/whatsapp/bot/greeting-interval": "blocked", // API-41: intervalo da saudação do robô é configuração
  "PUT /api/store/ifood": "blocked", // iFood: ligar a loja é configuração
  "PATCH /api/store/ifood": "blocked", // iFood: pausar/retomar o recebimento de pedidos de lá
  "DELETE /api/store/ifood": "allowed", // iFood: desligar sempre pode (a loja em Consulta para de ficar online lá)
  "POST /api/users": "blocked",
  "POST /api/users/:id/delete": "blocked",
  // LGPD (API-52a, RN-PV-10): anonimizar é obrigação legal e NÃO pode depender de pagamento: liberada na Consulta e, na Suspensão, só para OWNER.
  "GET /api/privacy/status": "export",
  "POST /api/privacy/anonymize/preview": "export",
  "POST /api/privacy/anonymize": "export",
  "POST /api/privacy/export": "export",
  "POST /api/store/payments/mercadopago/connect": "blocked", // API-07: conectar a conta de PIX é configuração (sem loja ativa não conecta)
  "POST /api/store/payments/mercadopago/disconnect": "blocked", // API-07: idem
  "POST /api/delivery-zones": "blocked", // API-16: bairro/taxa de entrega é cadastro
  "POST /api/delivery-zones/:id": "blocked", // API-16: bairro/taxa de entrega é cadastro
  "POST /api/delivery-zones/:id/delete": "blocked", // API-16: bairro/taxa de entrega é cadastro
  "POST /api/delivery-zones/import": "blocked", // API-16: bairro/taxa de entrega é cadastro
  "POST /api/delivery-zones/config": "blocked", // API-16: bairro/taxa de entrega é cadastro
  "POST /api/delivery-zones/nearby": "blocked", // bairros ao redor: consulta o mapa e guarda a localização da loja
  "POST /api/delivery-zones/bulk": "blocked", // bairros ao redor: cadastro de bairros em lote
  "PUT /api/store/manual-discount-limit": "blocked", // API-13: configuração do limite do desconto manual
  "POST /api/catalog/products/:id/sold-out": "blocked", // API-17: cadastro do catálogo
  "PUT /api/store/print-mode": "blocked", // API-12b: modo de impressão é configuração
  "PUT /api/store/print-receipt": "blocked", // comprovante do cliente junto com o pedido é configuração
  "POST /api/print-jobs/test": "blocked", // API-12: teste de impressora é configuração
  "POST /api/device-tokens": "blocked",
  "POST /api/device-tokens/link": "blocked", // login do programa da impressora: vira chave nova (cadastro)
  // Matriz do Leonardo (leonardo/matriz-rotas-por-fase.md): revogar chave é "cadastro" ⇒ bloqueado na
  // Consulta. Risco anotado no quadro: chave vazada só pode ser revogada depois de reativar.
  "POST /api/device-tokens/:id/revoke": "blocked",

  // — Leitura e "Quero ser avisado": liberados na Consulta, fechados na Suspensão —
  "POST /api/store/feature-interest": "allowed",
  "POST /api/notices/:id/read": "allowed",

  // — Conta, segurança e pagamento: liberados também na Suspensão (RN-A-03, matriz §2 "Conta e assinatura") —
  "POST /auth/change-password": "billing",
  "POST /api/account/2fa/app/start": "billing", // verificação em duas etapas: segurança, sempre permitido
  "POST /api/account/2fa/app/confirm": "billing",
  "POST /api/account/2fa/email/start": "billing",
  "POST /api/account/2fa/email/confirm": "billing",
  "POST /api/account/2fa/disable": "billing",
  "POST /api/account/2fa/recovery-codes": "billing",
  "POST /auth/logout-all": "billing", // "sair de todos os dispositivos" (B03): segurança, sempre permitido
  "POST /api/mfa/challenge": "billing",
  "POST /api/mfa/verify": "billing",
  "POST /api/feedback": "billing", // canal de contato do lojista, também no pior momento
  "POST /api/store/subscription/checkout": "billing",
  "POST /api/store/subscription/cancel": "billing",
  "GET /auth/me": "billing",
  "GET /api/account/2fa": "billing",
  "GET /api/plans": "billing",
  "GET /api/store/plan": "billing",
  "GET /api/store/subscription": "billing",
  "GET /api/store/subscription/payments/:id": "billing",

  // — Lote 1 (Atlas): rotas que apareceram quando as branches se encontraram; classe conservadora, revisar com o dono de cada uma —
  "POST /api/orders/:id/refund/manual": "finish", // API-65: registrar estorno feito no app do Mercado Pago (OWNER+MFA; encerra o que ja foi recebido)
  "POST /api/auth/verify-email/resend": "billing", // API-26: conta, tambem liberado na Suspensao
  "POST /api/onboarding/steps/:step": "blocked", // API-26: cadastro guiado
  // — Lote 2 (Atlas): rotas das branches integradas; classes conservadoras, a revisar com cada dono (Nightingale/Leonardo) —
  // Estoque e lucro: lançar e configurar é escrita comum (Consulta bloqueia); a baixa da venda vai junto do pedido.
  "POST /api/stock/ingredients": "blocked",
  "PATCH /api/stock/ingredients/:id": "blocked",
  "POST /api/stock/ingredients/:id/purchase": "blocked",
  "POST /api/stock/purchases": "blocked", // compra de vários ingredientes de uma vez
  "POST /api/stock/ingredients/:id/loss": "blocked",
  "POST /api/stock/products/:id/loss": "blocked",
  "POST /api/stock/movements/:id/undo": "blocked",
  "POST /api/stock/ingredients/:id/count": "blocked",
  "PUT /api/stock/products/:id/recipe": "blocked",
  "PUT /api/stock/options/:id/recipe": "blocked",
  "POST /api/tables": "blocked", // API-22: cadastro de mesa
  "PATCH /api/tables/:id": "blocked",
  "POST /api/tables/:id/regenerate-qr": "blocked",
  "DELETE /api/tables/:id": "blocked",
  "POST /api/store/qr-settings": "blocked",
  "POST /api/tables/:id/receive": "finish", // API-24: receber a mesa encerra o que JA foi servido (RN-A-01)
  "POST /api/receipts/:id/reverse": "finish", // P8: estornar o recebimento da mesa (dono + código de segurança) corrige o que já foi recebido
  "PATCH /api/receipts/:id/waiter": "finish", // 10% DO GARÇOM: corrigir de quem é a taxa de uma conta já recebida
  "POST /api/catalog/categories/reorder": "blocked", // API-56
  "POST /api/catalog/categories/:id/move-products": "blocked",
  "POST /api/catalog/products/reorder": "blocked",
  "POST /api/media/images": "blocked", // API-18: upload e cadastro
  "POST /api/media/images/:id/delete": "blocked",
  "POST /api/users/:id/name": "blocked", // nome de exibição da equipe
  "PUT /api/users/:id/access": "blocked", // EQUIPE-FUNCOES: função e áreas do funcionário é configuração
  "PUT /api/stock/settings": "blocked", // limite do alerta de perda alta
  "PUT /api/floor": "blocked", // SALÃO 3D: salvar a planta
  "POST /api/tables/:id/waiter": "finish", // SALÃO 3D: garçom da mesa (operação do salão)
  "POST /api/tables/:id/guests": "finish", // SALÃO 3D: pessoas na mesa
  "POST /api/reservations": "blocked", // SALÃO 3D: reserva nova (compromisso novo)
  "PATCH /api/reservations/:id": "finish", // SALÃO 3D: chegou/cancelar/remarcar o que já existe (e confirmar/recusar o pedido do cliente)
  "POST /api/reservations/settings": "blocked", // SALÃO 3D: liga/desliga o pedido de reserva pelo link (configuração)
  "POST /api/tables/:id/alerts/clear": "finish", // SALÃO 3D: aviso da mesa atendido (operação do que já chegou)
  "POST /api/tables/:id/join": "finish", // SALÃO 3D: juntar mesas (operação do salão; a conta une, nada é cobrado)
  "POST /api/tables/:id/separate": "finish", // SALÃO 3D: separar mesas juntas
  "POST /api/products/:id/3d": "blocked", // PRATO 3D: gerar (gasta créditos)
  "POST /api/store/credits/purchase": "blocked", // PRATO 3D: comprar créditos por Pix (na Consulta não gera prato, então não vende)
  "POST /api/products/:id/3d/publish": "blocked",
  "POST /api/products/:id/3d/unpublish": "blocked",
  "POST /api/products/:id/3d/remove": "blocked",
  "POST /api/products/:id/3d/size": "blocked", // PRATO 3D: tamanho real do prato (reescreve o modelo do cardápio)
  "POST /api/reels/:id/publish": "blocked", // REEL-2: publicar no cardápio
  "POST /api/reels/:id/unpublish": "allowed", // REEL-2: tirar do cardápio (sempre pode, mesmo na Consulta)
  "POST /api/reels/:id/remove": "allowed", // REEL-2: remover libera espaço (sempre pode)
  "POST /api/reels": "blocked", // REEL-1 (d1): enviar vídeo é cadastro; Consulta e Suspensão não aceitam envio novo (RN-REEL-11)
  "POST /api/catalog/option-groups": "blocked", // API-15
  "POST /api/catalog/option-groups/:id": "blocked",
  "POST /api/catalog/option-groups/:id/delete": "blocked",
  "POST /api/catalog/option-groups/:id/products": "blocked", // vincular o grupo a produtos, pela tela do grupo
  "POST /api/catalog/products/:id/option-groups": "blocked",
  "POST /api/catalog/import/preview": "blocked", // IMP-1 (e2): cadastro; Consulta/Suspensão recusam (RN-IMP2-13)
  "POST /api/catalog/import/:batchId/confirm": "blocked", // IMP-1 (e3)
  "POST /api/catalog/import/:batchId/discard": "blocked"
};

/**
 * Rotas SEM `requirePanelAuth` nem `requireDeviceAuth` que escrevem (ou precisam de tratamento).
 * - `exempt`        — nunca bloqueada pela assinatura (autenticação, webhook de pagamento, admin da plataforma).
 * - `public-order`  — cria pedido pelo cardápio/QR: sem `publicOrders` ⇒ 409 SUBSCRIPTION_INACTIVE (RN-A-02).
 * - `public-menu`   — cardápio: Consulta ⇒ `acceptingOrders:false`; Suspensão ⇒ 503 STORE_UNAVAILABLE sem dados da loja.
 * - `public-allowed`— segue funcionando (cliente acompanha ou cancela pedido que já fez).
 */
export type PublicPolicy = "exempt" | "public-order" | "public-menu" | "public-allowed";

export const PUBLIC_ROUTE_POLICY: Record<string, PublicPolicy> = {
  "POST /auth/register": "exempt",
  "POST /auth/login": "exempt",
  "POST /auth/login/2fa": "exempt", // segunda etapa da entrada (código do app, do e-mail ou de recuperação)
  "POST /auth/login/2fa/email": "exempt",
  "POST /auth/logout": "exempt", // sair é sempre permitido, inclusive suspenso (RN-A-03)
  "POST /auth/forgot-password": "exempt",
  "POST /auth/reset-password": "exempt",
  "POST /auth/reset-password/inspect": "exempt", // SEC-29: confere o link antes de pedir a senha nova
  // Webhook do Mercado Pago: segue processando em qualquer fase (é o que reativa e concilia o PIX).
  "POST /api/payments/webhook": "exempt",
  "POST /api/payments/abacatepay/webhook": "exempt", // aviso da AbacatePay: autenticado pelo webhookSecret + assinatura HMAC do corpo
  // API-41: webhook do WhatsApp (Evolution): é o próprio cliente escrevendo para a loja; nunca bloqueado pela assinatura.
  "POST /api/whatsapp/webhook": "exempt",
  // Programa da impressora troca a autorização do dono pela chave: a assinatura já foi conferida ao autorizar (minutos antes).
  "POST /api/printer-link/exchange": "exempt",
  // Ask de on-demand TLS do Caddy (fase 2): emissão de certificado é da infraestrutura, não da assinatura da loja.
  "GET /api/internal/tls-ask": "exempt",
  // A1: o web traduz o domínio próprio VERIFICADO para a loja (só rede interna + segredo de serviço); infraestrutura, não assinatura.
  "GET /api/internal/store-host": "exempt",
  "POST /auth/verify-email": "exempt", // API-26: confirma o e-mail pelo link (publico, token no corpo)
  "POST /stores/:slug/orders": "public-order",
  "GET /stores/:slug/menu": "public-menu",
  "GET /stores/:slug/orders/:orderId/payment-status": "public-allowed",
  "POST /stores/:slug/orders/:orderId/cancel": "public-allowed",
  "POST /stores/:slug/orders/:orderId/payment-proof": "public-allowed", // comprovante do Pix pela chave fixa (pedido já feito)
  "POST /stores/:slug/orders/:orderId/card-payment": "public-allowed", // cartão online do pedido JÁ feito (o pedido já passou pela regra de pedido novo)
  // API-19: o cliente acompanha o pedido que já fez, também com a loja em Consulta/Suspensão (decisão do Atlas).
  "GET /stores/:slug/orders/:orderId/tracking": "public-allowed",
  // API-22 (mesa/QR): o QR segue a mesma regra do cardapio publico (RN-A-02): loja suspensa nao recebe pedido.
  "GET /stores/:slug/tables/:qrToken/menu": "public-menu",
  "POST /stores/:slug/tables/:qrToken/orders": "public-order",
  "GET /stores/:slug/tables/:qrToken/my-orders": "public-allowed",
  "POST /stores/:slug/tables/:qrToken/call-waiter": "public-allowed",
  "POST /stores/:slug/tables/:qrToken/ask-bill": "public-allowed",
  // SALÃO 3D: o cliente PEDE reserva pelo link (compromisso novo, mesma regra do pedido público) e acompanha o que já pediu.
  "POST /stores/:slug/reservations": "public-order",
  "POST /stores/:slug/reservations/lookup": "public-allowed",
  // REELS: métrica do vídeo (só contadores); nunca bloqueia o cardápio.
  "POST /stores/:slug/reels/:reelId/events": "public-allowed",
  // API-25: back-office da plataforma tem sessao PROPRIA (cookie de plataforma), fora do portao de assinatura das lojas.
  "POST /api/platform/auth/login": "exempt",
  "POST /api/platform/auth/verify": "exempt",
  "POST /api/platform/auth/totp": "exempt", // 3ª etapa da entrada da equipe (app autenticador, 13/12/2026)
  "POST /api/platform/auth/logout": "exempt",
  "POST /api/platform/mfa/challenge": "exempt",
  "POST /api/platform/mfa/verify": "exempt",
  "POST /api/platform/stores/:id/suspend": "exempt",
  "POST /api/platform/stores/:id/reactivate": "exempt",
  "POST /api/platform/stores/:id/extend-trial": "exempt",
  "POST /api/platform/notices": "exempt",
  "POST /api/platform/notices/:id/delete": "exempt",
  "POST /api/platform/stores/:id/credits": "exempt",
  // Cobrança da loja pelo back-office (14/12/2026, só ADMIN): pagamento manual, troca de plano, cancelar e desfazer
  "POST /api/platform/stores/:id/subscription/payments": "exempt",
  "POST /api/platform/stores/:id/subscription/plan": "exempt",
  "POST /api/platform/stores/:id/subscription/cancel": "exempt",
  "POST /api/platform/stores/:id/subscription/resume": "exempt",
  "POST /api/platform/stores/:id/subscription/courtesy": "exempt",
  // Equipe da plataforma pela tela (14/12/2026, só ADMIN; criar a senha pelo link é público, com o token do e-mail)
  "POST /api/platform/team": "exempt",
  "POST /api/platform/team/:id/role": "exempt",
  "POST /api/platform/team/:id/disable": "exempt",
  "POST /api/platform/team/:id/enable": "exempt",
  "POST /api/platform/team/:id/reset-2fa": "exempt",
  "POST /api/platform/team/:id/password-link": "exempt",
  // Parceiros e comissões (14/12/2026, só ADMIN): cadastro, vínculo da loja, taxa de implementação e pagamento ao parceiro
  "POST /api/platform/partners": "exempt",
  "POST /api/platform/partners/:id/update": "exempt",
  "POST /api/platform/partners/:id/disable": "exempt",
  "POST /api/platform/partners/:id/enable": "exempt",
  "POST /api/platform/partners/:id/payouts": "exempt",
  "POST /api/platform/stores/:id/partner": "exempt",
  "POST /api/platform/stores/:id/implementation-payments": "exempt",
  "POST /api/platform/auth/password": "exempt",
  // Portal do parceiro (14/12/2026): sessão PRÓPRIA do parceiro (cookie de parceiro), fora do portão de assinatura das lojas. A equipe manda
  // o convite e tira o acesso pela ficha do parceiro (só ADMIN).
  "POST /api/platform/partners/:id/portal-access": "exempt",
  "POST /api/platform/partners/:id/portal-revoke": "exempt",
  "POST /api/partner/auth/login": "exempt",
  "POST /api/partner/auth/verify": "exempt",
  "POST /api/partner/auth/logout": "exempt",
  "POST /api/partner/auth/password": "exempt",
  "POST /api/partner/auth/forgot": "exempt",
  "POST /api/partner/phone": "exempt",
};

export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function policyKey(method: string, url: string): string {
  return `${method.toUpperCase()} ${url}`;
}
