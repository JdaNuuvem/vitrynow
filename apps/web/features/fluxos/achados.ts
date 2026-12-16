// Achados da auditoria do sistema inteiro (15/12/2026). FONTE ÚNICA: a página /dev/fluxos e docs/AUDITORIA-SISTEMA.md
// apontam para cá. "situacao" diz o que foi feito com cada achado depois da auditoria (16/12/2026).
// "conferido" = alguém abriu o arquivo e confirmou; "leitura" = saiu da leitura do código e ainda precisa ser confirmado.
export type Gravidade = "alta" | "media" | "baixa";
export type Achado = {
  id: string;
  titulo: string;
  efeito: string;
  onde: string;
  gravidade: Gravidade;
  verificacao: "conferido" | "leitura";
  situacao: Situacao;
  resolucao: string;
};
export type Situacao = "corrigido" | "parcial" | "proposta" | "adiado" | "mantido";
export const SITUACAO_LABEL: Record<Situacao, string> = { corrigido: "Corrigido", parcial: "Em parte", proposta: "Proposta ao sócio", adiado: "Adiado", mantido: "Mantido" };
/** Achado ainda em aberto (em parte, proposta ao sócio ou adiado). Corrigido e mantido estão encerrados. Dá a cor das caixas dos fluxos. */
export const emAberto = (a: Pick<Achado, "situacao">): boolean => a.situacao === "parcial" || a.situacao === "proposta" || a.situacao === "adiado";

export const GRAVIDADE_LABEL: Record<Gravidade, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
export const VERIFICACAO_LABEL: Record<Achado["verificacao"], string> = { conferido: "Conferido no código", leitura: "A confirmar" };

export const ACHADOS: readonly Achado[] = [
  { id: "A1", situacao: "parcial", resolucao: "API aceita pedido vindo do domínio próprio verificado (PR 291); o Caddy serve o domínio com certificado sob demanda e o web abre o cardápio da loja na raiz (feat/dominio-proprio). Falta conferir num domínio real e a tela de domínios mostrar o alvo do CNAME (proposta ao sócio).", gravidade: "alta", verificacao: "leitura", titulo: "Domínio próprio da loja não fecha pedido",
    efeito: "O web não traduz domínio → loja e a API só aceita a origem do app (CORS). Pelo código, o cardápio abre mas pedido, bairros e status falham.",
    onde: "apps/api/src/lib/storeMenuUrl.ts; apps/api/src/lib/securityConfig.ts:124" },
  { id: "A2", situacao: "corrigido", resolucao: "Corrigido em PR 292.", gravidade: "alta", verificacao: "conferido", titulo: "Pix pela chave sem comprovante nunca expira",
    efeito: "Sem registro de pagamento, nenhum job expira o pedido e ele fica fora do quadro e da lista de Pix pendentes, para sempre.",
    onde: "apps/api/src/jobs/paymentExpire.ts; apps/api/src/routes/storefront.ts:314" },
  { id: "A3", situacao: "corrigido", resolucao: "Corrigido em PR 292.", gravidade: "alta", verificacao: "conferido", titulo: "notification_url não é enviada ao Mercado Pago",
    efeito: "A dica ?store= que o webhook espera nunca chega; um aviso que chega cedo cai na conta errada e só o job de verificação (60 s) salva.",
    onde: "apps/api/src/lib/mercadopago.ts:83-91; apps/api/src/modules/payments/payments.module.ts:89" },
  { id: "A4", situacao: "corrigido", resolucao: "Corrigido em PR 292.", gravidade: "media", verificacao: "conferido", titulo: "Aviso \"recebemos\" no WhatsApp falha em pedido agendado",
    efeito: "Em dinheiro/cartão sai antes da loja ver o pedido; em Pix e comprovante não sai nunca, porque a liberação do agendado não avisa.",
    onde: "apps/api/src/jobs/scheduleRelease.ts; apps/api/src/routes/storefront.ts:336" },
  { id: "A5", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "media", verificacao: "leitura", titulo: "WhatsApp pode avisar o cliente de pedido do iFood",
    efeito: "A mudança de status avisa sem olhar a origem; o telefone vindo do iFood pode ser o número do próprio iFood.",
    onde: "apps/api/src/modules/orders/orders.service.ts:345" },
  { id: "A6", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "media", verificacao: "leitura", titulo: "Pedido pelo QR da mesa pode duplicar",
    efeito: "O envio da mesa não tem chave de repetição; nova tentativa depois de queda de rede cria outro pedido e outro tíquete.",
    onde: "apps/api/src/routes/tables.ts:503-575" },
  { id: "A7", situacao: "corrigido", resolucao: "Corrigido em PR 291.", gravidade: "alta", verificacao: "conferido", titulo: "Confirmação por código depende de MFA_ENFORCED=true",
    efeito: "Sem a variável, estorno, troca de senha, remover usuário, cancelar assinatura e conectar pagamento passam sem o código.",
    onde: "apps/api/src/lib/mfa.ts:21; apps/api/src/lib/mfaGate.ts" },
  { id: "A8", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "baixa", verificacao: "conferido", titulo: "Menu não barra páginas só do dono pelo endereço",
    efeito: "Funcionário que digita /dashboard/equipe (e outras só do dono) abre a página; a API recusa, mas cada tela trata o 403 do seu jeito.",
    onde: "apps/web/core/navigation/panelNavigation.ts:78" },
  { id: "A9", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Início chama rotas de outras áreas",
    efeito: "Funcionário só com Relatórios recebe recusa em cartões do Início (pedidos e Pix pendentes).",
    onde: "apps/web/features/inicio/hooks/useInicioData.ts:98" },
  { id: "A10", situacao: "corrigido", resolucao: "Corrigido em PR 294 e PR 290.", gravidade: "media", verificacao: "leitura", titulo: "Garçom só com Mesas fica preso",
    efeito: "Receber a conta recusa com pedido pendente, e a tela de Mesas não oferece aceitar o pedido do QR.",
    onde: "apps/api/src/routes/tables.ts (receive); apps/web/features/operacao/MesasPage.tsx" },
  { id: "A11", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "baixa", verificacao: "leitura", titulo: "Cancelar aparece liberado e falha no clique",
    efeito: "Dois motivos de bloqueio declarados nunca são calculados: mesa já recebida e caixa fechado para funcionário.",
    onde: "apps/api/src/lib/orderStateMachine.ts:118-176" },
  { id: "A12", situacao: "corrigido", resolucao: "Corrigido em PR 294 e PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Estorno encerrado aparece como em andamento",
    efeito: "A tela olha só o status ESTORNO_PENDENTE e ignora a marca de estorno encerrado.",
    onde: "apps/web/features/pedidos/orderActions.ts:85" },
  { id: "A13", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "media", verificacao: "leitura", titulo: "Concluir pedido em dinheiro não exige caixa aberto",
    efeito: "O pedido é marcado pago fora de qualquer caixa; lançamento manual e mesa exigem caixa aberto.",
    onde: "apps/api/src/modules/orders/orders.service.ts:334" },
  { id: "A14", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "baixa", verificacao: "leitura", titulo: "Reserva aceita qualquer troca de status",
    efeito: "Cancelada volta a reservada, não compareceu vira sentado etc.",
    onde: "apps/api/src/routes/reservations.ts:79-110" },
  { id: "A15", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Motivo \"agendamento não atendido\" não aparece na tela",
    efeito: "Existe na API, mas falta na lista de motivos de cancelamento do painel.",
    onde: "apps/web/features/pedidos/cancelReasons.ts" },
  { id: "A16", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "media", verificacao: "leitura", titulo: "Avisos em tempo real sem tela",
    efeito: "Falha de impressão, tíquete vencido, diferença de caixa, estorno travado e conciliação são publicados, mas nenhuma tela os mostra.",
    onde: "apps/api/src/realtime/hub.ts; apps/web/features/impressoras/PrintQueuePage.tsx" },
  { id: "A17", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Uma conexão de tempo real por assinatura",
    efeito: "Cada tela ou hook que assina abre um WebSocket próprio; a aba multiplica conexões.",
    onde: "apps/web/core/gateways/http/WebSocketRealtimeGateway.ts:18" },
  { id: "A18", situacao: "proposta", resolucao: "Proposta para o sócio em docs/PARA-O-FRONTEND.md.", gravidade: "baixa", verificacao: "leitura", titulo: "Mesmo conceito com nomes diferentes",
    efeito: "Aceitos/Confirmado, Em entrega/Saiu para entrega, Retirada/Balcão, Entrada/Saída × Suprimento/Sangria.",
    onde: "apps/web/features/pedidos/kanban.ts; apps/web/core/domain/orderLabels.ts; apps/web/features/caixa" },
  { id: "A19", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "media", verificacao: "leitura", titulo: "Login esconde erro do servidor",
    efeito: "Servidor ocupado aparece como \"E-mail ou senha inválidos\"; código de duas etapas travado prende a pessoa na etapa.",
    onde: "apps/web/features/auth/hooks/useLogin.ts:32,43" },
  { id: "A20", situacao: "corrigido", resolucao: "Corrigido em PR 291 e PR 290.", gravidade: "media", verificacao: "leitura", titulo: "Faixa do plano com mensagem errada",
    efeito: "Assinatura paga vencida aparece como \"Seu teste grátis terminou\"; cancelada no período não avisa; não separa consulta de suspensão.",
    onde: "apps/web/features/planos/planBanner.ts:9; apps/api/src/lib/subscription.ts:99" },
  { id: "A21", situacao: "corrigido", resolucao: "Corrigido em PR 292.", gravidade: "baixa", verificacao: "conferido", titulo: "Limite reserva do plano é 1 usuário e 1 impressora",
    efeito: "O banco e o site dizem \"sem limite\"; se o plano vier sem limites, a loja cai para 1/1.",
    onde: "apps/api/src/lib/entitlements.ts:21" },
  { id: "A22", situacao: "corrigido", resolucao: "Estorno e contestação de cartão da mensalidade devolvem o período pago (a loja perde o mês) e cancelam a comissão (PR 292; contestação desde 16/12/2026). A taxa de implementação não terá estorno (decisão final do dono).", gravidade: "media", verificacao: "leitura", titulo: "Estorno não desfaz período nem comissão de implementação",
    efeito: "Mensalidade estornada mantém o período pago; pagamento manual e implementação não têm estorno.",
    onde: "apps/api/src/modules/payments/payments.service.ts:287; apps/api/src/lib/partnerCommission.ts:61" },
  { id: "A23", situacao: "corrigido", resolucao: "Corrigido em PR 291.", gravidade: "media", verificacao: "leitura", titulo: "Auditoria da loja tem lacunas",
    efeito: "Convite de usuário, troca de senha, login, saída e cadastro não são registrados; a gravação não espera terminar.",
    onde: "apps/api/src/modules/users/users.service.ts; apps/api/src/lib/audit.ts:26" },
  { id: "A24", situacao: "mantido", resolucao: "Confirmado como intencional; sem mudança.", gravidade: "baixa", verificacao: "leitura", titulo: "Suporte da plataforma suspende sem confirmação",
    efeito: "Suspender, reativar e estender teste não pedem senha nem código (comentário diz que é intencional).",
    onde: "apps/api/src/routes/platform.ts:352-445" },
  { id: "A25", situacao: "corrigido", resolucao: "Corrigido em PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Indicação do parceiro fica no navegador",
    efeito: "Um segundo cadastro no mesmo navegador sai atribuído ao mesmo parceiro.",
    onde: "apps/web/features/auth/partnerReferral.ts" },
  { id: "A26", situacao: "proposta", resolucao: "Proposta para o sócio em docs/PARA-O-FRONTEND.md.", gravidade: "media", verificacao: "leitura", titulo: "Landing não capta contato",
    efeito: "\"Pedir cotação\" e \"Quero ser parceiro\" são simulação; preços fixos no HTML, sem ligação com os planos.",
    onde: "apps/landing/site/vitry.js:317-346; apps/landing/site/index.html:231" },
  { id: "A27", situacao: "corrigido", resolucao: "Corrigido em PR 292.", gravidade: "baixa", verificacao: "leitura", titulo: "Pix expirado é final para o cliente, mas pode aprovar depois",
    efeito: "O cliente para de acompanhar; a aprovação tardia vira estorno automático sem nova mensagem.",
    onde: "apps/api/src/routes/storefront.ts:407; apps/api/src/lib/paymentStateMachine.ts:15" },
  { id: "A28", situacao: "corrigido", resolucao: "Corrigido em PR 292 e PR 290.", gravidade: "baixa", verificacao: "leitura", titulo: "Erros do pedido sem código e com nome técnico",
    efeito: "Validação, pedido mínimo, cupom e troco voltam sem código; a tela mostra o nome do campo e detecta cupom por texto.",
    onde: "apps/api/src/routes/storefront.ts:112-276; apps/web/features/loja/components/CheckoutDrawer.tsx:131" },
  { id: "A29", situacao: "adiado", resolucao: "Integração com iFood suspensa; fica para o futuro.", gravidade: "media", verificacao: "leitura", titulo: "iFood perde pedido sem alerta",
    efeito: "Sem detalhes em 10 min o evento é encerrado sem erro nem auditoria; agendado do iFood vai direto para a cozinha; linha do tempo fica vazia.",
    onde: "apps/api/src/modules/ifood/ifood.events.ts:120; apps/api/src/routes/storefront.ts:446" },
  { id: "A30", situacao: "adiado", resolucao: "Adiado até existir mais de uma instância da API.", gravidade: "media", verificacao: "leitura", titulo: "Tempo real só funciona com uma instância",
    efeito: "Com mais de uma API ou jobs em outro contêiner, avisos de pedido e de impressão não chegam ao painel nem às impressoras.",
    onde: "apps/api/src/realtime/hub.ts" },
  { id: "A31", situacao: "corrigido", resolucao: "Corrigido em PR 294.", gravidade: "baixa", verificacao: "leitura", titulo: "Importação de produtos não é tudo-ou-nada",
    efeito: "Falha no meio reabre o lote; repetir pode duplicar o que já entrou.",
    onde: "apps/api/src/modules/catalogImport/catalogImport.service.ts:127" },
  { id: "A32", situacao: "adiado", resolucao: "Adiado até existir mais de uma instância da API.", gravidade: "baixa", verificacao: "leitura", titulo: "Trava de tentativas de login por instância",
    efeito: "Com várias APIs o limite por conta se divide.",
    onde: "apps/api/src/lib/loginThrottle.ts" },
  { id: "A33", situacao: "corrigido", resolucao: "Corrigido em PR 291.", gravidade: "baixa", verificacao: "leitura", titulo: "Loja suspensa pela plataforma não consegue pagar",
    efeito: "Toda escrita é barrada antes da regra de cobrança: nem checkout, nem troca de senha, nem sair de todas as sessões.",
    onde: "apps/api/src/plugins/auth.ts:109" },
  { id: "A34", situacao: "corrigido", resolucao: "Corrigido em PR 291.", gravidade: "baixa", verificacao: "leitura", titulo: "Falha no envio do código por e-mail não aparece",
    efeito: "Plataforma e parceiro respondem como se o código tivesse saído.",
    onde: "apps/api/src/lib/email.ts:158-177" },
];

export function achadosDe(ids: readonly string[]): Achado[] {
  return ids.map((id) => ACHADOS.find((a) => a.id === id)).filter((a): a is Achado => Boolean(a));
}
