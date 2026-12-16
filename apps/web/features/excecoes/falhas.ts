import type { Gravidade } from "@/features/fluxos/achados";

// Auditoria de exceções da operação (15/12/2026). FONTE ÚNICA das falhas (E) e das propostas (P): a página /dev/excecoes e
// docs/AUDITORIA-EXCECOES.md apontam para cá. As falhas descrevem o sistema ANTES da fase 1; a fase 1 foi aplicada em 15/12/2026
// (campo `aplicada` das propostas). O dono respondeu D1–D6 em 15/12/2026 (matriz.ts) e a fase 2 foi aplicada no mesmo dia (P6, P7,
// P8, P9, P10, P12, P16 e a P11 em parte); a fase 3 espera o sinal.
// "conferido" = aberto no código e confirmado; "leitura" = saiu da varredura do código e ainda precisa ser confirmado.

export type Falha = {
  id: string;
  titulo: string;
  efeito: string;
  onde: string;
  gravidade: Gravidade;
  verificacao: "conferido" | "leitura";
  /** Qual das 5 regras do dono ela fere (1 a 5). */
  regras: readonly number[];
};

export const REGRAS: Record<number, string> = {
  1: "Nunca excluir em silêncio pedidos ou itens já registrados",
  2: "Toda alteração ou cancelamento guarda histórico: quem, data, hora e justificativa",
  3: "Separar o pedido de cancelamento do cancelamento confirmado",
  4: "Evitar pedidos duplicados e diferenças entre módulos",
  5: "Salão 3D, balcão, tela da cozinha, impressoras e cardápio digital sincronizados",
};

export const FALHAS: readonly Falha[] = [
  { id: "E1", gravidade: "alta", verificacao: "conferido", regras: [1, 2, 4],
    titulo: "Não dá para corrigir nem cancelar um item",
    efeito: "O item do pedido não tem estado (ativo/cancelado) e nenhuma rota muda produto ou quantidade. Produto ou quantidade errados obrigam a cancelar o pedido inteiro e lançar outro, sem ligação entre os dois; a cozinha recebe um cancelamento e um tíquete novo.",
    onde: "packages/db/prisma/schema.prisma; apps/api/src/modules/orders/orders.service.ts" },
  { id: "E2", gravidade: "alta", verificacao: "conferido", regras: [2, 4],
    titulo: "Mesa recebida por engano não tem volta",
    efeito: "O recebimento é imutável (o próprio schema diz \"correção = estorno registrado, P2\") e não existe rota de estorno. Um pedido de mesa já recebido não pode ser cancelado (409). O valor fica para sempre no caixa e nos relatórios.",
    onde: "packages/db/prisma/schema.prisma; apps/api/src/routes/tables.ts" },
  { id: "E3", gravidade: "alta", verificacao: "conferido", regras: [5],
    titulo: "No modo de impressão padrão, a cozinha não fica sabendo do cancelamento",
    efeito: "O modo padrão da loja é LEGACY: o tíquete de cancelamento só existe no modo fila (QUEUE). A faixa \"Avise a cozinha\" do painel depende de order.printMode, que a API não envia, então nunca aparece. No Modo cozinha o pedido cancelado só some da tela.",
    onde: "apps/web/features/pedidos/orderActions.ts:93; apps/api/src/modules/orders/orders.view.ts; apps/api/src/modules/printJobs/printJobs.queue.ts" },
  { id: "E4", gravidade: "alta", verificacao: "conferido", regras: [4],
    titulo: "Pedido pelo QR da mesa pode duplicar",
    efeito: "A rota do QR não usa chave de idempotência (a vitrine e o balcão usam). Depois de uma falha de rede, a tela pede para conferir \"Meus pedidos\", mas recarregar a página e enviar de novo cria outro pedido igual. Só há limite de envios por minuto.",
    onde: "apps/api/src/routes/tables.ts; apps/web/features/operacao/MesaCardapioPage.tsx" },
  { id: "E5", gravidade: "media", verificacao: "conferido", regras: [3],
    titulo: "Não existe pedido de cancelamento",
    efeito: "O cancelamento é sempre direto. O funcionário bloqueado (pedido em preparo, só o dono cancela) não tem como pedir ao dono, e a tentativa não fica registrada. O cliente da mesa não pode cancelar nem pedir. Só o iFood tem um \"cancelamento pedido\", sem estado visível no pedido.",
    onde: "apps/api/src/lib/orderStateMachine.ts; apps/api/src/modules/orders/orders.service.ts" },
  { id: "E6", gravidade: "media", verificacao: "leitura", regras: [2, 4],
    titulo: "Não dá para transferir pedido entre mesas",
    efeito: "A mesa do pedido só é gravada na criação. A saída hoje é juntar as mesas (soma as contas, mas cada pedido continua na mesa de origem) ou cancelar e lançar de novo (tíquete novo na cozinha e histórico sem o \"movido de A para B\").",
    onde: "apps/api/src/routes/tables.ts; apps/api/src/routes/manualOrders.ts" },
  { id: "E7", gravidade: "media", verificacao: "conferido", regras: [2, 5],
    titulo: "Desfazer não pede motivo nem avisa os outros módulos",
    efeito: "Desfazer volta o último passo (funcionário até 2 min, dono sem prazo), grava histórico e auditoria sem justificativa e só avisa o painel: iFood, WhatsApp e impressora não ficam sabendo.",
    onde: "apps/api/src/modules/orders/orders.service.ts; apps/api/src/lib/orderStateMachine.ts" },
  { id: "E8", gravidade: "media", verificacao: "conferido", regras: [2],
    titulo: "Auditoria da operação pode se perder e é incompleta",
    efeito: "A auditoria de pedidos e mesas é gravada \"dispara e esquece\": se falhar, some sem rastro (só o caixa e dados pessoais usam a gravação estrita). A auditoria do cancelamento não guarda o texto do motivo nem o \"já preparado\". Avançar status não gera auditoria (só histórico). A tela de auditoria mostra só os últimos 200 registros.",
    onde: "apps/api/src/lib/audit.ts; apps/api/src/modules/audit/audit.routes.ts" },
  { id: "E9", gravidade: "media", verificacao: "conferido", regras: [2],
    titulo: "\"Entregue na mesa\" por engano não tem volta",
    efeito: "Concluído é estado final: ninguém desfaz, nem o dono. Não há como registrar \"prato foi para a mesa errada\" ou \"prato faltou\" e mandar refazer.",
    onde: "apps/api/src/modules/orders/orders.service.ts; apps/api/src/lib/orderStateMachine.ts" },
  { id: "E10", gravidade: "media", verificacao: "conferido", regras: [4, 5],
    titulo: "Produto esgotado: cada canal com uma regra",
    efeito: "Vitrine e QR recusam produto esgotado; o balcão aceita (só recusa produto inativo); o Salão 3D bloqueia só no navegador; o iFood não confere. Pedido já aceito quando o produto acaba não gera aviso a ninguém.",
    onde: "apps/api/src/routes/manualOrders.ts:90; apps/api/src/routes/tables.ts; apps/web/features/salao/SalaoExtras.tsx" },
  { id: "E11", gravidade: "media", verificacao: "leitura", regras: [5],
    titulo: "Cardápio digital aberto não atualiza sozinho",
    efeito: "O cliente com o cardápio aberto só descobre que o produto esgotou ao enviar o pedido (a tela então recarrega o cardápio). Não há aviso em tempo real para o cliente.",
    onde: "apps/web/features/operacao/MesaCardapioPage.tsx; apps/api/src/plugins/menuRevalidation.ts" },
  { id: "E12", gravidade: "media", verificacao: "leitura", regras: [5],
    titulo: "Falha de impressão não chega a quem está operando",
    efeito: "Os eventos de tíquete falho, tíquete parado e impressora sem resposta são publicados, mas nenhuma tela os escuta. Os alertas de impressora são só do dono; a fila de impressão não atualiza sozinha; um tíquete FAILED só volta por 2ª via. O quadro e o Modo cozinha não mostram se o pedido foi impresso.",
    onde: "apps/web/features/impressoras/PrintQueuePage.tsx; apps/api/src/jobs/queueWatch.ts; apps/api/src/modules/printJobs/printJobs.service.ts" },
  { id: "E13", gravidade: "media", verificacao: "leitura", regras: [5],
    titulo: "Sem aviso de conexão caída no painel",
    efeito: "Quadro de Pedidos, Modo cozinha e Salão 3D não mostram quando o tempo real caiu: depois da primeira carga, uma falha só mantém a lista antiga. O painel tenta de novo a cada 30 s, mas ninguém fica sabendo que a tela pode estar desatualizada. Não existe fila offline.",
    onde: "apps/web/core/gateways/http/WebSocketRealtimeGateway.ts; apps/web/features/pedidos/hooks/usePedidos.ts" },
  { id: "E14", gravidade: "media", verificacao: "conferido", regras: [4, 5],
    titulo: "Mesa recebida aparece \"Livre\" com pratos ainda na cozinha",
    efeito: "Receber a mesa não confere se os pedidos foram entregues. Depois do recebimento a mesa fica Livre no Salão e em Mesas, enquanto a cozinha ainda prepara e o garçom ainda tem prato para servir.",
    onde: "apps/api/src/routes/tables.ts" },
  { id: "E15", gravidade: "media", verificacao: "conferido", regras: [4],
    titulo: "Botão Cancelar liberado em pedido que não pode ser cancelado",
    efeito: "Os bloqueios \"mesa já recebida\" e \"caixa já fechado\" estão declarados mas não são calculados: o botão aparece e o clique falha com erro.",
    onde: "apps/api/src/lib/orderStateMachine.ts" },
  { id: "E16", gravidade: "media", verificacao: "leitura", regras: [2, 4],
    titulo: "Cancelar pedido já pago com o caixa aberto não registra devolução",
    efeito: "Um pedido do balcão pago em dinheiro e cancelado com o caixa aberto some do esperado sem movimento de devolução. Cartão e Pix pela chave cancelados também não deixam registro de que o dinheiro voltou ao cliente.",
    onde: "apps/api/src/lib/saleLines.ts; apps/api/src/modules/orders/orders.service.ts" },
  { id: "E17", gravidade: "media", verificacao: "conferido", regras: [2],
    titulo: "Permissões grossas e sem hierarquia entre funções",
    efeito: "A área Pedidos libera aceitar, cancelar, lançar, confirmar Pix e pausar a loja: a Cozinha e o Garçom fazem tudo isso. O Gerente tem os mesmos limites de cancelamento que o Garçom (só o dono cancela em preparo). Funcionário sem função cadastrada recebe todas as áreas.",
    onde: "apps/api/src/lib/staffAreas.ts; packages/shared-types/src/constants.ts; apps/api/src/plugins/auth.ts:113-114" },
  { id: "E18", gravidade: "baixa", verificacao: "leitura", regras: [2],
    titulo: "Trocar o garçom só no Salão 3D e sem o garçom anterior no registro",
    efeito: "A troca existe só no Salão 3D (plano PRO); a tela Mesas não tem. A auditoria grava o novo garçom, não o anterior nem motivo. Em mesas juntas, grava só na mesa principal.",
    onde: "apps/api/src/routes/tables.ts; apps/web/features/salao/SalaoExtras.tsx" },
  { id: "E19", gravidade: "baixa", verificacao: "leitura", regras: [2],
    titulo: "Desconto na mesa, juntar e separar sem motivo",
    efeito: "O desconto ao receber a mesa (limitado para funcionário) não pede motivo, ao contrário do pedido do balcão. Juntar e separar mesas também não.",
    onde: "apps/api/src/routes/tables.ts; apps/api/src/routes/manualOrders.ts" },
  { id: "E20", gravidade: "baixa", verificacao: "leitura", regras: [4],
    titulo: "Dividir a conta é só uma calculadora",
    efeito: "A tela divide igual ou por valores e aceita até 10 formas de pagamento, mas o recebimento leva sempre a conta inteira: não dá para receber só parte (uma pessoa ou um pedido) e deixar o resto aberto.",
    onde: "apps/web/features/operacao/splitBill.ts; apps/api/src/routes/tables.ts" },
  { id: "E21", gravidade: "baixa", verificacao: "conferido", regras: [4],
    titulo: "Alertas que nenhuma tela mostra",
    efeito: "\"Conciliação necessária\" (pagamento online) chega ao painel no detalhe do pedido, mas nenhum componente mostra. O alerta de diferença de caixa acima da tolerância é publicado e nenhuma tela escuta.",
    onde: "apps/web/core/domain/orderDetail.ts; apps/api/src/routes/cashier.ts" },
  { id: "E22", gravidade: "baixa", verificacao: "leitura", regras: [5],
    titulo: "Sem conta impressa da mesa",
    efeito: "Fechar a mesa não imprime nada: não há pré-conta nem comprovante da mesa para conferir com o cliente.",
    onde: "packages/db/prisma/schema.prisma; apps/api/src/routes/tables.ts" },
  { id: "E23", gravidade: "media", verificacao: "leitura", regras: [4],
    titulo: "Vitrine pode duplicar se a página for recarregada",
    efeito: "A vitrine usa chave de idempotência, mas guardada só na memória da página: recarregar depois de uma falha de rede gera chave nova e o pedido pode sair duas vezes (o balcão guarda a chave na sessão e não tem esse problema).",
    onde: "apps/web/features/loja/orderAttempt.ts" },
  { id: "E24", gravidade: "baixa", verificacao: "leitura", regras: [2],
    titulo: "Detalhe do pedido sem linha do tempo completa",
    efeito: "O detalhe mostra o papel de quem cancelou (Dono/Funcionário), não a pessoa, e só as últimas linhas do histórico. Não há uma linha do tempo do pedido com quem fez cada passo.",
    onde: "apps/web/features/pedidos/detail" },
  { id: "E25", gravidade: "baixa", verificacao: "leitura", regras: [2],
    titulo: "Ocorrência de entrega some ao resolver",
    efeito: "A ocorrência de entrega (delivery) é texto livre, não gera auditoria e \"resolver\" apaga o texto; o rastro fica só no histórico do entregador.",
    onde: "apps/api/src/routes/deliveries.ts" },
];

export type Proposta = {
  id: string;
  fase: 1 | 2 | 3;
  titulo: string;
  descricao: string;
  resolve: readonly string[];
  /** O que foi feito, quando a proposta já está no código (e onde ficou diferente do proposto). */
  aplicada?: string;
};

export const FASE_LABEL: Record<Proposta["fase"], string> = {
  1: "Fase 1: base (sem tela nova grande)",
  2: "Fase 2: fluxos novos de correção",
  3: "Fase 3: acabamento",
};

export const PROPOSTAS: readonly Proposta[] = [
  { id: "P1", fase: 1, resolve: ["E8", "E24"], titulo: "Registro de exceções que não se perde",
    descricao: "Auditoria estrita (na mesma transação) para cancelar, desfazer, receber, juntar, separar, trocar garçom e desconto; guardar sempre quem, quando, motivo (código + texto) e o \"já preparado\". Linha do tempo completa no detalhe do pedido, com o nome da pessoa.",
    aplicada: "15/12/2026: cancelar, desfazer, receber, juntar, separar e trocar garçom gravam a auditoria na mesma transação (o garçom anterior também). Linha do tempo no detalhe do pedido, com o nome ou o papel (nunca o e-mail). Juntar e separar não pedem motivo (rotina)." },
  { id: "P2", fase: 1, resolve: ["E7", "E19"], titulo: "Motivo obrigatório onde falta",
    descricao: "Desfazer, desconto na mesa, juntar e separar pedem motivo (lista curta + texto). Desfazer avisa iFood e impressora quando o passo desfeito já tinha saído.",
    aplicada: "15/12/2026: desfazer pede motivo (lista fechada; \"Outro\" com texto). Dentro da janela, o \"Desfazer\" do aviso usa \"Toque errado\"; fora dela o motivo é obrigatório. Desconto da mesa pede motivo da mesma lista do balcão, gravado só como código na auditoria. Não feito: desfazer não avisa o iFood (não há como desconfirmar lá) nem a impressora; juntar e separar não pedem motivo (rotina, mas ficam auditados)." },
  { id: "P3", fase: 1, resolve: ["E4", "E23"], titulo: "Pedido nunca sai duas vezes",
    descricao: "Chave de idempotência no pedido pelo QR (como o balcão faz, guardada na sessão do navegador) e a chave da vitrine guardada na sessão. Mesmo pedido reenviado devolve o pedido já criado.",
    aplicada: "15/12/2026: a rota do QR aceita chave de idempotência; vitrine e QR guardam a chave na aba (sobrevive a recarregar)." },
  { id: "P4", fase: 1, resolve: ["E3"], titulo: "A cozinha sempre fica sabendo do cancelamento",
    descricao: "Tíquete de cancelamento também no modo LEGACY (ou adotar o modo fila como padrão), a API envia o modo de impressão no pedido para a faixa \"Avise a cozinha\" aparecer, e o Modo cozinha mostra o pedido como CANCELADO por alguns minutos em vez de sumir.",
    aplicada: "15/12/2026: o Modo cozinha mostra por 10 min o cartão CANCELADO (com o motivo) do pedido que estava aceito ou em preparo, apita e some no \"Ok, vi\"; o quadro recebe o modo de impressão e mostra \"Avise a cozinha\" no modo LEGACY. Loja nova já nasce no modo fila (D3), onde o tíquete de cancelamento sai sozinho; o alerta de fila parada só vale para loja com impressora. Ficou para depois: tíquete de cancelamento no LEGACY (lojas antigas que não trocarem de modo)." },
  { id: "P5", fase: 1, resolve: ["E15", "E21"], titulo: "Botões e alertas que dizem a verdade",
    descricao: "Calcular os bloqueios \"mesa já recebida\" e \"caixa fechado\" (botão desabilitado com a explicação) e mostrar os alertas que já existem: conciliação de pagamento e diferença de caixa.",
    aplicada: "15/12/2026: cancelar já vem bloqueado com a explicação quando a mesa foi recebida ou (para o funcionário) o caixa fechou; \"Pagamento para conferir\" no detalhe do pedido; aviso ao dono no quadro quando um caixa fecha com diferença acima da tolerância." },
  { id: "P6", fase: 2, resolve: ["E1"], titulo: "Cancelar e corrigir item, sem apagar",
    descricao: "O item ganha estado (ativo, cancelamento pedido, cancelado) com quem, quando e motivo; nunca é apagado. Corrigir produto ou quantidade = cancelar o item + lançar o certo no mesmo pedido. A cozinha recebe um tíquete de ALTERAÇÃO (o que saiu e o que entrou). A conta soma só os itens ativos.",
    aplicada: "15/12/2026: \"Cancelar item\" e \"Acrescentar item\" no detalhe do pedido, com a regra do cancelamento (a equipe antes do preparo; o dono e o gerente depois; acrescentar, qualquer um da equipe). O item cancelado fica riscado com quem, quando e motivo e sai do total, da conta da mesa e dos relatórios; o total é refeito no servidor. Estoque: volta, ou vira desperdício se \"já foi feito\" (D6); o acrescentado baixa na hora. Na fila de impressão sai o tíquete de ALTERAÇÃO quando a cozinha já tinha o pedido, e o Modo cozinha mostra o item riscado com \"Não preparar\". Não muda: pedido do iFood, com cupom, com pagamento ou de mesa já recebida (cancelar e lançar de novo). Ficou para depois: pedido de cancelamento de UM item (a equipe em preparo pede o do pedido) e o tíquete de alteração no modo antigo de impressão." },
  { id: "P7", fase: 2, resolve: ["E5", "E17"], titulo: "Pedido de cancelamento e aprovação",
    descricao: "Quem não pode cancelar (garçom, caixa, cozinha; o cliente do QR não pede, D5) PEDE: o pedido ou item fica \"cancelamento pedido\", a cozinha vê o aviso e responde \"já preparado\" ou \"não comecei\", e o dono ou o gerente (D1) aprova ou recusa com motivo. Só a aprovação cancela, estorna estoque e avisa o cliente.",
    aplicada: "15/12/2026, por pedido inteiro: \"Pedir cancelamento\" com motivo para quem não pode cancelar; faixa no cartão, aviso no quadro para o dono e o gerente e cartão no Modo cozinha, onde a cozinha responde \"Já preparado\" ou \"Ainda não começou\". Quem decide cancela pela folha normal (já preenchida com o motivo e, se preparado, o desperdício) ou recusa com motivo. Um pedido de cancelamento aberto por vez; concluir o pedido fecha o pedido em aberto. Tudo na linha do tempo; a auditoria guarda só códigos. Por item: com a P6. Ficou para depois: o aviso no Salão 3D." },
  { id: "P8", fase: 2, resolve: ["E2"], titulo: "Estornar o recebimento e reabrir a mesa",
    descricao: "Só o dono, com o código de segurança e motivo: o recebimento fica marcado como estornado (nunca apagado), os pedidos voltam para a conta aberta, o caixa recebe a devolução do dinheiro e os relatórios descontam. Reabrir a mesa é isso.",
    aplicada: "15/12/2026: na conta da mesa, \"Recebimentos recentes\" (últimas 24 h) com \"Estornar e reabrir a conta\" só para o dono, com motivo de uma lista (\"Outro\" pede texto) e o código de segurança. O recebimento fica marcado (quando, quem, motivo), nunca apagado; os pedidos voltam para a conta aberta; o dinheiro sai do caixa aberto como DEVOLUÇÃO (sem caixa aberto, não estorna); cartão, Pix e vale aparecem como \"Devolva ao cliente R$ X\" e ficam na auditoria. O recebimento estornado sai das vendas, do caixa e dos relatórios. Ficou para depois: gerente e caixa pedirem o estorno ao dono; mesas que estavam juntas não se juntam de novo (cada pedido volta à sua mesa); listar as vendas estornadas à parte nos relatórios; marcar \"devolvido\" no cartão ou no Pix (hoje é lembrete)." },
  { id: "P9", fase: 2, resolve: ["E6"], titulo: "Transferir pedido ou item entre mesas",
    descricao: "Mover pedido (ou item) da mesa A para a B com histórico \"movido de A para B\", aviso ao Salão, a Mesas e ao garçom das duas mesas. A cozinha recebe um tíquete curto de MESA ALTERADA se o pedido ainda não foi servido.",
    aplicada: "15/12/2026, pedido inteiro: \"Mudar de mesa\" em cada pedido da conta (Mesas), para quem trabalha em Mesas (dono, gerente, caixa e garçom), com motivo de uma lista (\"Outro\" pede texto). Só pedido de mesa não cancelado, não recebido e não pago; a mesa nova precisa estar ativa. A troca fica no histórico do pedido (\"01 → 05\", quem, motivo) e na auditoria (só códigos); a conta vai junto e as duas mesas se atualizam. Na fila (D3), com o tíquete já impresso e o prato ainda na cozinha, sai o tíquete MESA ALTERADA; no modo antigo a tela pede para avisar a cozinha. Ficou para depois: mover um item só e o botão no Salão e no Modo garçom." },
  { id: "P10", fase: 2, resolve: ["E9"], titulo: "Erro de entrega na mesa",
    descricao: "\"Desfazer entrega\" para dono e gerente, com motivo e janela curta; e a ocorrência \"prato faltou / mesa errada / voltou\" que devolve o prato para a cozinha (refazer) sem cancelar o pedido.",
    aplicada: "15/12/2026: o dono e o gerente desfazem \"Entregue na mesa\" (Concluído volta para Pronto) nos primeiros 15 min, sempre com motivo; depois disso ninguém, nem o dono. \"Refazer prato\" no detalhe do pedido de mesa Pronto ou Entregue (conta aberta), para o dono e o gerente: escolhe os pratos e o motivo; o pedido volta para Em preparo sem cobrar de novo, o Modo cozinha mostra REFAZER e, na fila, sai o tíquete REFAZER; \"o prato feito se perdeu\" lança os insumos como desperdício. Tudo na linha do tempo e na auditoria (só códigos). Ficou para depois: o garçom e o caixa pedirem pela tela." },
  { id: "P11", fase: 2, resolve: ["E17"], titulo: "Permissões por ação, com hierarquia",
    descricao: "A matriz desta auditoria vira a fonte única: cada ação diz quais funções fazem, quais pedem e quem aprova. Ex.: Cozinha avança e cancela antes do preparo (D2), depois só pede, e não pausa a loja; Gerente aprova cancelamento (D1). Funcionário sem função fica sem acesso até o dono escolher.",
    aplicada: "Em parte, 15/12/2026: o gerente (função Gerente escolhida) cancela em qualquer estado aberto, menos pedido pago online, e decide pedido de cancelamento; a cozinha e o resto da equipe cancelam antes do preparo e pedem depois. Funcionário sem função NÃO conta como gerente (só cancela antes do preparo). Ficou para depois: a matriz como fonte única no código, a cozinha não pausar a loja e o funcionário sem função ficar sem acesso (trancaria quem já trabalha assim)." },
  { id: "P12", fase: 2, resolve: ["E10", "E11"], titulo: "Esgotado igual em todos os canais",
    descricao: "Estoque zerado esgota o produto sozinho (D4). A mesma regra no servidor para todos: o balcão e o Salão avisam e pedem confirmação do funcionário; o iFood marca o pedido para conferência. Ao esgotar, os pedidos abertos com o produto ganham um aviso. O cardápio aberto confere a disponibilidade de tempos em tempos.",
    aplicada: "15/12/2026: insumo da ficha técnica que a loja acompanha (já teve compra ou contagem) e chega a zero esgota o produto sozinho na vitrine, no QR, no Salão e no Cardápio do painel (\"Sem estoque: Carne\"); a compra ou a contagem seguinte traz de volta. O esgotado manual continua à parte. O balcão e o \"Acrescentar item\" avisam e pedem \"Lançar mesmo assim\" (fica na auditoria); o Salão bloqueia. Pedido ainda não aceito (inclusive iFood e agendado) com produto que esgotou depois ganha o aviso \"Esgotado: ...\" no quadro e no detalhe; o aceito já baixou o estoque dele. O cardápio aberto do cliente confere a cada 60 s e ao voltar para a aba. Ficou para depois: a ficha de uma opção (adicional) não esgota a opção; insumo cadastrado só para o custo (nunca comprado nem contado) não esgota nada." },
  { id: "P13", fase: 1, resolve: ["E12"], titulo: "Falha de impressão visível para quem opera",
    descricao: "Faixa no quadro de Pedidos e no Modo cozinha quando a impressora não responde (\"os pedidos aparecem só na tela\"), ouvindo os eventos que já existem; \"Imprimir de novo\" também para tíquete FAILED; marca \"não impresso\" no cartão do pedido.",
    aplicada: "15/12/2026: faixa no quadro e no Modo cozinha (impressora sem resposta ou tíquete que não saiu) e \"Imprimir de novo\" para o tíquete que falhou." },
  { id: "P14", fase: 1, resolve: ["E13"], titulo: "Aviso de conexão",
    descricao: "Indicador \"sem conexão, tentando de novo\" no quadro, no Modo cozinha e no Salão (o Modo garçom já tem). Sem fila offline: enviar pedido sem conexão fica bloqueado com aviso claro, para não criar duplicidade.",
    aplicada: "15/12/2026: faixa de conexão no quadro, no Modo cozinha e no Salão; sem internet, balcão, QR e vitrine não tentam enviar e avisam. Queda só do servidor não bloqueia (a chave evita o duplicado)." },
  { id: "P15", fase: 1, resolve: ["E14"], titulo: "Mesa paga com prato pendente",
    descricao: "Receber a mesa avisa quando há pedido ainda não entregue, e a mesa fica \"Paga, aguardando pratos\" em vez de Livre até o último prato ser entregue.",
    aplicada: "15/12/2026: receber a mesa avisa os pedidos não entregues; Mesas e Salão mostram \"Paga, aguardando pratos\" (até 6 h depois do pagamento). O status da mesa e o Salão 3D não mudam." },
  { id: "P16", fase: 2, resolve: ["E16"], titulo: "Devolução registrada ao cancelar pedido pago",
    descricao: "Cancelar pedido já pago gera a devolução no caixa aberto (dinheiro) ou um registro \"devolver ao cliente\" (cartão, Pix pela chave), com quem e motivo.",
    aplicada: "15/12/2026: pedido pago à mão e cancelado registra a devolução na mesma transação. Dinheiro recebido no caixa aberto vira DEVOLUÇÃO nesse caixa, com quem lançou; o caixa mostra o recebido e a devolução, e o esperado não muda. Cartão, Pix pela chave e vale ficam como \"Devolver R$ X ao cliente\" no detalhe do pedido, e a auditoria guarda forma, valor e motivo. O dinheiro de caixa já fechado segue o fluxo que já existia (devolução no caixa atual, só o dono). Fora: pagamento online (estorno pelo provedor), mesa (estorno do recebimento, P8) e iFood. Ficou para depois: marcar \"devolvido\" no cartão ou no Pix (hoje é lembrete)." },
  { id: "P17", fase: 3, resolve: ["E20", "E22"], titulo: "Receber parte da conta e conta impressa",
    descricao: "Receber por pessoa ou por pedido deixando o resto aberto; imprimir a pré-conta e o comprovante da mesa." },
  { id: "P18", fase: 3, resolve: ["E18", "E25"], titulo: "Troca de garçom e ocorrências com rastro",
    descricao: "Trocar o garçom também na tela Mesas, registrando o anterior; ocorrência de entrega com auditoria e sem apagar o texto ao resolver." },
];

export const falhasDe = (ids: readonly string[]) => FALHAS.filter((f) => ids.includes(f.id));
export const propostasDe = (ids: readonly string[]) => PROPOSTAS.filter((p) => ids.includes(p.id));
