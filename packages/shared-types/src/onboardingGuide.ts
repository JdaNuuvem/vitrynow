// Guia de uso do painel (ONB-GUIA): trilhas em ORDEM, cada passo com uma frase de "para que serve" e a tela certa.
// Fonte única dos textos do guia: a API devolve o estado de cada passo e o painel mostra estes textos (não copie no web).
// Os 8 passos de ONBOARDING_STEPS continuam sendo o checklist "x de 8"; o guia os reaproveita e acrescenta os demais.
import { DISH3D_ENABLED } from "./constants";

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
  /** passo opcional: pular não deixa a trilha "pela metade" (ex.: estoque, que ninguém é obrigado a usar) */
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
      { id: "PAYMENTS", title: "Pagamentos", why: "Para receber Pix pelo cardápio, conecte a sua conta do Mercado Pago. Não tem conta? Crie uma grátis no site do Mercado Pago antes.", href: "/dashboard/pagamentos", linkLabel: "Conectar Mercado Pago" },
    ],
  },
  {
    id: "MENU",
    title: "Monte o cardápio",
    summary: "Cadastre os produtos com foto e preço e o cardápio já funciona. Estoque não é obrigatório.",
    steps: [
      { id: "FIRST_PRODUCT", title: "Produtos", why: "Os pratos e bebidas que o cliente vê no cardápio. Primeiro crie uma categoria (ex.: Lanches) e depois coloque os produtos dentro dela, com foto e preço.", href: "/dashboard/catalogo", linkLabel: "Abrir catálogo" },
      { id: "OPTIONS", title: "Opcionais e adicionais", why: "Ponto da carne, tamanho, bacon extra: escolhas que o cliente faz no produto. Crie o grupo e depois, no Catálogo, toque em \"Opções\" no produto para usar o grupo nele.", href: "/dashboard/catalogo/opcoes", linkLabel: "Criar opcionais", optional: true, after: ["FIRST_PRODUCT"] },
    ],
  },
  {
    id: "ORDERS",
    title: "Receba pedidos",
    summary: "Teste o caminho do pedido antes de divulgar.",
    steps: [
      { id: "PRINTER", title: "Impressora", why: "O pedido sai impresso na cozinha assim que chega. Precisa de um computador ligado na loja com a impressora.", href: "/dashboard/impressoras", linkLabel: "Configurar impressora", optional: true },
      { id: "TEST_ORDER", title: "Pedido de teste", why: "Faça um pedido no seu cardápio e veja ele chegar no painel, do jeito que o cliente faria.", href: "/dashboard/pedidos", linkLabel: "Ver pedidos", after: ["FIRST_PRODUCT"] },
      { id: "CASH", title: "Caixa", why: "Abra e feche o caixa do dia para conferir o dinheiro que entrou.", href: "/dashboard/caixa", linkLabel: "Abrir caixa", optional: true },
      { id: "DELIVERERS", title: "Entregadores", why: "Cadastre quem entrega para mandar o pedido certo para cada um.", href: "/dashboard/entregadores", linkLabel: "Cadastrar entregadores", optional: true },
      { id: "TABLES", title: "Mesas com QR", why: "Cada mesa ganha um QR: o cliente pede sentado, sem garçom anotar.", href: "/dashboard/mesas", linkLabel: "Criar mesas", optional: true, feature: "table_qr" },
    ],
  },
  {
    id: "STOCK",
    title: "Controle de estoque (opcional)",
    summary: "Não é obrigatório: dá para vender só com os produtos. Use se quiser que o estoque baixe sozinho a cada venda e ver o lucro de cada prato.",
    steps: [
      { id: "INGREDIENTS", title: "Ingredientes do estoque", why: "Cadastre o que você compra (pão, carne, queijo). Pode começar a qualquer hora, mesmo com os produtos já cadastrados.", href: "/dashboard/estoque", linkLabel: "Cadastrar ingredientes", optional: true },
      { id: "RECIPES", title: "Receita de cada prato", why: "Diga quanto de cada ingrediente vai no prato (ex.: 1 pão, 150 g de carne). É isso que faz o estoque baixar sozinho e mostra o lucro de cada prato.", href: "/dashboard/estoque", linkLabel: "Montar receitas", optional: true, after: ["INGREDIENTS", "FIRST_PRODUCT"] },
    ],
  },
  {
    id: "GROW",
    title: "Divulgue e venda mais",
    summary: "Com o cardápio pronto, traga clientes.",
    steps: [
      { id: "SHARE", title: "Divulgar o cardápio", why: "Toque em \"Copiar link\" no topo do menu do painel e cole na bio do Instagram e no status do WhatsApp.", href: "/dashboard", linkLabel: "Ir para o início", after: ["FIRST_PRODUCT", "TEST_ORDER"] },
      { id: "COUPON", title: "Cupom de desconto", why: "Um cupom de primeira compra ajuda o cliente novo a experimentar.", href: "/dashboard/cupons", linkLabel: "Criar cupom", optional: true },
      { id: "REELS", title: "Vídeos dos pratos", why: "Vídeos curtos no cardápio, no estilo Reels, abrem o apetite.", href: "/dashboard/reels", linkLabel: "Enviar vídeo", optional: true, feature: "reels", after: ["FIRST_PRODUCT"] },
      // Prato 3D em stand-by (DISH3D_ENABLED): o passo só entra com a chave ligada.
      ...(DISH3D_ENABLED ? [{ id: "DISH_3D", title: "Prato em 3D", why: "O cliente vê o prato em 3D e em tamanho real pela câmera.", href: "/dashboard/pratos-3d", linkLabel: "Criar prato 3D", optional: true, feature: "dish_3d", after: ["FIRST_PRODUCT"] } satisfies GuideStepDef] : []),
      { id: "WHATSAPP_BOT", title: "Robô de WhatsApp", why: "Responde o cliente sozinho com o link do cardápio e avisa o andamento do pedido.", href: "/dashboard/conta/whatsapp", linkLabel: "Conectar WhatsApp", optional: true, feature: "whatsapp_auto" },
      { id: "DOMAIN", title: "Endereço próprio", why: "Use um endereço com o nome da loja no lugar do link padrão.", href: "/dashboard/conta/dominios", linkLabel: "Configurar domínio", optional: true },
    ],
  },
  {
    id: "TEAM",
    title: "Equipe",
    summary: "Quando mais gente for usar o painel.",
    steps: [
      { id: "TEAM", title: "Convidar a equipe", why: "Cada funcionário entra com o próprio acesso. Ele recebe pedidos, usa o caixa e cuida do cardápio; só você mexe em pagamentos, dados da loja, horários e estoque.", href: "/dashboard/equipe", linkLabel: "Convidar", optional: true, feature: "multi_user" },
    ],
  },
] as const;

export const ONBOARDING_GUIDE_STEP_IDS: readonly string[] = ONBOARDING_GUIDE.flatMap((track) => track.steps.map((step) => step.id));
