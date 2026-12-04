// Guia de uso do painel (ONB-GUIA): trilhas em ORDEM, cada passo com uma frase de "para que serve" e a tela certa.
// Fonte única dos textos do guia: a API devolve o estado de cada passo e o painel mostra estes textos (não copie no web).
// Os 8 passos de ONBOARDING_STEPS continuam sendo o checklist "x de 8"; o guia os reaproveita e acrescenta os demais.

export type GuideFeature = "multi_user" | "table_qr" | "whatsapp_auto" | "dish_3d" | "reels";

export type GuideStepDef = {
  id: string;
  title: string;
  /** uma frase: para que serve e por que vem nesta ordem */
  why: string;
  href: string;
  linkLabel: string;
  /** recurso do plano; sem ele o passo vem com available=false e não conta no progresso */
  feature?: GuideFeature;
  /** passo opcional: pular não deixa a trilha "pela metade" (ex.: estoque, para quem não controla insumos) */
  optional?: boolean;
  /** passos que convém fazer antes (o painel sugere a ordem, nunca bloqueia) */
  after?: readonly string[];
};

export type GuideTrackDef = { id: string; title: string; summary: string; steps: readonly GuideStepDef[] };

export const ONBOARDING_GUIDE: readonly GuideTrackDef[] = [
  {
    id: "START",
    title: "Comece por aqui",
    summary: "O mínimo para a loja abrir e receber o primeiro pedido.",
    steps: [
      { id: "STORE_DATA", title: "Dados da loja", why: "Endereço, WhatsApp, logo e cor aparecem no cardápio e no recibo.", href: "/dashboard/conta", linkLabel: "Editar dados" },
      { id: "HOURS", title: "Horário de atendimento", why: "Fora do horário o cardápio avisa que a loja está fechada e não aceita pedido.", href: "/dashboard/conta/horarios", linkLabel: "Configurar horários" },
      { id: "DELIVERY", title: "Entrega e retirada", why: "Defina os bairros, a taxa e se a loja aceita retirada no balcão.", href: "/dashboard/conta/entrega", linkLabel: "Configurar entrega" },
      { id: "PAYMENTS", title: "Pagamentos", why: "Escolha como o cliente paga: Pix, cartão na entrega ou dinheiro.", href: "/dashboard/pagamentos", linkLabel: "Configurar pagamentos" },
    ],
  },
  {
    id: "MENU",
    title: "Monte o cardápio",
    summary: "Nesta ordem o estoque já nasce ligado aos produtos e dá baixa sozinho a cada venda.",
    steps: [
      { id: "INGREDIENTS", title: "Insumos do estoque", why: "Cadastre o que você compra (pão, carne, queijo) antes dos produtos; assim a ficha técnica já tem o que ligar. Não controla estoque? Pode pular.", href: "/dashboard/estoque", linkLabel: "Cadastrar insumos", optional: true },
      { id: "FIRST_PRODUCT", title: "Produtos", why: "Os pratos e bebidas que o cliente vê no cardápio, com foto, preço e categoria.", href: "/dashboard/catalogo", linkLabel: "Abrir catálogo" },
      { id: "RECIPES", title: "Ficha técnica", why: "Diga quanto de cada insumo vai em cada produto; é o que faz o estoque baixar e mostra o lucro por prato.", href: "/dashboard/estoque", linkLabel: "Montar fichas", optional: true, after: ["INGREDIENTS", "FIRST_PRODUCT"] },
      { id: "OPTIONS", title: "Opcionais e adicionais", why: "Ponto da carne, tamanho, bacon extra: escolhas que o cliente faz no produto.", href: "/dashboard/catalogo/opcoes", linkLabel: "Criar opcionais", optional: true, after: ["FIRST_PRODUCT"] },
    ],
  },
  {
    id: "ORDERS",
    title: "Receba pedidos",
    summary: "Teste o caminho do pedido antes de divulgar.",
    steps: [
      { id: "PRINTER", title: "Impressora", why: "O pedido sai impresso na cozinha assim que chega.", href: "/dashboard/impressoras", linkLabel: "Configurar impressora", optional: true },
      { id: "TEST_ORDER", title: "Pedido de teste", why: "Faça um pedido no seu cardápio e veja ele chegar no painel, do jeito que o cliente faria.", href: "/dashboard/pedidos", linkLabel: "Ver pedidos", after: ["FIRST_PRODUCT"] },
      { id: "CASH", title: "Caixa", why: "Abra e feche o caixa do dia para conferir o dinheiro que entrou.", href: "/dashboard/caixa", linkLabel: "Abrir caixa", optional: true },
      { id: "DELIVERERS", title: "Entregadores", why: "Cadastre quem entrega para mandar o pedido certo para cada um.", href: "/dashboard/entregadores", linkLabel: "Cadastrar entregadores", optional: true },
      { id: "TABLES", title: "Mesas com QR", why: "Cada mesa ganha um QR: o cliente pede sentado, sem garçom anotar.", href: "/dashboard/mesas", linkLabel: "Criar mesas", optional: true, feature: "table_qr" },
    ],
  },
  {
    id: "GROW",
    title: "Divulgue e venda mais",
    summary: "Com o cardápio pronto, traga clientes.",
    steps: [
      { id: "SHARE", title: "Divulgar o cardápio", why: "Coloque o link na bio do Instagram e no status do WhatsApp.", href: "/dashboard/conta", linkLabel: "Pegar o link", after: ["FIRST_PRODUCT", "TEST_ORDER"] },
      { id: "COUPON", title: "Cupom de desconto", why: "Um cupom de primeira compra ajuda o cliente novo a experimentar.", href: "/dashboard/cupons", linkLabel: "Criar cupom", optional: true },
      { id: "REELS", title: "Vídeos dos pratos", why: "Vídeos curtos no cardápio, no estilo Reels, abrem o apetite.", href: "/dashboard/reels", linkLabel: "Enviar vídeo", optional: true, feature: "reels", after: ["FIRST_PRODUCT"] },
      { id: "DISH_3D", title: "Prato em 3D", why: "O cliente vê o prato em 3D e em tamanho real pela câmera.", href: "/dashboard/pratos-3d", linkLabel: "Criar prato 3D", optional: true, feature: "dish_3d", after: ["FIRST_PRODUCT"] },
      { id: "WHATSAPP_BOT", title: "Robô de WhatsApp", why: "Responde o cliente sozinho com o link do cardápio e avisa o andamento do pedido.", href: "/dashboard/conta/whatsapp", linkLabel: "Conectar WhatsApp", optional: true, feature: "whatsapp_auto" },
      { id: "DOMAIN", title: "Endereço próprio", why: "Use um endereço com o nome da loja no lugar do link padrão.", href: "/dashboard/conta/dominios", linkLabel: "Configurar domínio", optional: true },
    ],
  },
  {
    id: "TEAM",
    title: "Equipe",
    summary: "Quando mais gente for usar o painel.",
    steps: [
      { id: "TEAM", title: "Convidar a equipe", why: "Cada funcionário entra com o próprio acesso; o que ele faz fica registrado.", href: "/dashboard/equipe", linkLabel: "Convidar", optional: true, feature: "multi_user" },
    ],
  },
] as const;

export const ONBOARDING_GUIDE_STEP_IDS: readonly string[] = ONBOARDING_GUIDE.flatMap((track) => track.steps.map((step) => step.id));
