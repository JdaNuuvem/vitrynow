import type { PanelRole } from "@/core/gateways/AuthGateway";
import { DISH3D_ENABLED, IFOOD_ENABLED, type StaffArea } from "@meucardapio/shared-types/constants";
import type { IconName } from "@/shared/icons/Icon";

// As 6 portas do painel (menu de cima, abas da porta e "Todas as páginas" usam os mesmos nomes).
export const PAGE_GROUPS = ["Início", "Pedidos", "Cardápio", "Mesas", "Dinheiro", "Minha loja"] as const;
export type PageGroup = typeof PAGE_GROUPS[number];

export type PanelRoute = {
  id: string;
  label: string;
  shortLabel?: string; // texto da barra lateral estreita quando o nome inteiro não cabe (o nome inteiro segue como nome acessível e dica)
  tooltip: string;
  href: string;
  icon: IconName;
  group: PageGroup;
  ownerOnly?: boolean;
  /** Área da equipe (EQUIPE-FUNCOES): o funcionário só vê a página se tiver a área. Sem área = qualquer funcionário. */
  area?: StaffArea;
  keywords: string[];
};

export const PANEL_ROUTES: readonly PanelRoute[] = [
  // Início
  { id: "inicio", area: "RELATORIOS", group: "Início", label: "Início", tooltip: "Início", href: "/dashboard", icon: "home", keywords: ["resumo", "home", "faturamento", "painel"] },
  { id: "comecar", group: "Início", ownerOnly: true, label: "Cadastro da loja", tooltip: "Documento, endereço, Pix, aparência e horários em poucos passos", href: "/dashboard/comecar", icon: "store", keywords: ["cpf", "cnpj", "documento", "endereço", "cep", "chave pix", "pix", "logo", "banner", "assistente", "começar"] },
  { id: "primeiros-passos", group: "Início", label: "Primeiros passos", shortLabel: "Configurar", tooltip: "Configuração inicial e confirmação do e-mail", href: "/dashboard/primeiros-passos", icon: "check", keywords: ["configuração", "onboarding", "checklist", "e-mail", "verificação"] },
  { id: "por-que-nao-aparece", group: "Início", label: "Por que não aparece?", tooltip: "Confere a loja e mostra o que impede o cliente de ver ou pedir", href: "/dashboard/por-que-nao-aparece", icon: "info", keywords: ["ajuda", "problema", "sumiu", "não aparece", "nao aparece", "cardápio vazio", "pix", "bairro", "erro"] },
  // Pedidos
  { id: "pedidos", area: "PEDIDOS", group: "Pedidos", label: "Pedidos", tooltip: "Pedidos", href: "/dashboard/pedidos", icon: "orders", keywords: ["kanban", "vendas", "pedido", "cozinha"] },
  { id: "novo-pedido", area: "PEDIDOS", group: "Pedidos", label: "Novo pedido", tooltip: "Registrar um pedido no painel", href: "/dashboard/pedidos/novo", icon: "orders", keywords: ["balcão", "pedido manual", "venda"] },
  { id: "agendados", area: "PEDIDOS", group: "Pedidos", label: "Pedidos agendados", tooltip: "Consultar pedidos agendados", href: "/dashboard/pedidos/agendados", icon: "clock", keywords: ["agenda", "horário", "programados"] },
  { id: "historico", area: "PEDIDOS", group: "Pedidos", label: "Histórico", tooltip: "Consultar o histórico de pedidos", href: "/dashboard/pedidos/historico", icon: "clock", keywords: ["pedido", "vendas", "anteriores"] },
  { id: "pix", area: "PEDIDOS", group: "Pedidos", label: "Pix pendentes", tooltip: "Conferir pagamentos Pix pendentes", href: "/dashboard/pedidos/pix", icon: "payments", keywords: ["pagamentos", "cobrança", "verificar", "confirmação"] },
  { id: "cozinha", area: "PEDIDOS", group: "Pedidos", label: "Modo cozinha", tooltip: "Tela da cozinha: pedidos aceitos e em preparo, em letra grande", href: "/dashboard/pedidos/cozinha", icon: "monitor", keywords: ["cozinha", "preparo", "tela", "kds", "chapa"] },
  { id: "impressoras", group: "Pedidos", ownerOnly: true, label: "Impressoras", tooltip: "Impressoras", href: "/dashboard/impressoras", icon: "printer", keywords: ["impressão", "chave", "térmica", "tíquete"] },
  { id: "fila", area: "PEDIDOS", group: "Pedidos", label: "Fila de impressão", tooltip: "Consultar tíquetes na fila de impressão", href: "/dashboard/impressoras/fila", icon: "printer", keywords: ["impressora", "tíquete", "cozinha", "reimprimir"] },
  // Cardápio
  { id: "catalogo", area: "CARDAPIO", group: "Cardápio", label: "Produtos", tooltip: "Produtos", href: "/dashboard/catalogo", icon: "products", keywords: ["cardápio", "categoria", "preço", "item", "adicionais"] },
  { id: "opcoes", area: "CARDAPIO", group: "Cardápio", label: "Opções de produtos", shortLabel: "Opções", tooltip: "Gerenciar escolhas e variações dos produtos", href: "/dashboard/catalogo/opcoes", icon: "settings", keywords: ["adicionais", "produto", "variações", "complementos", "cardápio"] },
  { id: "importar", group: "Cardápio", ownerOnly: true, label: "Importar produtos", tooltip: "Importar produtos de uma planilha", href: "/dashboard/catalogo/importar", icon: "products", keywords: ["planilha", "arquivo", "csv", "importação", "catálogo"] },
  { id: "cupons", area: "CARDAPIO", group: "Cardápio", label: "Cupons", tooltip: "Cupons", href: "/dashboard/cupons", icon: "coupons", keywords: ["desconto", "promoção", "código"] },
  { id: "aparencia", area: "CARDAPIO", group: "Cardápio", label: "Aparência do cardápio", tooltip: "Editar cores e banner do cardápio", href: "/dashboard/conta/aparencia", icon: "settings", keywords: ["cardapio", "cor", "cores", "capa", "banner", "personalizar"] },
  { id: "reels", area: "CARDAPIO", group: "Cardápio", label: "Reels", tooltip: "Vídeos curtos dos pratos no cardápio", href: "/dashboard/reels", icon: "image", keywords: ["vídeo", "video", "reels", "stories", "instagram", "tiktok"] },
  // Prato 3D em stand-by (decisão do dono, 18/12/2026): só volta ao menu com a chave DISH3D_ENABLED (shared-types).
  ...(DISH3D_ENABLED ? [{ id: "pratos-3d", group: "Cardápio", ownerOnly: true, label: "Pratos 3D", tooltip: "Modelo 3D do prato a partir de fotos", href: "/dashboard/pratos-3d", icon: "image", keywords: ["3d", "realidade aumentada", "ar", "foto", "modelo", "girar prato"] } satisfies PanelRoute] : []),
  { id: "estoque", area: "ESTOQUE", group: "Cardápio", label: "Estoque", tooltip: "Opcional: ingredientes, receitas dos pratos, compras e perdas", href: "/dashboard/estoque", icon: "stock", keywords: ["insumo", "ficha técnica", "compra", "perda", "desperdício", "estragado", "contagem", "carne"] },
  // Mesas
  { id: "mesas", area: "MESAS", group: "Mesas", label: "Mesas e QR", tooltip: "Gerenciar mesas e códigos QR", href: "/dashboard/mesas", icon: "mesa", keywords: ["salão", "qr code", "atendimento à mesa"] },
  { id: "salao", area: "MESAS", group: "Mesas", label: "Salão 3D", tooltip: "Mapa 3D das mesas com status em tempo real", href: "/dashboard/salao", icon: "mesa", keywords: ["mapa", "mesas", "3d", "planta", "garçom", "conta"] },
  { id: "garcom", area: "MESAS", group: "Mesas", label: "Modo garçom", tooltip: "Tela do garçom no celular: pratos prontos e mesas chamando", href: "/dashboard/mesas/garcom", icon: "bell", keywords: ["garçom", "prato pronto", "chamado", "celular", "servir"] },
  // Dinheiro
  { id: "caixa", area: "CAIXA", group: "Dinheiro", label: "Caixa", tooltip: "Controle de caixa", href: "/dashboard/caixa", icon: "wallet", keywords: ["abrir caixa", "fechar caixa", "sangria", "suprimento"] },
  { id: "garcons", group: "Dinheiro", ownerOnly: true, label: "Taxa dos garçons", tooltip: "Os 10% das mesas: quanto é de cada garçom", href: "/dashboard/garcons", icon: "team", keywords: ["10%", "dez por cento", "taxa de serviço", "gorjeta", "garçom", "comissão"] },
  { id: "relatorios", area: "RELATORIOS", group: "Dinheiro", label: "Relatórios", tooltip: "Relatórios", href: "/dashboard/relatorios", icon: "reports", keywords: ["vendas", "faturamento", "ticket médio", "mais vendidos"] },
  { id: "lucro", group: "Dinheiro", ownerOnly: true, label: "Lucro e margens", tooltip: "Lucro real, custo e margem de cada prato", href: "/dashboard/lucro", icon: "profit", keywords: ["lucro", "cmv", "margem", "custo", "dre", "prejuízo"] },
  { id: "pagamentos", group: "Dinheiro", ownerOnly: true, label: "Pagamentos", tooltip: "Configurar os pagamentos da loja", href: "/dashboard/pagamentos", icon: "payments", keywords: ["pix", "mercado pago", "cobrança"] },
  // Minha loja
  { id: "conta", group: "Minha loja", label: "Minha loja", tooltip: "Dados e configurações da loja", href: "/dashboard/conta", icon: "store", keywords: ["horários", "endereço", "whatsapp", "logo", "plano", "senha"] },
  { id: "dominios", group: "Minha loja", label: "Domínio próprio", tooltip: "Endereço do cardápio e domínio próprio da loja (verificação TXT no DNS)", href: "/dashboard/conta/dominios", icon: "store", keywords: ["domínio", "dominio", "domínio próprio", "dns", "txt", "endereço da loja", "link do cardápio"] },
  { id: "horarios", group: "Minha loja", label: "Horários e preparo", tooltip: "Horários, pausas e tempo de preparo", href: "/dashboard/conta/horarios", icon: "clock", keywords: ["funcionamento", "abertura", "fechamento", "pausar", "preparo"] },
  { id: "entregadores", area: "ENTREGAS", group: "Minha loja", label: "Entregadores", tooltip: "Entregadores", href: "/dashboard/entregadores", icon: "delivery", keywords: ["motoboy", "cadastrar motoboy", "entrega", "delivery"] },
  { id: "zonas", area: "ENTREGAS", group: "Minha loja", label: "Áreas de entrega", tooltip: "Configurar os bairros de entrega", href: "/dashboard/conta/entrega", icon: "delivery", keywords: ["zonas", "bairros", "taxas", "frete"] },
  { id: "equipe", group: "Minha loja", ownerOnly: true, label: "Equipe", tooltip: "Equipe", href: "/dashboard/equipe", icon: "team", keywords: ["usuários", "funcionários", "acessos", "permissões"] },
  { id: "auditoria", group: "Minha loja", ownerOnly: true, label: "Auditoria", tooltip: "Auditoria", href: "/dashboard/auditoria", icon: "audit", keywords: ["log", "histórico", "segurança"] },
  { id: "robou-whatsapp", group: "Minha loja", label: "Robô de WhatsApp", tooltip: "Mensagens automáticas no WhatsApp: parear instância e testar envio", href: "/dashboard/conta/whatsapp", icon: "whatsapp", keywords: ["whatsapp", "robô", "robo", "bot", "evolution", "automático", "mensagem automática"] },
  // iFood desligado no produto (decisão do dono, 16/12/2026): só volta ao menu com a chave IFOOD_ENABLED (shared-types).
  ...(IFOOD_ENABLED ? [{ id: "ifood", group: "Minha loja", label: "iFood", tooltip: "Receber os pedidos do iFood no painel", href: "/dashboard/conta/ifood", icon: "delivery", keywords: ["ifood", "marketplace", "aplicativo de entrega", "pedidos do ifood", "integração"] } satisfies PanelRoute] : []),
  { id: "planos", group: "Minha loja", label: "Plano", tooltip: "Gerenciamento de plano", href: "/dashboard/planos", icon: "plan", keywords: ["assinatura", "pagamento", "pix", "teste grátis", "upgrade", "cancelar"] },
];

export const PRIVACY_ROUTE: PanelRoute = {
  id: "privacidade", group: "Minha loja", label: "Privacidade", tooltip: "Gerenciar dados de clientes", href: "/dashboard/privacidade",
  icon: "lock", keywords: ["exportação", "anonimização", "titular", "lgpd"],
};

export const CAMPAIGN_ROUTE: PanelRoute = {
  id: "campanha", group: "Cardápio", label: "Campanha do cardápio", tooltip: "Editar a campanha do cardápio",
  href: "/dashboard/conta/campanha", icon: "image", keywords: ["destaque", "banner", "promocional", "publicar"],
};

/** O funcionário com estas áreas pode abrir a página? Áreas desconhecidas (ainda carregando) não escondem nada: o servidor recusa sozinho. */
export function staffSeesRoute(route: Pick<PanelRoute, "area">, role: PanelRole | null, areas: readonly string[] | null): boolean {
  if (role !== "STAFF" || !areas || !route.area) return true;
  return areas.includes(route.area);
}

/**
 * A8: o guarda de rota usa a MESMA regra do menu. Barra (para o funcionário) a página só do dono, as páginas que o menu só
 * mostra ao dono (privacidade, campanha) e a página fora das áreas dele, também nas subpáginas (ex.: /dashboard/equipe/…).
 * Papel ainda carregando (null) não barra nada: a API recusa sozinha.
 */
export type RouteBlock = "OWNER_ONLY" | "AREA" | null;

export function panelRouteBlock(pathname: string, role: PanelRole | null, areas: readonly string[] | null): RouteBlock {
  if (role !== "STAFF") return null;
  const route = routeForPath(pathname, [...PANEL_ROUTES, PRIVACY_ROUTE, CAMPAIGN_ROUTE]);
  if (!route) return null;
  if (route.ownerOnly || route === PRIVACY_ROUTE || route === CAMPAIGN_ROUTE) return "OWNER_ONLY";
  return staffSeesRoute(route, role, areas) ? null : "AREA";
}

export function availablePanelRoutes(role: PanelRole | null, privacyAvailable: boolean, campaignAvailable: boolean, areas: readonly string[] | null = null) {
  const routes = PANEL_ROUTES.filter((route) => (!route.ownerOnly || role === "OWNER") && staffSeesRoute(route, role, areas));
  if (role === "OWNER" && privacyAvailable) routes.push(PRIVACY_ROUTE);
  if (role === "OWNER" && campaignAvailable) routes.push(CAMPAIGN_ROUTE);
  return routes;
}

/**
 * Páginas irmãs que aparecem como UM item no menu e viram abas no topo da página.
 * Os endereços continuam os mesmos; a busca segue achando cada página pelo nome.
 */
export type PanelTabGroup = { id: string; label: string; tooltip: string; icon: IconName; members: readonly string[] };

export const PANEL_TAB_GROUPS: readonly PanelTabGroup[] = [
  { id: "pedidos", label: "Pedidos", tooltip: "Pedidos, novo pedido e pedidos agendados", icon: "orders", members: ["pedidos", "novo-pedido", "agendados"] },
  { id: "impressao", label: "Impressão", tooltip: "Impressoras e fila de impressão", icon: "printer", members: ["impressoras", "fila"] },
  { id: "entregas", label: "Entregas", tooltip: "Entregadores e áreas de entrega", icon: "delivery", members: ["entregadores", "zonas"] },
  { id: "produtos", label: "Produtos", tooltip: "Produtos, opções e importação", icon: "products", members: ["catalogo", "opcoes", "importar"] },
  { id: "aparencia", label: "Aparência do cardápio", tooltip: "Cores, banner e campanha do cardápio", icon: "settings", members: ["aparencia", "campanha"] },
  { id: "relatorios", label: "Relatórios", tooltip: "Relatórios de vendas, lucro, margens e taxa dos garçons", icon: "reports", members: ["relatorios", "lucro", "garcons"] },
  { id: "configurar", label: "Configurar a loja", tooltip: "Cadastro da loja, primeiros passos e o que impede o cliente de pedir", icon: "check", members: ["comecar", "primeiros-passos", "por-que-nao-aparece"] },
  { id: "dados-loja", label: "Dados da loja", tooltip: "Dados e domínios da loja", icon: "store", members: ["conta", "dominios"] },
  { id: "seguranca", label: "Equipe", tooltip: "Equipe, auditoria e privacidade", icon: "team", members: ["equipe", "auditoria", "privacidade"] },
];

export function tabGroupOf(routeId: string): PanelTabGroup | undefined {
  return PANEL_TAB_GROUPS.find((group) => group.members.includes(routeId));
}

const ALL_ROUTES = (): PanelRoute[] => [...PANEL_ROUTES, PRIVACY_ROUTE, CAMPAIGN_ROUTE];

/** Uma página do grupo vale como ativa em qualquer aba do mesmo grupo. */
export function isRouteActive(route: PanelRoute, pathname: string): boolean {
  if (route.href === pathname) return true;
  const group = tabGroupOf(route.id);
  return !!group && ALL_ROUTES().some((other) => other.href === pathname && group.members.includes(other.id));
}

export type PanelMenuEntry = PanelRoute & { members: PanelRoute[] };

/** Itens do menu: cada grupo vira um item (com o nome do grupo quando há mais de uma página visível). */
export function panelMenuEntries(routes: readonly PanelRoute[]): PanelMenuEntry[] {
  const entries: PanelMenuEntry[] = [];
  const done = new Set<string>();
  for (const route of routes) {
    const group = tabGroupOf(route.id);
    if (!group) { entries.push({ ...route, members: [route] }); continue; }
    if (done.has(group.id)) continue;
    done.add(group.id);
    const members = group.members.flatMap((id) => routes.filter((r) => r.id === id));
    const first = members[0];
    entries.push(members.length > 1
      ? { ...first, label: group.label, shortLabel: undefined, tooltip: group.tooltip, icon: group.icon, group: route.group, members }
      : { ...first, members });
  }
  return entries;
}

/** Abas da página aberta, se ela faz parte de um grupo com mais de uma página visível. */
export function pageTabsFor(pathname: string, routes: readonly PanelRoute[]): { group: PanelTabGroup; tabs: PanelRoute[] } | null {
  const current = routes.find((route) => route.href === pathname);
  const group = current && tabGroupOf(current.id);
  if (!group) return null;
  const tabs = group.members.flatMap((id) => routes.filter((r) => r.id === id));
  return tabs.length > 1 ? { group, tabs } : null;
}

const SECTION_ICONS: Record<PageGroup, IconName> = {
  "Início": "home", "Pedidos": "orders", "Cardápio": "products", "Mesas": "mesa", "Dinheiro": "wallet", "Minha loja": "store",
};

/** Uma porta do menu de cima: abre na primeira página dela e mostra as outras como abas. */
export type PanelSection = { name: PageGroup; icon: IconName; href: string; entries: PanelMenuEntry[] };

/** As portas que este usuário vê (porta sem nenhuma página liberada some). */
export function panelSections(routes: readonly PanelRoute[]): PanelSection[] {
  const entries = panelMenuEntries(routes);
  return PAGE_GROUPS.flatMap((name) => {
    const own = entries.filter((entry) => entry.group === name);
    return own.length ? [{ name, icon: SECTION_ICONS[name], href: own[0].href, entries: own }] : [];
  });
}

/** Página do painel em que a pessoa está: o endereço exato ou, numa subpágina (ex.: editar produto), a mais próxima. */
export function routeForPath(pathname: string, routes: readonly PanelRoute[]): PanelRoute | undefined {
  const exact = routes.find((route) => route.href === pathname);
  if (exact) return exact;
  return routes
    .filter((route) => route.href !== "/dashboard" && pathname.startsWith(`${route.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** A porta da página aberta (marca a porta no menu de cima e mostra as abas dela). */
export function currentSection(pathname: string, routes: readonly PanelRoute[]): PanelSection | undefined {
  const route = routeForPath(pathname, routes);
  return route ? panelSections(routes).find((section) => section.name === route.group) : undefined;
}
