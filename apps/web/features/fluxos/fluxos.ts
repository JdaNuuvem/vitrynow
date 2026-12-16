import { STATUS_LABELS } from "@/core/domain/orderLabels";
import type { ChartLevel, ChartModel } from "@/features/plataforma/saude/flowModel";
import { achadosDe, emAberto } from "./achados";

// Fluxogramas do sistema como ele funciona HOJE (16/12/2026, depois das correções da auditoria de 15/12/2026), desenhados com o mesmo
// componente da Saúde do sistema (/plataforma/saude). Cada caixa é um passo que EXISTE no código; "metric" diz quem faz o passo.
// Níveis: no código de cada caixa vai só o nível BASE: ok = caminho normal; note = desvio esperado (erro previsto, ramo alternativo).
// warn/fail NÃO se escrevem à mão: saem dos achados da caixa ainda em aberto (ver `nivelDaCaixa`). Os achados ficam em ./achados.ts e a
// lista `achados` de cada caixa é mantida mesmo depois de corrigidos (histórico; a tabela mostra a situação de cada um).
export type Detalhe = { texto: string; onde: string; achados?: readonly string[] };
export type Fluxo = {
  id: string;
  label: string;
  titulo: string;
  resumo: string;
  model: ChartModel;
  detalhes: Record<string, Detalhe>;
  /** Quando o fluxo usa as cores com outro sentido (ex.: "já existe / falta fazer"), a legenda própria aparece acima dele e os níveis não são derivados. */
  legenda?: Partial<Record<ChartLevel, string>>;
};

/** Nível da caixa: algum achado em aberto (em parte, proposta, adiado) de gravidade alta ⇒ fail; outro em aberto ⇒ warn; senão, o nível base. */
export function nivelDaCaixa(base: ChartLevel, ids: readonly string[] = []): ChartLevel {
  const abertos = achadosDe(ids).filter(emAberto);
  if (abertos.some((a) => a.gravidade === "alta")) return "fail";
  if (abertos.length) return "warn";
  return base;
}

function comNiveis(fluxo: Fluxo): Fluxo {
  if (fluxo.legenda) return fluxo;
  const nodes = fluxo.model.nodes.map((n) => ({ ...n, level: nivelDaCaixa(n.level, fluxo.detalhes[n.id]?.achados) }));
  return { ...fluxo, model: { ...fluxo.model, nodes } };
}

const S = STATUS_LABELS;

// Roteiro de operação contado pelo dono (15/12/2026): o cliente na mesa até a cozinha. Cada caixa é um passo do roteiro;
// a cor diz se o sistema JÁ FAZ isso hoje. Nada foi construído a partir daqui: o que falta é proposta.
const operacaoSalao: Fluxo = {
  id: "operacao-salao",
  label: "Restaurante: mesa até a cozinha",
  titulo: "Como o restaurante vai funcionar (roteiro do dono)",
  resumo: "O seu roteiro, passo a passo: NFC na mesa, links da mesa, cardápio ou Reels da mesa, nome, Salão 3D no tablet do balcão, aceite ou garçom, tela de Pedidos e impressora. A cor de cada caixa diz se isso já existe no sistema hoje.",
  legenda: { ok: "já existe e funciona assim", warn: "existe em parte (veja o detalhe)", fail: "ainda não existe", note: "fica fora do sistema" },
  model: {
    nodes: [
      { id: "nfc", col: 0, row: 1, title: "NFC na mesa", subtitle: "etiqueta com um link gravado", metric: "Fora do sistema", level: "note", icon: "mesa" },
      { id: "links", col: 1, row: 1, title: "Links da mesa", subtitle: "pedido, vídeos, reserva, redes", metric: "Já existe", level: "ok", icon: "share" },
      { id: "google", col: 1, row: 0, title: "Avaliação no Google", subtitle: "feita fora da plataforma", metric: "Fora do sistema", level: "note", icon: "heart" },
      { id: "reserva", col: 1, row: 2, title: "Reserva de mesa", subtitle: "cliente pede, balcão confirma", metric: "Já existe", level: "ok", icon: "clock" },
      { id: "cardapio", col: 2, row: 1, title: "Cardápio da mesa", subtitle: "já sabe o número da mesa", metric: "Já existe", level: "ok", icon: "products" },
      { id: "reels", col: 2, row: 0, title: "Cardápio Reels", subtitle: "vídeo em tela cheia, na mesa", metric: "Já existe", level: "ok", icon: "play" },
      { id: "nome", col: 3, row: 1, title: "Nome do cliente", subtitle: "pedido no fim do carrinho", metric: "Em parte", level: "warn", icon: "team" },
      { id: "chamar", col: 3, row: 2, title: "Chamar garçom", subtitle: "e pedir a conta, pela mesa", metric: "Já existe", level: "ok", icon: "bell" },
      { id: "salao", col: 4, row: 1, title: "Tablet do balcão", subtitle: "Salão 3D: mesas ao vivo", metric: "Já existe", level: "ok", icon: "grid" },
      { id: "aceite", col: 5, row: 1, title: "Balcão aceita", subtitle: "ou o pedido entra já aceito", metric: "Em parte", level: "warn", icon: "check" },
      { id: "garcom", col: 5, row: 2, title: "Garçom no Salão 3D", subtitle: "escolhe garçom, lança itens", metric: "Já existe", level: "ok", icon: "edit" },
      { id: "tela", col: 6, row: 0, title: "Tela de Pedidos", subtitle: "modo cozinha: letra grande e som", metric: "Já existe", level: "ok", icon: "monitor" },
      { id: "impressora", col: 6, row: 1, title: "Impressora", subtitle: "tíquete da cozinha na hora", metric: "Já existe", level: "ok", icon: "printer" },
    ],
    edges: [
      { from: "nfc", to: "links", kind: "main" },
      { from: "links", to: "google", kind: "alt" },
      { from: "links", to: "reserva", kind: "alt" },
      { from: "links", to: "cardapio", kind: "main" },
      { from: "links", to: "reels", kind: "alt" },
      { from: "reels", to: "nome", kind: "alt" },
      { from: "cardapio", to: "nome", kind: "main" },
      { from: "cardapio", to: "chamar", kind: "alt" },
      { from: "nome", to: "salao", kind: "main", label: "enviar" },
      { from: "chamar", to: "salao", kind: "alt" },
      { from: "salao", to: "aceite", kind: "main" },
      { from: "salao", to: "garcom", kind: "alt", label: "garçom" },
      { from: "aceite", to: "tela", kind: "main" },
      { from: "aceite", to: "impressora", kind: "main" },
      { from: "garcom", to: "impressora", kind: "main" },
    ],
  },
  detalhes: {
    nfc: { texto: "A etiqueta NFC só guarda um endereço. Em Mesas, cada mesa tem o botão \"Copiar link do NFC\": grave esse link na etiqueta DAQUELA mesa. Ele abre os links da mesa (/loja/<loja>/m/<código>/links). O QR impresso continua abrindo o cardápio da mesa direto.", onde: "apps/web/features/operacao/MesasPage.tsx; apps/web/app/loja/[slug]/m/[token]/links/page.tsx" },
    links: { texto: "Os links da mesa mostram o nome da mesa e, no topo, os botões da casa: \"Fazer pedido\" (cardápio da mesa), \"Ver pratos em vídeo\" (Reels da mesa, quando há vídeo publicado) e \"Reservar mesa\" (quando o restaurante liga a reserva pelo link); depois WhatsApp, Instagram, Facebook, TikTok e site. Os botões da casa levam o código da mesa: o pedido sai para a mesa certa. A página de links geral da loja (/loja/<loja>/links) também ganhou o \"Reservar mesa\".", onde: "apps/web/features/loja/links/LinktreeView.tsx; apps/web/app/loja/[slug]/links/page.tsx" },
    google: { texto: "Decisão do dono: a avaliação no Google é feita fora da plataforma (o cliente usa o link do Google direto).", onde: "apps/web/app/loja/[slug]/links/page.tsx" },
    reserva: { texto: "O cliente pede a reserva pelo botão \"Reservar mesa\" (nome, telefone, pessoas, dia e hora no fuso do restaurante) e acompanha a resposta na mesma página. O pedido chega no Salão 3D > Reservas como \"Aguardando confirmação\" (o botão Reservas mostra quantos); a equipe confirma escolhendo a mesa, ou recusa. Só o dono liga ou desliga a reserva pelo link, na mesma gaveta. Proteções: horário entre 30 min e 60 dias, até 20 pessoas, limite por origem e no máximo 30 pedidos aguardando por loja.", onde: "apps/web/features/loja/reserva/ReservaForm.tsx; apps/api/src/routes/reservations.ts; apps/web/features/salao/SalaoExtras.tsx" },
    cardapio: { texto: "O cardápio da mesa identifica o número da mesa, mostra categorias e envia o pedido como pedido de mesa, com \"Meus pedidos\", \"Chamar atendente\" e \"Pedir a conta\". Vindo pelos links da mesa, o cliente continua na mesa certa.", onde: "apps/web/features/operacao/MesaCardapioPage.tsx; apps/api/src/routes/tables.ts" },
    reels: { texto: "O cardápio Reels (vídeo em tela cheia, deslizando como no Instagram) continua no cardápio da loja e agora abre também no cardápio da mesa (botão \"Ver em vídeo\" ou pelos links da mesa). Lá ele mostra a mesa no topo, e o que entra no carrinho sai como pedido DESTA mesa. Métricas: cada vídeo conta visualizações, quem assistiu até o fim e os toques em pedir, separando o que veio da mesa; o dono vê os números dos últimos 30 dias na página Reels.", onde: "apps/web/features/loja/reels/ReelsMenu.tsx; apps/web/features/loja/reels/reelMetrics.ts; apps/web/features/reels/ReelsPage.tsx" },
    nome: { texto: "O cardápio da mesa já pede \"Seu nome (opcional)\" na revisão do pedido, e o nome aparece no Salão 3D junto do pedido. Em parte porque é opcional e é pedido no fim, não ao abrir o cardápio.", onde: "apps/web/features/operacao/MesaCardapioPage.tsx:346; apps/web/features/salao/SalaoPage.tsx:346" },
    chamar: { texto: "\"Chamar atendente\" e \"Pedir a conta\" já existem no cardápio da mesa e fazem a mesa piscar no Salão 3D.", onde: "apps/web/features/operacao/MesaCardapioPage.tsx:297; apps/api/src/routes/tables.ts" },
    salao: { texto: "O Salão 3D mostra as mesas ao vivo com status (livre, ocupada, aguardando aceite, chamou garçom, pediu a conta), os pedidos de cada mesa com hora e nome do cliente, pessoas, garçom e reservas. Funciona no tablet (é o painel no navegador).", onde: "apps/web/features/salao/SalaoPage.tsx" },
    aceite: { texto: "Duas opções que já existem: (1) a loja liga \"pedido da mesa precisa de aceite\" e o pedido chega pendente; (2) desliga, e o pedido entra já aceito e vai direto para a cozinha. Em parte porque, na opção 1, o aceite NÃO é feito dentro do Salão 3D: o Salão mostra o botão \"Aceitar pedidos\", que leva para a tela Pedidos.", onde: "apps/web/features/salao/SalaoPage.tsx:365; apps/web/features/operacao/MesasPage.tsx:266" },
    garcom: { texto: "No Salão 3D, no painel da mesa, o balcão escolhe o garçom responsável e lança os itens na conta da mesa. Esse pedido já nasce aceito e o tíquete sai na hora.", onde: "apps/web/features/salao/SalaoExtras.tsx:43,119; apps/api/src/routes/manualOrders.ts" },
    tela: { texto: "Decisão do dono: a tela da cozinha é a tela de Pedidos. Dentro dela há o \"Modo cozinha\": só os pedidos aceitos e em preparo, em cartões grandes com mesa, itens, opções e observações, um botão grande para \"Iniciar preparo\" e \"Pronto\", aviso sonoro quando chega pedido novo, tela cheia e tela sempre acesa. O aceite continua no quadro de Pedidos; a cozinha só vê quantos novos estão esperando.", onde: "apps/web/features/pedidos/cozinha/CozinhaPage.tsx; apps/api/src/modules/orders/orders.service.ts" },
    impressora: { texto: "Pedido aceito (ou lançado pelo garçom) vira tíquete de cozinha na mesma hora; o programa da impressora busca e imprime.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts; apps/print-client" },
  },
};

// O caminho inteiro de um pedido de mesa (pedido do dono, 15/12/2026): do cliente chegando até o prato entregue e a mesa livre.
// Desenhado em "S": a linha de cima vai da chegada à cozinha; a de baixo volta do prato pronto até a mesa livre.
const restauranteCompleto: Fluxo = {
  id: "restaurante-completo",
  label: "Restaurante: da chegada à entrega",
  titulo: "Do cliente chegando até o prato na mesa (e a conta)",
  resumo: "O caminho completo de um pedido de mesa: chegada, links da mesa, cardápio ou Reels, pedido, aceite, Modo cozinha, Pronto, aviso ao garçom, entrega na mesa, conta e mesa livre. A linha de cima vai até a cozinha; a de baixo volta até a mesa. Clique numa caixa para ver a tela e onde ela mora no código.",
  legenda: { ok: "já existe e funciona assim", warn: "existe em parte (veja o detalhe)", fail: "ainda não existe", note: "fica fora do sistema" },
  model: {
    nodes: [
      { id: "chegada", col: 0, row: 0, title: "Cliente chega", subtitle: "senta e encosta o celular no NFC", metric: "Fora do sistema", level: "note", icon: "mesa" },
      { id: "reserva", col: 0, row: 1, title: "Reserva (opcional)", subtitle: "pediu pelo link, balcão confirmou", metric: "Cliente", level: "ok", icon: "clock" },
      { id: "links", col: 1, row: 0, title: "Links da mesa", subtitle: "Fazer pedido · vídeos · reserva", metric: "Cliente", level: "ok", icon: "share" },
      { id: "cardapio", col: 2, row: 0, title: "Cardápio da mesa", subtitle: "já sabe o número da mesa", metric: "Cliente", level: "ok", icon: "products" },
      { id: "reels", col: 2, row: 1, title: "Reels da mesa", subtitle: "vídeo em tela cheia, com a mesa", metric: "Cliente", level: "ok", icon: "play" },
      { id: "enviar", col: 3, row: 0, title: "Pedido enviado", subtitle: "nome, mesa, preço do servidor", metric: "Cliente", level: "warn", icon: "orders" },
      { id: "lanca", col: 3, row: 1, title: "Garçom lança", subtitle: "itens na conta, pelo Salão 3D", metric: "Garçom", level: "ok", icon: "edit" },
      { id: "aceite", col: 4, row: 0, title: `${S.PENDENTE} → ${S.CONFIRMADO}`, subtitle: "balcão aceita em Pedidos", metric: "Balcão", level: "warn", icon: "check" },
      { id: "direto", col: 4, row: 1, title: "Entra já aceito", subtitle: "loja sem aceite de pedido da mesa", metric: "Configuração", level: "ok", icon: "settings" },
      { id: "cozinha", col: 5, row: 0, title: "Modo cozinha", subtitle: "A preparar · bipe de pedido novo", metric: "Cozinha", level: "ok", icon: "monitor" },
      { id: "impressora", col: 5, row: 1, title: "Tíquete da cozinha", subtitle: "sai na impressora na hora", metric: "Programa", level: "ok", icon: "printer" },
      { id: "preparo", col: 6, row: 0, title: S.EM_PREPARO, subtitle: "Iniciar preparo → Pronto", metric: "Cozinha", level: "ok", icon: "clock" },
      { id: "aviso", col: 6, row: 2, title: "Aviso ao garçom", subtitle: "Modo garçom no celular + faixa no Salão e em Mesas", metric: "Garçom", level: "ok", icon: "bell" },
      { id: "entrega", col: 5, row: 2, title: "Entregue na mesa", subtitle: `pedido vira ${S.CONCLUIDO}`, metric: "Garçom", level: "ok", icon: "check" },
      { id: "chamar", col: 5, row: 3, title: "Chamar atendente", subtitle: "durante a refeição, pela mesa", metric: "Cliente", level: "ok", icon: "bell" },
      { id: "conta", col: 4, row: 2, title: "Pedir a conta", subtitle: "Salão avisa · Fechar conta", metric: "Cliente e balcão", level: "ok", icon: "wallet" },
      { id: "receber", col: 3, row: 2, title: "Receber a mesa", subtitle: "pagamento registrado em Mesas", metric: "Balcão", level: "ok", icon: "payments" },
      { id: "livre", col: 2, row: 2, title: "Mesa livre", subtitle: "avisos zerados, mesas separadas", metric: "Sistema", level: "ok", icon: "mesa" },
    ],
    edges: [
      { from: "reserva", to: "chegada", kind: "alt" },
      { from: "chegada", to: "links", kind: "main", label: "NFC ou QR" },
      { from: "links", to: "cardapio", kind: "main" },
      { from: "links", to: "reels", kind: "alt" },
      { from: "reels", to: "enviar", kind: "alt" },
      { from: "cardapio", to: "enviar", kind: "main" },
      { from: "enviar", to: "aceite", kind: "main" },
      { from: "enviar", to: "direto", kind: "alt" },
      { from: "aceite", to: "cozinha", kind: "main" },
      { from: "direto", to: "cozinha", kind: "alt" },
      { from: "lanca", to: "direto", kind: "alt" },
      { from: "cozinha", to: "impressora", kind: "main" },
      { from: "cozinha", to: "preparo", kind: "main" },
      { from: "preparo", to: "aviso", kind: "main", label: S.PRONTO },
      { from: "aviso", to: "entrega", kind: "main" },
      { from: "entrega", to: "chamar", kind: "alt" },
      { from: "entrega", to: "conta", kind: "main" },
      { from: "chamar", to: "conta", kind: "alt" },
      { from: "conta", to: "receber", kind: "main" },
      { from: "receber", to: "livre", kind: "main" },
    ],
  },
  detalhes: {
    chegada: { texto: "O cliente senta e encosta o celular na etiqueta NFC da mesa (ou lê o QR impresso). A etiqueta só guarda o link da mesa, copiado em Mesas › \"Copiar link do NFC\".", onde: "apps/web/features/operacao/MesasPage.tsx" },
    reserva: { texto: "Quem reservou pediu pelo link \"Reservar mesa\" e o balcão confirmou em Salão › Reservas, escolhendo a mesa. Na chegada, o caminho é o mesmo de quem não reservou.", onde: "apps/web/features/loja/reserva/ReservaForm.tsx; apps/web/features/salao/SalaoExtras.tsx" },
    links: { texto: "Página da mesa com o nome dela: \"Fazer pedido\", \"Ver pratos em vídeo\" (com vídeo publicado), \"Reservar mesa\" (com reserva ligada) e as redes da loja. Tudo leva o código da mesa.", onde: "apps/web/features/loja/links/LinktreeView.tsx; apps/web/app/loja/[slug]/m/[token]/links/page.tsx" },
    cardapio: { texto: "O cardápio da mesa já sabe o número da mesa: o cliente monta o carrinho e envia. Também tem \"Meus pedidos\", \"Chamar atendente\" e \"Pedir a conta\".", onde: "apps/web/features/operacao/MesaCardapioPage.tsx" },
    reels: { texto: "Os pratos em vídeo, em tela cheia, com o selo da mesa no topo. O que entra no carrinho sai como pedido desta mesa; as visualizações contam nas métricas da página Reels.", onde: "apps/web/features/loja/reels/ReelsMenu.tsx; apps/web/features/loja/reels/reelMetrics.ts" },
    enviar: { texto: "O pedido nasce como pedido de mesa (origem QR da mesa) e o preço é o do banco, nunca o do celular. Em parte: o nome do cliente é opcional e só é pedido no fim do carrinho.", onde: "apps/api/src/routes/tables.ts; apps/web/features/operacao/MesaCardapioPage.tsx" },
    lanca: { texto: "O garçom também pode lançar itens na conta da mesa pelo Salão 3D (painel da mesa). Esse pedido já nasce aceito e vai direto para a cozinha.", onde: "apps/web/features/salao/SalaoExtras.tsx; apps/api/src/routes/manualOrders.ts" },
    aceite: { texto: "Se a loja exige aceite do pedido da mesa, ele chega em Pedidos › Novos e o balcão toca \"Aceitar\". Em parte: o Salão 3D mostra o botão \"Aceitar pedidos\", mas o aceite é feito na tela Pedidos.", onde: "apps/web/features/pedidos/PedidosPage.tsx; apps/web/features/salao/SalaoPage.tsx" },
    direto: { texto: "Com \"pedido da mesa precisa de aceite\" desligado (em Mesas), o pedido entra já aceito e vai direto para a cozinha.", onde: "apps/web/features/operacao/MesasPage.tsx" },
    cozinha: { texto: "O Modo cozinha (Pedidos › Modo cozinha) mostra o pedido em \"A preparar\": cartão grande com mesa, itens, opções e observações, e um bipe quando chega pedido novo. Tem tela cheia e fica sempre acesa.", onde: "apps/web/features/pedidos/cozinha/CozinhaPage.tsx; apps/api/src/modules/orders/orders.service.ts" },
    impressora: { texto: "Ao ser aceito (ou lançado pelo garçom), o pedido vira tíquete de cozinha; o programa da impressora busca e imprime.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
    preparo: { texto: "A cozinha toca \"Iniciar preparo\" (o pedido passa para Em preparo) e, ao terminar, \"Pronto\". O passo e quem pode dar vêm do servidor, a mesma regra do quadro de Pedidos.", onde: "apps/web/features/pedidos/cozinha/CozinhaPage.tsx; apps/api/src/lib/orderStateMachine.ts" },
    aviso: { texto: "Quando a cozinha toca \"Pronto\" num pedido de mesa, o garçom é avisado de dois jeitos. No celular, o \"Modo garçom\" (Mesas > Modo garçom) apita, vibra, fica sempre aceso e, se ele saiu da tela, mostra uma notificação do navegador. No Salão 3D e em Mesas aparece a faixa \"Prato pronto para servir\". Os dois mostram a mesa, os itens e há quanto tempo está pronto; as mesas do próprio garçom vêm primeiro, marcadas \"Sua mesa\". Com o navegador fechado não há aviso (seria preciso push de verdade).", onde: "apps/web/features/operacao/garcom/GarcomPage.tsx; apps/web/features/operacao/servir/ServeAlert.tsx; apps/api/src/modules/orders/orders.service.ts" },
    entrega: { texto: "O garçom leva o prato e toca \"Entregue na mesa\" no Modo garçom ou na faixa: o pedido fica Concluído e sai do aviso. Se outro garçom já entregou, a tela avisa e se atualiza.", onde: "apps/web/features/operacao/servir/ServeAlert.tsx; apps/api/src/lib/orderStateMachine.ts" },
    chamar: { texto: "Durante a refeição, \"Chamar atendente\" e \"Pedir a conta\" fazem a mesa avisar no Salão 3D (\"Chamou o garçom há N min\") e no Modo garçom do celular, com bipe e vibração; o garçom vai e toca \"Atendido\".", onde: "apps/web/features/operacao/MesaCardapioPage.tsx; apps/web/features/salao/SalaoPage.tsx; apps/web/features/operacao/garcom/GarcomPage.tsx" },
    conta: { texto: "\"Pedir a conta\" faz a mesa avisar no Salão 3D. No painel da mesa, \"Fechar conta\" leva para Mesas, já com a mesa aberta.", onde: "apps/web/features/operacao/MesaCardapioPage.tsx; apps/web/features/salao/SalaoPage.tsx" },
    receber: { texto: "Em Mesas, o balcão recebe a conta da mesa (ou das mesas juntas): uma ou mais formas de pagamento, troco no dinheiro, taxa de serviço quando a loja cobra e desconto (a equipe tem limite).", onde: "apps/web/features/operacao/MesasPage.tsx; apps/api/src/routes/tables.ts" },
    livre: { texto: "Recebida a mesa, os avisos (garçom e conta) e o número de pessoas zeram, mesas juntas se separam e a mesa volta a Livre no Salão 3D.", onde: "apps/api/src/routes/tables.ts" },
  },
};

const mapa: Fluxo = {
  id: "mapa",
  label: "Mapa do sistema",
  titulo: "Quem fala com quem",
  resumo: "As quatro portas de entrada (cliente, painel, plataforma, parceiro), a API no centro e os serviços de fora. A integração com o iFood está suspensa (fica para o futuro). Clique numa caixa para ver onde ela mora no código.",
  model: {
    nodes: [
      { id: "cliente", col: 0, row: 0, title: "Cardápio do cliente", subtitle: "vitryfood.com.br/<loja>", metric: "Navegador", level: "ok", icon: "store" },
      { id: "painel", col: 0, row: 1, title: "Painel da loja", subtitle: "/dashboard · dono e equipe", metric: "Navegador", level: "ok", icon: "home" },
      { id: "plataforma", col: 0, row: 2, title: "Plataforma", subtitle: "/plataforma · equipe Vitry", metric: "Navegador", level: "ok", icon: "settings" },
      { id: "parceiro", col: 0, row: 3, title: "Portal do parceiro", subtitle: "/parceiro · comissões", metric: "Navegador", level: "ok", icon: "team" },
      { id: "borda", col: 1, row: 1, title: "Borda (Caddy)", subtitle: "certificado, limite por IP", metric: "Servidor", level: "ok", icon: "lock" },
      { id: "dominio", col: 1, row: 0, title: "Domínio próprio", subtitle: "certificado sob demanda", metric: "Servidor", level: "ok", icon: "share" },
      { id: "api", col: 2, row: 1, title: "API", subtitle: "sessão, papel, área, plano", metric: "Fastify", level: "ok", icon: "grid" },
      { id: "jobs", col: 2, row: 2, title: "Jobs", subtitle: "16 rotinas no processo da API", metric: "Agendados", level: "ok", icon: "clock" },
      { id: "tempo", col: 2, row: 0, title: "Tempo real", subtitle: "WebSocket painel e impressora", metric: "Memória", level: "ok", icon: "bell" },
      { id: "banco", col: 3, row: 1, title: "Banco de dados", subtitle: "PostgreSQL + Prisma", metric: "Dados", level: "ok", icon: "stock" },
      { id: "impressora", col: 3, row: 0, title: "Programa da impressora", subtitle: "Windows, chave da loja", metric: "Programa", level: "ok", icon: "printer" },
      { id: "mp", col: 3, row: 2, title: "Mercado Pago", subtitle: "Pix e assinatura", metric: "Externo", level: "ok", icon: "payments" },
      { id: "ifood", col: 3, row: 3, title: "iFood", subtitle: "suspenso · fica para o futuro", metric: "Externo", level: "ok", icon: "delivery" },
      { id: "whatsapp", col: 2, row: 3, title: "WhatsApp (Evolution)", subtitle: "avisos ao cliente", metric: "Externo", level: "ok", icon: "whatsapp" },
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
    painel: { texto: "Casca com 6 portas (Início, Pedidos, Cardápio, Mesas, Dinheiro, Minha loja). O menu esconde por papel e área, e a guarda do painel barra pelo endereço as páginas só do dono; quem barra de verdade continua sendo a API.", onde: "apps/web/features/shell; apps/web/core/navigation/panelNavigation.ts; apps/web/features/shell/StaffAreaGuard.tsx", achados: ["A8"] },
    plataforma: { texto: "Back-office da Vitry: lojas, gestão, cobrança, saúde, auditoria, equipe e parceiros. Entrada em 3 etapas (senha, e-mail, app).", onde: "apps/web/features/plataforma; apps/api/src/routes/platform.ts" },
    parceiro: { texto: "Parceiro vê lojas indicadas, comissões e pagamentos. Entrada por senha + código por e-mail.", onde: "apps/web/features/parceiro; apps/api/src/routes/partnerPortal.ts" },
    borda: { texto: "Caddy manda /api, /auth, /stores, /ws para a API e o resto para o web; limita 120/min por IP no cardápio.", onde: "infra/Caddyfile" },
    dominio: { texto: "Domínio verificado: o Caddy emite o certificado no primeiro acesso, o web abre o cardápio da loja na raiz (painel e plataforma não existem lá) e a API aceita as chamadas do domínio só nas rotas da própria loja. Falta conferir num domínio real.", onde: "apps/api/src/modules/storeDomains; apps/web/middleware.ts; infra/Caddyfile", achados: ["A1"] },
    api: { texto: "Camadas em ordem: limite de requisições, sessão, plataforma, parceiro, portão da assinatura e portão de áreas da equipe. Ações sensíveis pedem código sempre que o e-mail está configurado; loja suspensa pela plataforma ainda paga a assinatura, troca a senha e sai das sessões. A trava de tentativas de login é por instância (adiado).", onde: "apps/api/src/app.ts; apps/api/src/lib/mfa.ts; apps/api/src/plugins/auth.ts", achados: ["A7", "A32", "A33"] },
    jobs: { texto: "Expirar Pix (do Mercado Pago e pela chave sem comprovante) e verificar, conciliar, reenviar estorno, liberar agendados, avisos e fases da assinatura, iFood (suspenso), WhatsApp, 3D e reels.", onde: "apps/api/src/jobs/registry.ts" },
    tempo: { texto: "Pub/sub em memória: /ws/panel e /ws/device. O painel abre uma conexão por aba e mostra os avisos (falha de impressão, tíquete parado, diferença de caixa, estorno travado, conciliação). Só funciona com uma instância da API (adiado até existir mais de uma).", onde: "apps/api/src/realtime/hub.ts; apps/web/core/gateways/http/WebSocketRealtimeGateway.ts; apps/web/features/shell/realtimeNotices", achados: ["A16", "A17", "A30"] },
    banco: { texto: "Schema único com máquinas de estado validadas na API (pedido, pagamento, impressão, caixa).", onde: "packages/db/prisma/schema.prisma" },
    impressora: { texto: "Busca tíquetes a cada 15 s e escuta /ws/device; imprime e confirma. Instalador servido em /downloads.", onde: "apps/print-client; apps/api/src/modules/printJobs" },
    mp: { texto: "Pix do pedido (conta da loja via OAuth) e Pix da assinatura (conta da plataforma). Cada cobrança leva a notification_url (com a dica da loja) e o webhook é assinado.", onde: "apps/api/src/modules/payments; apps/api/src/lib/mercadopago.ts", achados: ["A3"] },
    ifood: { texto: "Integração suspensa: saiu do produto por ora e fica para o futuro. O código continua lá (eventos a cada 30 s, mudanças de status voltando por uma fila).", onde: "apps/api/src/modules/ifood; apps/api/src/jobs/ifood.ts", achados: ["A29"] },
    whatsapp: { texto: "Fila de avisos por conversa, até 6 tentativas; aviso com mais de 2 h é descartado. Pedido do iFood não gera aviso; agendado avisa só quando é liberado.", onde: "apps/api/src/modules/whatsapp", achados: ["A4", "A5"] },
  },
};

const pedidoCliente: Fluxo = {
  id: "pedido-cliente",
  label: "Pedido no cardápio",
  titulo: "Do cardápio ao pedido criado",
  resumo: "O caminho do cliente: abrir o cardápio, montar o carrinho, passar pelos portões da loja, validar preços e criar o pedido. A forma de pagamento decide quando ele vai para a cozinha; Pix sem pagamento (ou sem comprovante) é cancelado em 30 min.",
  model: {
    nodes: [
      { id: "cardapio", col: 0, row: 1, title: "Cardápio público", subtitle: "GET /stores/:slug/menu", metric: "Cliente", level: "ok", icon: "store" },
      { id: "dominio", col: 0, row: 2, title: "Domínio próprio", subtitle: "abre, mas não fecha pedido", metric: "Cliente", level: "note", icon: "share" },
      { id: "carrinho", col: 1, row: 1, title: "Carrinho e checkout", subtitle: "bairro, cupom, horário", metric: "Cliente", level: "ok", icon: "orders" },
      { id: "portoes", col: 2, row: 1, title: "Portões da loja", subtitle: "assinatura, aberta, Pix", metric: "API", level: "ok", icon: "lock" },
      { id: "fechada", col: 2, row: 0, title: "Loja fechada ou parada", subtitle: "STORE_CLOSED · suspensa", metric: "API", level: "note", icon: "clock" },
      { id: "validacao", col: 3, row: 1, title: "Validação e preço", subtitle: "itens, cupom, frete, agenda", metric: "API", level: "ok", icon: "check" },
      { id: "recusado", col: 3, row: 2, title: "Dados recusados", subtitle: "400 · 409 com código", metric: "API", level: "note", icon: "alert" },
      { id: "criado", col: 4, row: 1, title: "Pedido criado", subtitle: `${S.PENDENTE} · uma transação só`, metric: "API", level: "ok", icon: "plus" },
      { id: "whats", col: 4, row: 2, title: "Aviso \"recebemos\"", subtitle: "WhatsApp, se ligado", metric: "Fila", level: "ok", icon: "whatsapp" },
      { id: "pixmp", col: 5, row: 0, title: "Pix Mercado Pago", subtitle: "QR e consulta a cada 3 s", metric: "Cliente", level: "ok", icon: "payments" },
      { id: "pixchave", col: 5, row: 1, title: "Pix pela chave", subtitle: "comprovante em até 30 min", metric: "Cliente", level: "ok", icon: "paperclip" },
      { id: "entrega", col: 5, row: 2, title: "Dinheiro ou cartão", subtitle: "paga na entrega", metric: "Cliente", level: "ok", icon: "wallet" },
      { id: "cozinha", col: 5, row: 3, title: "Cozinha", subtitle: "tíquete e quadro de pedidos", metric: "Painel", level: "ok", icon: "printer" },
      { id: "expirou", col: 6, row: 0, title: "Pix não pago", subtitle: "cancelado em 30 min", metric: "Job", level: "note", icon: "close" },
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
      { from: "pixmp", to: "expirou", kind: "fail" },
      { from: "pixchave", to: "expirou", kind: "fail" },
    ],
  },
  detalhes: {
    cardapio: { texto: "Página gerada no servidor com cache de 30 s; só produtos ativos; esgotados calculados na hora; loja suspensa por assinatura mostra \"indisponível\".", onde: "apps/web/app/loja/[slug]/page.tsx; apps/api/src/routes/storefront.ts" },
    dominio: { texto: "Pelo domínio verificado da loja o cardápio abre na raiz e o pedido fecha (a vitrine fala com a API pelo endereço da plataforma e o CORS aceita o domínio só nas rotas da própria loja). Falta conferir num domínio real.", onde: "apps/web/middleware.ts; apps/api/src/lib/storeOrigins.ts; infra/Caddyfile", achados: ["A1"] },
    carrinho: { texto: "Bairros, frete grátis pela mesma regra do servidor, horários de 15 em 15 min. Cada tentativa leva uma Idempotency-Key.", onde: "apps/web/features/loja/hooks/useOrderFlow.ts" },
    portoes: { texto: "Assinatura ativa, loja aberta (ou agendamento), Pix disponível. Limites: 20/min por IP, 60 pedidos/min por loja, 3 pendentes por telefone, captcha a partir de 2.", onde: "apps/api/src/plugins/subscriptionGate.ts; apps/api/src/routes/storefront.ts" },
    fechada: { texto: "Respostas STORE_CLOSED, STORE_BUSY, SUBSCRIPTION_INACTIVE ou STORE_SUSPENDED. A tela só recarrega o cardápio em dois desses códigos.", onde: "apps/web/features/loja/LojaPage.tsx" },
    validacao: { texto: "Preço só do servidor, opções, pedido mínimo, cupom, bairro e frete (409 se o frete mudou), troco só em dinheiro. Toda recusa volta com código.", onde: "apps/api/src/routes/storefront.ts; apps/api/src/lib/quoteOrder.ts", achados: ["A28"] },
    recusado: { texto: "Erros previstos com mensagem e código (VALIDATION_ERROR, MIN_ORDER, COUPON_*, CHANGE_*). A tela reconhece o cupom pelo código e mostra o nome do campo em português.", onde: "apps/api/src/routes/storefront.ts; apps/web/features/loja/checkoutErrors.ts", achados: ["A28"] },
    criado: { texto: "Cupom reservado, número do pedido, itens, histórico, registro de pagamento (Pix MP) e tíquete (quando não depende de pagamento nem de agendamento).", onde: "apps/api/src/modules/orders/orders.create.ts" },
    whats: { texto: "Dinheiro ou cartão: sai na criação. Pix: sai na aprovação. Agendado: sai uma vez só, quando o pedido é liberado para a cozinha.", onde: "apps/api/src/routes/storefront.ts:338; apps/api/src/jobs/scheduleRelease.ts", achados: ["A4"] },
    pixmp: { texto: "Cobrança criada na conta da loja, com a notification_url; webhook ou job aprova e libera a cozinha. Expira em 30 min; se o pagamento chegar depois, vira estorno automático e o cliente é avisado.", onde: "apps/api/src/modules/payments; apps/api/src/lib/mercadopago.ts", achados: ["A3", "A27"] },
    pixchave: { texto: "BR Code estático com a chave da loja. O primeiro comprovante libera o pedido. Enquanto espera, o pedido aparece em Pix pendentes com o prazo; sem comprovante em 30 min, o sistema cancela.", onde: "apps/api/src/routes/paymentProof.ts; apps/api/src/jobs/paymentExpire.ts", achados: ["A2"] },
    entrega: { texto: "Sem registro de pagamento; o pedido vai para a cozinha na criação (ou na liberação do agendado).", onde: "apps/api/src/modules/orders/orders.create.ts" },
    cozinha: { texto: "Tíquete ORDER_KITCHEN na fila de impressão e evento order.created no painel.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
    expirou: { texto: "O job de 60 s cancela, com o motivo \"pagamento não aprovado\", o pedido sem Pix pago (Mercado Pago) ou sem comprovante (chave) depois de 30 min. No Mercado Pago, antes confere no provedor se o pagamento não chegou.", onde: "apps/api/src/jobs/paymentExpire.ts", achados: ["A2"] },
  },
};

const cicloPedido: Fluxo = {
  id: "ciclo-pedido",
  label: "Ciclo do pedido",
  titulo: "Status do pedido no painel",
  resumo: "A única tabela de passagens fica na API; os botões do quadro vêm calculados de lá (inclusive quando Cancelar não vale). Entrega passa por \"saiu para entrega\"; retirada e mesa vão direto para concluído.",
  model: {
    nodes: [
      { id: "aguardando", col: 0, row: 0, title: "Aguardando pagamento", subtitle: "Pix ainda não pago", metric: "Fora do quadro", level: "note", icon: "clock" },
      { id: "PENDENTE", col: 0, row: 1, title: S.PENDENTE, subtitle: "faixa Novos", metric: "Aceitar", level: "ok", icon: "bell" },
      { id: "CONFIRMADO", col: 1, row: 1, title: S.CONFIRMADO, subtitle: "faixa Aceitos · baixa estoque", metric: "Preparar", level: "ok", icon: "clock" },
      { id: "EM_PREPARO", col: 2, row: 1, title: S.EM_PREPARO, subtitle: "faixa Em preparo", metric: "Pronto", level: "ok", icon: "orders" },
      { id: "PRONTO", col: 3, row: 1, title: S.PRONTO, subtitle: "faixa Prontos e em entrega", metric: "Avançar", level: "ok", icon: "check" },
      { id: "SAIU_PARA_ENTREGA", col: 4, row: 0, title: S.SAIU_PARA_ENTREGA, subtitle: "só entrega · entregador", metric: "Concluir", level: "ok", icon: "delivery" },
      { id: "CONCLUIDO", col: 5, row: 1, title: S.CONCLUIDO, subtitle: "dinheiro exige caixa aberto", metric: "Final", level: "ok", icon: "check" },
      { id: "desfazer", col: 1, row: 0, title: "Desfazer", subtitle: "equipe 2 min · dono sempre", metric: "Painel", level: "note", icon: "arrowUp" },
      { id: "CANCELADO", col: 2, row: 3, title: S.CANCELADO, subtitle: "motivo obrigatório", metric: "Final", level: "note", icon: "close" },
      { id: "estorno", col: 3, row: 3, title: "Estorno automático", subtitle: "se havia Pix pago", metric: "API + Job", level: "note", icon: "payments" },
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
    aguardando: { texto: "Pedido com Pix aberto não aparece no quadro; fica em Pedidos > Pix pendentes com o prazo, tanto do Mercado Pago quanto do Pix pela chave. Sem pagamento em 30 min, o sistema cancela.", onde: "apps/api/src/modules/payments/payments.module.ts; apps/api/src/jobs/paymentExpire.ts", achados: ["A2"] },
    PENDENTE: { texto: "Nasce aqui pelo cardápio; pelo painel nasce já aceito. Não avança enquanto espera pagamento.", onde: "apps/api/src/lib/orderStateMachine.ts" },
    CONFIRMADO: { texto: "Aceitar dá baixa no estoque; pedido do iFood (integração suspensa) entra na fila de volta ao iFood. O quadro chama este passo de \"Aceitos\": unificar os nomes é proposta ao sócio.", onde: "apps/api/src/modules/orders/orders.service.ts", achados: ["A18"] },
    EM_PREPARO: { texto: "Passagem simples, com histórico gravado e aviso por WhatsApp.", onde: "apps/api/src/lib/orderStateMachine.ts" },
    PRONTO: { texto: "Entrega vai para \"saiu para entrega\"; retirada e mesa vão direto para concluído.", onde: "apps/api/src/lib/orderStateMachine.ts" },
    SAIU_PARA_ENTREGA: { texto: "Só pedidos de entrega; o entregador é escolhido no card. O quadro chama de \"Em entrega\": unificar os nomes é proposta ao sócio.", onde: "apps/api/src/lib/deliveries.ts", achados: ["A18"] },
    CONCLUIDO: { texto: "Pedido em dinheiro é marcado pago aqui e entra no caixa aberto; sem caixa aberto, a API recusa (CASH_REQUIRED), como já faziam mesa e lançamento manual.", onde: "apps/api/src/modules/orders/orders.service.ts:340", achados: ["A13"] },
    desfazer: { texto: "Só a última passagem. Desfazer o aceite devolve o estoque.", onde: "apps/api/src/modules/orders/orders.service.ts" },
    CANCELADO: { texto: "Dono e sistema cancelam qualquer pedido aberto; equipe só pendente ou aceito sem dinheiro online; cliente só pendente. Mesa já recebida e caixa fechado (para a equipe) tiram o botão Cancelar antes do clique; o motivo \"agendamento não atendido\" está na lista do painel.", onde: "apps/api/src/lib/orderStateMachine.ts; apps/web/features/pedidos/cancelReasons.ts", achados: ["A11", "A15"] },
    estorno: { texto: "Pix pago dispara a saga de estorno (dono + código). Há reenvio automático; estorno travado vira aviso no painel, e o estorno encerrado pelo dono deixa de aparecer como em andamento.", onde: "apps/api/src/modules/orders/orders.service.ts; apps/api/src/jobs; apps/web/features/pedidos/orderActions.ts", achados: ["A12", "A16"] },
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
      { id: "EXPIRADO", col: 1, row: 2, title: "Expirado ou cancelado", subtitle: "cancela o pedido", metric: "Job", level: "note", icon: "close" },
      { id: "REJEITADO", col: 1, row: 3, title: "Rejeitado", subtitle: "final", metric: "Provedor", level: "note", icon: "alert" },
      { id: "ESTORNO", col: 3, row: 1, title: "Estorno pendente", subtitle: "pedido cancelado com Pix", metric: "API + Job", level: "ok", icon: "payments" },
      { id: "REEMBOLSADO", col: 4, row: 1, title: "Reembolsado", subtitle: "final", metric: "Provedor", level: "ok", icon: "check" },
      { id: "CONTESTADO", col: 3, row: 0, title: "Contestado", subtitle: "pede conciliação", metric: "Provedor", level: "note", icon: "alert" },
      { id: "webhook", col: 2, row: 3, title: "Webhook + jobs", subtitle: "assinatura HMAC; 60 s", metric: "API", level: "ok", icon: "bell" },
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
    PENDENTE: { texto: "Cobrança com chave de repetição gerada antes de chamar o provedor. O cliente consulta o status a cada 3 s.", onde: "apps/api/src/lib/paymentStateMachine.ts; apps/web/features/loja/paymentStatus.ts" },
    EM_ANALISE: { texto: "Pode virar aprovado, rejeitado ou cancelado.", onde: "apps/api/src/lib/paymentStateMachine.ts" },
    APROVADO: { texto: "Na mesma transação: pedido sai de \"aguardando pagamento\", ganha data de pagamento e tíquete. Agendado espera a liberação, e o aviso \"recebemos\" sai nela.", onde: "apps/api/src/modules/payments/payments.service.ts; apps/api/src/jobs/scheduleRelease.ts", achados: ["A4"] },
    EXPIRADO: { texto: "Job de 60 s expira após 30 min e cancela o pedido (antes confere no provedor). Se o pagamento chegar depois, vira estorno automático e o cliente é avisado no WhatsApp e na tela do pedido (\"o pagamento chegou depois do cancelamento\").", onde: "apps/api/src/jobs/paymentExpire.ts; apps/api/src/modules/payments/payments.service.ts", achados: ["A27"] },
    REJEITADO: { texto: "Final; cancela o pedido com motivo de sistema.", onde: "apps/api/src/lib/paymentStateMachine.ts" },
    ESTORNO: { texto: "Saga com chave refund-<id>; reenvio automático até o teto, depois o aviso de estorno travado no painel. Estorno encerrado pelo dono não aparece mais como em andamento.", onde: "apps/api/src/modules/orders/orders.service.ts; apps/api/src/lib/orderStateMachine.ts", achados: ["A12"] },
    REEMBOLSADO: { texto: "Final. Se veio do provedor sem pedido nosso, o pedido é cancelado e marcado para conciliação.", onde: "apps/api/src/modules/payments/payments.service.ts" },
    CONTESTADO: { texto: "Pedido: marca conciliação e o painel avisa o dono (\"um pagamento precisa ser conferido\"). Mensalidade: a loja perde o mês (o período pago volta) e a comissão do parceiro é cancelada.", onde: "apps/api/src/modules/payments/payments.service.ts; apps/web/features/shell/realtimeNotices/realtimeNotice.ts", achados: ["A16", "A22"] },
    webhook: { texto: "Confere assinatura, consulta o provedor com o token da loja (a dica ?store= vem na notification_url) e compara valor e referência. Jobs verificam, conciliam e reenviam estornos.", onde: "apps/api/src/modules/payments/payments.module.ts; apps/api/src/modules/storePayments/gateway.ts", achados: ["A3"] },
  },
};

const impressao: Fluxo = {
  id: "impressao",
  label: "Impressão",
  titulo: "Do pedido ao tíquete impresso",
  resumo: "A API guarda a fila; o programa da impressora reserva, imprime e confirma. Tíquete preso volta para a fila; o que passa de 12 h fica vencido. Falhas viram aviso no painel.",
  model: {
    nodes: [
      { id: "liberado", col: 0, row: 1, title: "Pedido liberado", subtitle: "sem pagamento pendente", metric: "API", level: "ok", icon: "orders" },
      { id: "PENDING", col: 1, row: 1, title: "Na fila", subtitle: "aviso print.available", metric: "API", level: "ok", icon: "clock" },
      { id: "CLAIMED", col: 2, row: 1, title: "Reservado", subtitle: "programa busca a cada 15 s", metric: "Programa", level: "ok", icon: "printer" },
      { id: "PRINTED", col: 3, row: 1, title: "Impresso", subtitle: "grava hora no pedido", metric: "Programa", level: "ok", icon: "check" },
      { id: "STALE", col: 1, row: 0, title: "Vencido (12 h)", subtitle: "\"Imprimir agora\" na fila", metric: "Painel", level: "note", icon: "clock" },
      { id: "CANCELED", col: 1, row: 2, title: "Cancelado", subtitle: "pedido cancelado antes", metric: "API", level: "note", icon: "close" },
      { id: "FAILED", col: 2, row: 2, title: "Falhou", subtitle: "tentativas esgotadas", metric: "API", level: "note", icon: "alert" },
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
    CANCELED: { texto: "Pedido cancelado antes de imprimir: o tíquete é cancelado junto.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
    FAILED: { texto: "Publica print.job_failed e o painel mostra o aviso \"um tíquete não imprimiu\" (com o motivo, quando há) e o link para a fila.", onde: "apps/api/src/modules/printJobs/printJobs.service.ts; apps/web/features/shell/realtimeNotices/realtimeNotice.ts", achados: ["A16"] },
    aviso: { texto: "Tíquete ORDER_CANCEL_NOTICE para a cozinha saber que o pedido impresso foi cancelado.", onde: "apps/api/src/modules/printJobs/printJobs.queue.ts" },
  },
};

const caixa: Fluxo = {
  id: "caixa",
  label: "Caixa",
  titulo: "Abrir, movimentar e fechar o caixa",
  resumo: "Um caixa aberto por loja, e todo dinheiro recebido (mesa, lançamento manual, pedido concluído) exige caixa aberto. A equipe tem limite de retirada; o fechamento guarda o retrato e pede motivo acima da tolerância.",
  model: {
    nodes: [
      { id: "abrir", col: 0, row: 1, title: "Abrir caixa", subtitle: "valor inicial", metric: "Painel", level: "ok", icon: "wallet" },
      { id: "aberto", col: 1, row: 1, title: "Caixa aberto", subtitle: "saldo esperado ao vivo", metric: "API", level: "ok", icon: "clock" },
      { id: "movimento", col: 1, row: 0, title: "Suprimento ou sangria", subtitle: "motivo obrigatório", metric: "Painel", level: "ok", icon: "payments" },
      { id: "vendas", col: 0, row: 2, title: "Vendas em dinheiro", subtitle: "mesa, manual e pedido concluído", metric: "Painel", level: "ok", icon: "orders" },
      { id: "devolucao", col: 1, row: 2, title: "Devolução", subtitle: "cancelamento após fechar", metric: "Sistema", level: "note", icon: "arrowUp" },
      { id: "previa", col: 2, row: 1, title: "Prévia do fechamento", subtitle: "valor contado", metric: "Painel", level: "ok", icon: "search" },
      { id: "fechado", col: 3, row: 1, title: "Caixa fechado", subtitle: "não reabre", metric: "API", level: "ok", icon: "lock" },
      { id: "diferenca", col: 3, row: 2, title: "Diferença acima do limite", subtitle: "aviso só ao dono", metric: "Tempo real", level: "note", icon: "alert" },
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
    abrir: { texto: "Índice único garante um caixa aberto por loja (409 se já houver).", onde: "apps/api/src/routes/cashier.ts" },
    aberto: { texto: "Resumo e saldo esperado; aviso de \"aberto há muito tempo\" depois de 20 h.", onde: "apps/api/src/routes/cashier.ts" },
    movimento: { texto: "Sangria nunca passa do saldo; a da equipe é limitada pela soma no caixa (o comentário do código diz \"por lançamento\"). O widget chama de Entrada/Saída: unificar os nomes é proposta ao sócio.", onde: "apps/api/src/routes/cashier.ts", achados: ["A18"] },
    vendas: { texto: "Mesa, lançamento manual e concluir pedido em dinheiro exigem caixa aberto; sem ele, a API recusa (409 CASH_REQUIRED).", onde: "apps/api/src/modules/orders/orders.service.ts:340; apps/api/src/routes/tables.ts", achados: ["A13"] },
    devolucao: { texto: "Criada só pelo sistema, quando o dono cancela pedido de um caixa já fechado.", onde: "apps/api/src/modules/orders/orders.service.ts" },
    previa: { texto: "Compara o contado com o esperado antes de fechar.", onde: "apps/api/src/routes/cashier.ts" },
    fechado: { texto: "Trava a linha, grava o retrato do resumo e pede motivo acima da tolerância.", onde: "apps/api/src/routes/cashier.ts" },
    diferenca: { texto: "Evento só para o dono; o painel mostra o aviso \"o caixa fechou com diferença acima da tolerância\" com o link para o caixa.", onde: "apps/api/src/realtime/hub.ts; apps/web/features/shell/realtimeNotices/realtimeNotice.ts", achados: ["A16"] },
  },
};

const mesa: Fluxo = {
  id: "mesa",
  label: "Mesa e QR",
  titulo: "Pedido pela mesa até a conta",
  resumo: "O cliente pede pelo QR da mesa (com chave de repetição, sem duplicar), chama o garçom ou pede a conta; a equipe aceita, recebe e libera a mesa.",
  model: {
    nodes: [
      { id: "qr", col: 0, row: 1, title: "QR da mesa", subtitle: "/loja/<loja>/m/<token>", metric: "Cliente", level: "ok", icon: "mesa" },
      { id: "pedido", col: 1, row: 1, title: "Pedido pela mesa", subtitle: "chave de repetição", metric: "Cliente", level: "ok", icon: "orders" },
      { id: "aceite", col: 2, row: 0, title: `${S.PENDENTE} (aceite)`, subtitle: "se a loja exige aceite", metric: "Painel", level: "note", icon: "bell" },
      { id: "confirmado", col: 2, row: 1, title: S.CONFIRMADO, subtitle: "tíquete na hora", metric: "API", level: "ok", icon: "printer" },
      { id: "chamar", col: 1, row: 2, title: "Chamar garçom", subtitle: "alerta na mesa", metric: "Cliente", level: "ok", icon: "bell" },
      { id: "receber", col: 3, row: 1, title: "Receber a conta", subtitle: "divide, desconto, dinheiro", metric: "Painel", level: "ok", icon: "wallet" },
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
    qr: { texto: "Cardápio da mesa com no-referrer; token renovável pelo dono.", onde: "apps/web/app/loja/[slug]/m/[token]; apps/api/src/routes/tables.ts" },
    pedido: { texto: "Aceita chave de repetição (Idempotency-Key): reenviar o mesmo pedido depois de uma queda de rede devolve o que já foi gravado, sem novo pedido nem novo tíquete; a mesma chave com outro conteúdo é recusada. Limite por mesa e IP.", onde: "apps/api/src/routes/tables.ts:531; apps/api/src/lib/orderIdempotency.ts", achados: ["A6"] },
    aceite: { texto: "Com \"pedido da mesa precisa de aceite\" ligado, nasce pendente. Quem tem só a área Mesas aceita o pedido pela conta da mesa.", onde: "apps/api/src/routes/tables.ts; apps/web/features/operacao/tableAccept.ts", achados: ["A10"] },
    confirmado: { texto: "Sem aceite, nasce aceito e o tíquete sai na hora.", onde: "apps/api/src/routes/tables.ts" },
    chamar: { texto: "Chamar garçom e pedir a conta viram alerta table.alert no painel.", onde: "apps/api/src/routes/tables.ts" },
    receber: { texto: "Recusa com pedido pendente, mas a conta lista quais são e deixa aceitar ali mesmo; dinheiro exige caixa aberto; dividir exige o recurso do plano. Depois de recebida, os pedidos da mesa não mostram mais Cancelar.", onde: "apps/api/src/routes/tables.ts:283; apps/web/features/operacao/MesasPage.tsx", achados: ["A10", "A11"] },
    livre: { texto: "Cria o recibo, grava pagamento nos pedidos, limpa avisos, pessoas e junção.", onde: "apps/api/src/routes/tables.ts:283" },
  },
};

const acesso: Fluxo = {
  id: "acesso",
  label: "Acesso do lojista",
  titulo: "Cadastro, login e segurança",
  resumo: "Cadastro já entra no painel com 14 dias de teste. Login com duas etapas opcional; a API revalida sessão, papel e área em toda chamada, e ações sensíveis pedem código sempre que o e-mail está configurado.",
  model: {
    nodes: [
      { id: "cadastro", col: 0, row: 0, title: "Cadastro", subtitle: "/cadastro · senha 10+", metric: "Lojista", level: "ok", icon: "store" },
      { id: "conta", col: 1, row: 0, title: "Loja criada", subtitle: "dono + teste de 14 dias", metric: "API", level: "ok", icon: "plus" },
      { id: "assistente", col: 2, row: 0, title: "Assistente da loja", subtitle: "/dashboard/comecar", metric: "Painel", level: "ok", icon: "check" },
      { id: "email", col: 1, row: 1, title: "Verificar e-mail", subtitle: "link de 24 h", metric: "E-mail", level: "ok", icon: "bell" },
      { id: "login", col: 0, row: 2, title: "Login", subtitle: "8/min · trava progressiva", metric: "Lojista", level: "ok", icon: "lock" },
      { id: "duas", col: 1, row: 2, title: "Duas etapas", subtitle: "app, e-mail ou recuperação", metric: "Opcional", level: "ok", icon: "eye" },
      { id: "painel", col: 2, row: 2, title: "Painel", subtitle: "papel e área na API", metric: "Painel", level: "ok", icon: "home" },
      { id: "sensivel", col: 3, row: 2, title: "Ações sensíveis", subtitle: "código de confirmação", metric: "API", level: "ok", icon: "alert" },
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
    cadastro: { texto: "Endereço da loja conferido antes; código de parceiro na URL vale 30 dias e é apagado depois do cadastro; e-mail único no sistema inteiro (não há troca de loja).", onde: "apps/web/features/auth/RegisterPage.tsx; apps/web/features/auth/partnerReferral.ts; apps/api/src/routes/auth.ts", achados: ["A25"] },
    conta: { texto: "Cria loja, dono e assinatura de teste; grava a sessão, registra o cadastro na auditoria e envia e-mails de verificação e boas-vindas.", onde: "apps/api/src/routes/auth.ts; apps/api/src/lib/audit.ts", achados: ["A23"] },
    assistente: { texto: "Abre sozinho até o dono concluir; depois vira o checklist de primeiros passos.", onde: "apps/web/features/onboarding" },
    email: { texto: "Token no fragmento do link, uso único. Só o checkout da assinatura exige e-mail verificado.", onde: "apps/api/src/lib/emailVerification.ts" },
    login: { texto: "Compara sempre com um hash (mesmo conta inexistente). Erro do servidor aparece como erro do servidor, não como senha inválida; entrada e saída vão para a auditoria. A trava de tentativas é por instância da API (adiado até existir mais de uma).", onde: "apps/api/src/routes/auth.ts; apps/web/features/auth/loginErrors.ts; apps/api/src/lib/loginThrottle.ts", achados: ["A19", "A32"] },
    duas: { texto: "Ticket de 10 min e 5 tentativas; trava da conta com 10 erros em 15 min. Código trancado ou vencido volta para a etapa da senha em vez de prender a pessoa.", onde: "apps/api/src/routes/twoFactor.ts; apps/web/features/auth/hooks/useLogin.ts", achados: ["A19"] },
    painel: { texto: "O menu esconde por papel e área e a guarda do painel barra pelo endereço as páginas só do dono; o Início só chama o que a pessoa pode ver. Quem barra de verdade é a API.", onde: "apps/web/core/navigation/panelNavigation.ts; apps/web/features/shell/StaffAreaGuard.tsx; apps/web/features/inicio/hooks/useInicioData.ts; apps/api/src/plugins", achados: ["A8", "A9"] },
    sensivel: { texto: "Estorno, troca de senha, remover usuário, cancelar assinatura, conectar pagamento. Pedem código sempre que o e-mail está configurado (MFA_ENFORCED=false desliga; sem e-mail, a saúde da plataforma mostra o alerta). Se o e-mail com o código não sai, a tela diz.", onde: "apps/api/src/lib/mfa.ts; apps/api/src/lib/mfaGate.ts", achados: ["A7"] },
    esqueci: { texto: "Resposta sempre igual (não revela conta); 3 envios por hora.", onde: "apps/api/src/lib/passwordReset.ts" },
    redefinir: { texto: "Confere o e-mail digitado; consumo do token num único UPDATE; não abre sessão.", onde: "apps/api/src/routes/auth.ts" },
  },
};

const assinatura: Fluxo = {
  id: "assinatura",
  label: "Plano e assinatura",
  titulo: "Fases da assinatura da loja",
  resumo: "Teste de 14 dias, pagamento por Pix (ou manual pela plataforma), e as fases de consulta e suspensão quando vence. A faixa do plano diz em qual situação a loja está.",
  model: {
    nodes: [
      { id: "teste", col: 0, row: 1, title: "Teste grátis", subtitle: "14 dias, plano Básico", metric: "TRIAL", level: "ok", icon: "clock" },
      { id: "checkout", col: 1, row: 0, title: "Pagar com Pix", subtitle: "dono + e-mail verificado", metric: "Painel", level: "ok", icon: "payments" },
      { id: "manual", col: 2, row: 0, title: "Pagamento manual", subtitle: "pela plataforma", metric: "Plataforma", level: "ok", icon: "wallet" },
      { id: "ativa", col: 2, row: 1, title: "Assinatura ativa", subtitle: "+30 dias por pagamento", metric: "ACTIVE", level: "ok", icon: "check" },
      { id: "cancelada", col: 3, row: 1, title: "Cancelada no período", subtitle: "usa até o fim", metric: "CANCELED", level: "note", icon: "close" },
      { id: "consulta", col: 1, row: 2, title: "Somente consulta", subtitle: "7 dias após vencer", metric: "READ_ONLY", level: "note", icon: "eye" },
      { id: "suspensa", col: 2, row: 2, title: "Suspensa", subtitle: "cardápio indisponível", metric: "SUSPENDED", level: "note", icon: "lock" },
      { id: "comissao", col: 3, row: 0, title: "Comissão do parceiro", subtitle: "5% da mensalidade", metric: "API", level: "ok", icon: "team" },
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
    teste: { texto: "Vale o plano Básico. Plano sem limite gravado fica sem limite de usuários e impressoras, como no site. Avisos ao dono em D7, D3 e D1.", onde: "apps/api/src/lib/entitlements.ts; apps/api/src/jobs/subscriptionNotices.ts", achados: ["A21"] },
    checkout: { texto: "Cria cobrança Pendente e o Pix; a tela consulta a cada 4 s.", onde: "apps/api/src/routes/subscription.ts" },
    manual: { texto: "Senha + código; idempotente; trava a assinatura e gera a comissão na mesma transação. Pagamento manual não tem fluxo de estorno.", onde: "apps/api/src/routes/platformBilling.ts", achados: ["A22"] },
    ativa: { texto: "Estorno ou contestação de cartão da mensalidade devolve o período que ela comprou (a loja perde o mês) e cancela a comissão.", onde: "apps/api/src/modules/payments/payments.service.ts", achados: ["A22"] },
    cancelada: { texto: "Continua usando até o fim do período; a faixa do plano avisa que a assinatura foi cancelada e em quantos dias termina.", onde: "apps/web/features/planos/planBanner.ts", achados: ["A20"] },
    consulta: { texto: "Painel só leitura (fechar caixa ainda funciona); cardápio com aviso, sem pedidos. A faixa separa teste que terminou de assinatura paga vencida e diz que a loja está só para consulta.", onde: "apps/api/src/lib/entitlements.ts; apps/web/features/planos/planBanner.ts", achados: ["A20"] },
    suspensa: { texto: "Painel responde 402 salvo cobrança e exportação; cardápio 503. Suspensão manual da plataforma é outro eixo, e mesmo nela a loja paga a assinatura, troca a senha e sai das sessões; a faixa do painel avisa a suspensão e diz isso.", onde: "apps/api/src/plugins/subscriptionGate.ts; apps/api/src/plugins/auth.ts; apps/web/features/planos/planBanner.ts", achados: ["A33"] },
    comissao: { texto: "Nasce do dinheiro recebido; implementação 30%, mensalidade 5%. Estorno ou contestação da mensalidade cancela a comissão (ou a desconta, se já foi paga). A taxa de implementação não terá estorno (decisão do dono).", onde: "apps/api/src/lib/partnerCommission.ts", achados: ["A22"] },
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
      { id: "lojas", col: 1, row: 0, title: "Lojas", subtitle: "suspender, reativar, teste", metric: "Suporte", level: "ok", icon: "store" },
      { id: "gestao", col: 1, row: 1, title: "Gestão e saúde", subtitle: "receita, previsão, alertas", metric: "Admin", level: "ok", icon: "reports" },
      { id: "cobranca", col: 1, row: 2, title: "Cobrança", subtitle: "manual, plano, cancelar", metric: "Admin", level: "ok", icon: "payments" },
      { id: "equipe", col: 1, row: 3, title: "Equipe e auditoria", subtitle: "convite, papel, registro", metric: "Admin", level: "ok", icon: "team" },
      { id: "parceiro", col: 2, row: 0, title: "Parceiro cadastrado", subtitle: "código de indicação", metric: "Admin", level: "ok", icon: "team" },
      { id: "indicacao", col: 3, row: 0, title: "Loja indicada", subtitle: "/cadastro?parceiro=", metric: "Lojista", level: "ok", icon: "share" },
      { id: "recebido", col: 3, row: 2, title: "Dinheiro recebido", subtitle: "mensalidade ou implantação", metric: "API", level: "ok", icon: "wallet" },
      { id: "comissao", col: 4, row: 2, title: "Comissão", subtitle: "30% implantação · 5% mês", metric: "API", level: "ok", icon: "profit" },
      { id: "repasse", col: 4, row: 3, title: "Pagamento ao parceiro", subtitle: "total conferido", metric: "Admin", level: "ok", icon: "check" },
      { id: "portal", col: 4, row: 1, title: "Portal do parceiro", subtitle: "senha + código por e-mail", metric: "Parceiro", level: "ok", icon: "eye" },
      { id: "landing", col: 2, row: 1, title: "Site vitryfood.com.br", subtitle: "cotação é simulação", metric: "Landing", level: "ok", icon: "home" },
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
    entrada: { texto: "Senha, código por e-mail e app autenticador (configurado no primeiro acesso). Sessão de 8 h sem renovação. Se o e-mail com o código não sai, a tela diz (em vez de esperar um código que não vem).", onde: "apps/api/src/routes/platform.ts", achados: ["A34"] },
    lojas: { texto: "Qualquer membro suspende, reativa e estende teste com motivo, sem senha nem código. É intencional (confirmado e mantido).", onde: "apps/api/src/routes/platform.ts", achados: ["A24"] },
    gestao: { texto: "Clientes por situação, receita mensal, previsão de 30 dias e saúde do sistema (este fluxograma reaproveita o desenho de lá).", onde: "apps/api/src/routes/platformBusiness.ts; apps/web/features/plataforma/saude" },
    cobranca: { texto: "Pagamento manual, troca de plano, cancelar e desfazer cancelamento; créditos com livro-razão imutável. Estorno da mensalidade devolve período e comissão; pagamento manual e implementação não têm estorno.", onde: "apps/api/src/routes/platformBilling.ts", achados: ["A22"] },
    equipe: { texto: "Toda ação pede senha + código; sempre sobra um Admin; ninguém altera a própria conta. Auditoria imutável.", onde: "apps/api/src/routes/platformTeam.ts; apps/api/src/routes/platformAuditLog.ts" },
    parceiro: { texto: "Criado só pela plataforma; desativar fecha o link de indicação.", onde: "apps/api/src/routes/platformPartners.ts" },
    indicacao: { texto: "Código guardado no navegador por 30 dias, aplicado no cadastro e apagado em seguida: um segundo cadastro no mesmo navegador não herda o parceiro.", onde: "apps/web/features/auth/partnerReferral.ts", achados: ["A25"] },
    recebido: { texto: "Webhook da mensalidade, pagamento manual ou taxa de implantação.", onde: "apps/api/src/lib/partnerCommission.ts" },
    comissao: { texto: "Estorno ou contestação de mensalidade reverte a comissão. Implantação e pagamento manual não têm estorno; na implantação é decisão final do dono.", onde: "apps/api/src/lib/partnerCommission.ts", achados: ["A22"] },
    repasse: { texto: "Trava as comissões em aberto e recusa se o total mudou desde a tela.", onde: "apps/api/src/routes/platformPartners.ts" },
    portal: { texto: "Lojas, comissões e pagamentos; o parceiro só muda o telefone. Parceiro desativado continua entrando (de propósito: as lojas dele seguem gerando comissão). Se o e-mail com o código não sai, a tela diz.", onde: "apps/api/src/routes/partnerPortal.ts", achados: ["A34"] },
    landing: { texto: "Site estático com preços fixos; \"Pedir cotação\" e \"Quero ser parceiro\" não enviam nada (proposta ao sócio).", onde: "apps/landing/site", achados: ["A26"] },
  },
};

const integracoes: Fluxo = {
  id: "integracoes",
  label: "iFood e WhatsApp",
  titulo: "Pedidos de fora e avisos ao cliente",
  resumo: "A integração com o iFood está SUSPENSA: saiu do produto por ora e fica para o futuro (as caixas do iFood mostram o código que existe, fora de uso). Os avisos de WhatsApp ao cliente saem das mudanças de status, só para entrega e retirada pedidas no cardápio online ou reels.",
  model: {
    nodes: [
      { id: "poll", col: 0, row: 0, title: "Eventos do iFood", subtitle: "suspenso · fica para o futuro", metric: "Job", level: "note", icon: "delivery" },
      { id: "criado", col: 1, row: 0, title: "Pedido do iFood", subtitle: "SKU → produto", metric: "Job", level: "note", icon: "plus" },
      { id: "cardapio", col: 0, row: 2, title: "Pedido do cardápio", subtitle: "ou da mesa e do painel", metric: "Cliente", level: "ok", icon: "store" },
      { id: "quadro", col: 2, row: 1, title: "Quadro de pedidos", subtitle: "mudança de status", metric: "Painel", level: "ok", icon: "orders" },
      { id: "volta", col: 3, row: 0, title: "Volta ao iFood", subtitle: "suspenso · fila, 8 tentativas", metric: "Job", level: "note", icon: "arrowUpRight" },
      { id: "whats", col: 3, row: 2, title: "Fila do WhatsApp", subtitle: "até 6 tentativas", metric: "Job", level: "ok", icon: "whatsapp" },
      { id: "cliente", col: 4, row: 2, title: "Cliente avisado", subtitle: "link do pedido", metric: "WhatsApp", level: "ok", icon: "bell" },
    ],
    edges: [
      { from: "poll", to: "criado", kind: "alt" },
      { from: "criado", to: "quadro", kind: "alt" },
      { from: "cardapio", to: "quadro", kind: "main" },
      { from: "quadro", to: "volta", kind: "alt", label: "se iFood" },
      { from: "quadro", to: "whats", kind: "main" },
      { from: "whats", to: "cliente", kind: "main" },
    ],
  },
  detalhes: {
    poll: { texto: "Suspenso. Quando ligado: grava cada evento (o id do iFood é a chave) e confirma o recebimento.", onde: "apps/api/src/jobs/ifood.ts" },
    criado: { texto: "Suspenso. Quando ligado: busca detalhes por até 10 min; se desistir, grava erro e auditoria (\"pedido do iFood não chegou\"), sem aviso em tempo real. Agendado espera a hora de preparo, como o do cardápio.", onde: "apps/api/src/modules/ifood/ifood.events.ts", achados: ["A29"] },
    cardapio: { texto: "Mesmo caminho de criação (orders.create).", onde: "apps/api/src/modules/orders/orders.create.ts" },
    quadro: { texto: "Mudanças de status geram o aviso de WhatsApp. Pedido do iFood (suspenso): cancelar no painel só pede o cancelamento lá; vira cancelado quando o evento volta.", onde: "apps/api/src/modules/orders/orders.service.ts" },
    volta: { texto: "Suspenso. Quando ligado: fila criada na mesma transação da mudança de status; erro 4xx é permanente.", onde: "apps/api/src/modules/ifood/ifood.outbox.ts" },
    whats: { texto: "Só entrega e retirada pedidas pelo cliente no cardápio online ou reels (nunca mesa, painel ou iFood), com Evolution configurado, recurso do plano e telefone fora da lista de não contatar.", onde: "apps/api/src/modules/whatsapp/notifications.ts", achados: ["A4", "A5"] },
    cliente: { texto: "Mensagem com o link do pedido (o token vai no fragmento).", onde: "apps/api/src/lib/orderLink.ts" },
  },
};

export const FLUXOS: readonly Fluxo[] = [operacaoSalao, restauranteCompleto, mapa, pedidoCliente, cicloPedido, pagamento, impressao, caixa, mesa, acesso, assinatura, plataforma, integracoes].map(comNiveis);
