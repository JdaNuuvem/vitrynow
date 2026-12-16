# Auditoria de exceções da operação (15/12/2026)

**Para:** o dono e o sócio (frontend). **O que é:** o mapa de todo erro e exceção da operação do restaurante: quem pode tratar, com que permissão, quem fica sabendo e o que muda no pedido, na cozinha e no financeiro. **Estado:** o mapeamento veio antes de qualquer mudança (pedido do dono: "não implemente alterações antes de concluir esse mapeamento"). **A fase 1 foi aplicada em 15/12/2026** com as sugestões aceitas pelo dono (coluna "Aplicada" das propostas; nós "Fase 1" nos fluxogramas). As falhas descrevem o sistema antes dela. Em 15/12/2026 o dono também respondeu as decisões D1 a D6 (a D3, fila como padrão, já foi aplicada). **A fase 2 foi aplicada em 15/12/2026**, a P11 em parte (coluna "Aplicada"; nós "Fase 2"); a fase 3 espera o sinal.

- **Versão navegável:** `/dev/excecoes` (só em desenvolvimento; os fluxos do sistema ficam em `/plataforma/fluxos`), com os fluxogramas clicáveis e o código de cada passo.
- **Fonte única:** `apps/web/features/excecoes/` (`falhas.ts`, `matriz.ts`, `cenarios.ts`). Este documento foi montado a partir deles em 15/12/2026; se divergir, vale o código. O teste `excecoes.test.ts` reprova id repetido, falha sem proposta e arquivo citado que deixou de existir.
- **Como foi feito:** leitura das rotas, da máquina de estados do pedido (`orderStateMachine.ts`), das áreas por rota (`staffAreas.ts`), da impressão, do caixa e das telas. "Conferido no código" = aberto e confirmado; "A confirmar" = saiu da varredura e precisa de uma segunda olhada antes de virar tarefa.

---

## Resumo

- **15 cenários**, **25 falhas** (4 altas, 14 médias, 7 baixas), **18 propostas** em 3 fases e **6 decisões** do dono, já respondidas.
- **O que já é sólido:** a máquina de estados do pedido (o servidor decide o que é permitido e a tela só mostra), cancelamento com motivo obrigatório e histórico, estorno online só pelo dono com código de segurança, pedido único no balcão, no Salão e na vitrine, caixa com auditoria que não se perde e motivo para diferença, impressão com novas tentativas e sem imprimir duas vezes, e nada é apagado de verdade (pedido cancelado fica no histórico).
- **As 4 falhas altas:**
  - **E1. Não dá para corrigir nem cancelar um item.** O item do pedido não tem estado (ativo/cancelado) e nenhuma rota muda produto ou quantidade. Produto ou quantidade errados obrigam a cancelar o pedido inteiro e lançar outro, sem ligação entre os dois; a cozinha recebe um cancelamento e um tíquete novo.
  - **E2. Mesa recebida por engano não tem volta.** O recebimento é imutável (o próprio schema diz "correção = estorno registrado, P2") e não existe rota de estorno. Um pedido de mesa já recebido não pode ser cancelado (409). O valor fica para sempre no caixa e nos relatórios.
  - **E3. No modo de impressão padrão, a cozinha não fica sabendo do cancelamento.** O modo padrão da loja é LEGACY: o tíquete de cancelamento só existe no modo fila (QUEUE). A faixa "Avise a cozinha" do painel depende de order.printMode, que a API não envia, então nunca aparece. No Modo cozinha o pedido cancelado só some da tela.
  - **E4. Pedido pelo QR da mesa pode duplicar.** A rota do QR não usa chave de idempotência (a vitrine e o balcão usam). Depois de uma falha de rede, a tela pede para conferir "Meus pedidos", mas recarregar a página e enviar de novo cria outro pedido igual. Só há limite de envios por minuto.

## As 5 regras do dono: como o sistema está hoje

| # | Regra | Falhas que a ferem |
| --- | --- | --- |
| 1 | Nunca excluir em silêncio pedidos ou itens já registrados | 1: E1 |
| 2 | Toda alteração ou cancelamento guarda histórico: quem, data, hora e justificativa | 12: E1, E2, E6, E7, E8, E9, E16, E17, E18, E19, E24, E25 |
| 3 | Separar o pedido de cancelamento do cancelamento confirmado | 1: E5 |
| 4 | Evitar pedidos duplicados e diferenças entre módulos | 11: E1, E2, E4, E6, E10, E14, E15, E16, E20, E21, E23 |
| 5 | Salão 3D, balcão, tela da cozinha, impressoras e cardápio digital sincronizados | 8: E3, E7, E10, E11, E12, E13, E14, E22 |

## Matriz central: quem pode o quê hoje

Funções e as áreas que dão: **Dono** (tudo), **Gerente** (todas as áreas), **Caixa** (Caixa, Pedidos, Mesas), **Garçom** (Mesas, Pedidos), **Cozinha** (Pedidos, Estoque), **Entregador** (Entregas), **Cliente** (vitrine e QR da mesa). Funcionário **sem função** recebe todas as áreas, como o gerente (falha E17).

| Ação | Quando | Área | Dono | Gerente | Caixa | Garçom | Cozinha | Entregador | Cliente | Limite | O que fica registrado | Quem fica sabendo | Falhas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Lançar pedido | novo | Pedidos ou Mesas | Pode | Pode | Pode | Pode | Pode | Não | Pode | — | Histórico do pedido (criado por quem e quando) | Tempo real do painel; tíquete da cozinha; Modo cozinha | E4, E10 |
| Avançar status (aceitar, preparo, pronto, entregue) | de Pendente até Concluído | Pedidos ou Mesas | Pode | Pode | Pode | Pode | Pode | Não | Não | — | Histórico do pedido; sem auditoria | Tempo real do painel; Modo cozinha e Modo garçom | E8 |
| Desfazer o último passo | fora de Concluído e Cancelado | Pedidos ou Mesas | Pode | Com limite | Com limite | Com limite | Com limite | Não | Não | Funcionário até 2 minutos depois do passo; dono sem prazo. Sem motivo. | Histórico e auditoria "order.undo", sem motivo | Só o painel (iFood, WhatsApp e impressora não sabem) | E7 |
| Cancelar pedido antes do preparo | Pendente ou Aceito | Pedidos ou Mesas | Pode | Com limite | Com limite | Com limite | Com limite | Não | Com limite | Funcionário: só sem pagamento online. Cliente: só Pendente, pela vitrine (pelo QR não). | Histórico com motivo; auditoria sem o texto do motivo (pode se perder) | Tempo real; WhatsApp; iFood; tíquete de cancelamento só no modo fila | E3, E8, E17 |
| Cancelar pedido em preparo ou pronto | Em preparo, Pronto, Saiu para entrega | Pedidos ou Mesas | Pode | Com limite | Pede | Pede | Pede | Não | Não | Gerente (função Gerente escolhida): cancela, menos pedido pago online (o estorno é do dono). | Histórico com motivo e "já preparado"; o pedido de cancelamento guarda quem pediu, a resposta da cozinha e a decisão | Tempo real; WhatsApp; iFood; tíquete de cancelamento só no modo fila | E5, E3 |
| Cancelar pedido pago online | fora de Concluído e Cancelado | Pedidos ou Mesas | Com limite | Não | Não | Não | Não | Não | Não | Só o dono, com código de segurança; o estorno passa pelo provedor. | Histórico com motivo; auditoria do estorno | Tempo real; WhatsApp; iFood; provedor de pagamento | E16 |
| Pedir cancelamento (sem cancelar) | fora de Concluído e Cancelado, sem estorno em curso | Pedidos ou Mesas | Aprova | Aprova | Pede | Pede | Pede | Não | Não | — | Pedido de cancelamento (quem pediu, motivo, resposta da cozinha, decisão) na linha do tempo; auditoria só com códigos | Tempo real: faixa no cartão, aviso no quadro para o dono e o gerente, cartão no Modo cozinha | E5 |
| Cancelar ou corrigir um item | aberto, antes de sair para entrega; sem iFood, cupom, pagamento ou mesa recebida | Pedidos ou Mesas | Pode | Pode | Com limite | Com limite | Com limite | Não | Não | Funcionário cancela item só antes do preparo (depois, o dono ou o gerente); acrescentar, qualquer um. Com motivo. Último item: cancela-se o pedido. | Item riscado com quem, quando e motivo; linha do tempo; auditoria só com códigos | Tempo real; item riscado no Modo cozinha; tíquete de ALTERAÇÃO (fila) quando a cozinha já tinha o pedido | E1 |
| Transferir pedido para outra mesa | conta não recebida | Mesas | Pode | Pode | Pode | Pode | Não | Não | Não | — | Histórico do pedido (de qual mesa para qual, quem, motivo) e auditoria só com códigos | Tempo real das duas mesas e do pedido; tíquete MESA ALTERADA na fila (no modo antigo, a tela pede para avisar a cozinha) | E6 |
| Juntar e separar mesas | conta aberta | Mesas | Pode | Pode | Pode | Pode | Não | Não | Não | — | Auditoria, sem motivo | Tempo real de mesa (Salão e Mesas) | E19 |
| Trocar o garçom da mesa | qualquer | Mesas | Pode | Com limite | Com limite | Com limite | Não | Não | Não | Funcionário só assume a mesa ou larga a dele; o dono escolhe qualquer pessoa. Só no Salão 3D. | Auditoria com o novo garçom (sem o anterior) | Tempo real de mesa; Modo garçom | E18 |
| Receber a mesa (com desconto) | conta aberta | Mesas ou Caixa | Pode | Com limite | Com limite | Com limite | Não | Não | Não | Desconto do funcionário até o % que o dono define. Dinheiro exige caixa aberto. | Recebimento imutável com quem recebeu; desconto sem motivo | Tempo real de pedido e de mesa | E14, E19, E20 |
| Estornar recebimento e reabrir a mesa | mesa recebida | Mesas ou Caixa | Com limite | Não | Não | Não | Não | Não | Não | Só o dono, com código de segurança e motivo; a tela mostra os recebimentos das últimas 24 h; com dinheiro, exige caixa aberto. | Recebimento marcado como estornado (quando, quem, motivo), nunca apagado; devolução no caixa; auditoria com o que devolver | Tempo real de pedido e de mesa | E2 |
| Desfazer "Entregue na mesa" ou refazer o prato | Pronto ou Concluído, conta aberta | Pedidos | Com limite | Com limite | Não | Não | Não | Não | Não | Desfazer a entrega: só nos primeiros 15 min, sempre com motivo (depois, nem o dono). Refazer prato: pedido de mesa Pronto ou Entregue, conta aberta, com motivo. | Linha do tempo do pedido (desfeito ou refazer, quem, motivo, pratos) e auditoria só com códigos | Tempo real do pedido; REFAZER no Modo cozinha e tíquete REFAZER na fila | E9 |
| Registrar ocorrência de entrega (delivery) | Saiu para entrega | Pedidos ou Entregas | Pode | Pode | Pode | Pode | Pode | Pode | Não | — | Texto no pedido; "resolver" apaga; sem auditoria | Tempo real de pedido | E25 |
| Marcar produto esgotado | qualquer | Cardápio, Pedidos ou Estoque | Pode | Pode | Pode | Pode | Pode | Não | Não | — | Auditoria | Cardápio do servidor; telas abertas do cliente conferem a cada 60 s (P12) | E10, E11 |
| Reimprimir tíquete (2ª via) | pedido aceito, não cancelado | Pedidos ou Mesas | Pode | Com limite | Com limite | Com limite | Com limite | Não | Não | Funcionário só até 24 h; até 10 vias por pedido; só no modo fila. Falha definitiva só volta por 2ª via. | Tíquete numerado na fila e rastro estrito do acesso ao contato | Programa da impressora | E12 |
| Abrir, fechar, sangria e suprimento | caixa aberto | Caixa | Pode | Pode | Pode | Não | Não | Não | Não | Diferença no fechamento acima de R$ 5 exige motivo. | Auditoria estrita (não se perde) | Tempo real do caixa; alerta de diferença sem tela que mostre | E16, E21 |

## Matriz proposta (só as ações que mudam)

"Pede" registra o pedido com motivo e avisa quem aprova; "Aprova" decide, e o histórico guarda as duas pontas (regra 3).

| Ação | Dono | Gerente | Caixa | Garçom | Cozinha | Entregador | Cliente | O que muda | Propostas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cancelar ou corrigir um item | Pode | Pode | Pede | Pede | Pede | Não | Não | Aplicada em 15/12/2026 (P6): antes do preparo a equipe cancela o item direto; depois, o dono e o gerente. Corrigir = cancelar o item e acrescentar o certo no mesmo pedido. O item fica riscado, nunca apagado; sai tíquete de ALTERAÇÃO. Item já feito vira desperdício (D6). Ficou para depois: o pedido de cancelamento de um item só (hoje a equipe em preparo pede o do pedido). | P6, P7 |
| Estornar recebimento e reabrir a mesa | Com limite | Pede | Pede | Não | Não | Não | Não | Aplicada em 15/12/2026 (P8) para o dono. Falta: gerente e caixa pedirem o estorno ao dono. | P8 |
| Desfazer "Entregue na mesa" ou refazer o prato | Com limite | Com limite | Pede | Pede | Não | Não | Não | Aplicada em 15/12/2026 (P10) para o dono e o gerente. Falta: garçom e caixa pedirem pela tela. | P10 |

## Estados do pedido e ações

| Estado | Avança para | Desfazer | Funcionário cancela | Dono cancela | Cliente cancela | Proposta |
| --- | --- | --- | --- | --- | --- | --- |
| Pendente | Aceitar | — | Sim, sem pagamento online | Sim | Sim, pela vitrine | Corrigir item direto |
| Aceito | Em preparo | Volta a Pendente e devolve o estoque | Sim, sem pagamento online | Sim | Não | Corrigir item direto; tíquete de ALTERAÇÃO |
| Em preparo | Pronto | Volta a Aceito | Pede (o gerente cancela, menos pago online) | Sim, com "já preparado" | Não | Alteração de item; a cozinha responde (o pedido de cancelamento já existe, fase 2) |
| Pronto | Saiu para entrega ou Concluído | Volta a Em preparo | Pede (o gerente cancela, menos pago online) | Sim, com "já preparado" | Não | Item já preparado vira desperdício (D6, com P6) |
| Saiu para entrega | Concluído | Volta a Pronto | Pede (o gerente cancela, menos pago online) | Sim | Não | Ocorrência com histórico (não apaga ao resolver) |
| Concluído | — (final) | Não | Não | Não | Não | Desfazer entrega (dono ou gerente, janela curta) ou estorno |
| Cancelado | — (final) | Não | — | — | — | Nunca reabre: lança-se um pedido novo ligado ao antigo |

Desfazer volta um passo: funcionário até 2 minutos, dono sem prazo, sem motivo. Concluído e Cancelado são finais para todos.

---

## Os 15 cenários

Cada fluxograma desenha o fluxo **desejado** (com as 5 regras); a cor diz o que existe **hoje**: verde = já existe, amarelo = em parte, vermelho = falta (proposta), cinza = decisão ou fora do sistema. Seta cheia = caminho principal; tracejada = alternativa; grossa = falha. Na página `/dev/excecoes` cada caixa mostra o texto e o arquivo do código.

### 1. Erros de anotação do pedido

O pedido já saiu e alguém percebe um erro: faltou item, observação errada, mesa errada ou item errado. Hoje dá para acrescentar item (outro pedido na mesma mesa) e corrigir antes de enviar; depois de enviado, o resto exige cancelar o pedido inteiro.

```mermaid
flowchart LR
  erro["Erro percebido<br/><small>depois de enviar o pedido · Garçom ou balcão</small>"]:::nv_note
  revisao["Revisão antes de enviar<br/><small>linhas editáveis no lançamento · Já existe</small>"]:::nv_ok
  tipo["Que erro foi?<br/><small>quem percebeu escolhe · Garçom</small>"]:::nv_note
  faltou["Faltou item<br/><small>novo pedido na mesma mesa · Já existe</small>"]:::nv_ok
  obs["Observação errada<br/><small>#quot;sem cebola#quot; esquecido · Em parte</small>"]:::nv_warn
  mesa["Mesa errada<br/><small>ver Transferir entre mesas · Falta</small>"]:::nv_fail
  item["Item ou quantidade errados<br/><small>cancela o item, acrescenta o certo · Fase 2</small>"]:::nv_ok
  alteracao["Tíquete de ALTERAÇÃO<br/><small>a cozinha vê o que mudou · Em parte</small>"]:::nv_warn
  registro["Histórico com motivo<br/><small>motivo e quem, sem se perder · Fase 1</small>"]:::nv_ok
  revisao -.->|passou| erro
  erro --> tipo
  tipo -.-> faltou
  tipo --> obs
  tipo -.-> mesa
  tipo -.-> item
  obs --> alteracao
  mesa -.-> alteracao
  item -.-> alteracao
  faltou -.-> registro
  alteracao --> registro
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Antes de enviar: quem lança. Depois (P6): acrescentar item, qualquer um da equipe; cancelar item, a equipe antes do preparo e o dono ou o gerente depois. Observação e mesa: ninguém corrige. |
| Permissão | Lançar pedido: área Pedidos ou Mesas. Cancelar para relançar: ver Cancelar durante o preparo. |
| Quem fica sabendo | Pedido novo: tempo real (order.*) e tíquete da cozinha. Correção: não existe. |
| No pedido | Erro corrigido só cancelando o pedido inteiro (motivo DUPLICADO_OU_ERRO) e lançando outro, sem ligação entre os dois. |
| Na cozinha | Recebe um aviso de cancelamento (só no modo fila) e um tíquete novo: pode preparar duas vezes. |
| No financeiro | A conta soma só pedidos não cancelados; o estoque volta no cancelamento. |

**Falhas:** E1 (Não dá para corrigir nem cancelar um item); E6 (Não dá para transferir pedido entre mesas); E8 (Auditoria da operação pode se perder e é incompleta); E24 (Detalhe do pedido sem linha do tempo completa).

**Propostas:** P6 (Cancelar e corrigir item, sem apagar); P9 (Transferir pedido ou item entre mesas); P1 (Registro de exceções que não se perde).

### 2. Produto ou quantidade registrados errado

Lançaram o produto ou a quantidade errada. Desde a fase 2 (P6): cancelar o item errado e acrescentar o certo no mesmo pedido; com a cozinha trabalhando, só o dono ou o gerente cancelam o item. Antes só existia cancelar o pedido inteiro.

```mermaid
flowchart LR
  aponta["Item errado apontado<br/><small>pelo garçom, cozinha ou cliente · Equipe</small>"]:::nv_note
  estado["A cozinha já começou?<br/><small>estado do pedido · Sistema</small>"]:::nv_ok
  corrige["Corrigir o item<br/><small>cancela o errado, acrescenta o certo · Fase 2</small>"]:::nv_ok
  pede["Pedir correção<br/><small>item fica #quot;cancelamento pedido#quot; · Falta</small>"]:::nv_fail
  aprova["Dono ou gerente cancela<br/><small>com motivo; #quot;já foi feito#quot; = desperdício · Fase 2</small>"]:::nv_ok
  alteracao["Tíquete de ALTERAÇÃO<br/><small>o que saiu e o que entrou · Fase 2</small>"]:::nv_ok
  conta["Conta recalculada<br/><small>só itens ativos · Fase 2</small>"]:::nv_ok
  estoque["Estoque<br/><small>devolve ou lança desperdício · Fase 2</small>"]:::nv_ok
  hoje["Hoje: cancelar tudo<br/><small>e lançar de novo · Já existe</small>"]:::nv_warn
  aponta --> estado
  aponta -.->|hoje| hoje
  estado -->|não começou| corrige
  estado -.->|em preparo| pede
  pede --> aprova
  corrige --> alteracao
  aprova -->|aprovado| alteracao
  aprova -.->|já preparado| estoque
  alteracao --> conta
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Corrigir item: ninguém. Cancelar o pedido inteiro: Dono sempre; Gerente, Caixa, Garçom e Cozinha só antes do preparo e sem pagamento online. |
| Permissão | Área Pedidos ou Mesas; pagamento online exige o dono e o código de segurança. |
| Quem fica sabendo | Cancelamento: tempo real, WhatsApp ao cliente, iFood e tíquete de cancelamento (só no modo fila). |
| No pedido | Some da conta por inteiro; o pedido novo não tem ligação com o antigo. |
| Na cozinha | Pode receber um cancelamento e um tíquete novo para o mesmo prato. |
| No financeiro | Estoque e cupom voltam; pagamento online passa pelo estorno. |

**Falhas:** E1 (Não dá para corrigir nem cancelar um item); E5 (Não existe pedido de cancelamento).

**Propostas:** P6 (Cancelar e corrigir item, sem apagar); P7 (Pedido de cancelamento e aprovação).

### 3. Cancelar um item sem cancelar o pedido

O cliente desiste de um item só. Desde a fase 2 (P6) o item é cancelado dentro do pedido; antes, a saída era cancelar o pedido inteiro ou dar desconto ao fechar a mesa.

```mermaid
flowchart LR
  pede["Cliente desiste de 1 item<br/><small>na mesa ou no balcão · Cliente</small>"]:::nv_note
  hoje["Hoje: cancelar tudo ou desconto<br/><small>desconto sem motivo · Em parte</small>"]:::nv_warn
  quem["Quem pode?<br/><small>decidido em 15/12 (D1, D5) · Decisão do dono</small>"]:::nv_note
  direto["Cancela o item<br/><small>com motivo; equipe antes do preparo · Fase 2</small>"]:::nv_ok
  solicita["Pede o cancelamento<br/><small>garçom, caixa, cozinha · Falta</small>"]:::nv_fail
  cozinha["Cozinha avisada<br/><small>tíquete e destaque na tela · Fase 2</small>"]:::nv_ok
  conta["Conta sem o item<br/><small>o item fica no histórico · Fase 2</small>"]:::nv_ok
  estoque["Estoque<br/><small>devolve ou desperdício · Fase 2</small>"]:::nv_ok
  pede --> quem
  pede -.->|hoje| hoje
  quem -->|dono/gerente| direto
  quem -.->|demais| solicita
  solicita -.->|aprovado| direto
  direto --> cozinha
  cozinha --> conta
  cozinha -.->|já preparado| estoque
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Fase 2 (P6): a equipe antes do preparo; o dono e o gerente em qualquer estado aberto. Não vale para pedido do iFood, com cupom, com pagamento ou de mesa já recebida. |
| Permissão | Áreas Pedidos ou Mesas. |
| Quem fica sabendo | Tempo real; item riscado no Modo cozinha; tíquete de ALTERAÇÃO na fila quando a cozinha já tinha o pedido; linha do tempo e auditoria (só códigos). |
| No pedido | O item fica riscado no detalhe e sai do total, que é refeito no servidor. |
| Na cozinha | Vê "Não preparar" no item e recebe o tíquete de ALTERAÇÃO. |
| No financeiro | A conta, os relatórios e o lucro por prato ignoram o item; o estoque volta ou vira desperdício. |

**Falhas:** E1 (Não dá para corrigir nem cancelar um item); E19 (Desconto na mesa, juntar e separar sem motivo).

**Propostas:** P6 (Cancelar e corrigir item, sem apagar); P7 (Pedido de cancelamento e aprovação); P2 (Motivo obrigatório onde falta).

### 4. Alterações em pedidos já enviados para a cozinha

O pedido está aceito ou em preparo e precisa mudar (tirar cebola, trocar ponto, trocar item). Hoje: desfazer o último passo (funcionário até 2 minutos) ou cancelar tudo. Não há tíquete de alteração.

```mermaid
flowchart LR
  pedido["Pedido na cozinha<br/><small>Aceito ou Em preparo · Já existe</small>"]:::nv_ok
  muda["Cliente quer mudar<br/><small>item, ponto, observação · Cliente</small>"]:::nv_note
  hoje["Hoje: desfazer ou cancelar<br/><small>desfazer sem motivo, 2 min · Em parte</small>"]:::nv_warn
  estado["Já começou?<br/><small>Aceito × Em preparo · Sistema</small>"]:::nv_ok
  direto["Muda direto<br/><small>item cancelado + item novo · Falta</small>"]:::nv_fail
  pede["Pedido de alteração<br/><small>a cozinha aceita ou recusa · Falta</small>"]:::nv_fail
  ticket["Tíquete de ALTERAÇÃO<br/><small>o que saiu e o que entrou · Falta</small>"]:::nv_fail
  kds["Modo cozinha destaca<br/><small>#quot;ALTERADO#quot; no cartão · Falta</small>"]:::nv_fail
  pedido --> muda
  muda --> estado
  muda -.->|hoje| hoje
  estado -->|não começou| direto
  estado -.->|em preparo| pede
  direto --> ticket
  pede -->|aceito| ticket
  ticket --> kds
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Mudar conteúdo: ninguém. Desfazer: Dono sem prazo; Gerente, Caixa, Garçom, Cozinha até 2 min. Cancelar em preparo: só o Dono. |
| Permissão | Área Pedidos ou Mesas. |
| Quem fica sabendo | Desfazer: só o painel (tempo real). Cancelar: ver Cancelar durante o preparo. |
| No pedido | Não muda; só volta de estado ou é cancelado. |
| Na cozinha | Sem tíquete de alteração; a mudança vai de boca. |
| No financeiro | Desfazer até "Pendente" devolve o estoque; o resto não mexe no financeiro. |

**Falhas:** E1 (Não dá para corrigir nem cancelar um item); E7 (Desfazer não pede motivo nem avisa os outros módulos); E3 (No modo de impressão padrão, a cozinha não fica sabendo do cancelamento).

**Propostas:** P6 (Cancelar e corrigir item, sem apagar); P2 (Motivo obrigatório onde falta); P4 (A cozinha sempre fica sabendo do cancelamento).

### 5. Cancelamento durante a preparação

Cancelar um pedido que a cozinha já está fazendo. O dono e, desde a fase 2 (D1), o gerente cancelam com motivo; pagamento online exige o dono, o código de segurança e o estorno. Desde a fase 2 (P7), o funcionário PEDE o cancelamento com motivo, a cozinha responde se já preparou e quem decide cancela ou recusa. A cozinha recebe aviso impresso no modo fila e, desde a fase 1 (P4), o cartão CANCELADO no Modo cozinha em qualquer modo.

```mermaid
flowchart LR
  pede["Alguém quer cancelar<br/><small>cliente, garçom, cozinha · Equipe</small>"]:::nv_note
  staff["Funcionário pede<br/><small>não cancela em preparo · Fase 2</small>"]:::nv_ok
  solicita["Pedido de cancelamento<br/><small>a cozinha responde; dono ou gerente decide · Fase 2</small>"]:::nv_ok
  dono["Dono ou gerente cancela<br/><small>motivo obrigatório · Já existe</small>"]:::nv_ok
  estorno["Pago online: estorno<br/><small>código de segurança · Já existe</small>"]:::nv_ok
  cliente["Cliente avisado<br/><small>WhatsApp e iFood · Já existe</small>"]:::nv_ok
  cozinha["Cozinha avisada<br/><small>tíquete ou cartão na tela · Fase 1</small>"]:::nv_ok
  kds["Modo cozinha mostra CANCELADO<br/><small>hoje o cartão só some · Fase 1</small>"]:::nv_ok
  estoque["Estoque<br/><small>devolve ou desperdício · Já existe</small>"]:::nv_ok
  pede -->|dono| dono
  pede -.->|funcionário| staff
  staff -.-> solicita
  solicita -->|aprova (ou recusa com motivo)| dono
  dono -.->|pago online| estorno
  estorno --> cliente
  dono --> cozinha
  cozinha --> kds
  dono -.-> estoque
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Dono e Gerente (D1; pedido pago online, só o dono). Caixa, Garçom e Cozinha pedem o cancelamento. Cliente: só Pendente, pela vitrine. |
| Permissão | Área Pedidos ou Mesas; pagamento online: dono + código de segurança por e-mail; caixa já fechado: dono + confirmação. |
| Quem fica sabendo | Tempo real (order.updated, order.cancel_notice), WhatsApp, iFood; tíquete de cancelamento só no modo fila. Pedido de cancelamento: faixa no cartão, aviso no quadro para quem decide e no Modo cozinha. |
| No pedido | Fica CANCELADO com motivo no histórico; nunca é apagado. O pedido de cancelamento (pedido, resposta da cozinha, recusa) entra na linha do tempo. |
| Na cozinha | No modo LEGACY não recebe aviso impresso; no Modo cozinha o cartão fica riscado, com o motivo, até alguém tocar em "Ok, vi". |
| No financeiro | Estoque volta ou vira desperdício; cupom volta; pagamento online estornado; caixa fechado gera devolução no caixa aberto. |

**Falhas:** E5 (Não existe pedido de cancelamento); E3 (No modo de impressão padrão, a cozinha não fica sabendo do cancelamento); E8 (Auditoria da operação pode se perder e é incompleta).

**Propostas:** P7 (Pedido de cancelamento e aprovação); P4 (A cozinha sempre fica sabendo do cancelamento); P1 (Registro de exceções que não se perde).

### 6. Pedidos duplicados

O mesmo pedido entra duas vezes (duplo clique, rede que cai, página recarregada). Balcão, Salão e iFood já se protegem; desde a fase 1 (P3), a vitrine e o QR da mesa guardam a chave na aba e o reenvio devolve o mesmo pedido.

```mermaid
flowchart LR
  envia["Pedido enviado de novo<br/><small>duplo clique ou rede instável · Cliente ou equipe</small>"]:::nv_note
  vitrine["Vitrine<br/><small>chave guardada na aba · Fase 1</small>"]:::nv_ok
  balcao["Balcão e Salão 3D<br/><small>chave guardada na sessão · Já existe</small>"]:::nv_ok
  qr["QR da mesa<br/><small>chave de idempotência · Fase 1</small>"]:::nv_ok
  ifood["iFood<br/><small>id do iFood é único · Já existe</small>"]:::nv_ok
  servidor["Servidor devolve o mesmo pedido<br/><small>mesma chave = mesmo pedido · Já existe</small>"]:::nv_ok
  suspeito["Aviso de possível duplicado<br/><small>mesma mesa, mesmos itens, minutos · Falta</small>"]:::nv_fail
  cancela["Cancelar o repetido<br/><small>motivo #quot;Duplicado ou erro#quot; · Já existe</small>"]:::nv_ok
  envia -.-> vitrine
  envia --> balcao
  envia ==> qr
  envia -.-> ifood
  vitrine -.-> servidor
  balcao --> servidor
  ifood -.-> servidor
  qr ==>|duplica| suspeito
  servidor --> suspeito
  suspeito --> cancela
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Proteção automática; cancelar o repetido segue as regras do cancelamento. |
| Permissão | Não se aplica (proteção do servidor). |
| Quem fica sabendo | Pedido repetido entra como pedido novo: tíquete e tempo real em dobro. |
| No pedido | Dois pedidos iguais na mesma mesa. |
| Na cozinha | Recebe um tíquete só: o reenvio não cria pedido novo. |
| No financeiro | Conta da mesa soma os dois até alguém cancelar. |

**Falhas:** E4 (Pedido pelo QR da mesa pode duplicar); E23 (Vitrine pode duplicar se a página for recarregada).

**Propostas:** P3 (Pedido nunca sai duas vezes).

### 7. Transferência de pedidos entre mesas

O cliente mudou de mesa ou o pedido foi lançado na mesa errada. Desde a fase 2 (P9): em Mesas, "Mudar de mesa" move o pedido inteiro com motivo; a troca fica no histórico e a cozinha recebe MESA ALTERADA se o prato ainda está lá. Antes só dava para juntar as mesas ou cancelar e relançar.

```mermaid
flowchart LR
  pede["Pedido na mesa errada<br/><small>ou o cliente mudou de mesa · Garçom</small>"]:::nv_note
  juntar["Juntar as mesas<br/><small>soma as contas, não move · Outro uso</small>"]:::nv_note
  relanca["Antes: cancelar e relançar<br/><small>tíquete novo na cozinha · Até a fase 2</small>"]:::nv_note
  escolhe["Escolher a mesa nova<br/><small>em Mesas, com motivo · Fase 2</small>"]:::nv_ok
  valida["Servidor confere<br/><small>mesa ativa, conta não recebida · Fase 2</small>"]:::nv_ok
  move["Pedido muda de mesa<br/><small>histórico #quot;de A para B#quot; · Fase 2</small>"]:::nv_ok
  avisa["Mesas e Salão<br/><small>as duas mesas se atualizam · Fase 2</small>"]:::nv_ok
  cozinha["Tíquete MESA ALTERADA<br/><small>se ainda está na cozinha · Fase 2</small>"]:::nv_ok
  pede --> escolhe
  pede -.->|outro uso| juntar
  pede -.->|antes| relanca
  escolhe --> valida
  valida --> move
  move --> avisa
  move -.-> cozinha
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Mudar de mesa: Dono, Gerente, Caixa e Garçom, com motivo (fase 2, P9). Juntar mesas: os mesmos. |
| Permissão | Área Mesas. |
| Quem fica sabendo | Tempo real das duas mesas e do pedido; histórico do pedido e auditoria (só códigos). |
| No pedido | Vai para a mesa nova com a conta; o histórico mostra "01 → 05". Recebido, pago ou cancelado não muda. |
| Na cozinha | Tíquete MESA ALTERADA na fila (D3); no modo antigo, a tela pede para avisar a cozinha. |
| No financeiro | O valor sai da conta da mesa antiga e entra na nova. |

**Falhas:** E6 (Não dá para transferir pedido entre mesas); E19 (Desconto na mesa, juntar e separar sem motivo).

**Propostas:** P9 (Transferir pedido ou item entre mesas); P2 (Motivo obrigatório onde falta).

### 8. Troca do garçom responsável

A mesa muda de garçom (troca de turno, folga). Existe: o dono escolhe qualquer pessoa e o garçom assume ou larga a própria mesa. Desde a fase 1 (P1), a auditoria guarda quem era o garçom anterior. Falta: fazer isso fora do Salão 3D.

```mermaid
flowchart LR
  quem["Quem troca?<br/><small>dono ou o próprio garçom · Equipe</small>"]:::nv_note
  dono["Dono escolhe qualquer pessoa<br/><small>da equipe da loja · Já existe</small>"]:::nv_ok
  garcom["Garçom assume ou larga<br/><small>só a própria mesa · Já existe</small>"]:::nv_ok
  tela["Onde: Salão 3D<br/><small>falta em Mesas e QR · Em parte</small>"]:::nv_warn
  registro["Auditoria da troca<br/><small>guarda o anterior · Fase 1</small>"]:::nv_ok
  avisa["Telas atualizadas<br/><small>Salão, Mesas, Modo garçom · Já existe</small>"]:::nv_ok
  efeito["Pedidos e caixa não mudam<br/><small>garçom é da mesa · Fora do pedido</small>"]:::nv_note
  quem --> dono
  quem -.-> garcom
  dono --> tela
  garcom -.-> tela
  tela --> registro
  registro --> avisa
  avisa -.-> efeito
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Dono: qualquer pessoa. Gerente, Caixa e Garçom: só assumir ou largar a própria mesa. Cozinha e Entregador: não (sem área Mesas). |
| Permissão | Área Mesas; só no Salão 3D (plano PRO). |
| Quem fica sabendo | Tempo real de mesa; Modo garçom e aviso de prato pronto mostram o novo garçom. |
| No pedido | Não muda. |
| Na cozinha | Não muda. |
| No financeiro | Não muda (o recebimento não guarda o garçom). |

**Falhas:** E18 (Trocar o garçom só no Salão 3D e sem o garçom anterior no registro); E8 (Auditoria da operação pode se perder e é incompleta).

**Propostas:** P18 (Troca de garçom e ocorrências com rastro); P1 (Registro de exceções que não se perde).

### 9. Reabertura de mesa encerrada por engano

A mesa foi recebida com valor, forma de pagamento ou mesa errados. Desde a fase 2 (P8): o dono estorna o recebimento na conta da mesa, com motivo e código de segurança; os pedidos voltam para a conta, o dinheiro sai do caixa como devolução e a venda sai dos relatórios. Antes não tinha volta.

```mermaid
flowchart LR
  recebe["Mesa recebida<br/><small>recebimento + pagamentos · Já existe</small>"]:::nv_ok
  erro["Erro percebido<br/><small>valor, forma, mesa errada · Equipe</small>"]:::nv_note
  hoje["Antes: sem volta<br/><small>sangria manual sem ligação · Até a fase 2</small>"]:::nv_note
  dono["Dono estorna<br/><small>código de segurança + motivo · Fase 2</small>"]:::nv_ok
  estorno["Recebimento estornado<br/><small>marcado, nunca apagado · Fase 2</small>"]:::nv_ok
  conta["Conta reaberta<br/><small>pedidos voltam para a mesa · Fase 2</small>"]:::nv_ok
  caixa["Devolução no caixa<br/><small>dinheiro sai do caixa aberto · Fase 2</small>"]:::nv_ok
  relatorio["Relatórios descontam<br/><small>venda estornada sai · Fase 2</small>"]:::nv_ok
  recebe --> erro
  erro -.->|hoje| hoje
  erro --> dono
  dono --> estorno
  estorno --> conta
  estorno --> caixa
  estorno -.-> relatorio
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Estornar: só o Dono (fase 2, P8). Receber a mesa: Dono, Gerente, Caixa e Garçom. |
| Permissão | Estornar: dono, com código de segurança e motivo. Receber: área Mesas ou Caixa, sem confirmação de segurança; desconto do funcionário com limite. |
| Quem fica sabendo | Receber: tempo real de pedido e de mesa; nada é impresso. |
| No pedido | Pedidos recebidos não se cancelam; estornado o recebimento, voltam para a conta e podem ser cancelados ou corrigidos. |
| Na cozinha | Pedidos ainda em preparo continuam na cozinha (a mesa aparece Livre). |
| No financeiro | Estorno: dinheiro sai do caixa aberto como devolução; o resto a loja devolve por fora; a venda sai dos relatórios. |

**Falhas:** E2 (Mesa recebida por engano não tem volta); E14 (Mesa recebida aparece "Livre" com pratos ainda na cozinha); E15 (Botão Cancelar liberado em pedido que não pode ser cancelado).

**Propostas:** P8 (Estornar o recebimento e reabrir a mesa); P15 (Mesa paga com prato pendente); P5 (Botões e alertas que dizem a verdade).

### 10. Separação e unificação de contas

Juntar mesas e dividir a conta existem. O desconto pede motivo desde a fase 1 (P2). Falta receber só parte da conta (uma pessoa ou um pedido) e imprimir a conta.

```mermaid
flowchart LR
  juntar["Juntar mesas<br/><small>uma conta só (até 8) · Já existe</small>"]:::nv_ok
  separar["Separar mesas<br/><small>cada pedido volta à sua mesa · Já existe</small>"]:::nv_ok
  dividir["Dividir a conta<br/><small>igual ou por valores · Já existe</small>"]:::nv_ok
  formas["Várias formas de pagamento<br/><small>até 10 no mesmo recebimento · Já existe</small>"]:::nv_ok
  parcial["Receber só uma parte<br/><small>por pessoa ou por pedido · Falta</small>"]:::nv_fail
  desconto["Desconto<br/><small>com motivo · Fase 1</small>"]:::nv_ok
  recibo["Recebimento da mesa<br/><small>um registro para a conta toda · Já existe</small>"]:::nv_ok
  impresso["Conta impressa<br/><small>pré-conta e comprovante · Falta</small>"]:::nv_fail
  juntar -.-> separar
  juntar --> dividir
  dividir --> formas
  dividir -.->|por pessoa| parcial
  formas --> desconto
  parcial -.-> desconto
  desconto --> recibo
  recibo -.-> impresso
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Juntar/separar: Dono, Gerente, Caixa, Garçom. Receber: os mesmos (área Mesas ou Caixa). |
| Permissão | Área Mesas (juntar, separar); Mesas ou Caixa (receber). Várias formas de pagamento dependem do plano. |
| Quem fica sabendo | Tempo real de mesa por mesa do grupo; auditoria de juntar, separar e receber (sem motivo). |
| No pedido | Pedidos ficam nas mesas de origem; recebidos ganham a marca de pago. |
| Na cozinha | Não muda. |
| No financeiro | Um recebimento por conta; dinheiro entra no caixa aberto; relatórios somam pelos recebimentos. |

**Falhas:** E20 (Dividir a conta é só uma calculadora); E19 (Desconto na mesa, juntar e separar sem motivo); E22 (Sem conta impressa da mesa).

**Propostas:** P17 (Receber parte da conta e conta impressa); P2 (Motivo obrigatório onde falta).

### 11. Produtos indisponíveis

O produto acabou. Esgotar existe (com auditoria) e, desde a fase 2 (P12), o estoque zerado também esgota sozinho. A regra é a mesma no servidor: vitrine, QR e Salão recusam; o balcão avisa e pede confirmação; o pedido do iFood ou agendado que ainda não foi aceito ganha o aviso "Esgotado".

```mermaid
flowchart LR
  acaba["Produto acabou<br/><small>na cozinha ou no estoque · Cozinha</small>"]:::nv_note
  esgota["Marcar esgotado<br/><small>agora ou até uma hora · Já existe</small>"]:::nv_ok
  auto["Estoque zerado esgota sozinho<br/><small>insumo acompanhado (D4) · Fase 2</small>"]:::nv_ok
  vitrineqr["Vitrine e QR recusam<br/><small>#quot;item indisponível#quot; · Já existe</small>"]:::nv_ok
  balcao["Balcão pede confirmação<br/><small>#quot;Lançar mesmo assim#quot; · Fase 2</small>"]:::nv_ok
  salao["Salão bloqueia<br/><small>na tela e no servidor · Fase 2</small>"]:::nv_ok
  ifood["iFood marcado<br/><small>#quot;Esgotado#quot; até aceitar · Fase 2</small>"]:::nv_ok
  cardapio["Cardápio aberto se atualiza<br/><small>confere a cada 60 s · Fase 2</small>"]:::nv_ok
  abertos["Pedidos abertos avisados<br/><small>#quot;Esgotado: ...#quot; no quadro · Fase 2</small>"]:::nv_ok
  acaba --> esgota
  acaba -.-> auto
  esgota --> vitrineqr
  esgota -.-> balcao
  esgota -.-> salao
  esgota -.-> ifood
  vitrineqr --> cardapio
  balcao -.-> abertos
  salao -.-> abertos
  ifood -.-> abertos
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Esgotar: Dono, Gerente, Caixa, Garçom e Cozinha (áreas Cardápio, Pedidos ou Estoque). |
| Permissão | Áreas Cardápio, Pedidos ou Estoque; sem confirmação. |
| Quem fica sabendo | Auditoria do esgotado; o cardápio do servidor se renova; telas abertas do cliente conferem a cada 60 s (P12). |
| No pedido | Pedido ainda não aceito ganha o aviso "Esgotado" (P12); o aceito segue, com o estoque já baixado. |
| Na cozinha | Recebe só o que a equipe aceitou ou confirmou mesmo esgotado. |
| No financeiro | Estoque pode ficar negativo; cancelar pelo motivo "Item em falta" devolve tudo. |

**Falhas:** E10 (Produto esgotado: cada canal com uma regra); E11 (Cardápio digital aberto não atualiza sozinho).

**Propostas:** P12 (Esgotado igual em todos os canais).

### 12. Erros de entrega

O prato foi para a mesa errada, faltou ou voltou. Desde a fase 2 (P10): o dono e o gerente desfazem "Entregue na mesa" nos primeiros 15 min (com motivo) e mandam refazer pratos sem cancelar nem cobrar de novo. No delivery existe a ocorrência, que some ao resolver.

```mermaid
flowchart LR
  pronto["Prato pronto<br/><small>aviso ao garçom · Já existe</small>"]:::nv_ok
  entrega["Entregue na mesa<br/><small>pedido Concluído · Já existe</small>"]:::nv_ok
  erro["Mesa errada, faltou, voltou<br/><small>percebido depois · Garçom</small>"]:::nv_note
  desfaz["Desfazer a entrega<br/><small>dono/gerente, 15 min, motivo · Fase 2</small>"]:::nv_ok
  refaz["Refazer prato<br/><small>volta para a cozinha, sem cobrar · Fase 2</small>"]:::nv_ok
  registro["Histórico do pedido<br/><small>quem, quando, o quê, motivo · Fase 2</small>"]:::nv_ok
  delivery["Delivery: ocorrência<br/><small>some ao resolver · Em parte</small>"]:::nv_warn
  pronto --> entrega
  entrega --> erro
  entrega -.->|delivery| delivery
  erro -.-> desfaz
  erro --> refaz
  desfaz -.-> registro
  refaz --> registro
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Mesa: desfazer a entrega e refazer o prato, Dono e Gerente (fase 2, P10). Delivery: ocorrência por quem tem Pedidos ou Entregas (Dono, Gerente, Caixa, Garçom, Cozinha, Entregador). |
| Permissão | Desfazer: 15 min, motivo obrigatório. Refazer: pedido de mesa Pronto ou Entregue, conta aberta. Delivery: áreas Pedidos ou Entregas. |
| Quem fica sabendo | Tempo real do pedido; linha do tempo e auditoria. Ocorrência de delivery: sem auditoria. |
| No pedido | Desfazer: Concluído volta para Pronto. Refazer: volta para Em preparo. |
| Na cozinha | REFAZER no Modo cozinha (até marcar Pronto) e tíquete REFAZER na fila; no modo antigo, a tela pede para avisar a cozinha. |
| No financeiro | O cliente não paga de novo; o prato perdido vai como desperdício. Concluir em dinheiro marca como pago mesmo sem caixa aberto; entrega cancelada não é paga ao entregador. |

**Falhas:** E9 ("Entregue na mesa" por engano não tem volta); E25 (Ocorrência de entrega some ao resolver).

**Propostas:** P10 (Erro de entrega na mesa); P18 (Troca de garçom e ocorrências com rastro).

### 13. Falhas de impressão ou de comunicação com a cozinha

A impressora falha ou para de responder. O servidor tenta de novo, marca o tíquete e alerta o dono; a cozinha continua vendo os pedidos no Modo cozinha. Fase 1 (P13): faixa no quadro e no Modo cozinha quando a impressora não responde ou um tíquete não saiu, e "Imprimir de novo" para o que falhou.

```mermaid
flowchart LR
  pedido["Pedido aceito<br/><small>tíquete criado junto · Já existe</small>"]:::nv_ok
  fila["Tíquete na fila<br/><small>um por pedido · Já existe</small>"]:::nv_ok
  tenta["3 tentativas<br/><small>espera 15 s, 1 min, 5 min · Já existe</small>"]:::nv_ok
  falhou["Falhou ou parado<br/><small>FAILED ou parado há 12 h · Já existe</small>"]:::nv_ok
  sem["Sem impressora há 5 min<br/><small>faixa para quem opera · Fase 1</small>"]:::nv_ok
  faixa["Faixa no quadro e na cozinha<br/><small>#quot;impressora sem resposta#quot; · Fase 1</small>"]:::nv_ok
  tela["Cozinha segue pela tela<br/><small>Modo cozinha · Já existe</small>"]:::nv_ok
  reimprime["Imprimir de novo<br/><small>Parado e Falhou · Fase 1</small>"]:::nv_ok
  pedido --> fila
  fila --> tenta
  tenta ==>|esgotou| falhou
  fila -.->|ninguém pegou| sem
  sem -.-> faixa
  falhou --> faixa
  faixa --> tela
  faixa -.-> reimprime
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Reimprimir: Dono, Gerente, Caixa, Garçom, Cozinha (área Pedidos). Ver alertas e trocar o modo de impressão: só o Dono. |
| Permissão | Área Pedidos para a fila; alertas, chaves e modo de impressão só do dono. |
| Quem fica sabendo | Fase 1 (P13): faixa no quadro e no Modo cozinha; alertas do programa da impressora para o dono. |
| No pedido | Segue normal; o detalhe mostra "Não impresso". |
| Na cozinha | Sem papel; vê pela tela se o Modo cozinha estiver aberto. |
| No financeiro | Não muda. |

**Falhas:** E12 (Falha de impressão não chega a quem está operando); E3 (No modo de impressão padrão, a cozinha não fica sabendo do cancelamento).

**Propostas:** P13 (Falha de impressão visível para quem opera); P4 (A cozinha sempre fica sabendo do cancelamento).

### 14. Perda de conexão e pedidos não sincronizados

A internet cai no painel, no celular do cliente ou no computador da impressora. O painel se reconecta e recarrega; o programa da impressora guarda o que imprimiu. Fase 1 (P14/P3): faixa "sem conexão" no quadro, no Modo cozinha e no Salão; envio de pedido bloqueado com o aparelho sem internet; QR com chave de idempotência.

```mermaid
flowchart LR
  cai["A conexão cai<br/><small>painel, cliente ou impressora · Fora do sistema</small>"]:::nv_note
  painel["Painel reconecta<br/><small>recarrega a cada 30 s · Já existe</small>"]:::nv_ok
  aviso["Aviso #quot;sem conexão#quot;<br/><small>quadro, cozinha, Salão e garçom · Fase 1</small>"]:::nv_ok
  cliente["Cliente envia sem rede<br/><small>vitrine ou QR · Cliente</small>"]:::nv_note
  chave["Pedido único<br/><small>chave de idempotência · Fase 1</small>"]:::nv_ok
  meus["Conferir #quot;Meus pedidos#quot;<br/><small>antes de reenviar · Já existe</small>"]:::nv_ok
  impressora["Programa da impressora<br/><small>guarda e confirma depois · Já existe</small>"]:::nv_ok
  volta["A conexão volta<br/><small>tudo recarrega · Já existe</small>"]:::nv_ok
  cai --> painel
  cai -.-> cliente
  cai -.-> impressora
  painel --> aviso
  cliente --> chave
  chave --> meus
  aviso --> volta
  meus --> volta
  impressora -.-> volta
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Automático. |
| Permissão | Não se aplica. |
| Quem fica sabendo | Ao reconectar, as telas recarregam; o programa da impressora volta a consultar. |
| No pedido | Não duplica: o reenvio do mesmo pedido devolve o que já foi gravado. |
| Na cozinha | Vê a faixa "sem conexão" enquanto a lista pode estar desatualizada. |
| No financeiro | Não muda. |

**Falhas:** E13 (Sem aviso de conexão caída no painel); E4 (Pedido pelo QR da mesa pode duplicar); E23 (Vitrine pode duplicar se a página for recarregada).

**Propostas:** P14 (Aviso de conexão); P3 (Pedido nunca sai duas vezes).

### 15. Divergências entre pedido, cozinha e cobrança

Onde o pedido, a cozinha e o dinheiro podem discordar hoje, e o que já se protege. Proposta final: um painel do dia com as divergências abertas.

```mermaid
flowchart LR
  pedido["Pedido<br/><small>fonte da verdade · Já existe</small>"]:::nv_ok
  cozinha["O que a cozinha recebeu<br/><small>tíquete e Modo cozinha · Já existe</small>"]:::nv_ok
  conta["Conta da mesa<br/><small>calculada no servidor · Já existe</small>"]:::nv_ok
  caixa["Caixa<br/><small>esperado × contado · Já existe</small>"]:::nv_ok
  cancelado["Cancelado sem aviso<br/><small>cartão CANCELADO na cozinha · Fase 1</small>"]:::nv_ok
  paga["Mesa paga com prato pendente<br/><small>#quot;Paga, aguardando pratos#quot; · Fase 1</small>"]:::nv_ok
  devolucao["Cancelado já pago<br/><small>devolução registrada · Fase 2</small>"]:::nv_ok
  fechamento["Diferença no fechamento<br/><small>motivo acima de R$ 5 · Já existe</small>"]:::nv_ok
  online["Conciliação online<br/><small>aviso no detalhe do pedido · Fase 1</small>"]:::nv_ok
  painel["Painel de divergências<br/><small>o dia, num lugar só · Falta</small>"]:::nv_fail
  pedido --> cozinha
  pedido --> conta
  pedido --> caixa
  cozinha ==> cancelado
  conta ==> paga
  caixa ==> devolucao
  caixa -.-> fechamento
  cancelado -.-> online
  online -.-> painel
  paga --> painel
  devolucao -.-> painel
  fechamento -.-> painel
  classDef nv_ok fill:#e7f5ec,stroke:#2f8a55,color:#1d3b29
  classDef nv_warn fill:#fdf3dc,stroke:#b7791f,color:#4a3510
  classDef nv_fail fill:#fde8e8,stroke:#c0392b,color:#4a1712
  classDef nv_note fill:#eef0f3,stroke:#7a8494,color:#2b3038
```

|  | Como é hoje |
| --- | --- |
| Quem pode | Conferir: hoje cada coisa numa tela diferente (caixa, impressoras, pedido); alertas de impressora e auditoria só para o Dono. |
| Permissão | Caixa: área Caixa; auditoria e alertas: só o dono. |
| Quem fica sabendo | Vários alertas são publicados sem tela que os mostre. |
| No pedido | Fonte da verdade; não é editável. |
| Na cozinha | Fica sabendo dos cancelamentos pelo Modo cozinha, em qualquer modo de impressão. |
| No financeiro | Recebimento da mesa sem estorno; a devolução do pedido pago e cancelado fica registrada (P16). |

**Falhas:** E3 (No modo de impressão padrão, a cozinha não fica sabendo do cancelamento); E14 (Mesa recebida aparece "Livre" com pratos ainda na cozinha); E16 (Cancelar pedido já pago com o caixa aberto não registra devolução); E21 (Alertas que nenhuma tela mostra); E15 (Botão Cancelar liberado em pedido que não pode ser cancelado).

**Propostas:** P4 (A cozinha sempre fica sabendo do cancelamento); P15 (Mesa paga com prato pendente); P16 (Devolução registrada ao cancelar pedido pago); P5 (Botões e alertas que dizem a verdade).

---

## Falhas encontradas

| # | Falha | O que acontece | Onde | Gravidade | Regras | Situação | Resolvida por |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | Não dá para corrigir nem cancelar um item | O item do pedido não tem estado (ativo/cancelado) e nenhuma rota muda produto ou quantidade. Produto ou quantidade errados obrigam a cancelar o pedido inteiro e lançar outro, sem ligação entre os dois; a cozinha recebe um cancelamento e um tíquete novo. | `packages/db/prisma/schema.prisma; apps/api/src/modules/orders/orders.service.ts` | Alta | 1, 2, 4 | Conferido no código | P6 |
| E2 | Mesa recebida por engano não tem volta | O recebimento é imutável (o próprio schema diz "correção = estorno registrado, P2") e não existe rota de estorno. Um pedido de mesa já recebido não pode ser cancelado (409). O valor fica para sempre no caixa e nos relatórios. | `packages/db/prisma/schema.prisma; apps/api/src/routes/tables.ts` | Alta | 2, 4 | Conferido no código | P8 |
| E3 | No modo de impressão padrão, a cozinha não fica sabendo do cancelamento | O modo padrão da loja é LEGACY: o tíquete de cancelamento só existe no modo fila (QUEUE). A faixa "Avise a cozinha" do painel depende de order.printMode, que a API não envia, então nunca aparece. No Modo cozinha o pedido cancelado só some da tela. | `apps/web/features/pedidos/orderActions.ts:93; apps/api/src/modules/orders/orders.view.ts; apps/api/src/modules/printJobs/printJobs.queue.ts` | Alta | 5 | Conferido no código | P4 |
| E4 | Pedido pelo QR da mesa pode duplicar | A rota do QR não usa chave de idempotência (a vitrine e o balcão usam). Depois de uma falha de rede, a tela pede para conferir "Meus pedidos", mas recarregar a página e enviar de novo cria outro pedido igual. Só há limite de envios por minuto. | `apps/api/src/routes/tables.ts; apps/web/features/operacao/MesaCardapioPage.tsx` | Alta | 4 | Conferido no código | P3 |
| E5 | Não existe pedido de cancelamento | O cancelamento é sempre direto. O funcionário bloqueado (pedido em preparo, só o dono cancela) não tem como pedir ao dono, e a tentativa não fica registrada. O cliente da mesa não pode cancelar nem pedir. Só o iFood tem um "cancelamento pedido", sem estado visível no pedido. | `apps/api/src/lib/orderStateMachine.ts; apps/api/src/modules/orders/orders.service.ts` | Média | 3 | Conferido no código | P7 |
| E6 | Não dá para transferir pedido entre mesas | A mesa do pedido só é gravada na criação. A saída hoje é juntar as mesas (soma as contas, mas cada pedido continua na mesa de origem) ou cancelar e lançar de novo (tíquete novo na cozinha e histórico sem o "movido de A para B"). | `apps/api/src/routes/tables.ts; apps/api/src/routes/manualOrders.ts` | Média | 2, 4 | A confirmar | P9 |
| E7 | Desfazer não pede motivo nem avisa os outros módulos | Desfazer volta o último passo (funcionário até 2 min, dono sem prazo), grava histórico e auditoria sem justificativa e só avisa o painel: iFood, WhatsApp e impressora não ficam sabendo. | `apps/api/src/modules/orders/orders.service.ts; apps/api/src/lib/orderStateMachine.ts` | Média | 2, 5 | Conferido no código | P2 |
| E8 | Auditoria da operação pode se perder e é incompleta | A auditoria de pedidos e mesas é gravada "dispara e esquece": se falhar, some sem rastro (só o caixa e dados pessoais usam a gravação estrita). A auditoria do cancelamento não guarda o texto do motivo nem o "já preparado". Avançar status não gera auditoria (só histórico). A tela de auditoria mostra só os últimos 200 registros. | `apps/api/src/lib/audit.ts; apps/api/src/modules/audit/audit.routes.ts` | Média | 2 | Conferido no código | P1 |
| E9 | "Entregue na mesa" por engano não tem volta | Concluído é estado final: ninguém desfaz, nem o dono. Não há como registrar "prato foi para a mesa errada" ou "prato faltou" e mandar refazer. | `apps/api/src/modules/orders/orders.service.ts; apps/api/src/lib/orderStateMachine.ts` | Média | 2 | Conferido no código | P10 |
| E10 | Produto esgotado: cada canal com uma regra | Vitrine e QR recusam produto esgotado; o balcão aceita (só recusa produto inativo); o Salão 3D bloqueia só no navegador; o iFood não confere. Pedido já aceito quando o produto acaba não gera aviso a ninguém. | `apps/api/src/routes/manualOrders.ts:90; apps/api/src/routes/tables.ts; apps/web/features/salao/SalaoExtras.tsx` | Média | 4, 5 | Conferido no código | P12 |
| E11 | Cardápio digital aberto não atualiza sozinho | O cliente com o cardápio aberto só descobre que o produto esgotou ao enviar o pedido (a tela então recarrega o cardápio). Não há aviso em tempo real para o cliente. | `apps/web/features/operacao/MesaCardapioPage.tsx; apps/api/src/plugins/menuRevalidation.ts` | Média | 5 | A confirmar | P12 |
| E12 | Falha de impressão não chega a quem está operando | Os eventos de tíquete falho, tíquete parado e impressora sem resposta são publicados, mas nenhuma tela os escuta. Os alertas de impressora são só do dono; a fila de impressão não atualiza sozinha; um tíquete FAILED só volta por 2ª via. O quadro e o Modo cozinha não mostram se o pedido foi impresso. | `apps/web/features/impressoras/PrintQueuePage.tsx; apps/api/src/jobs/queueWatch.ts; apps/api/src/modules/printJobs/printJobs.service.ts` | Média | 5 | A confirmar | P13 |
| E13 | Sem aviso de conexão caída no painel | Quadro de Pedidos, Modo cozinha e Salão 3D não mostram quando o tempo real caiu: depois da primeira carga, uma falha só mantém a lista antiga. O painel tenta de novo a cada 30 s, mas ninguém fica sabendo que a tela pode estar desatualizada. Não existe fila offline. | `apps/web/core/gateways/http/WebSocketRealtimeGateway.ts; apps/web/features/pedidos/hooks/usePedidos.ts` | Média | 5 | A confirmar | P14 |
| E14 | Mesa recebida aparece "Livre" com pratos ainda na cozinha | Receber a mesa não confere se os pedidos foram entregues. Depois do recebimento a mesa fica Livre no Salão e em Mesas, enquanto a cozinha ainda prepara e o garçom ainda tem prato para servir. | `apps/api/src/routes/tables.ts` | Média | 4, 5 | Conferido no código | P15 |
| E15 | Botão Cancelar liberado em pedido que não pode ser cancelado | Os bloqueios "mesa já recebida" e "caixa já fechado" estão declarados mas não são calculados: o botão aparece e o clique falha com erro. | `apps/api/src/lib/orderStateMachine.ts` | Média | 4 | Conferido no código | P5 |
| E16 | Cancelar pedido já pago com o caixa aberto não registra devolução | Um pedido do balcão pago em dinheiro e cancelado com o caixa aberto some do esperado sem movimento de devolução. Cartão e Pix pela chave cancelados também não deixam registro de que o dinheiro voltou ao cliente. | `apps/api/src/lib/saleLines.ts; apps/api/src/modules/orders/orders.service.ts` | Média | 2, 4 | A confirmar | P16 |
| E17 | Permissões grossas e sem hierarquia entre funções | A área Pedidos libera aceitar, cancelar, lançar, confirmar Pix e pausar a loja: a Cozinha e o Garçom fazem tudo isso. O Gerente tem os mesmos limites de cancelamento que o Garçom (só o dono cancela em preparo). Funcionário sem função cadastrada recebe todas as áreas. | `apps/api/src/lib/staffAreas.ts; packages/shared-types/src/constants.ts; apps/api/src/plugins/auth.ts:113-114` | Média | 2 | Conferido no código | P7, P11 |
| E18 | Trocar o garçom só no Salão 3D e sem o garçom anterior no registro | A troca existe só no Salão 3D (plano PRO); a tela Mesas não tem. A auditoria grava o novo garçom, não o anterior nem motivo. Em mesas juntas, grava só na mesa principal. | `apps/api/src/routes/tables.ts; apps/web/features/salao/SalaoExtras.tsx` | Baixa | 2 | A confirmar | P18 |
| E19 | Desconto na mesa, juntar e separar sem motivo | O desconto ao receber a mesa (limitado para funcionário) não pede motivo, ao contrário do pedido do balcão. Juntar e separar mesas também não. | `apps/api/src/routes/tables.ts; apps/api/src/routes/manualOrders.ts` | Baixa | 2 | A confirmar | P2 |
| E20 | Dividir a conta é só uma calculadora | A tela divide igual ou por valores e aceita até 10 formas de pagamento, mas o recebimento leva sempre a conta inteira: não dá para receber só parte (uma pessoa ou um pedido) e deixar o resto aberto. | `apps/web/features/operacao/splitBill.ts; apps/api/src/routes/tables.ts` | Baixa | 4 | A confirmar | P17 |
| E21 | Alertas que nenhuma tela mostra | "Conciliação necessária" (pagamento online) chega ao painel no detalhe do pedido, mas nenhum componente mostra. O alerta de diferença de caixa acima da tolerância é publicado e nenhuma tela escuta. | `apps/web/core/domain/orderDetail.ts; apps/api/src/routes/cashier.ts` | Baixa | 4 | Conferido no código | P5 |
| E22 | Sem conta impressa da mesa | Fechar a mesa não imprime nada: não há pré-conta nem comprovante da mesa para conferir com o cliente. | `packages/db/prisma/schema.prisma; apps/api/src/routes/tables.ts` | Baixa | 5 | A confirmar | P17 |
| E23 | Vitrine pode duplicar se a página for recarregada | A vitrine usa chave de idempotência, mas guardada só na memória da página: recarregar depois de uma falha de rede gera chave nova e o pedido pode sair duas vezes (o balcão guarda a chave na sessão e não tem esse problema). | `apps/web/features/loja/orderAttempt.ts` | Média | 4 | A confirmar | P3 |
| E24 | Detalhe do pedido sem linha do tempo completa | O detalhe mostra o papel de quem cancelou (Dono/Funcionário), não a pessoa, e só as últimas linhas do histórico. Não há uma linha do tempo do pedido com quem fez cada passo. | `apps/web/features/pedidos/detail` | Baixa | 2 | A confirmar | P1 |
| E25 | Ocorrência de entrega some ao resolver | A ocorrência de entrega (delivery) é texto livre, não gera auditoria e "resolver" apaga o texto; o rastro fica só no histórico do entregador. | `apps/api/src/routes/deliveries.ts` | Baixa | 2 | A confirmar | P18 |

## Melhorias propostas

Ordem sugerida: a fase 1 é base (registro, motivo, pedido único, avisos honestos) e quase não cria tela; a fase 2 traz os fluxos novos de correção; a fase 3 completa a conta.

### Fase 1: base (sem tela nova grande)

| # | Proposta | O que muda | Resolve | Cenários | Aplicada |
| --- | --- | --- | --- | --- | --- |
| P1 | Registro de exceções que não se perde | Auditoria estrita (na mesma transação) para cancelar, desfazer, receber, juntar, separar, trocar garçom e desconto; guardar sempre quem, quando, motivo (código + texto) e o "já preparado". Linha do tempo completa no detalhe do pedido, com o nome da pessoa. | E8, E24 | Erro ao lançar, Cancelar em preparo, Trocar garçom | 15/12/2026: cancelar, desfazer, receber, juntar, separar e trocar garçom gravam a auditoria na mesma transação (o garçom anterior também). Linha do tempo no detalhe do pedido, com o nome ou o papel (nunca o e-mail). Juntar e separar não pedem motivo (rotina). |
| P2 | Motivo obrigatório onde falta | Desfazer, desconto na mesa, juntar e separar pedem motivo (lista curta + texto). Desfazer avisa iFood e impressora quando o passo desfeito já tinha saído. | E7, E19 | Cancelar um item, Alterar pedido na cozinha, Transferir entre mesas, Dividir e juntar contas | 15/12/2026: desfazer pede motivo (lista fechada; "Outro" com texto). Dentro da janela, o "Desfazer" do aviso usa "Toque errado"; fora dela o motivo é obrigatório. Desconto da mesa pede motivo da mesma lista do balcão, gravado só como código na auditoria. Não feito: desfazer não avisa o iFood (não há como desconfirmar lá) nem a impressora; juntar e separar não pedem motivo (rotina, mas ficam auditados). |
| P3 | Pedido nunca sai duas vezes | Chave de idempotência no pedido pelo QR (como o balcão faz, guardada na sessão do navegador) e a chave da vitrine guardada na sessão. Mesmo pedido reenviado devolve o pedido já criado. | E4, E23 | Pedido duplicado, Sem conexão | 15/12/2026: a rota do QR aceita chave de idempotência; vitrine e QR guardam a chave na aba (sobrevive a recarregar). |
| P4 | A cozinha sempre fica sabendo do cancelamento | Tíquete de cancelamento também no modo LEGACY (ou adotar o modo fila como padrão), a API envia o modo de impressão no pedido para a faixa "Avise a cozinha" aparecer, e o Modo cozinha mostra o pedido como CANCELADO por alguns minutos em vez de sumir. | E3 | Alterar pedido na cozinha, Cancelar em preparo, Falha de impressão, Divergências | 15/12/2026: o Modo cozinha mostra por 10 min o cartão CANCELADO (com o motivo) do pedido que estava aceito ou em preparo, apita e some no "Ok, vi"; o quadro recebe o modo de impressão e mostra "Avise a cozinha" no modo LEGACY. Loja nova já nasce no modo fila (D3), onde o tíquete de cancelamento sai sozinho; o alerta de fila parada só vale para loja com impressora. Ficou para depois: tíquete de cancelamento no LEGACY (lojas antigas que não trocarem de modo). |
| P5 | Botões e alertas que dizem a verdade | Calcular os bloqueios "mesa já recebida" e "caixa fechado" (botão desabilitado com a explicação) e mostrar os alertas que já existem: conciliação de pagamento e diferença de caixa. | E15, E21 | Reabrir mesa, Divergências | 15/12/2026: cancelar já vem bloqueado com a explicação quando a mesa foi recebida ou (para o funcionário) o caixa fechou; "Pagamento para conferir" no detalhe do pedido; aviso ao dono no quadro quando um caixa fecha com diferença acima da tolerância. |
| P13 | Falha de impressão visível para quem opera | Faixa no quadro de Pedidos e no Modo cozinha quando a impressora não responde ("os pedidos aparecem só na tela"), ouvindo os eventos que já existem; "Imprimir de novo" também para tíquete FAILED; marca "não impresso" no cartão do pedido. | E12 | Falha de impressão | 15/12/2026: faixa no quadro e no Modo cozinha (impressora sem resposta ou tíquete que não saiu) e "Imprimir de novo" para o tíquete que falhou. |
| P14 | Aviso de conexão | Indicador "sem conexão, tentando de novo" no quadro, no Modo cozinha e no Salão (o Modo garçom já tem). Sem fila offline: enviar pedido sem conexão fica bloqueado com aviso claro, para não criar duplicidade. | E13 | Sem conexão | 15/12/2026: faixa de conexão no quadro, no Modo cozinha e no Salão; sem internet, balcão, QR e vitrine não tentam enviar e avisam. Queda só do servidor não bloqueia (a chave evita o duplicado). |
| P15 | Mesa paga com prato pendente | Receber a mesa avisa quando há pedido ainda não entregue, e a mesa fica "Paga, aguardando pratos" em vez de Livre até o último prato ser entregue. | E14 | Reabrir mesa, Divergências | 15/12/2026: receber a mesa avisa os pedidos não entregues; Mesas e Salão mostram "Paga, aguardando pratos" (até 6 h depois do pagamento). O status da mesa e o Salão 3D não mudam. |

### Fase 2: fluxos novos de correção

| # | Proposta | O que muda | Resolve | Cenários | Aplicada |
| --- | --- | --- | --- | --- | --- |
| P6 | Cancelar e corrigir item, sem apagar | O item ganha estado (ativo, cancelamento pedido, cancelado) com quem, quando e motivo; nunca é apagado. Corrigir produto ou quantidade = cancelar o item + lançar o certo no mesmo pedido. A cozinha recebe um tíquete de ALTERAÇÃO (o que saiu e o que entrou). A conta soma só os itens ativos. | E1 | Erro ao lançar, Item ou quantidade errados, Cancelar um item, Alterar pedido na cozinha | 15/12/2026: "Cancelar item" e "Acrescentar item" no detalhe do pedido, com a regra do cancelamento (a equipe antes do preparo; o dono e o gerente depois; acrescentar, qualquer um da equipe). O item cancelado fica riscado com quem, quando e motivo e sai do total, da conta da mesa e dos relatórios; o total é refeito no servidor. Estoque: volta, ou vira desperdício se "já foi feito" (D6); o acrescentado baixa na hora. Na fila de impressão sai o tíquete de ALTERAÇÃO quando a cozinha já tinha o pedido, e o Modo cozinha mostra o item riscado com "Não preparar". Não muda: pedido do iFood, com cupom, com pagamento ou de mesa já recebida (cancelar e lançar de novo). Ficou para depois: pedido de cancelamento de UM item (a equipe em preparo pede o do pedido) e o tíquete de alteração no modo antigo de impressão. |
| P7 | Pedido de cancelamento e aprovação | Quem não pode cancelar (garçom, caixa, cozinha; o cliente do QR não pede, D5) PEDE: o pedido ou item fica "cancelamento pedido", a cozinha vê o aviso e responde "já preparado" ou "não comecei", e o dono ou o gerente (D1) aprova ou recusa com motivo. Só a aprovação cancela, estorna estoque e avisa o cliente. | E5, E17 | Item ou quantidade errados, Cancelar um item, Cancelar em preparo | 15/12/2026, por pedido inteiro: "Pedir cancelamento" com motivo para quem não pode cancelar; faixa no cartão, aviso no quadro para o dono e o gerente e cartão no Modo cozinha, onde a cozinha responde "Já preparado" ou "Ainda não começou". Quem decide cancela pela folha normal (já preenchida com o motivo e, se preparado, o desperdício) ou recusa com motivo. Um pedido de cancelamento aberto por vez; concluir o pedido fecha o pedido em aberto. Tudo na linha do tempo; a auditoria guarda só códigos. Por item: com a P6. Ficou para depois: o aviso no Salão 3D. |
| P8 | Estornar o recebimento e reabrir a mesa | Só o dono, com o código de segurança e motivo: o recebimento fica marcado como estornado (nunca apagado), os pedidos voltam para a conta aberta, o caixa recebe a devolução do dinheiro e os relatórios descontam. Reabrir a mesa é isso. | E2 | Reabrir mesa | 15/12/2026: na conta da mesa, "Recebimentos recentes" (últimas 24 h) com "Estornar e reabrir a conta" só para o dono, com motivo de uma lista ("Outro" pede texto) e o código de segurança. O recebimento fica marcado (quando, quem, motivo), nunca apagado; os pedidos voltam para a conta aberta; o dinheiro sai do caixa aberto como DEVOLUÇÃO (sem caixa aberto, não estorna); cartão, Pix e vale aparecem como "Devolva ao cliente R$ X" e ficam na auditoria. O recebimento estornado sai das vendas, do caixa e dos relatórios. Ficou para depois: gerente e caixa pedirem o estorno ao dono; mesas que estavam juntas não se juntam de novo (cada pedido volta à sua mesa); listar as vendas estornadas à parte nos relatórios; marcar "devolvido" no cartão ou no Pix (hoje é lembrete). |
| P9 | Transferir pedido ou item entre mesas | Mover pedido (ou item) da mesa A para a B com histórico "movido de A para B", aviso ao Salão, a Mesas e ao garçom das duas mesas. A cozinha recebe um tíquete curto de MESA ALTERADA se o pedido ainda não foi servido. | E6 | Erro ao lançar, Transferir entre mesas | 15/12/2026, pedido inteiro: "Mudar de mesa" em cada pedido da conta (Mesas), para quem trabalha em Mesas (dono, gerente, caixa e garçom), com motivo de uma lista ("Outro" pede texto). Só pedido de mesa não cancelado, não recebido e não pago; a mesa nova precisa estar ativa. A troca fica no histórico do pedido ("01 → 05", quem, motivo) e na auditoria (só códigos); a conta vai junto e as duas mesas se atualizam. Na fila (D3), com o tíquete já impresso e o prato ainda na cozinha, sai o tíquete MESA ALTERADA; no modo antigo a tela pede para avisar a cozinha. Ficou para depois: mover um item só e o botão no Salão e no Modo garçom. |
| P10 | Erro de entrega na mesa | "Desfazer entrega" para dono e gerente, com motivo e janela curta; e a ocorrência "prato faltou / mesa errada / voltou" que devolve o prato para a cozinha (refazer) sem cancelar o pedido. | E9 | Erro de entrega | 15/12/2026: o dono e o gerente desfazem "Entregue na mesa" (Concluído volta para Pronto) nos primeiros 15 min, sempre com motivo; depois disso ninguém, nem o dono. "Refazer prato" no detalhe do pedido de mesa Pronto ou Entregue (conta aberta), para o dono e o gerente: escolhe os pratos e o motivo; o pedido volta para Em preparo sem cobrar de novo, o Modo cozinha mostra REFAZER e, na fila, sai o tíquete REFAZER; "o prato feito se perdeu" lança os insumos como desperdício. Tudo na linha do tempo e na auditoria (só códigos). Ficou para depois: o garçom e o caixa pedirem pela tela. |
| P11 | Permissões por ação, com hierarquia | A matriz desta auditoria vira a fonte única: cada ação diz quais funções fazem, quais pedem e quem aprova. Ex.: Cozinha avança e cancela antes do preparo (D2), depois só pede, e não pausa a loja; Gerente aprova cancelamento (D1). Funcionário sem função fica sem acesso até o dono escolher. | E17 | Matriz de permissões | Em parte, 15/12/2026: o gerente (função Gerente escolhida) cancela em qualquer estado aberto, menos pedido pago online, e decide pedido de cancelamento; a cozinha e o resto da equipe cancelam antes do preparo e pedem depois. Funcionário sem função NÃO conta como gerente (só cancela antes do preparo). Ficou para depois: a matriz como fonte única no código, a cozinha não pausar a loja e o funcionário sem função ficar sem acesso (trancaria quem já trabalha assim). |
| P12 | Esgotado igual em todos os canais | Estoque zerado esgota o produto sozinho (D4). A mesma regra no servidor para todos: o balcão e o Salão avisam e pedem confirmação do funcionário; o iFood marca o pedido para conferência. Ao esgotar, os pedidos abertos com o produto ganham um aviso. O cardápio aberto confere a disponibilidade de tempos em tempos. | E10, E11 | Produto indisponível | 15/12/2026: insumo da ficha técnica que a loja acompanha (já teve compra ou contagem) e chega a zero esgota o produto sozinho na vitrine, no QR, no Salão e no Cardápio do painel ("Sem estoque: Carne"); a compra ou a contagem seguinte traz de volta. O esgotado manual continua à parte. O balcão e o "Acrescentar item" avisam e pedem "Lançar mesmo assim" (fica na auditoria); o Salão bloqueia. Pedido ainda não aceito (inclusive iFood e agendado) com produto que esgotou depois ganha o aviso "Esgotado: ..." no quadro e no detalhe; o aceito já baixou o estoque dele. O cardápio aberto do cliente confere a cada 60 s e ao voltar para a aba. Ficou para depois: a ficha de uma opção (adicional) não esgota a opção; insumo cadastrado só para o custo (nunca comprado nem contado) não esgota nada. |
| P16 | Devolução registrada ao cancelar pedido pago | Cancelar pedido já pago gera a devolução no caixa aberto (dinheiro) ou um registro "devolver ao cliente" (cartão, Pix pela chave), com quem e motivo. | E16 | Divergências | 15/12/2026: pedido pago à mão e cancelado registra a devolução na mesma transação. Dinheiro recebido no caixa aberto vira DEVOLUÇÃO nesse caixa, com quem lançou; o caixa mostra o recebido e a devolução, e o esperado não muda. Cartão, Pix pela chave e vale ficam como "Devolver R$ X ao cliente" no detalhe do pedido, e a auditoria guarda forma, valor e motivo. O dinheiro de caixa já fechado segue o fluxo que já existia (devolução no caixa atual, só o dono). Fora: pagamento online (estorno pelo provedor), mesa (estorno do recebimento, P8) e iFood. Ficou para depois: marcar "devolvido" no cartão ou no Pix (hoje é lembrete). |

### Fase 3: acabamento

| # | Proposta | O que muda | Resolve | Cenários | Aplicada |
| --- | --- | --- | --- | --- | --- |
| P17 | Receber parte da conta e conta impressa | Receber por pessoa ou por pedido deixando o resto aberto; imprimir a pré-conta e o comprovante da mesa. | E20, E22 | Dividir e juntar contas | — |
| P18 | Troca de garçom e ocorrências com rastro | Trocar o garçom também na tela Mesas, registrando o anterior; ocorrência de entrega com auditoria e sem apagar o texto ao resolver. | E18, E25 | Trocar garçom, Erro de entrega | — |

## Decisões do dono (respondidas em 15/12/2026)

| # | Pergunta | Resposta do dono | O que muda |
| --- | --- | --- | --- |
| D1 | Quem aprova pedido de cancelamento: só o dono ou também o gerente? | O gerente também. | Aplicada em 15/12/2026 (P7): dono e gerente decidem o pedido de cancelamento; o gerente também cancela direto, menos pedido pago online. |
| D2 | A cozinha pode cancelar sozinha antes do preparo (hoje pode, pela área Pedidos)? | Pode. | Aplicada em 15/12/2026: a cozinha segue cancelando Pendente ou Aceito sem pagamento online; em preparo, pede (P7). |
| D3 | O modo de impressão padrão passa a ser fila (QUEUE)? | Sim, fila. | Aplicada em 15/12/2026: loja nova já nasce na fila; loja antiga troca na tela Impressoras. |
| D4 | Estoque zerado esgota o produto sozinho? | Esgota sozinho. | Aplicada em 15/12/2026 (P12): insumo acompanhado (com compra ou contagem) que zera esgota o produto sozinho; o Cardápio do painel mostra "Sem estoque" e o pedido ainda não aceito, "Esgotado". |
| D5 | O cliente do QR da mesa pode pedir cancelamento pelo celular? | Não pode. | Aplicada em 15/12/2026 (P7): só a equipe pede cancelamento (não há rota pública); o cliente da mesa fala com o garçom. |
| D6 | Item já preparado e cancelado: cobra, dá cortesia ou só lança como desperdício? | Desperdício. | Aplicada em 15/12/2026: no pedido (P7), a folha já vem marcada como desperdício quando a cozinha disse "Já preparado"; no item (P6), a folha de cancelar item tem "O item já foi feito": os insumos não voltam e contam como desperdício. |

## Front-end do sócio

- A página `/dev/excecoes` é nova e só existe em desenvolvimento; reaproveita sem alterar o `FlowChart` da Saúde do sistema, `fluxos.css` e os componentes do design system. Registrada em `docs/PARA-O-FRONTEND.md`.
- As fases 1 e 2 tocaram telas do sócio (quadro e detalhe do pedido, Histórico, Salão, Mesas, fechar conta, Modo cozinha, QR da mesa), sempre reaproveitando os componentes existentes (`StateMessage`, `StatusBadge`, as classes da folha de cancelamento) e sem mudar a identidade visual nem o Salão 3D. Cada toque está listado em `docs/PARA-O-FRONTEND.md`.
