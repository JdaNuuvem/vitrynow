// "Por que não aparece?" e avisos de dependência (ONB-AVISOS). Fonte única dos TEXTOS: a API só devolve quais
// verificações deram problema (e quantos itens); o painel monta a frase com estes textos. Linguagem do dia a dia:
// nada de "insumo", "ficha técnica" ou "CMV" sem explicar (o público é o dono de lanchonete, não o contador).

/** Telas do painel onde o aviso aparece (o componente de aviso recebe uma destas). */
export type SetupScreen =
  | "inicio"
  | "catalogo"
  | "opcoes"
  | "estoque"
  | "lucro"
  | "pagamentos"
  | "entrega"
  | "mesas"
  | "impressoras"
  | "pratos3d"
  | "dominios"
  | "caixa"
  | "pedidos"
  | "reels"
  | "cupons"
  | "agendados"
  | "horarios"
  /** todas as telas: o aviso vem na faixa do topo do painel (plano vencido, por exemplo) */
  | "global";

/** BLOCK = o cliente não consegue ver ou pedir; WARN = funciona, mas errado; INFO = bom saber. */
export type SetupSeverity = "BLOCK" | "WARN" | "INFO";

export type SetupCheckDef = {
  severity: SetupSeverity;
  /** o que está acontecendo, em uma frase. `{n}` vira a quantidade. */
  title: string;
  /** por que acontece e o que fazer. */
  detail: string;
  fixLabel: string;
  fixHref: string;
  screens: readonly SetupScreen[];
};

export const SETUP_CHECKS = {
  NOT_ACCEPTING_ORDERS: {
    severity: "BLOCK",
    title: "A loja está com os pedidos parados",
    detail: "Com os pedidos parados, o cardápio abre, mas ninguém consegue pedir. No Início, ligue o botão \"Receber pedidos\".",
    fixLabel: "Ir para o início",
    fixHref: "/dashboard",
    screens: ["inicio", "pedidos", "catalogo", "mesas"],
  },
  NO_ORDER_TYPE: {
    severity: "BLOCK",
    title: "Nenhuma forma de atendimento está ligada",
    detail: "Entrega e retirada estão desligadas e a loja não tem mesa ativa para atender. Em Minha loja, ligue \"Aceita entrega\" ou \"Aceita retirada\", ou cadastre as mesas.",
    fixLabel: "Abrir Minha loja",
    fixHref: "/dashboard/conta",
    screens: ["inicio", "entrega", "pedidos"],
  },
  NO_CATEGORY: {
    severity: "BLOCK",
    title: "Você ainda não criou nenhuma categoria",
    detail: "Todo produto fica dentro de uma categoria (ex.: Lanches, Bebidas). Crie a primeira categoria e depois adicione os produtos nela.",
    fixLabel: "Criar categoria",
    fixHref: "/dashboard/catalogo",
    screens: ["inicio", "catalogo"],
  },
  NO_VISIBLE_PRODUCTS: {
    severity: "BLOCK",
    title: "O cardápio está sem nenhum produto à venda",
    detail: "O cliente abre o cardápio e não vê nada para pedir. Cadastre um produto ou reative um que esteja pausado.",
    fixLabel: "Abrir catálogo",
    fixHref: "/dashboard/catalogo",
    screens: ["inicio", "catalogo"],
  },
  PRODUCTS_PAUSED: {
    severity: "INFO",
    title: "{n} produto(s) pausado(s) não aparecem no cardápio",
    detail: "Produto pausado fica escondido do cliente. Se foi sem querer, abra o produto e ative de novo.",
    fixLabel: "Ver produtos",
    fixHref: "/dashboard/catalogo",
    screens: ["catalogo"],
  },
  SOLD_OUT_HIDDEN: {
    severity: "INFO",
    title: "{n} produto(s) esgotado(s) estão escondidos",
    detail: "A loja está configurada para esconder o que esgotou. Quando chegar mercadoria, marque o produto como disponível.",
    fixLabel: "Ver produtos",
    fixHref: "/dashboard/catalogo",
    screens: ["catalogo"],
  },
  EMPTY_CATEGORIES: {
    severity: "INFO",
    title: "{n} categoria(s) sem nenhum produto à venda",
    detail: "Categoria vazia não mostra nada ao cliente. Coloque produtos nela ou apague a categoria.",
    fixLabel: "Abrir catálogo",
    fixHref: "/dashboard/catalogo",
    screens: ["catalogo"],
  },
  REQUIRED_GROUP_EMPTY: {
    severity: "BLOCK",
    title: "{n} produto(s) não podem ser pedidos por causa das opções",
    detail: "O produto tem uma escolha obrigatória (ex.: tamanho), mas todas as opções dessa escolha estão desligadas. Ative pelo menos uma opção.",
    fixLabel: "Ver opções",
    fixHref: "/dashboard/catalogo/opcoes",
    screens: ["catalogo", "opcoes"],
  },
  OPTION_GROUP_UNLINKED: {
    severity: "WARN",
    title: "{n} grupo(s) de opções não estão em nenhum produto",
    detail: "Criar o grupo (ex.: \"Ponto da carne\") é só a primeira parte. No Catálogo, toque no botão \"Opções\" do produto e escolha esse grupo para ele aparecer para o cliente.",
    fixLabel: "Ligar ao produto",
    fixHref: "/dashboard/catalogo",
    screens: ["opcoes", "catalogo"],
  },
  PRODUCTS_WITHOUT_RECIPE: {
    severity: "WARN",
    title: "{n} produto(s) estão sem receita",
    detail: "A receita diz quanto de cada ingrediente vai no prato. Sem ela, o estoque não baixa quando você vende e o lucro do prato não aparece.",
    fixLabel: "Montar receitas",
    fixHref: "/dashboard/estoque",
    screens: ["estoque", "lucro"], // no catálogo quem avisa é o CatalogOrderHint (com a sugestão de ordem)
  },
  INGREDIENTS_WITHOUT_COST: {
    severity: "WARN",
    title: "{n} ingrediente(s) estão sem preço de compra",
    detail: "O custo do ingrediente vem da compra que você lança no Estoque. Sem preço, ele conta como R$ 0 e o lucro aparece maior do que é. Lance a compra com o valor pago (as vendas antigas não mudam: o custo vale a partir da compra).",
    fixLabel: "Lançar compra",
    fixHref: "/dashboard/estoque",
    screens: ["estoque", "lucro"],
  },
  STORE_PROFILE_INCOMPLETE: {
    severity: "WARN",
    title: "Faltam dados da loja para começar a vender",
    detail: "Termine o cadastro: CPF ou CNPJ, endereço da loja e como você quer receber o Pix. Leva uns 3 minutos e você pode parar e voltar quando quiser.",
    fixLabel: "Terminar o cadastro",
    fixHref: "/dashboard/comecar",
    screens: ["global"],
  },
  PIX_NOT_CONNECTED: {
    severity: "WARN",
    title: "O Pix não aparece para o cliente",
    detail: "Para receber Pix pelo cardápio, conecte a sua conta do Mercado Pago. Enquanto isso, o cliente só vê as outras formas de pagamento.",
    fixLabel: "Conectar Mercado Pago",
    fixHref: "/dashboard/pagamentos",
    screens: ["inicio", "pagamentos", "pedidos"],
  },
  PIX_NEEDS_RECONNECT: {
    severity: "BLOCK",
    title: "O Mercado Pago desconectou e o Pix saiu do cardápio",
    detail: "A ligação com o Mercado Pago venceu. Conecte de novo para o Pix voltar.",
    fixLabel: "Conectar de novo",
    fixHref: "/dashboard/pagamentos",
    screens: ["inicio", "pagamentos"],
  },
  DELIVERY_ZONES_ALL_OFF: {
    severity: "BLOCK",
    title: "Todos os bairros de entrega estão desligados",
    detail: "Com bairros cadastrados, a loja só entrega nos bairros ligados. Como nenhum está ligado, ninguém consegue pedir entrega.",
    fixLabel: "Ver bairros",
    fixHref: "/dashboard/conta/entrega",
    screens: ["inicio", "entrega"],
  },
  DELIVERY_ONLY_LISTED: {
    severity: "INFO",
    title: "A loja só entrega nos {n} bairro(s) da lista",
    detail: "Quem mora em um bairro fora da lista não consegue pedir entrega. Se atende mais bairros, adicione na lista.",
    fixLabel: "Ver bairros",
    fixHref: "/dashboard/conta/entrega",
    screens: ["entrega"],
  },
  QR_ORDERING_OFF: {
    severity: "WARN",
    title: "As mesas têm QR, mas o pedido pelo QR está desligado",
    detail: "O cliente lê o QR da mesa e vê o aviso \"Esta loja não recebe pedidos pelo QR\". Ligue o pedido pelo QR se quiser que ele peça sentado.",
    fixLabel: "Ver mesas",
    fixHref: "/dashboard/mesas",
    screens: ["mesas"],
  },
  PRINT_QUEUE_NO_PRINTER: {
    severity: "WARN",
    title: "A impressão automática está ligada, mas nenhuma impressora conectou",
    detail: "Os pedidos ficam esperando na fila e não saem na cozinha. Instale o programa da impressora no computador da loja.",
    fixLabel: "Configurar impressora",
    fixHref: "/dashboard/impressoras",
    screens: ["inicio", "impressoras", "pedidos"],
  },
  DISH3D_NO_SIZE: {
    severity: "WARN",
    title: "{n} prato(s) 3D prontos esperando o tamanho real",
    detail: "Para mostrar o prato em tamanho real pela câmera, informe a largura do prato em centímetros e publique.",
    fixLabel: "Informar tamanho",
    fixHref: "/dashboard/pratos-3d",
    screens: ["pratos3d"],
  },
  DOMAIN_PENDING: {
    severity: "INFO",
    title: "{n} endereço(s) próprio(s) aguardando confirmação",
    detail: "O endereço só funciona depois que o registro TXT for criado no site onde você comprou o domínio. Pode levar algumas horas.",
    fixLabel: "Ver instruções",
    fixHref: "/dashboard/conta/dominios",
    screens: ["dominios"],
  },
  CASH_NOT_OPEN: {
    severity: "INFO",
    title: "O caixa de hoje ainda não foi aberto",
    detail: "Abra o caixa no começo do dia para conferir o dinheiro no fim e conseguir registrar devoluções.",
    fixLabel: "Abrir caixa",
    fixHref: "/dashboard/caixa",
    screens: ["caixa", "pedidos"],
  },
  PLAN_READ_ONLY: {
    severity: "BLOCK",
    title: "Seu plano venceu: o cardápio parou de receber pedidos",
    detail: "Você ainda vê tudo no painel, mas não consegue salvar nada e o cliente não consegue pedir. Pague o plano para voltar a vender na hora.",
    fixLabel: "Pagar o plano",
    fixHref: "/dashboard/planos",
    screens: ["global"],
  },
  TWO_FACTOR_OFF: {
    severity: "INFO",
    title: "Proteja sua conta com a verificação em duas etapas",
    detail: "Além da senha, o painel pede um código do celular (app autenticador) ou do e-mail. Se alguém descobrir a sua senha, ainda assim não entra. Leva 2 minutos.",
    fixLabel: "Ligar a verificação",
    fixHref: "/dashboard/conta#seguranca",
    screens: ["inicio"],
  },
  EMAIL_NOT_VERIFIED: {
    severity: "WARN",
    title: "Confirme o seu e-mail",
    detail: "Mandamos um link para o seu e-mail quando você criou a loja. Sem confirmar, você não consegue assinar o plano. Não achou? Olhe na caixa de spam ou peça outro e-mail.",
    fixLabel: "Reenviar e-mail",
    fixHref: "/dashboard/primeiros-passos",
    screens: ["inicio"],
  },
  PRODUCTS_FREE: {
    severity: "WARN",
    title: "{n} produto(s) estão com preço R$ 0,00",
    detail: "O cliente consegue pedir esses produtos de graça. Se foi sem querer, abra o produto e coloque o preço.",
    fixLabel: "Corrigir preços",
    fixHref: "/dashboard/catalogo",
    screens: ["inicio", "catalogo"],
  },
  STOCK_NEGATIVE: {
    severity: "WARN",
    title: "{n} ingrediente(s) com estoque negativo",
    detail: "Você vendeu mais do que lançou de compra. Lance a compra (ou confira a quantidade) para o estoque voltar a bater com o que tem na cozinha.",
    fixLabel: "Lançar compra",
    fixHref: "/dashboard/estoque",
    screens: ["estoque"],
  },
  REELS_READY_UNPUBLISHED: {
    severity: "INFO",
    title: "{n} vídeo(s) prontos esperando você publicar",
    detail: "O vídeo já foi preparado, mas só aparece no cardápio depois que você tocar em \"Publicar no cardápio\".",
    fixLabel: "Publicar vídeos",
    fixHref: "/dashboard/reels",
    screens: ["reels", "inicio"],
  },
  SCHEDULED_NO_PREP_TIME: {
    severity: "WARN",
    title: "Pedido agendado sem tempo de preparo",
    detail: "O pedido agendado vai para a cozinha um pouco antes da hora marcada, descontando o tempo de preparo. Sem esse tempo, ele só chega na hora em que o cliente quer receber: tarde demais. Informe quantos minutos leva para preparar.",
    fixLabel: "Informar tempo de preparo",
    fixHref: "/dashboard/conta/horarios",
    screens: ["agendados", "horarios"],
  },
} as const satisfies Record<string, SetupCheckDef>;

export type SetupCheckId = keyof typeof SETUP_CHECKS;

/** Motivos de um produto não aparecer (ou não poder ser pedido) no cardápio, para a lista da tela "Por que não aparece?". */
export const HIDDEN_PRODUCT_REASONS = {
  PAUSED: "Está pausado",
  SOLD_OUT_HIDDEN: "Está esgotado (a loja esconde o que esgota)",
  REQUIRED_OPTIONS_OFF: "Tem uma escolha obrigatória com todas as opções desligadas",
} as const;
export type HiddenProductReason = keyof typeof HIDDEN_PRODUCT_REASONS;

/** Troca `{n}` pela quantidade. */
export function setupCheckTitle(id: SetupCheckId, count: number): string {
  return SETUP_CHECKS[id].title.replace("{n}", String(count));
}
