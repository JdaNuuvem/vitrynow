// ONB-TUTORIAL: passo a passo das telas com VÁRIAS etapas ou que dependem de outra tela. Fonte única dos textos.
// Regras: frase curta, uma ação por passo, nome do botão exatamente como está na tela (entre aspas), um exemplo do
// dia a dia. Só entra aqui o que é complexo de verdade: tela simples não ganha tutorial (deixa a tela limpa).
// `{apiUrl}` é trocado pelo endereço do servidor na hora de mostrar.

export type TutorialStep = { text: string; href?: string; linkLabel?: string };
export type Tutorial = { title: string; intro: string; steps: readonly TutorialStep[]; example?: string };

export const TUTORIALS = {
  estoque: {
    title: "Como usar o estoque (passo a passo)",
    intro: "Usar o estoque é opcional: dá para vender só com os produtos cadastrados. Se quiser que ele baixe sozinho a cada venda, faça nesta ordem:",
    steps: [
      { text: "Cadastre os ingredientes que você compra: toque em \"Novo ingrediente\". Ex.: Pão, Carne, Queijo." },
      { text: "Lance a compra de cada ingrediente: toque em \"Compra\", diga quanto chegou e quanto você pagou. É daí que vem o custo e a quantidade em estoque." },
      { text: "Monte a receita de cada prato na aba \"Receitas dos pratos\": diga quanto de cada ingrediente vai no prato e toque em \"Salvar receita\"." },
      { text: "Pronto: quando você aceita um pedido, o estoque baixa sozinho. Estragou algo? Use \"Perda\"." },
      { text: "De vez em quando, confira o que tem de verdade na cozinha e use \"Contagem\" para acertar o número." },
    ],
    example: "X-Burger = 1 pão + 150 g de carne + 1 fatia de queijo. Vendeu 10 X-Burgers: sai 10 pães, 1,5 kg de carne e 10 fatias de queijo.",
  },
  entregadores: {
    title: "Como organizar as entregas (passo a passo)",
    intro: "Aqui você cadastra os entregadores, divide os pedidos entre eles, acompanha cada entrega e acerta o pagamento no fim do dia ou da semana.",
    steps: [
      { text: "Cadastre cada entregador em \"Novo entregador\": nome, telefone e o veículo. O dono define quanto ele recebe: por entrega, por diária ou os dois." },
      { text: "No começo do turno, deixe \"Disponível\" ligado para quem está trabalhando. Quem está fora do turno não recebe pedido." },
      { text: "Na aba \"Entregas\", escolha o entregador de cada pedido. Ou toque em \"Distribuir automaticamente\": cada pedido vai para quem está com menos entregas." },
      { text: "Quando o entregador sair, toque em \"Saiu para entrega\". Quando ele voltar, toque em \"Entregue\". Deu algum problema? Use \"Ocorrência\" e escreva o que houve." },
      { text: "Para pagar, vá em \"Pagamentos\", escolha o entregador e o período, confira a lista e confirme. Cada entrega só pode ser paga uma vez." },
      { text: "Em \"Relatórios\" você vê quantas entregas cada um fez, o tempo médio e quanto foi pago." },
    ],
    example: "João recebe R$ 7,00 por entrega. Fez 12 entregas no sábado: no fechamento aparecem as 12, total de R$ 84,00. Pagou com o dinheiro do caixa? A retirada já entra no caixa sozinha.",
  },
  opcoes: {
    title: "Como criar opções para o cliente escolher",
    intro: "Opções são escolhas dentro do produto, como tamanho, ponto da carne ou adicionais. São duas partes: criar o grupo aqui e depois usar no produto.",
    steps: [
      { text: "Toque em \"Novo grupo\" e dê um nome. Ex.: \"Ponto da carne\"." },
      { text: "Diga se é obrigatório (o cliente tem que escolher) e quantas escolhas ele pode fazer." },
      { text: "Toque em \"Adicionar opção\" para cada escolha. Ex.: Mal passada, Ao ponto, Bem passada. Coloque preço só se cobrar a mais." },
      { text: "Agora escolha em quais produtos o grupo aparece: no cartão do grupo, toque em \"Escolher produtos\" e marque os produtos. (Também dá pelo Catálogo, no botão \"Opções\" de cada produto.)" },
    ],
    example: "Pizza com tamanho P, M e G: crie o grupo \"Tamanho\", obrigatório, 1 escolha, e coloque o preço de cada tamanho.",
  },
  impressoras: {
    title: "Como ligar a impressora (passo a passo)",
    intro: "O pedido sai impresso sozinho na cozinha. Você precisa de um computador com Windows ligado na loja, com a impressora conectada nele.",
    steps: [
      { text: "No computador da loja, toque em \"Baixar para Windows\" (logo abaixo, em \"Programa da impressora\") e instale o programa \"Vitry Impressão\"." },
      { text: "Aqui no painel, toque em \"Gerar chave\", dê um nome (ex.: \"Cozinha\") e toque em \"Copiar chave\"." },
      { text: "Abra o programa no computador. Ele pede o endereço do servidor: digite {apiUrl}" },
      { text: "Cole a chave que você copiou e escolha a impressora da lista." },
      { text: "Toque em \"Imprimir teste\" para conferir se saiu o papel." },
    ],
    example: "Se a chave vazar ou o computador for trocado, toque em \"Revogar\" na chave antiga e gere uma nova.",
  },
  caixa: {
    title: "Como usar o caixa no dia a dia",
    intro: "O caixa ajuda a conferir o dinheiro do dia. Use assim:",
    steps: [
      { text: "No começo do dia, conte o dinheiro da gaveta (o troco) e toque em \"Abrir caixa\"." },
      { text: "Tirou dinheiro da gaveta (para pagar um fornecedor, por exemplo)? Registre como \"Tirar dinheiro da gaveta\"." },
      { text: "Colocou mais dinheiro na gaveta? Registre como \"Colocar dinheiro na gaveta\"." },
      { text: "No fim do dia, conte o dinheiro, toque em \"Conferir valores\" e depois em \"Fechar caixa\". O sistema mostra se sobrou ou faltou." },
    ],
    example: "Abriu com R$ 100 de troco, vendeu R$ 500 em dinheiro e tirou R$ 50 para o gás: no fim deve ter R$ 550 na gaveta.",
  },
  mesas: {
    title: "Como o cliente pede pela mesa",
    intro: "Cada mesa ganha um QR. O cliente aponta a câmera do celular, vê o cardápio e pede sentado.",
    steps: [
      { text: "Em \"Adicionar mesa\", crie as mesas com o número de cada uma." },
      { text: "Toque em \"Ver código QR\" e depois em \"Imprimir QR\". Cole o papel na mesa." },
      { text: "Com \"Exigir aceite da equipe\" ligado, o pedido da mesa espera você aceitar em Pedidos antes de ir para a cozinha.", href: "/dashboard/pedidos", linkLabel: "Ver pedidos" },
      { text: "Na hora de ir embora, toque em \"Ver mesa\" e receba a conta. Se for em dinheiro, o caixa precisa estar aberto.", href: "/dashboard/caixa", linkLabel: "Abrir o caixa" },
    ],
  },
  pagamentos: {
    title: "Como receber Pix pelo cardápio",
    intro: "O Pix do cardápio cai direto na sua conta do Mercado Pago. Você precisa ter uma conta lá (é grátis).",
    steps: [
      { text: "Não tem conta? Crie no site ou no aplicativo do Mercado Pago com o CPF ou CNPJ da loja." },
      { text: "Aqui, toque em \"Conectar Mercado Pago\". Vai abrir o site do Mercado Pago." },
      { text: "Entre com o seu e-mail e senha do Mercado Pago e toque em permitir." },
      { text: "Pronto: você volta para cá e o Pix aparece no cardápio. Se um dia aparecer \"Reconectar Mercado Pago\", é só repetir." },
    ],
    example: "O cliente paga R$ 40 no Pix do cardápio: o dinheiro vai para o seu Mercado Pago e o pedido aparece como pago.",
  },
  dominios: {
    title: "Como usar um endereço com o nome da loja",
    intro: "Opcional. O seu cardápio já funciona no endereço da plataforma. Só faça isto se você comprou um domínio (ex.: no Registro.br).",
    steps: [
      { text: "Toque em \"Adicionar domínio\" e digite o endereço que você comprou. Ex.: cardapio.minhaloja.com.br" },
      { text: "A tela mostra um código. Entre no site onde você comprou o domínio, procure \"DNS\" e crie um registro do tipo TXT com esse código." },
      { text: "Volte aqui e toque em \"Verificar registro\". Pode levar algumas horas para funcionar." },
      { text: "Por último, ainda no DNS, crie um registro do tipo CNAME apontando o seu domínio para o endereço da plataforma que aparece nesta tela. Sem isso o cardápio não abre no seu domínio." },
      { text: "Achou difícil? Peça para quem cuida do seu site fazer: mande para ele esta tela." },
    ],
  },
  whatsapp: {
    title: "Como ligar o robô de WhatsApp",
    intro: "O robô responde o cliente com o link do cardápio e avisa o andamento do pedido. Ele usa o WhatsApp da loja.",
    steps: [
      { text: "Confira se o WhatsApp da loja está preenchido em Minha loja.", href: "/dashboard/conta", linkLabel: "Abrir Minha loja" },
      { text: "Toque em \"Conectar o WhatsApp\". Vai aparecer um QR na tela." },
      { text: "No celular da loja, abra o WhatsApp, toque em \"Aparelhos conectados\" e depois em \"Conectar um aparelho\". Aponte para o QR." },
      { text: "Toque em \"Enviar mensagem de teste\" para o seu número e veja se chegou." },
    ],
  },
  pratos3d: {
    title: "Como criar um prato em 3D",
    intro: "O cliente gira o prato na tela e vê ele em tamanho real pela câmera do celular.",
    steps: [
      { text: "Escolha o produto e mande de 1 a 4 fotos do prato, de lados diferentes, com boa luz." },
      { text: "Toque em \"Gerar 3D\". Isso usa créditos e leva alguns minutos." },
      { text: "Quando ficar pronto, toque em \"Informar tamanho\" e diga a largura do prato em centímetros (meça com uma régua)." },
      { text: "Toque em \"Publicar no cardápio\". Pronto: o cliente já vê o prato em 3D." },
    ],
  },
  equipe: {
    title: "O que o funcionário pode fazer",
    intro: "Cada funcionário entra com o próprio e-mail e senha. Você cria o acesso e passa a senha para ele.",
    steps: [
      { text: "O funcionário pode: receber e andar com os pedidos, fazer pedido no balcão, usar o caixa e cuidar dos produtos do cardápio." },
      { text: "Só você (o dono) pode: mexer em pagamentos, dados da loja, horários, bairros de entrega, mesas, estoque, impressora e equipe, e devolver dinheiro ao cliente." },
      { text: "Desconto do funcionário tem limite, e tirar dinheiro do caixa depende do limite que você define na tela do Caixa." },
    ],
  },
  planos: {
    title: "O que acontece quando o plano vence",
    intro: "Para a loja não parar de vender, pague antes de vencer. Se passar da data:",
    steps: [
      { text: "Primeiro, a loja fica só para consulta: você vê tudo, mas não salva nada, e o cardápio não recebe pedidos." },
      { text: "Depois de alguns dias sem pagar, o cardápio sai do ar." },
      { text: "Pagou? A loja volta na hora, com tudo como estava. Nada é apagado." },
    ],
  },
} as const satisfies Record<string, Tutorial>;

export type TutorialId = keyof typeof TUTORIALS;
