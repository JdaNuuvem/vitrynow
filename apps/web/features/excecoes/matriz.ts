// Matriz central da auditoria de exceções (15/12/2026): quem pode cada ação HOJE (conferido em staffAreas, na máquina de
// estados e nas rotas) e o que a proposta muda. A função do funcionário vale pelas áreas que ela dá
// (packages/shared-types/src/constants.ts); funcionário SEM função recebe todas as áreas, como o gerente, mas só a função Gerente
// escolhida conta como gerente para cancelar e decidir pedido de cancelamento (fase 2, P7).

export type Papel = "dono" | "gerente" | "caixa" | "garcom" | "cozinha" | "entregador" | "cliente";

export const PAPEIS: readonly { id: Papel; label: string; areas: string }[] = [
  { id: "dono", label: "Dono", areas: "tudo" },
  { id: "gerente", label: "Gerente", areas: "todas as áreas" },
  { id: "caixa", label: "Caixa", areas: "Caixa, Pedidos, Mesas" },
  { id: "garcom", label: "Garçom", areas: "Mesas, Pedidos" },
  { id: "cozinha", label: "Cozinha", areas: "Pedidos, Estoque" },
  { id: "entregador", label: "Entregador", areas: "Entregas" },
  { id: "cliente", label: "Cliente", areas: "vitrine e QR da mesa" },
];

/** sim = pode; limite = pode com restrição (ver "limite"); nao = bloqueado; pede/aprova = pede ou decide o pedido de cancelamento
 * (existe desde a fase 2, P7; nas outras ações ainda é proposta); inexistente = ninguém (não existe). */
export type Acesso = "sim" | "limite" | "nao" | "pede" | "aprova" | "inexistente";

export const ACESSO_LABEL: Record<Acesso, string> = {
  sim: "Pode",
  limite: "Com limite",
  nao: "Não",
  pede: "Pede",
  aprova: "Aprova",
  inexistente: "Não existe",
};

export type Grupo = "Pedido" | "Item" | "Mesa e conta" | "Cozinha e impressão" | "Cardápio" | "Entrega" | "Caixa";

export type Acao = {
  id: string;
  grupo: Grupo;
  acao: string;
  /** Em que estados do pedido (ou da mesa) a ação vale. */
  estados: string;
  /** Área que o funcionário precisa ter (staffAreas). */
  area: string;
  hoje: Record<Papel, Acesso>;
  limite?: string;
  /** O que fica registrado hoje. */
  registro: string;
  /** Quem fica sabendo hoje. */
  avisa: string;
  falhas: readonly string[];
  propostas: readonly string[];
  /** Só os papéis que mudam na proposta. */
  proposto?: Partial<Record<Papel, Acesso>>;
  propostoTexto?: string;
};

const TODOS = (a: Acesso): Record<Papel, Acesso> => ({ dono: a, gerente: a, caixa: a, garcom: a, cozinha: a, entregador: a, cliente: a });
const EQUIPE_PEDIDOS = (a: Acesso, dono: Acesso = "sim"): Record<Papel, Acesso> =>
  ({ dono, gerente: a, caixa: a, garcom: a, cozinha: a, entregador: "nao", cliente: "nao" });
const EQUIPE_MESAS = (a: Acesso, dono: Acesso = "sim"): Record<Papel, Acesso> =>
  ({ dono, gerente: a, caixa: a, garcom: a, cozinha: "nao", entregador: "nao", cliente: "nao" });

export const ACOES: readonly Acao[] = [
  {
    id: "lancar", grupo: "Pedido", acao: "Lançar pedido", estados: "novo", area: "Pedidos ou Mesas",
    hoje: { ...EQUIPE_PEDIDOS("sim"), cliente: "sim" },
    registro: "Histórico do pedido (criado por quem e quando)",
    avisa: "Tempo real do painel; tíquete da cozinha; Modo cozinha",
    falhas: ["E4", "E10"], propostas: ["P3", "P12"],
    propostoTexto: "Mesma regra de esgotado e de pedido único em todos os canais. Esgotado aplicado em 15/12/2026 (P12): vitrine, QR e Salão recusam; o balcão pede \"Lançar mesmo assim\".",
  },
  {
    id: "avancar", grupo: "Pedido", acao: "Avançar status (aceitar, preparo, pronto, entregue)", estados: "de Pendente até Concluído", area: "Pedidos ou Mesas",
    hoje: EQUIPE_PEDIDOS("sim"),
    registro: "Histórico do pedido; sem auditoria",
    avisa: "Tempo real do painel; Modo cozinha e Modo garçom",
    falhas: ["E8"], propostas: ["P1"],
  },
  {
    id: "desfazer", grupo: "Pedido", acao: "Desfazer o último passo", estados: "fora de Concluído e Cancelado", area: "Pedidos ou Mesas",
    hoje: EQUIPE_PEDIDOS("limite"), limite: "Funcionário até 2 minutos depois do passo; dono sem prazo. Sem motivo.",
    registro: "Histórico e auditoria \"order.undo\", sem motivo",
    avisa: "Só o painel (iFood, WhatsApp e impressora não sabem)",
    falhas: ["E7"], propostas: ["P2"],
    propostoTexto: "Motivo obrigatório e aviso à cozinha quando o pedido volta de Em preparo.",
  },
  {
    id: "cancelar-antes", grupo: "Pedido", acao: "Cancelar pedido antes do preparo", estados: "Pendente ou Aceito", area: "Pedidos ou Mesas",
    hoje: { ...EQUIPE_PEDIDOS("limite"), cliente: "limite" },
    limite: "Funcionário: só sem pagamento online. Cliente: só Pendente, pela vitrine (pelo QR não).",
    registro: "Histórico com motivo; auditoria sem o texto do motivo (pode se perder)",
    avisa: "Tempo real; WhatsApp; iFood; tíquete de cancelamento só no modo fila",
    falhas: ["E3", "E8", "E17"], propostas: ["P4", "P1", "P11"],
    propostoTexto: "Não muda: a cozinha continua cancelando antes do preparo (D2). O aviso à cozinha foi feito na fase 1.",
  },
  {
    id: "cancelar-preparo", grupo: "Pedido", acao: "Cancelar pedido em preparo ou pronto", estados: "Em preparo, Pronto, Saiu para entrega", area: "Pedidos ou Mesas",
    hoje: { ...EQUIPE_PEDIDOS("pede"), gerente: "limite", cliente: "nao" },
    limite: "Gerente (função Gerente escolhida): cancela, menos pedido pago online (o estorno é do dono).",
    registro: "Histórico com motivo e \"já preparado\"; o pedido de cancelamento guarda quem pediu, a resposta da cozinha e a decisão",
    avisa: "Tempo real; WhatsApp; iFood; tíquete de cancelamento só no modo fila",
    falhas: ["E5", "E3"], propostas: ["P7", "P4"],
    propostoTexto: "Aplicada em 15/12/2026 (P7, D1): o funcionário pede com motivo; o dono ou o gerente cancela ou recusa. O cliente do QR não pede (D5).",
  },
  {
    id: "cancelar-pago", grupo: "Pedido", acao: "Cancelar pedido pago online", estados: "fora de Concluído e Cancelado", area: "Pedidos ou Mesas",
    hoje: EQUIPE_PEDIDOS("nao", "limite"), limite: "Só o dono, com código de segurança; o estorno passa pelo provedor.",
    registro: "Histórico com motivo; auditoria do estorno",
    avisa: "Tempo real; WhatsApp; iFood; provedor de pagamento",
    falhas: ["E16"], propostas: ["P16"],
    propostoTexto: "Aplicada em 15/12/2026 (P16) para o pago à mão: dinheiro no caixa aberto vira devolução no caixa; maquininha, Pix pela chave e vale ficam como \"devolver ao cliente\" no pedido e na auditoria.",
  },
  {
    id: "pedir-cancelamento", grupo: "Pedido", acao: "Pedir cancelamento (sem cancelar)", estados: "fora de Concluído e Cancelado, sem estorno em curso", area: "Pedidos ou Mesas",
    hoje: { ...EQUIPE_PEDIDOS("pede", "aprova"), gerente: "aprova" },
    registro: "Pedido de cancelamento (quem pediu, motivo, resposta da cozinha, decisão) na linha do tempo; auditoria só com códigos",
    avisa: "Tempo real: faixa no cartão, aviso no quadro para o dono e o gerente, cartão no Modo cozinha",
    falhas: ["E5"], propostas: ["P7"],
    propostoTexto: "Aplicada em 15/12/2026 (P7): pede quem não pode cancelar; a cozinha responde \"Já preparado\" ou \"Ainda não começou\"; o dono ou o gerente (D1) cancela ou recusa com motivo. O cliente do QR não pede (D5). Ficou para depois: o aviso no Salão 3D; o entregador não pede (não tem a área Pedidos).",
  },
  {
    id: "item", grupo: "Item", acao: "Cancelar ou corrigir um item", estados: "aberto, antes de sair para entrega; sem iFood, cupom, pagamento ou mesa recebida", area: "Pedidos ou Mesas",
    hoje: { dono: "sim", gerente: "sim", caixa: "limite", garcom: "limite", cozinha: "limite", entregador: "nao", cliente: "nao" },
    limite: "Funcionário cancela item só antes do preparo (depois, o dono ou o gerente); acrescentar, qualquer um. Com motivo. Último item: cancela-se o pedido.",
    registro: "Item riscado com quem, quando e motivo; linha do tempo; auditoria só com códigos",
    avisa: "Tempo real; item riscado no Modo cozinha; tíquete de ALTERAÇÃO (fila) quando a cozinha já tinha o pedido",
    falhas: ["E1"], propostas: ["P6", "P7"],
    proposto: { dono: "sim", gerente: "sim", caixa: "pede", garcom: "pede", cozinha: "pede" },
    propostoTexto: "Aplicada em 15/12/2026 (P6): antes do preparo a equipe cancela o item direto; depois, o dono e o gerente. Corrigir = cancelar o item e acrescentar o certo no mesmo pedido. O item fica riscado, nunca apagado; sai tíquete de ALTERAÇÃO. Item já feito vira desperdício (D6). Ficou para depois: o pedido de cancelamento de um item só (hoje a equipe em preparo pede o do pedido).",
  },
  {
    id: "transferir", grupo: "Mesa e conta", acao: "Transferir pedido para outra mesa", estados: "conta não recebida", area: "Mesas",
    hoje: { ...TODOS("nao"), dono: "sim", gerente: "sim", caixa: "sim", garcom: "sim" },
    registro: "Histórico do pedido (de qual mesa para qual, quem, motivo) e auditoria só com códigos",
    avisa: "Tempo real das duas mesas e do pedido; tíquete MESA ALTERADA na fila (no modo antigo, a tela pede para avisar a cozinha)",
    falhas: ["E6"], propostas: ["P9"],
    propostoTexto: "Aplicada em 15/12/2026 (P9) para o pedido inteiro, em Mesas. Falta: mover um item só e o botão no Salão e no Modo garçom.",
  },
  {
    id: "juntar", grupo: "Mesa e conta", acao: "Juntar e separar mesas", estados: "conta aberta", area: "Mesas",
    hoje: EQUIPE_MESAS("sim"),
    registro: "Auditoria, sem motivo",
    avisa: "Tempo real de mesa (Salão e Mesas)",
    falhas: ["E19"], propostas: ["P2"],
  },
  {
    id: "garcom", grupo: "Mesa e conta", acao: "Trocar o garçom da mesa", estados: "qualquer", area: "Mesas",
    hoje: EQUIPE_MESAS("limite"), limite: "Funcionário só assume a mesa ou larga a dele; o dono escolhe qualquer pessoa. Só no Salão 3D.",
    registro: "Auditoria com o novo garçom (sem o anterior)",
    avisa: "Tempo real de mesa; Modo garçom",
    falhas: ["E18"], propostas: ["P18"],
  },
  {
    id: "receber", grupo: "Mesa e conta", acao: "Receber a mesa (com desconto)", estados: "conta aberta", area: "Mesas ou Caixa",
    hoje: EQUIPE_MESAS("limite"), limite: "Desconto do funcionário até o % que o dono define. Dinheiro exige caixa aberto.",
    registro: "Recebimento imutável com quem recebeu; desconto sem motivo",
    avisa: "Tempo real de pedido e de mesa",
    falhas: ["E14", "E19", "E20"], propostas: ["P15", "P2", "P17"],
    propostoTexto: "Desconto com motivo; receber parte da conta; aviso de prato ainda pendente.",
  },
  {
    id: "estornar", grupo: "Mesa e conta", acao: "Estornar recebimento e reabrir a mesa", estados: "mesa recebida", area: "Mesas ou Caixa",
    hoje: { ...TODOS("nao"), dono: "limite" },
    limite: "Só o dono, com código de segurança e motivo; a tela mostra os recebimentos das últimas 24 h; com dinheiro, exige caixa aberto.",
    registro: "Recebimento marcado como estornado (quando, quem, motivo), nunca apagado; devolução no caixa; auditoria com o que devolver",
    avisa: "Tempo real de pedido e de mesa",
    falhas: ["E2"], propostas: ["P8"],
    proposto: { gerente: "pede", caixa: "pede" },
    propostoTexto: "Aplicada em 15/12/2026 (P8) para o dono. Falta: gerente e caixa pedirem o estorno ao dono.",
  },
  {
    id: "entrega-mesa", grupo: "Entrega", acao: "Desfazer \"Entregue na mesa\" ou refazer o prato", estados: "Pronto ou Concluído, conta aberta", area: "Pedidos",
    hoje: { ...TODOS("nao"), dono: "limite", gerente: "limite" },
    limite: "Desfazer a entrega: só nos primeiros 15 min, sempre com motivo (depois, nem o dono). Refazer prato: pedido de mesa Pronto ou Entregue, conta aberta, com motivo.",
    registro: "Linha do tempo do pedido (desfeito ou refazer, quem, motivo, pratos) e auditoria só com códigos",
    avisa: "Tempo real do pedido; REFAZER no Modo cozinha e tíquete REFAZER na fila",
    falhas: ["E9"], propostas: ["P10"],
    proposto: { garcom: "pede", caixa: "pede" },
    propostoTexto: "Aplicada em 15/12/2026 (P10) para o dono e o gerente. Falta: garçom e caixa pedirem pela tela.",
  },
  {
    id: "ocorrencia", grupo: "Entrega", acao: "Registrar ocorrência de entrega (delivery)", estados: "Saiu para entrega", area: "Pedidos ou Entregas",
    hoje: { ...EQUIPE_PEDIDOS("sim"), entregador: "sim" },
    registro: "Texto no pedido; \"resolver\" apaga; sem auditoria",
    avisa: "Tempo real de pedido",
    falhas: ["E25"], propostas: ["P18"],
  },
  {
    id: "esgotar", grupo: "Cardápio", acao: "Marcar produto esgotado", estados: "qualquer", area: "Cardápio, Pedidos ou Estoque",
    hoje: EQUIPE_PEDIDOS("sim"),
    registro: "Auditoria",
    avisa: "Cardápio do servidor; telas abertas do cliente conferem a cada 60 s (P12)",
    falhas: ["E10", "E11"], propostas: ["P12"],
    propostoTexto: "Aplicada em 15/12/2026 (P12): além do manual, o estoque zerado de um insumo acompanhado esgota sozinho, sem ninguém marcar; pedido ainda não aceito com o produto ganha o aviso \"Esgotado\".",
  },
  {
    id: "reimprimir", grupo: "Cozinha e impressão", acao: "Reimprimir tíquete (2ª via)", estados: "pedido aceito, não cancelado", area: "Pedidos ou Mesas",
    hoje: EQUIPE_PEDIDOS("limite"), limite: "Funcionário só até 24 h; até 10 vias por pedido; só no modo fila. Falha definitiva só volta por 2ª via.",
    registro: "Tíquete numerado na fila e rastro estrito do acesso ao contato",
    avisa: "Programa da impressora",
    falhas: ["E12"], propostas: ["P13"],
  },
  {
    id: "caixa", grupo: "Caixa", acao: "Abrir, fechar, sangria e suprimento", estados: "caixa aberto", area: "Caixa",
    hoje: { dono: "sim", gerente: "sim", caixa: "sim", garcom: "nao", cozinha: "nao", entregador: "nao", cliente: "nao" },
    limite: "Diferença no fechamento acima de R$ 5 exige motivo.",
    registro: "Auditoria estrita (não se perde)",
    avisa: "Tempo real do caixa; alerta de diferença sem tela que mostre",
    falhas: ["E16", "E21"], propostas: ["P16", "P5"],
  },
];

/** Linha da proposta: o acesso de hoje com o que a proposta muda por cima. Na proposta a ação passa a existir, então quem
 * ela não cita fica "Não" (e não "Não existe"). */
export const acessoProposto = (acao: Acao): Record<Papel, Acesso> => {
  const base = Object.fromEntries(Object.entries(acao.hoje).map(([p, a]) => [p, a === "inexistente" ? "nao" : a])) as Record<Papel, Acesso>;
  return { ...base, ...acao.proposto };
};

export type EstadoPedido = {
  id: string;
  label: string;
  avancar: string;
  desfazer: string;
  funcionarioCancela: string;
  donoCancela: string;
  clienteCancela: string;
  proposta: string;
};

/** O que cada estado do pedido permite hoje (máquina de estados) e o que a proposta acrescenta. */
export const ESTADOS: readonly EstadoPedido[] = [
  { id: "PENDENTE", label: "Pendente", avancar: "Aceitar", desfazer: "—", funcionarioCancela: "Sim, sem pagamento online", donoCancela: "Sim",
    clienteCancela: "Sim, pela vitrine", proposta: "Corrigir item direto" },
  { id: "CONFIRMADO", label: "Aceito", avancar: "Em preparo", desfazer: "Volta a Pendente e devolve o estoque", funcionarioCancela: "Sim, sem pagamento online",
    donoCancela: "Sim", clienteCancela: "Não", proposta: "Corrigir item direto; tíquete de ALTERAÇÃO" },
  { id: "EM_PREPARO", label: "Em preparo", avancar: "Pronto", desfazer: "Volta a Aceito", funcionarioCancela: "Pede (o gerente cancela, menos pago online)", donoCancela: "Sim, com \"já preparado\"",
    clienteCancela: "Não", proposta: "Alteração de item; a cozinha responde (o pedido de cancelamento já existe, fase 2)" },
  { id: "PRONTO", label: "Pronto", avancar: "Saiu para entrega ou Concluído", desfazer: "Volta a Em preparo", funcionarioCancela: "Pede (o gerente cancela, menos pago online)",
    donoCancela: "Sim, com \"já preparado\"", clienteCancela: "Não", proposta: "Item já preparado vira desperdício (D6, com P6)" },
  { id: "SAIU_PARA_ENTREGA", label: "Saiu para entrega", avancar: "Concluído", desfazer: "Volta a Pronto", funcionarioCancela: "Pede (o gerente cancela, menos pago online)",
    donoCancela: "Sim", clienteCancela: "Não", proposta: "Ocorrência com histórico (não apaga ao resolver)" },
  { id: "CONCLUIDO", label: "Concluído", avancar: "— (final)", desfazer: "Não", funcionarioCancela: "Não", donoCancela: "Não",
    clienteCancela: "Não", proposta: "Desfazer entrega (dono ou gerente, janela curta) ou estorno" },
  { id: "CANCELADO", label: "Cancelado", avancar: "— (final)", desfazer: "Não", funcionarioCancela: "—", donoCancela: "—",
    clienteCancela: "—", proposta: "Nunca reabre: lança-se um pedido novo ligado ao antigo" },
];

/** Decisões do dono (respondidas em 15/12/2026). `efeito` diz o que a resposta muda e em que fase. */
export const DECISOES: readonly { id: string; pergunta: string; resposta: string; efeito: string }[] = [
  { id: "D1", pergunta: "Quem aprova pedido de cancelamento: só o dono ou também o gerente?", resposta: "O gerente também.",
    efeito: "Aplicada em 15/12/2026 (P7): dono e gerente decidem o pedido de cancelamento; o gerente também cancela direto, menos pedido pago online." },
  { id: "D2", pergunta: "A cozinha pode cancelar sozinha antes do preparo (hoje pode, pela área Pedidos)?", resposta: "Pode.",
    efeito: "Aplicada em 15/12/2026: a cozinha segue cancelando Pendente ou Aceito sem pagamento online; em preparo, pede (P7)." },
  { id: "D3", pergunta: "O modo de impressão padrão passa a ser fila (QUEUE)?", resposta: "Sim, fila.",
    efeito: "Aplicada em 15/12/2026: loja nova já nasce na fila; loja antiga troca na tela Impressoras." },
  { id: "D4", pergunta: "Estoque zerado esgota o produto sozinho?", resposta: "Esgota sozinho.",
    efeito: "Aplicada em 15/12/2026 (P12): insumo acompanhado (com compra ou contagem) que zera esgota o produto sozinho; o Cardápio do painel mostra \"Sem estoque\" e o pedido ainda não aceito, \"Esgotado\"." },
  { id: "D5", pergunta: "O cliente do QR da mesa pode pedir cancelamento pelo celular?", resposta: "Não pode.",
    efeito: "Aplicada em 15/12/2026 (P7): só a equipe pede cancelamento (não há rota pública); o cliente da mesa fala com o garçom." },
  { id: "D6", pergunta: "Item já preparado e cancelado: cobra, dá cortesia ou só lança como desperdício?", resposta: "Desperdício.",
    efeito: "Aplicada em 15/12/2026: no pedido (P7), a folha já vem marcada como desperdício quando a cozinha disse \"Já preparado\"; no item (P6), a folha de cancelar item tem \"O item já foi feito\": os insumos não voltam e contam como desperdício." },
];
