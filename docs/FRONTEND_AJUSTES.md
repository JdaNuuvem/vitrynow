# FRONTEND_AJUSTES: o que revisar, adaptar e implementar no frontend

**Para:** o sócio que cuida do `apps/web`. **De:** o lado backend/infra, a pedido do dono. **Data:** 16/12/2026.

**O que é:** a auditoria de tudo o que foi definido e mudado no funcionamento da operação do restaurante, organizada pelos 12 módulos que o dono listou. Para cada módulo: o que já existe, o que já foi mudado nas suas telas e precisa da sua revisão, o que está proposto e o que ainda falta fazer. Cada tarefa tem prioridade, dependência do backend e critério de conclusão.

**O que não é:** nenhuma linha de código mudou para gerar este documento. Ele não propõe visual novo: toda tarefa usa os componentes e tokens que você já tem.

**Leia junto:** `docs/PARA-O-FRONTEND.md` (o registro de cada toque feito nas suas telas, com data), `docs/AUDITORIA-EXCECOES.md` (o mapa das exceções: quem pode, quem fica sabendo, o que muda) e a tela `/dev/excecoes`.

---

## Como ler

- **Módulos 1 a 12**, na ordem que o dono pediu. Cada um tem: resumo, telas e arquivos, "O que já existe (só conferir)", tarefas e dependências do backend.
- **Cada tarefa** tem um ID (por exemplo `CANC-03`), o tipo, a prioridade, se já está publicada, onde mexer, o que fazer, como funciona, o que mostra, botões e avisos, estados visuais, tempo real, o que consome do backend, a fonte da regra e a lista "Pronto quando".
- **A fonte** diz onde a regra foi definida: uma seção do `docs/PARA-O-FRONTEND.md`, uma proposta ou falha da auditoria de exceções, uma decisão do dono ou um achado de `/plataforma/fluxos`. Nada aqui é ideia nova: se não há fonte, o item está em "Dúvidas e inconsistências", no fim.

### Legenda

| Campo | Valor | O que significa |
|---|---|---|
| Tipo | Existente | Já funciona. Fica na tabela "O que já existe"; basta conferir. |
| Tipo | Adaptação já aplicada (revisar) | O lado backend já mexeu na sua tela, com autorização do dono. Você revisa, ajusta o acabamento se quiser e assume o código. |
| Tipo | Adaptação proposta | Mudança numa tela sua que foi proposta e NÃO foi aplicada. Você implementa. |
| Tipo | Nova implementação | Definida, mas ainda não existe no frontend. A tarefa diz se o backend já está pronto. |
| Prioridade | P1 | Revisar o que já está aplicado e vai para produção, ou bug visível na operação. |
| Prioridade | P2 | Regra definida e backend pronto: dá para fazer agora. |
| Prioridade | P3 | Depende de decisão do dono (fase 3, "ficou para depois") ou de backend que ainda não existe. Não comece sem o sinal. |
| Publicado | só local | Está só no ambiente local do dono (branch `teste/tudo-local`), ainda sem commit. |
| Publicado | na main | Já está no GitHub, na `main`. |
| Publicado | não feito / ainda não existe | A tarefa ainda não foi feita no frontend. |
| Publicado | base só local / base na main | A tarefa não foi feita; a tela ou o backend em que ela se apoia está só no local, ou já na `main`. |

### Códigos que aparecem nas fontes

- **E1, E2…** falha encontrada na auditoria de exceções (o sistema antes da correção).
- **P1, P2…** proposta da auditoria de exceções. Fase 1 e fase 2 foram aplicadas em 15/12/2026 (a P11 em parte). **Fase 3 (P17 e P18) aguarda o sinal do dono.** Quando uma proposta aplicada diz "Ficou para depois", aquele pedaço está definido, mas não foi feito.
- **D1 a D6** decisões do dono (15/12/2026):
  - D1: o gerente também aprova cancelamento.
  - D2: a cozinha pode cancelar antes do preparo.
  - D3: o modo de impressão padrão é a fila.
  - D4: o estoque zerado esgota o produto sozinho.
  - D5: o cliente do QR não pode pedir cancelamento.
  - D6: item já preparado e cancelado vira desperdício.
- **A1, A2…** achado da auditoria de fluxos (`apps/web/features/fluxos/achados.ts`). Decisão do dono: nas suas telas, só comportamento, sem visual; A18 (nomes) e A26 (landing) ficam só como proposta.

---

## Atualização: publicado na main em 16/12/2026

1. **O trabalho de 15/12 e 16/12/2026 foi para a `main`** (fases 1 e 2 das exceções, Modo garçom, Modo cozinha, aviso "Prato pronto", links da mesa (NFC), Reels na mesa, reserva pelo cliente). Onde uma tarefa diz "publicado: só local", leia "na main desde 16/12/2026".
2. **Migrações do banco** que subiram junto e rodam sozinhas no deploy (serviço `migrate`): `20261218120000_reserva_cliente_metricas_reels`, `20261219120000_pedido_cancelamento`, `20261220120000_alteracao_item_pedido`, `20261221120000_esgotado_pelo_estoque`, `20261222120000_estorno_recebimento_mesa`, `20261222130000_troca_de_mesa`, `20261222140000_refazer_prato`, `20261222150000_desperdicio_pedido_refeito`.
3. **Já resolvidas pela PR #290** (achados de `/plataforma/fluxos`), escrita em paralelo a esta auditoria. Confira e marque como feitas:
   - **CANC-08**: motivo "Agendamento não atendido" (A15).
   - **CANC-09**: estorno encerrado não aparece em andamento (A12).
   - **CARD-08**: erros do checkout lidos pelo código (A28).
   - **MESA-05**: "Aceitar pedido" do QR na tela Mesas (A10).
   - **PERM-05**: página só do dono barrada também pelo endereço (A8).
   - **PERM-06**: Início chama só as rotas das áreas da pessoa (A9).
4. **Juntado na junção com a main:**
   - a conexão de tempo real ficou uma por aba (A17) e continua avisando a faixa de conexão (`watchConnection`);
   - o pedido único pelo QR da mesa (P3 e A6) ficou com uma implementação só;
   - o bloqueio de cancelar com mesa recebida ou caixa fechado (P5 e A11) ficou com uma regra só;
   - a reserva pedida pelo cliente ("Aguardando confirmação") entrou nas regras novas da reserva (#302): a mesa reservada fica cinza até o gerente marcar Chegou ou Não veio.
   - A dúvida "Tempo real em conflito na junção" está resolvida. A do "Aviso em dobro" (A16 e as faixas do quadro) continua aberta.
5. **Instalador da impressora:** os tíquetes novos (ALTERAÇÃO, MESA ALTERADA e REFAZER, versão 6 do tíquete) exigem o programa novo. O instalador servido na página Impressoras ainda não foi refeito; as versões antigas imprimem só um resumo na observação do tíquete.
6. A página dos achados mudou de `/dev/fluxos` para `/plataforma/fluxos` (só administrador da plataforma).

## Regras que valem para todas as tarefas

- **Design system** (`docs/frontend/DESIGN-SYSTEM.md`): `PageHeading`, `Panel`, `Button`, `Field`, `StateMessage`, `StatusBadge`, `DataTable` e `Pagination` (`@/shared/design/components`), `Tabs` (`@/shared/design/Tabs`), `Modal` (`@/shared/ui/Modal`, que já cuida de foco, Escape e devolução do foco) e `Icon`. Cores só pelos tokens de `shared/design/tokens.css`. As folhas de decisão (cancelar, motivo, mudar de mesa, refazer) usam as classes `cancel-dialog` de `features/pedidos/pedidos-acoes.css`. Confira claro e escuro, celular e desktop, texto comprido, lista vazia e erro.
- **Quem pode fazer o quê vem do servidor.** O pedido traz `allowedTransitions`, `blocked` (botão bloqueado com o motivo), `canUndo`, `cancel`, `canRequestCancel`, `canDecideCancelRequest`, `itemEdit`, `canRemake` e afins. A tela mostra, esconde ou bloqueia a partir desses campos e nunca recalcula a regra (`docs/SSOT.md`).
- **Textos de erro vêm do catálogo único** `packages/shared-types/src/errorMessages.ts`, pelo `code` da resposta (o web já consulta o catálogo em `extractErrorMessage`). Não escreva texto de erro novo na tela; os códigos de cada fluxo estão nas tarefas.
- **Quem fez o quê mostra o nome ou o papel, nunca o e-mail.**
- **A cena 3D do Salão não muda.** O que muda no Salão fica nos painéis e avisos ao redor da cena.
- **Guardas em teste** reprovam cópias de dados que têm fonte única (fuso, dinheiro, status, cores, textos de erro, rótulos de auditoria). Rode a suíte do web antes de dar uma tarefa por concluída.

## Critério de conclusão comum a toda tarefa

- [ ] Os itens de "Pronto quando" da tarefa estão conferidos na tela, em celular e desktop, no tema claro e no escuro.
- [ ] `npm run typecheck` e `NODE_OPTIONS=--no-experimental-webstorage npx vitest run` passam em `apps/web`.
- [ ] Nenhuma cor, texto de erro, status ou papel foi copiado: tudo vem dos tokens, do catálogo e de `@meucardapio/shared-types`.
- [ ] Se a tela é sua e mudou de comportamento, a mudança está anotada em `docs/PARA-O-FRONTEND.md`.

## Decisões do dono que ainda faltam (bloqueiam tarefas P3)

- **Funcionário sem função (PERM-04):** na tela Equipe o selo mostra "Funcionário", mas o "Mudar acesso" abre com Gerente marcado, e salvar sem mexer o torna gerente. Enquanto isso, o sistema não o trata como gerente (não aprova cancelamento, não desfaz entrega, não manda refazer). Falta o dono dizer se ele deve contar como gerente ou se a escolha da função passa a ser obrigatória.
- **Fase 3 das exceções:** P17 (receber parte da conta e conta impressa) e P18 (troca de garçom e ocorrências com rastro) aguardam o sinal.
- **"Ficou para depois"** das propostas aplicadas: cada pendência aparece como tarefa P3 no módulo dela.

---

## Visão geral: todas as tarefas

74 tarefas: 42 P1, 10 P2 e 22 P3. Marque aqui conforme concluir; o detalhe de cada uma está no módulo.

### P1: revisar o que já está aplicado, ou bug visível

- [ ] **NFC-01** (1. NFC e Linktree) · Adaptação já aplicada (revisar) · Linktree comum e "Reservar mesa" nos links da loja · publicado: só local
- [ ] **NFC-02** (1. NFC e Linktree) · Adaptação já aplicada (revisar) · Links da mesa (o endereço gravado no NFC) · publicado: só local
- [ ] **NFC-03** (1. NFC e Linktree) · Adaptação já aplicada (revisar) · "Copiar link do NFC" em Mesas e QR · publicado: só local
- [ ] **CARD-01** (2. Cardápio digital) · Adaptação já aplicada (revisar) · Pedido único ao reenviar e envio bloqueado sem internet · publicado: só local (a chave da vitrine, de 12/12, já está na main)
- [ ] **CARD-02** (2. Cardápio digital) · Adaptação já aplicada (revisar) · Cardápio aberto confere o esgotado sozinho · publicado: só local
- [ ] **CARD-03** (2. Cardápio digital) · Adaptação já aplicada (revisar) · Reserva pedida pelo cliente · publicado: só local
- [ ] **CARD-04** (2. Cardápio digital) · Adaptação já aplicada (revisar) · Recibo da vitrine: Pix pela chave, comprovante e acompanhamento · publicado: na main
- [ ] **CARD-05** (2. Cardápio digital) · Adaptação já aplicada (revisar) · Cardápio na raiz do app (`/<slug>`) · publicado: na main
- [ ] **REELS-01** (3. Cardápio Reels) · Adaptação já aplicada (revisar) · Reels no cardápio da mesa · publicado: só local
- [ ] **REELS-02** (3. Cardápio Reels) · Adaptação já aplicada (revisar) · Métricas dos vídeos no cardápio (vitrine e mesa) · publicado: só local
- [ ] **REELS-03** (3. Cardápio Reels) · Adaptação já aplicada (revisar) · Números de cada vídeo na página Reels · publicado: só local
- [ ] **SALAO-01** (4. Salão 3D) · Adaptação já aplicada (revisar) · Revisar a faixa de conexão e o selo "Paga, aguardando pratos" · publicado: só local
- [ ] **SALAO-02** (4. Salão 3D) · Adaptação já aplicada (revisar) · Revisar a gaveta de Reservas: pedido do cliente, chave do link e contador · publicado: só local
- [ ] **SALAO-03** (4. Salão 3D) · Adaptação proposta · "Organizar salão" perde o que não foi salvo quando chega reserva ou reconexão · publicado: na main
- [ ] **BALCAO-01** (5. Painel do balcão) · Adaptação já aplicada (revisar) · Revisar as faixas novas do quadro: impressão e diferença de caixa · publicado: só local
- [ ] **BALCAO-02** (5. Painel do balcão) · Adaptação já aplicada (revisar) · Revisar o detalhe: "Pagamento para conferir" e "Histórico do pedido" · publicado: só local
- [ ] **BALCAO-03** (5. Painel do balcão) · Adaptação proposta · Corrigir o aviso flutuante cortado no celular · publicado: base na main
- [ ] **BALCAO-06** (5. Painel do balcão) · Adaptação já aplicada (revisar) · Revisar os avisos de tempo real da main (A16) junto com as faixas do quadro · publicado: na main
- [ ] **GARCOM-01** (6. Atendimento por garçom) · Adaptação já aplicada (revisar) · Revisar o Modo garçom (tela nova e entrada no menu) · publicado: só local
- [ ] **GARCOM-02** (6. Atendimento por garçom) · Adaptação já aplicada (revisar) · Revisar a faixa "Prato pronto para servir" no Salão e em Mesas · publicado: só local
- [ ] **KDS-01** (7. Cozinha (KDS)) · Adaptação já aplicada (revisar) · Revisar a tela Modo cozinha · publicado: só local
- [ ] **KDS-02** (7. Cozinha (KDS)) · Adaptação já aplicada (revisar) · Revisar o cartão de pedido cancelado · publicado: só local
- [ ] **KDS-03** (7. Cozinha (KDS)) · Adaptação já aplicada (revisar) · Revisar o que o cartão mostra quando o pedido muda · publicado: só local
- [ ] **IMP-01** (8. Impressoras) · Adaptação já aplicada (revisar) · Revisar a fila de impressão: "Imprimir de novo" e o aviso de retomada · publicado: só local
- [ ] **IMP-02** (8. Impressoras) · Adaptação já aplicada (revisar) · Revisar o painel "Programa da impressora" · publicado: na main
- [ ] **CANC-01** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · Pedir e decidir cancelamento no quadro e no detalhe · publicado: só local
- [ ] **CANC-02** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · Avisos de cancelamento no Modo cozinha · publicado: só local
- [ ] **CANC-03** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · Cancelar item no detalhe do pedido · publicado: só local
- [ ] **CANC-04** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · Acrescentar item a um pedido já feito · publicado: só local
- [ ] **CANC-05** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · "Voltar um passo" com motivo · publicado: só local
- [ ] **CANC-06** (9. Cancelamentos e alterações) · Adaptação já aplicada (revisar) · Devolução do pedido pago à mão e cancelado · publicado: só local
- [ ] **MESA-01** (10. Gerenciamento de mesas) · Adaptação já aplicada (revisar) · Revisar "Mudar de mesa" (P9) · publicado: só local
- [ ] **MESA-02** (10. Gerenciamento de mesas) · Adaptação já aplicada (revisar) · Revisar "Recebimentos recentes" e "Estornar e reabrir a conta" (P8) · publicado: só local
- [ ] **MESA-03** (10. Gerenciamento de mesas) · Adaptação já aplicada (revisar) · Revisar o fechamento: motivo do desconto e prato ainda não entregue · publicado: só local
- [ ] **EXC-01** (11. Tratamento de exceções) · Adaptação já aplicada (revisar) · Pedido do QR e da vitrine não sai duas vezes · publicado: só local
- [ ] **EXC-03** (11. Tratamento de exceções) · Adaptação já aplicada (revisar) · Esgotado pelo estoque em todas as telas · publicado: só local
- [ ] **EXC-04** (11. Tratamento de exceções) · Adaptação já aplicada (revisar) · Erro de entrega na mesa: desfazer a entrega e refazer o prato · publicado: só local
- [ ] **EXC-05** (11. Tratamento de exceções) · Adaptação já aplicada (revisar) · Aviso de conexão e envio sem internet · publicado: só local
- [ ] **EXC-07** (11. Tratamento de exceções) · Adaptação já aplicada (revisar) · Botões e alertas que dizem a verdade · publicado: só local
- [ ] **PERM-01** (12. Permissões e auditoria) · Adaptação já aplicada (revisar) · Linha do tempo do pedido · publicado: só local
- [ ] **PERM-02** (12. Permissões e auditoria) · Adaptação já aplicada (revisar) · Rótulos novos na página Auditoria · publicado: só local
- [ ] **PERM-03** (12. Permissões e auditoria) · Adaptação já aplicada (revisar) · Conferir o que cada papel pode nas telas de pedido · publicado: só local

### P2: regra definida e backend pronto

- [ ] **CARD-06** (2. Cardápio digital) · Adaptação proposta · Mesa: liberar o reenvio depois de 408 ou 5xx · publicado: não feito
- [ ] **BALCAO-04** (5. Painel do balcão) · Adaptação proposta · Marcar "Não impresso" no cartão do quadro · publicado: base só local
- [ ] **BALCAO-05** (5. Painel do balcão) · Adaptação proposta · Data do comprovante do Pix no fuso da loja · publicado: base na main
- [ ] **GARCOM-03** (6. Atendimento por garçom) · Adaptação proposta · A lista de garçons do dono usa o mesmo nome do painel, sem o e-mail · publicado: na main
- [ ] **IMP-03** (8. Impressoras) · Adaptação proposta · Fila de impressão atualizar sozinha · publicado: base na main
- [ ] **CANC-08** (9. Cancelamentos e alterações) · Adaptação proposta · Motivo "Agendamento não atendido" na folha de cancelar · publicado: não feito (base na main)
- [ ] **CANC-09** (9. Cancelamentos e alterações) · Adaptação proposta · Estorno encerrado aparece como em andamento · publicado: não feito (base na main)
- [ ] **EXC-06** (11. Tratamento de exceções) · Adaptação proposta · Faixa de conexão também em Mesas e Histórico · publicado: não feito (base só local)
- [ ] **PERM-05** (12. Permissões e auditoria) · Adaptação proposta · Página só do dono aberta pelo endereço · publicado: não feito (base na main)
- [ ] **PERM-06** (12. Permissões e auditoria) · Adaptação proposta · Início chama rotas de outras áreas · publicado: não feito (base na main)

### P3: aguarda decisão do dono ou backend

- [ ] **CARD-07** (2. Cardápio digital) · Adaptação proposta · Produto vendido por peso na vitrine e na mesa · publicado: não feito
- [ ] **CARD-08** (2. Cardápio digital) · Adaptação proposta · Erros do pedido da vitrine lidos pelo código (A28) · publicado: não feito
- [ ] **SALAO-04** (4. Salão 3D) · Nova implementação · Aviso de pedido de cancelamento e de item esgotado no painel da mesa · publicado: ainda não existe
- [ ] **SALAO-05** (4. Salão 3D) · Nova implementação · Aceitar o pedido pendente dentro do Salão · publicado: ainda não existe
- [ ] **BALCAO-07** (5. Painel do balcão) · Nova implementação · Som e destaque de pedido novo no quadro · publicado: base só local
- [ ] **BALCAO-08** (5. Painel do balcão) · Adaptação proposta · Entregador: bloquear antes do aceite e marcar quem está fora do turno · publicado: base na main
- [ ] **BALCAO-09** (5. Painel do balcão) · Adaptação proposta · Produto vendido por peso no Novo pedido · publicado: base na main
- [ ] **BALCAO-10** (5. Painel do balcão) · Adaptação proposta · Nomes iguais para o mesmo conceito nas faixas do quadro · publicado: base na main
- [ ] **GARCOM-04** (6. Atendimento por garçom) · Nova implementação · "Mudar de mesa" também no Salão 3D e no Modo garçom · publicado: ainda não existe
- [ ] **GARCOM-05** (6. Atendimento por garçom) · Nova implementação · Garçom e caixa pedirem o desfazer da entrega ou o refazer do prato · publicado: ainda não existe
- [ ] **IMP-04** (8. Impressoras) · Nova implementação · Nome próprio para os tíquetes de ALTERAÇÃO, MESA ALTERADA e REFAZER na fila · publicado: base só local
- [ ] **CANC-10** (9. Cancelamentos e alterações) · Nova implementação · Pedido de cancelamento de um item só · publicado: não feito
- [ ] **CANC-11** (9. Cancelamentos e alterações) · Nova implementação · Marcar "devolvido" e lista do dia das devoluções · publicado: não feito
- [ ] **MESA-05** (10. Gerenciamento de mesas) · Adaptação proposta · Aceitar o pedido pendente direto na conta da mesa (A10) · publicado: ainda não existe
- [ ] **MESA-06** (10. Gerenciamento de mesas) · Nova implementação · Receber parte da conta (P17, fase 3) · publicado: ainda não existe
- [ ] **MESA-07** (10. Gerenciamento de mesas) · Nova implementação · Conta impressa da mesa (P17, fase 3) · publicado: ainda não existe
- [ ] **MESA-08** (10. Gerenciamento de mesas) · Nova implementação · Trocar o garçom na tela Mesas, com rastro (P18, fase 3) · publicado: ainda não existe
- [ ] **MESA-09** (10. Gerenciamento de mesas) · Nova implementação · Pendências do estorno (P8, "ficou para depois") · publicado: ainda não existe
- [ ] **MESA-10** (10. Gerenciamento de mesas) · Nova implementação · Mudar só um item de mesa (P9, "ficou para depois") · publicado: ainda não existe
- [ ] **EXC-09** (11. Tratamento de exceções) · Nova implementação · Chave contra envio repetido no "Acrescentar" · publicado: não feito
- [ ] **EXC-10** (11. Tratamento de exceções) · Adaptação proposta · Ocorrência de entrega com rastro · publicado: não feito (base na main)
- [ ] **PERM-04** (12. Permissões e auditoria) · Adaptação proposta · Funcionário sem função: "Gerente" ou "Sem função" · publicado: não feito (base na main)

---

## 1. NFC e Linktree

**Resumo:** o cliente encosta o celular na etiqueta NFC da mesa e abre os "links da mesa": o nome da mesa e, antes das redes da loja, os botões "Fazer pedido", "Ver pratos em vídeo" e "Reservar mesa". Esses botões levam o código da mesa, então o pedido sai para a mesa certa. O QR impresso continua abrindo o cardápio da mesa direto. Tudo foi feito em 15/12/2026 pelo lado backend, a pedido do dono, e está só no ambiente local: revisar e assumir.

**Telas e arquivos:**
- Links da mesa (o endereço do NFC): `/loja/<slug>/m/<token>/links` → `app/loja/[slug]/m/[token]/links/page.tsx` (novo).
- Links da loja: `/loja/<slug>/links` → `app/loja/[slug]/links/page.tsx` (alterado).
- Desenho comum: `features/loja/links/LinktreeView.tsx` e `features/loja/links/TableBadge.tsx` (novos); CSS `app/loja/[slug]/links/links.css` (sem mudança).
- Endereços públicos: `features/loja/publicPaths.ts` (novo: `tableMenuPath`, `storeReservationPath`, `tableDisplayName`).
- Painel: Mesas e QR (`features/operacao/MesasPage.tsx`), botão "Copiar link do NFC".

### 1.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Links da loja com WhatsApp, Instagram, Facebook, TikTok, site e "Ver cardápio"; as redes abrem em outra aba sem mandar o endereço da página | `/loja/<slug>/links` | `app/loja/[slug]/links/page.tsx` (na main, antes de 15/12) |
| "Ver cardápio" leva ao cardápio na raiz (`storeMenuPath`) | links da loja | PARA-O-FRONTEND, "Cardápio na raiz do app" (14/12) |
| QR impresso abre o cardápio da mesa direto; "Ver código QR", "Copiar link" e "Abrir cardápio" | Mesas e QR, mesa selecionada | `features/operacao/MesasPage.tsx`, `features/operacao/TableQr.tsx` |
| "Trocar QR" gera código novo e o link antigo para de abrir a mesa (vale também para o link do NFC, que usa o mesmo código) | Mesas e QR | `MesasPage.tsx`, confirmação "Gerar um novo código QR?" |
| Gravar a etiqueta NFC fica fora do sistema: ela só guarda o link | — | `features/fluxos/fluxos.ts`, caixa "NFC na mesa" |

### 1.2 Tarefas

#### NFC-01 · Linktree comum e "Reservar mesa" nos links da loja
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/loja/links/LinktreeView.tsx` (novo), `app/loja/[slug]/links/page.tsx`, `features/loja/publicPaths.ts`.
- **O que fazer:** revisar e assumir. O desenho do seu linktree saiu de `links/page.tsx` sem mudança e virou o componente `LinktreeView`, usado pelos links da loja e pelos da mesa. A única diferença visível nos links da loja é o botão "Reservar mesa".
- **Como funciona:** `LinktreeView` recebe `store`, `actions` (botões da casa, no topo), `menuHref` (destino de "Ver cardápio"; padrão `storeMenuPath`) e `badge` (linha abaixo do nome). Nos links da loja, `actions` só tem "Reservar mesa" quando `store.reservations` é verdadeiro.
- **O que mostra:** logo, nome, endereço, botões da casa, redes e "Ver cardápio →". Sem nenhum link: "Nenhum link cadastrado ainda.".
- **Botões, modais e avisos:** "Reservar mesa" (ícone `clock`, mesma classe `linktree__btn` das redes) abre `/loja/<slug>/reservar` (CARD-03). Botão do topo e "Ver cardápio →" abrem o cardápio.
- **Estados visuais:** loja inexistente → 404; loja suspensa → "Loja indisponível no momento"; falha ao buscar o cardápio → "Carregando…" (comportamento que já existia).
- **Tempo real:** não se aplica. A página vem do servidor; ligar ou desligar a reserva refaz o cache do cardápio (revalidação) e o botão aparece ou some.
- **Backend:** `GET /stores/:slug/menu` (via `getMenuOnServer`), campo novo `store.reservations` (reserva ligada pelo dono E recurso `floor_3d` do plano). Pronto, só local.
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha: links da mesa (NFC), Reels na mesa com métricas e reserva pelo cliente" (15/12), toques no existente; `fluxos.ts`, caixa "Links da mesa".
- **Pronto quando:**
  - [ ] Os links da loja ficam iguais ao que eram antes de 15/12 (cor da loja, claro e escuro, celular e desktop), fora o botão novo.
  - [ ] Com a reserva pelo link desligada, ou com plano sem `floor_3d`, "Reservar mesa" não aparece.
  - [ ] Ligada em Salão 3D › Reservas (ver módulo 4), o botão aparece sem publicar nada e abre `/loja/<slug>/reservar`.
  - [ ] `LinktreeView.tsx` passa a ser componente seu (é ele que você mexe daqui em diante).

#### NFC-02 · Links da mesa (o endereço gravado no NFC)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `app/loja/[slug]/m/[token]/links/page.tsx` e `features/loja/links/TableBadge.tsx` (novos).
- **O que fazer:** revisar e assumir a página nova. Ela usa o mesmo `LinktreeView`; não há desenho novo.
- **Como funciona:**
  1. O cliente encosta o celular na etiqueta e abre `/loja/<slug>/m/<token>/links`.
  2. A página busca o cardápio da loja no servidor e monta os botões da casa com o código da mesa.
  3. `TableBadge` busca o nome da mesa no navegador e mostra "Mesa 07" (`tableDisplayName`: "07" vira "Mesa 07"; quem já chamou de "Mesa 07" fica igual).
  4. "Fazer pedido" abre o cardápio da mesa; "Ver pratos em vídeo" abre o mesmo cardápio já no Reels (`?reels=1`, ver REELS-01); "Reservar mesa" abre a reserva (CARD-03).
- **O que mostra:** logo, nome da loja, nome da mesa, endereço, botões da casa, redes e "Ver cardápio →", que aqui vai para o cardápio DA MESA, não o da loja.
- **Botões, modais e avisos:** "Fazer pedido" (ícone `menu`, sempre); "Ver pratos em vídeo" (ícone `play`, só com `store.hasReels`, ou seja, com vídeo publicado); "Reservar mesa" (ícone `clock`, só com `store.reservations`). Mesa desativada ou código trocado: "Esta mesa está indisponível. Peça o código atualizado à equipe." (`role="alert"`).
- **Estados visuais:** carregando o nome → a linha não aparece; mesa não encontrada (404) → o aviso acima; falha de rede no nome → a linha não aparece e o resto funciona; loja inexistente, suspensa ou com erro → iguais aos links da loja.
- **Tempo real:** não se aplica.
- **Backend:** `GET /stores/:slug/menu` (`store.hasReels`, `store.reservations`) e `GET /stores/:slug/tables/:qrToken` → `{ table: { label } }` ou 404. A página não é indexada e usa `referrer: no-referrer` (o código da mesa não vaza para as redes). Pronto, só local.
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), telas novas; `fluxos.ts`, abas "Restaurante: mesa até a cozinha" e "Restaurante: da chegada à entrega" (caixas "links" e "chegada").
- **Pronto quando:**
  - [ ] O link copiado em Mesas e QR (NFC-03) abre a página com o nome certo da mesa.
  - [ ] "Fazer pedido" abre o cardápio da mesa, e o pedido enviado chega no quadro como pedido daquela mesa.
  - [ ] "Ver pratos em vídeo" só aparece com vídeo publicado e abre o cardápio da mesa já no Reels.
  - [ ] "Reservar mesa" só aparece com a reserva pelo link ligada.
  - [ ] Depois de "Trocar QR", o link antigo mostra "Esta mesa está indisponível…".
  - [ ] As redes abrem em outra aba e o endereço da página (com o código) não vai junto.
  - [ ] Celular de 360 px sem rolagem lateral; claro e escuro.

#### NFC-03 · "Copiar link do NFC" em Mesas e QR
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/operacao/MesasPage.tsx`, bloco de QR e ajustes da mesa selecionada, ao lado de "Copiar link".
- **O que fazer:** revisar e assumir o botão novo.
- **Como funciona:** copia o endereço completo (origem do painel + `qrPath` + `/links`) para a área de transferência. O dono cola esse link no app que grava a etiqueta NFC daquela mesa.
- **O que mostra:** botão `ds-button` "Copiar link do NFC", com a dica "Grave este link na etiqueta NFC da mesa".
- **Botões, modais e avisos:** os mesmos do "Copiar link": sucesso → "Link copiado."; falha → "Não foi possível copiar o link. Use Abrir cardápio para copiá-lo na barra de endereço.".
- **Estados visuais:** aparece também com a mesa desativada, como o "Copiar link".
- **Tempo real:** não se aplica.
- **Backend:** `qrPath` de `GET /api/tables` (já existia). Pronto, na main.
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), toque em `MesasPage.tsx`; `fluxos.ts`, caixa "NFC na mesa".
- **Pronto quando:**
  - [ ] O botão copia `…/loja/<slug>/m/<token>/links` e o link abre a página do NFC-02.
  - [ ] O botão segue o padrão dos outros botões do bloco (mesma classe e mesma área de toque).

### 1.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `GET /stores/:slug/tables/:qrToken` (nome da mesa nos links) | Pronto, só local (`apps/api/src/routes/tables.ts`) |
| `store.reservations` no cardápio público (`apps/api/src/lib/menuView.ts`) | Pronto, só local; precisa da migração `20261218120000_reserva_cliente_metricas_reels` |
| `store.hasReels` no cardápio público | Pronto, na main |
| Revalidação da vitrine ao ligar ou desligar a reserva (`apps/api/src/plugins/menuRevalidation.ts`) | Pronto, só local |
| `qrPath` em `GET /api/tables` | Pronto, na main |

---

---

## 2. Cardápio digital (mesa/QR e vitrine)

**Resumo:** o cliente pede por dois caminhos com o mesmo carrinho: a vitrine da loja (`/<slug>`, entrega e retirada) e o cardápio da mesa (`/loja/<slug>/m/<token>`, aberto pelo QR ou pelos links da mesa, que sai como pedido de mesa). A base é sua. Em 15/12/2026, só no local, o lado backend aplicou: pedido único ao reenviar (P3), envio bloqueado sem internet (P14), cardápio aberto que confere o esgotado (P12, D4) e a reserva pedida pelo cliente. Na main, de dezembro: Pix pela chave com comprovante, acompanhamento automático e o cardápio na raiz. Há 3 propostas não aplicadas.

**Telas e arquivos:**
- Vitrine: `app/loja/[slug]/page.tsx` → `features/loja/LojaPage.tsx`, `hooks/useMenu.ts`, `hooks/useOrderFlow.ts`, `orderAttempt.ts`, `components/CartDrawer.tsx`, `CheckoutDrawer.tsx`, `OrderResultScreen.tsx`, `PixKeyPayBox.tsx`, `PaymentProofPicker.tsx`, `OrderTrackingPanel.tsx`.
- Mesa: `app/loja/[slug]/m/[token]/page.tsx` → `features/operacao/MesaCardapioPage.tsx` (CSS `mesa-cardapio.css`).
- Comuns novos: `features/loja/hooks/useMenuAutoRefresh.ts`, `shared/net/deviceOnline.ts`.
- Reserva (nova): `app/loja/[slug]/reservar/page.tsx`, `features/loja/reserva/ReservaForm.tsx`, `reserva.css`.

### 2.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| A mesa é identificada pelo código da URL e o nome aparece no topo; QR desativado ou trocado → "Este QR da mesa está indisponível. Peça o código atualizado ao atendente." com "Tentar novamente" | cardápio da mesa | `MesaCardapioPage.tsx`; `GET /stores/:slug/tables/:qrToken/menu` |
| "Meus pedidos" deste aparelho (cabeçalho `x-device-token`), "Chamar atendente" e "Pedir a conta" | barra da mesa | `MesaCardapioPage.tsx`; rotas `my-orders`, `call-waiter`, `ask-bill` em `apps/api/src/routes/tables.ts` |
| Cliente da vitrine se identifica no checkout: nome, telefone com máscara, endereço, limites iguais aos do servidor | `CheckoutDrawer.tsx` | PARA-O-FRONTEND §3b |
| Cliente da mesa: "Seu nome (opcional)" na revisão do pedido; o pagamento é com a equipe | folha "Revisar pedido da mesa" | `MesaCardapioPage.tsx`; `fluxos.ts`, caixa "Nome do cliente" (em parte) |
| Carrinho único (`useCart`), detalhe do prato com opções, preço conferido pelo servidor (`ITEM_PRICE_CHANGED` → "Confirmar novo valor") | vitrine e mesa | `cartPricing.ts`; SSOT D13 (W08) |
| Item que saiu do cardápio: "Não está mais disponível", aviso de pedido não enviado e "Remover indisponíveis" | `CartDrawer.tsx` | PARA-O-FRONTEND, "Carrinho: item que saiu do cardápio" (07/12, na main; o arquivo já recebeu commit seu depois) |
| Esgotado manual mostra "Esgotado" e o servidor recusa com `ITEM_UNAVAILABLE` | vitrine e mesa | `storefront.ts`, `tables.ts` |
| Loja fechada (`STORE_CLOSED`), pedido mínimo, QR desligado (`QR_ORDERING_DISABLED`) e "Após o envio, aguarde a confirmação da equipe." (aceite ligado) | vitrine e mesa | `LojaPage.tsx`, `MesaCardapioPage.tsx` |
| Pix do Mercado Pago (cobrança e "aguardando pagamento") | vitrine | `useOrderFlow.ts`, `pixResume.ts` |
| O cliente cancela pela vitrine só pedido Pendente; pelo QR não pede cancelamento, fala com o garçom (D5) | vitrine; "Meus pedidos" da mesa | `matriz.ts` (D5); `POST /stores/:slug/orders/:orderId/cancel` |
| A vitrine manda `Idempotency-Key` desde 12/12 (base do CARD-01) | `useOrderFlow.ts`, `HttpStorefrontGateway.ts` | PARA-O-FRONTEND, "Pedidos de ponta a ponta" (12/12) |
| Cores da vitrine nos tokens `--loja-*` e textos de erro pelo catálogo único | `loja.css`, `core/http/FetchHttpClient.ts` | PARA-O-FRONTEND §1 e §2 (aplicados em 25/11 e 27/11) |

### 2.2 Tarefas

#### CARD-01 · Pedido único ao reenviar e envio bloqueado sem internet
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local (a chave da vitrine, de 12/12, já está na main)
- **Onde:** `features/loja/orderAttempt.ts`, `features/loja/hooks/useOrderFlow.ts`, `features/operacao/MesaCardapioPage.tsx`, `shared/net/deviceOnline.ts` (novo).
- **O que fazer:** revisar e assumir. Nada visual mudou: só a chave do envio e um aviso a mais.
- **Como funciona:**
  1. Ao enviar, a tela abre uma "tentativa" com uma chave (`vitrine-…` na vitrine, `mesa-…` no QR) e manda a chave no cabeçalho `Idempotency-Key`.
  2. A tentativa fica guardada na aba (`sessionStorage`: `order-attempt:<slug>` na vitrine, `order-attempt:<slug>:mesa:<token>` na mesa). Só vão a chave, uma impressão digital do conteúdo e a hora; nome, telefone, endereço e itens ficam em memória.
  3. Resposta perdida (rede caiu; 408, 502, 503 ou 504 sem código): a tentativa continua. Reenviar o MESMO carrinho, mesmo depois de recarregar a página, usa a mesma chave, e o servidor devolve o pedido já gravado (`replay: true`), sem criar outro.
  4. Resposta definitiva (sucesso ou recusa com código) encerra a tentativa; o próximo envio ganha chave nova. Carrinho diferente também ganha chave nova. A tentativa vence em 24 h.
  5. Aparelho sem rede (`navigator.onLine === false`): a tela nem tenta e avisa. Queda só do servidor não bloqueia; a chave evita o duplicado.
- **O que mostra:** nada novo além dos avisos abaixo.
- **Botões, modais e avisos:**
  - sem internet: "Sem internet neste aparelho. O pedido não foi enviado: tente de novo quando a conexão voltar." (vitrine, no checkout; mesa, na revisão);
  - mesa, depois de 408 ou 5xx: "Não foi possível confirmar o envio. Abra Meus pedidos para conferir antes de reenviar." e o botão "Conferir meus pedidos"; "Enviar pedido" fica travado até conferir (a proposta de liberar está no CARD-06);
  - vitrine, falha de rede: "Não foi possível confirmar o envio do pedido. Confira com a loja antes de tentar novamente.";
  - chave reusada com outro conteúdo: 409 `IDEMPOTENCY_KEY_REUSED`; pedido já cancelado: 409 `ORDER_CANCELED`; Pix do Mercado Pago ainda sendo gerado: 409 `ORDER_IN_PROGRESS` (mantém a chave).
- **Estados visuais:** enviando ("Enviando…", botão travado); sem conexão; erro; sucesso (mesa: "Pedido X enviado." e abre "Meus pedidos").
- **Tempo real:** não se aplica.
- **Backend:** `POST /stores/:slug/orders` com `Idempotency-Key` (na main desde 12/12) e `POST /stores/:slug/tables/:qrToken/orders` com `Idempotency-Key` (P3, só local). Códigos `IDEMPOTENCY_KEY_INVALID`, `IDEMPOTENCY_KEY_REUSED`, `ORDER_CANCELED`, `ORDER_IN_PROGRESS`. Pronto. O reenvio de um pedido com Pix pela chave passou a devolver `proofRequired` (corrigido em 16/12/2026, só local; ver 2.3).
- **Fonte:** P3 (resolve E4 e E23; achado A6) e P14 (resolve E13), fase 1; PARA-O-FRONTEND, "Exceções da operação, FASE 1" (itens `MesaCardapioPage.tsx` e `useOrderFlow.ts`/`orderAttempt.ts`); "Pedidos de ponta a ponta" (12/12), "Loja online: pedido duplicado depois de queda de rede".
- **Pronto quando:**
  - [ ] `orderAttempt.test.ts`, `useOrderFlow.attempt.test.tsx` e `MesaCardapioPage.attempt.test.tsx` passam (com `NODE_OPTIONS=--no-experimental-webstorage`; ver Dúvidas).
  - [ ] Mesa: com a resposta perdida depois de o servidor gravar, recarregar e reenviar o mesmo carrinho não cria um segundo pedido no quadro.
  - [ ] Vitrine: o mesmo teste, com o mesmo resultado.
  - [ ] Carrinho diferente depois da falha vira outro pedido.
  - [ ] Aparelho em modo avião: nenhuma requisição sai e o aviso aparece.
  - [ ] O `sessionStorage` guarda só chave, impressão digital e hora.

#### CARD-02 · Cardápio aberto confere o esgotado sozinho
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/loja/hooks/useMenuAutoRefresh.ts` (novo), `features/loja/hooks/useMenu.ts` (`silentRefresh`), `features/loja/LojaPage.tsx`, `features/operacao/MesaCardapioPage.tsx`.
- **O que fazer:** revisar e assumir. Sem mudança visual: usa o "Esgotado" e os avisos do carrinho que já existiam.
- **Como funciona:**
  1. Com o cardápio aberto, a tela busca o cardápio de novo a cada 60 s, só com a aba visível.
  2. Ao voltar para a aba, busca na hora se a última busca foi há 15 s ou mais.
  3. A busca é silenciosa: sem "carregando" e sem erro; se falhar, fica o cardápio da tela. Na vitrine só vale a resposta mais nova, e só se nenhuma carga normal começou no meio.
  4. O carrinho não é apagado. A linha do produto que esgotou mostra "Esgotado" (ou "Não está mais disponível", se a loja esconde esgotados) e o carrinho pede para remover ("Remover indisponíveis").
  5. Ao enviar, o servidor confere de novo e recusa com `ITEM_UNAVAILABLE` (`details.items` com id e nome).
- **O que mostra:** produto esgotado à mão ou pelo estoque (D4) com o "Esgotado" de sempre; com "esconder esgotados", o produto some.
- **Botões, modais e avisos:** os do carrinho, que já existiam.
- **Estados visuais:** nenhum novo.
- **Tempo real:** o cliente não recebe evento; a consulta a cada 60 s faz esse papel.
- **Backend:** `GET /stores/:slug/menu` e `GET /stores/:slug/tables/:qrToken/menu` trazem `soldOut: true` também quando um insumo acompanhado da ficha técnica (já teve compra ou contagem) chega a zero (`apps/api/src/lib/stockOut.ts`); a vitrine é revalidada quando o insumo cruza o zero. Pronto, só local (migração `20261221120000_esgotado_pelo_estoque`).
- **Fonte:** P12 (resolve E10 e E11), fase 2; D4; PARA-O-FRONTEND, "P12: esgotado igual em todos os canais…", item "Cardápio aberto do cliente (E11)".
- **Pronto quando:**
  - [ ] `useMenuAutoRefresh.test.ts` passa.
  - [ ] Zerar no estoque um insumo acompanhado de um prato: em até 60 s a vitrine e o cardápio da mesa abertos mostram o prato esgotado, sem recarregar e sem perder o carrinho.
  - [ ] Com a aba escondida não sai consulta (aba Rede do navegador).
  - [ ] A compra ou a contagem seguinte traz o prato de volta sozinho.
  - [ ] Enviar com o item esgotado é recusado e o carrinho aponta o item.

#### CARD-03 · Reserva pedida pelo cliente
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `app/loja/[slug]/reservar/page.tsx`, `features/loja/reserva/ReservaForm.tsx` e `features/loja/reserva/reserva.css` (novos).
- **O que fazer:** revisar e assumir a tela nova. Ela usa a moldura do linktree e os campos da loja (`loja__label`, `loja__field`, `loja__cta`, `loja__warning`); o CSS só usa tokens `--loja-*`. O lado da equipe (confirmar ou recusar, ligar a reserva) é do módulo 4.
- **Como funciona:**
  1. O cliente toca "Reservar mesa" nos links da loja ou da mesa e abre `/loja/<slug>/reservar`.
  2. Preenche nome, telefone, pessoas (1 a 20), dia (de hoje até 60 dias) e horário (de 15 em 15 min, começa em 20:00). Dia e hora são os do restaurante (fuso da loja, `zonedToUtc`), não os do celular.
  3. Horário a menos de 30 min daqui: aviso "Escolha um horário a partir de 30 minutos daqui." e o botão trava.
  4. "Pedir reserva" envia. O código de acompanhamento fica só neste aparelho (`localStorage`, `vitrynow.reservations.<slug>`, até 5) e vai no corpo da consulta, nunca na URL.
  5. "Suas reservas" lista cada pedido com a situação para o cliente ("Aguardando o restaurante confirmar", "Reserva confirmada" com a mesa, etc.) e o botão "Atualizar".
  6. A equipe confirma (escolhendo a mesa) ou recusa no Salão 3D › Reservas (módulo 4).
- **O que mostra:** logo, nome da loja, "Reservar mesa", o formulário, a dica "O restaurante confirma a reserva e escolhe a mesa. Acompanhe aqui nesta página.", "Suas reservas" e "← Voltar" (para os links da loja).
- **Botões, modais e avisos:** "Pedir reserva"/"Enviando…"; "Atualizar"/"Atualizando…"; reserva desligada: "Este restaurante não está recebendo pedidos de reserva pelo link agora." com "Falar pelo WhatsApp" (só se a loja tem WhatsApp); erros da API em `loja__warning`.
- **Estados visuais:** enviando; erro; fechado (reserva desligada, sem formulário); sem reservas (a seção "Suas reservas" não aparece); reserva apagada (404) sai da lista; falha de rede mantém o código para a próxima consulta.
- **Tempo real:** o cliente não recebe evento (atualiza no botão). O Salão recebe `table.updated` (módulo 4).
- **Backend:** `POST /stores/:slug/reservations` → 201 `{ token, status, startsAt, partySize }`; `POST /stores/:slug/reservations/lookup` `{ token }` → `{ status, startsAt, partySize, tableLabel }` (mesa só quando confirmada). Erros: 409 `RESERVATIONS_OFFLINE`, 400 `RESERVATION_TIME_INVALID`, 429 `RESERVATION_REQUESTS_FULL` (30 aguardando por loja), 429 `RATE_LIMITED` (2 por minuto por origem), 400 `VALIDATION_ERROR` ("Confira os dados da reserva."), 404 `RESERVATION_NOT_FOUND`. Textos da situação em `RESERVATION_CUSTOMER_LABEL` (`packages/shared-types/src/floor.ts`). Pronto, só local.
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), telas novas; `fluxos.ts`, caixa "Reserva de mesa".
- **Pronto quando:**
  - [ ] `ReservaForm.test.tsx` passa (com `NODE_OPTIONS=--no-experimental-webstorage`).
  - [ ] Com a loja num fuso diferente do celular, o horário que chega no Salão é o escolhido, na hora do restaurante.
  - [ ] O pedido enviado aparece em "Suas reservas" como "Aguardando o restaurante confirmar" e, depois da confirmação no Salão, como "Reserva confirmada" com a mesa.
  - [ ] Reserva desligada mostra o aviso e o WhatsApp, sem formulário.
  - [ ] Celular de 360 px: a linha pessoas/dia/horário quebra em duas, sem rolagem lateral.
  - [ ] O código nunca aparece na URL.

#### CARD-04 · Recibo da vitrine: Pix pela chave, comprovante e acompanhamento
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** na main
- **Onde:** `features/loja/components/PixKeyPayBox.tsx` e `PaymentProofPicker.tsx` (feitos pelo lado backend), `OrderResultScreen.tsx` (prop `pixKey`), `hooks/useOrderFlow.ts` (`placed.pixKey` e o aviso ao sair da página), `LojaPage.tsx`, `OrderTrackingPanel.tsx`, `core/domain/storefront.ts`.
- **O que fazer:** revisar e assumir. A ordem do recibo já é a sua: a caixa do Pix entra antes do acompanhamento (§3q).
- **Como funciona:**
  1. No checkout, o Pix aparece quando `store.payment.pixAvailable`; `store.payment.pixMode` diz se é o Mercado Pago (`GATEWAY`) ou a chave da loja (`KEY`). Com o Mercado Pago conectado, ele vence a chave.
  2. Com a chave, o pedido nasce "aguardando pagamento", fora do quadro e sem tíquete. O recibo mostra `PixKeyPayBox`: valor, quem recebe, "Copiar código Pix" e o QR desenhado no navegador.
  3. O pop-up "Envie o comprovante do Pix" (`Sheet` + `PaymentProofPicker`) abre sozinho; fechado, o envio continua no bloco do Pix. Aceita foto JPG, PNG ou WEBP, ou PDF, até 5 MB.
  4. O 1º envio libera o pedido para a loja (tíquete e aviso no painel); os seguintes só trocam o arquivo. Quem confirma o dinheiro é a equipe ("Pix recebido", módulo 5).
  5. Enquanto falta o comprovante, o navegador pede confirmação antes de recarregar ou sair (o token do pedido só vive em memória, NG-16).
  6. "Acompanhar pedido": depois do 1º toque, atualiza sozinho a cada 25 s até o pedido terminar; aba escondida não consulta; falha passageira não mostra erro.
- **O que mostra:** valor, quem recebe, QR, código para copiar, o aviso de que a loja confere o pagamento e o andamento do pedido.
- **Botões, modais e avisos:** "Copiar código Pix" (sucesso: "Código copiado. Agora cole no app do seu banco, na opção Pix copia e cola."; falha: o código fica selecionado para copiar à mão); pop-up do comprovante; "Acompanhar pedido", "Atualizar andamento", "Consultando andamento…" e "Tentar novamente".
- **Estados visuais:** enviando o comprovante; comprovante enviado; erro (`PAYMENT_PROOF_INVALID_TYPE`, `PAYMENT_PROOF_CONFLICT`, `PAYMENT_PROOF_ORDER_CANCELED`); pedido cancelado (a caixa do Pix some).
- **Tempo real:** não se aplica (consulta a cada 25 s).
- **Backend:** resposta da criação `payment: { kind: "PIX_KEY", pixQrCode, receiverName, proofRequired: true }`; `POST /stores/:slug/orders/:orderId/payment-proof` (multipart, campo `file`, cabeçalho `x-order-token`); `GET /stores/:slug/orders/:orderId/payment-status` → `paymentProof: { sent }`; `GET /stores/:slug/orders/:orderId/tracking`. Pronto, na main. O reenvio com `proofRequired` foi corrigido em 16/12/2026 (só local). Falta a A2 (ver 2.3).
- **Fonte:** PARA-O-FRONTEND §3p "Pix pela chave da loja no cardápio" (03/12), "Comprovante do Pix pela chave fixa" (12/12), "Pedidos de ponta a ponta" (12/12, acompanhamento) e §3q (ordem do recibo).
- **Pronto quando:**
  - [ ] `PixKeyPayBox.test.tsx`, `OrderResultScreen.test.tsx` e `OrderTrackingPanel.test.tsx` passam.
  - [ ] Loja só com a chave: o pedido em Pix mostra QR e "copia e cola" com o valor certo, e o pop-up do comprovante abre sozinho.
  - [ ] O pedido só aparece no quadro depois do comprovante enviado.
  - [ ] Recarregar antes de enviar o comprovante pede confirmação.
  - [ ] Loja com Mercado Pago: segue o fluxo do Mercado Pago, sem a caixa da chave.
  - [ ] O acompanhamento atualiza sozinho e para quando o pedido termina.

#### CARD-05 · Cardápio na raiz do app (`/<slug>`)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** na main
- **Onde:** `next.config.mjs` (redirecionamento e reescrita); `storeMenuPath` em `@meucardapio/shared-types`; os links do cardápio em `app/loja/[slug]/links/page.tsx`, `features/conta/aparencia/AppearancePage.tsx`, `features/home/HomePage.tsx`, `features/inicio/components/StoreOperations.tsx`, `features/loja/OrderLinkPage.tsx`, `features/loja/reels/ReelEngagement.tsx`, `features/onboarding/comecar/SetupWizardPage.tsx`, `features/onboarding/OnboardingPage.tsx`, `features/onboarding/WhyNotShowingPage.tsx`, `features/plataforma/PlatformStoreDetail.tsx`, `features/reels/ReelsPage.tsx`, `features/shell/components/StoreHeader.tsx` e o exemplo em `features/auth/RegisterPage.tsx`.
- **O que fazer:** revisar e assumir. Só o endereço do cardápio mudou; nenhuma tela mudou de desenho.
- **Como funciona:** o cardápio público passou de `/loja/<slug>` para `/<slug>`, servido pela rota `app/loja/[slug]` quando nenhuma rota real atende o caminho. O endereço antigo redireciona (308) com os parâmetros (`?reels=1`, `?reel=`). Pedido (`/loja/<slug>/pedido/…`), mesa (`/loja/<slug>/m/…`), links e reserva continuam em `/loja/<slug>/…`.
- **O que mostra:** nada novo.
- **Botões, modais e avisos:** os links "ver cardápio", "copiar link" e afins passam a usar o endereço novo.
- **Estados visuais:** não se aplica.
- **Tempo real:** não se aplica.
- **Backend:** `storeMenuPath` é a fonte única, usada também nos e-mails e no robô de WhatsApp. Pronto, na main.
- **Fonte:** PARA-O-FRONTEND, "Cardápio na raiz do app (app.vitryfood.com.br/<loja>)" (14/12).
- **Pronto quando:**
  - [ ] Todo link para o cardápio no web usa `storeMenuPath` (nenhum `/loja/${slug}` montado à mão para o cardápio).
  - [ ] `/loja/<slug>?reels=1` redireciona para `/<slug>?reels=1` e abre os vídeos.
  - [ ] Página nova de topo do web entra em `RESERVED_SLUGS` e na lista do Caddy, e `core/routing/storeRoutes.test.ts` passa.

#### CARD-06 · Mesa: liberar o reenvio depois de 408 ou 5xx
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito
- **Onde:** `features/operacao/MesaCardapioPage.tsx` (`sendOrder` e a folha "Revisar pedido da mesa").
- **O que fazer:** hoje, depois de 408 ou 5xx, o envio fica travado (`needsOrderCheck`) até o cliente abrir "Meus pedidos", e um 500 é tratado como "pode ter ido". Com a chave do CARD-01, reenviar o mesmo carrinho é seguro: o servidor devolve o pedido já gravado. A proposta é liberar o reenvio direto.
- **Como funciona:** resposta perdida (408, 502, 503 ou 504 sem código): a tentativa continua aberta (`keepsAttempt`) e "Enviar pedido" volta a funcionar, reenviando com a MESMA chave. "Conferir meus pedidos" continua disponível. No 500 a chave já é encerrada hoje; a tela deixa de tratar como "pode ter ido".
- **O que mostra:** o aviso de hoje pode ficar; muda só o bloqueio do botão.
- **Botões, modais e avisos:** "Enviar pedido" liberado depois da falha; "Conferir meus pedidos" opcional.
- **Estados visuais:** erro com reenvio liberado.
- **Tempo real:** não se aplica.
- **Backend:** P3 da rota da mesa (`Idempotency-Key`, `replay: true`). Pronto, só local: faça depois de o CARD-01 ser publicado.
- **Fonte:** PARA-O-FRONTEND, "Exceções da operação, FASE 1", "PROPOSTAS para você revisar" (1º item).
- **Pronto quando:**
  - [ ] Depois de um 504 simulado, "Enviar pedido" reenvia sem passar por "Meus pedidos".
  - [ ] Se o 1º envio tinha sido gravado, o reenvio mostra o MESMO número de pedido e o quadro tem um pedido só.
  - [ ] `MesaCardapioPage.attempt.test.tsx` cobre o reenvio liberado.

#### CARD-07 · Produto vendido por peso na vitrine e na mesa
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** não feito
- **Onde:** onde o produto entra no carrinho na vitrine e na mesa (`quickAdd` em `LojaPage.tsx` e `MesaCardapioPage.tsx`, `ProductDetailScreen.tsx`, `ReelsMenu.tsx`).
- **O que fazer:** decidir com o dono antes. Hoje o cardápio público manda `saleUnit` (`KG` ou `HG`) e o produto entra no carrinho, mas o servidor recusa o pedido com `WEIGHT_REQUIRED` ("Informe o peso."), porque a vitrine e a mesa não pedem o peso. A proposta é esconder o produto por peso na vitrine e na mesa até existir a entrada de peso. O balcão tem o mesmo problema (módulo 5).
- **Como funciona:** produto com `saleUnit` diferente de `UN` não chega ao carrinho da vitrine nem da mesa. A entrada de peso fica fora desta tarefa: o servidor já aceita `weightGrams` (com mínimo, passo e máximo do produto), mas a SSOT (D13, W08) exige o teste de paridade de preço antes de a vitrine ligar o peso.
- **O que mostra:** a decidir com o dono (a proposta diz "esconder").
- **Botões, modais e avisos:** nenhum novo.
- **Estados visuais:** nenhum novo.
- **Tempo real:** não se aplica.
- **Backend:** nada a mudar para esconder.
- **Fonte:** PARA-O-FRONTEND, "Pedidos de ponta a ponta" (12/12), "PROPOSTAS (não aplicadas, decidir com o dono)"; `docs/SSOT.md` D13 (W08).
- **Pronto quando:**
  - [ ] A decisão do dono está registrada no PARA-O-FRONTEND.
  - [ ] Nenhum pedido da vitrine ou da mesa é recusado com `WEIGHT_REQUIRED`.

#### CARD-08 · Erros do pedido da vitrine lidos pelo código (A28)
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** não feito
- **Onde:** `features/loja/components/CheckoutDrawer.tsx` (`couponRejected`) e o tratamento do erro em `features/loja/hooks/useOrderFlow.ts`.
- **O que fazer:** hoje o servidor recusa SEM `code` a validação do corpo, o pedido mínimo, o cupom (não existe, vencido, mínimo do cupom) e o troco. A tela descobre que é cupom procurando a palavra "cupom" no texto (`/cupom/i`) e, na validação, pode mostrar o nome técnico do campo. Depois que o backend mandar os códigos, trocar a busca no texto pela leitura do `code`; os textos passam a vir do catálogo.
- **Como funciona:** mesma tela; o erro do cupom continua junto do campo do cupom, agora pelo código.
- **O que mostra:** os textos do catálogo de erros.
- **Botões, modais e avisos:** nenhum novo.
- **Estados visuais:** os de erro que já existem.
- **Tempo real:** não se aplica.
- **Backend:** falta. As respostas de `apps/api/src/routes/storefront.ts` para validação, mínimo, cupom e troco ainda não têm `code`, e os nomes dos códigos não foram definidos.
- **Fonte:** achado A28 (`features/fluxos/achados.ts`); decisão do dono para os achados: nas suas telas, só comportamento, sem visual.
- **Pronto quando:**
  - [ ] O backend publicou os códigos e as entradas no catálogo de erros.
  - [ ] `CheckoutDrawer.tsx` não procura mais "cupom" no texto.
  - [ ] Cupom inválido, cupom vencido, mínimo do cupom, pedido mínimo e troco mostram o texto do catálogo, sem nome técnico de campo.

### 2.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `Idempotency-Key` em `POST /stores/:slug/orders` (vitrine) | Pronto, na main |
| `Idempotency-Key` em `POST /stores/:slug/tables/:qrToken/orders` (P3) | Pronto, só local (`tables.ts`; teste `apps/api/tests/table-order-idempotency.test.ts`) |
| Esgotado pelo estoque no cardápio público e recusa com `ITEM_UNAVAILABLE` (P12, D4) | Pronto, só local (`apps/api/src/lib/stockOut.ts`; migração `20261221120000_esgotado_pelo_estoque`) |
| Reserva: `POST /stores/:slug/reservations`, `POST /stores/:slug/reservations/lookup`, `POST /api/reservations/settings` | Pronto, só local (migração `20261218120000_reserva_cliente_metricas_reels`) |
| Textos de `RESERVATIONS_OFFLINE` e `RESERVATION_REQUESTS_FULL` | Rascunho no catálogo (`errorMessages.ts`); até a revisão, a tela mostra a frase da API |
| Pix pela chave e comprovante (`payment.kind = "PIX_KEY"`, `payment-proof`, `payment-status`) | Pronto, na main |
| Reenvio de pedido com Pix pela chave devolve `payment` com `proofRequired` (função de repetição em `apps/api/src/routes/storefront.ts`) | Corrigido em 16/12/2026, só local. Antes, o reenvio vinha sem o campo, a tela não abria o envio do comprovante e o pedido não chegava à loja. Nada muda no web. |
| A2: pedido Pix pela chave sem comprovante nunca expira e fica fora das listas | Não feito (`apps/api/src/jobs/paymentExpire.ts`) |
| A28: códigos nos erros do pedido da vitrine | Não feito |
| A1: domínio próprio da loja fechando pedido (CORS e domínio → loja) | A confirmar num domínio real |
| P12, "ficou para depois": a ficha técnica de uma opção (adicional) esgotar a opção | Não feito |
| Venda por peso (`weightGrams` no item) | Servidor pronto; a vitrine e a mesa não mandam (CARD-07) |

---

---

## 3. Cardápio Reels

**Resumo:** cardápio em vídeo vertical, um prato por tela. Já existia na vitrine (faixa "Veja em vídeo" e o modelo Reels do cardápio), com o mesmo carrinho da vitrine. Em 15/12/2026, só no local: Reels também no cardápio da mesa, com o pedido indo para a mesa, e métricas por vídeo (visualizações, até o fim, toques em pedir e a parte "na mesa") na página Reels do painel. O pedido feito pelo Reels entra no fluxo normal: na vitrine é pedido da loja; na mesa, pedido de mesa.

**Telas e arquivos:**
- Vitrine: `features/loja/LojaPage.tsx`, `features/loja/reels/ReelsFeed.tsx` (`ReelsStrip`, `ReelsViewer`), `ReelsMenu.tsx`, `ReelMedia.tsx`, `useReels.ts`, `reelMetrics.ts` (novo).
- Mesa: `features/operacao/MesaCardapioPage.tsx` (CSS `mesa-cardapio.css`; chip da mesa em `reels-menu.css`).
- Painel: `/dashboard/reels` → `features/reels/ReelsPage.tsx`; escolha do modelo em `/dashboard/conta/aparencia` (`MenuLayoutSetting.tsx`).

### 3.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Página Reels: enviar vídeo (até 30 s e 50 MB), conferir, "Publicar no cardápio", tirar e remover; até 10 vídeos e 300 MB por loja | `/dashboard/reels` | PARA-O-FRONTEND §3f (26/11) |
| Faixa "Veja em vídeo" e visualizador em tela cheia na vitrine; "Pedir" abre o produto no MESMO carrinho; `?reels=1` abre direto nos vídeos | vitrine | PARA-O-FRONTEND §3f |
| Modelo Reels do cardápio (`store.menuLayout === "REELS"`): vídeo quando há Reel, foto quando não; "Ver em lista" volta ao clássico | vitrine, aba Cardápio | PARA-O-FRONTEND §3h (27/11) |
| Escolha Clássico/Reels e prévia do modelo Reels na Aparência (a prévia não manda métrica) | `/dashboard/conta/aparencia` | PARA-O-FRONTEND §3h |
| Ajuste do Reels no computador (título, painel, vídeo inteiro) | `reels-menu.css` | PARA-O-FRONTEND §3h, REELS-PC (03/12) |
| Link compartilhado do prato pelo endereço público | `ReelEngagement.tsx` | PARA-O-FRONTEND, "Cardápio na raiz do app" (14/12) |
| Pedido feito pelo Reels na vitrine = pedido normal da vitrine (mesmo carrinho, mesmo envio) | `LojaPage.tsx`, `useOrderFlow.ts` | PARA-O-FRONTEND §3f e §3h |
| O recurso só liga com `REELS_ENABLED=true` e o recurso `reels` do plano | servidor | PARA-O-FRONTEND §3f |

### 3.2 Tarefas

#### REELS-01 · Reels no cardápio da mesa
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/operacao/MesaCardapioPage.tsx`, `features/operacao/mesa-cardapio.css` (2 regras), `features/loja/reels/ReelsMenu.tsx` (prop `tableLabel`), `features/loja/reels/reels-menu.css` (`.reels-menu__table`), `features/loja/publicPaths.ts` (`tableDisplayName`).
- **O que fazer:** revisar e assumir. É o MESMO `ReelsMenu` em tela cheia da vitrine; o carrinho é o da mesa.
- **Como funciona:**
  1. Na barra da mesa, o botão "Ver em vídeo" (mesmo estilo de "Meus pedidos") abre o `ReelsMenu`. O foco vai para "Ver em lista".
  2. O cardápio da mesa abre direto no vídeo com `?reels=1` (vindo de "Ver pratos em vídeo" nos links da mesa) ou quando a loja escolheu o modelo Reels.
  3. No topo aparece o chip da mesa ("Mesa 07").
  4. "Adicionar" e "Detalhes" usam o carrinho e o detalhe da mesa; ao fechar o detalhe, volta ao mesmo vídeo. O pedido sai como pedido DESTA mesa.
  5. "Ver em lista" volta à lista e rola até o nome da mesa.
- **O que mostra:** os vídeos publicados dos produtos que estão no cardápio da mesa e, sem vídeo, a foto do prato.
- **Botões, modais e avisos:** "Ver em vídeo" (ícone `play`); no Reels, "Ver em lista", "Adicionar" e "Detalhes".
- **Estados visuais:** loja fechada, QR desligado ou envio em andamento → "Adicionar" desabilitado; sem produtos → "Ver em vídeo" não aparece; vídeo que falha → foto; carrinho ou revisão abertos → o vídeo pausa; o vídeo vai até o pé da tela ou até a barra do carrinho.
- **Tempo real:** não se aplica.
- **Backend:** `GET /stores/:slug/reels` (só quando `store.hasReels`), `GET /stores/:slug/tables/:qrToken/menu` e `POST /stores/:slug/tables/:qrToken/orders`. Pronto (rotas na main; o envio com chave é do CARD-01, só local).
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), toque em `MesaCardapioPage.tsx`; `fluxos.ts`, caixa "Cardápio Reels"/"Reels da mesa".
- **Pronto quando:**
  - [ ] `MesaCardapioReels.test.tsx` passa (com `NODE_OPTIONS=--no-experimental-webstorage`).
  - [ ] `/loja/<slug>/m/<token>?reels=1` abre no vídeo com o chip da mesa.
  - [ ] Um prato adicionado pelo vídeo e enviado chega no quadro como pedido daquela mesa.
  - [ ] Com o modelo Reels escolhido na Aparência, o cardápio da mesa abre no vídeo; "Ver em lista" volta para a lista.
  - [ ] Celular de 360 px: o vídeo não fica atrás da barra do carrinho.

#### REELS-02 · Métricas dos vídeos no cardápio (vitrine e mesa)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/loja/reels/reelMetrics.ts` (novo), `ReelMedia.tsx` (`onStarted`, `onWatched`), `ReelsFeed.tsx` (`ReelsViewer`, prop `onReelEvent`), `ReelsMenu.tsx` (prop `onReelEvent`), `features/loja/LojaPage.tsx` (origem `MENU`), `features/operacao/MesaCardapioPage.tsx` (origem `TABLE`).
- **O que fazer:** revisar e assumir. Nada visual mudou.
- **Como funciona:**
  1. "view" = o vídeo começou a tocar (uma vez cada vez que fica ativo); "complete" = chegou a 95 % da duração; "add" = toque em "Adicionar" (modelo Reels) ou "Pedir" (visualizador) de um slide COM vídeo. Slide só com foto não conta.
  2. `trackReelEvent` manda `POST /stores/:slug/reels/:reelId/events` com `{ type, source }`, sem esperar resposta (`keepalive`). Falha nunca trava o vídeo nem o carrinho.
  3. Cada tipo conta uma vez por vídeo e origem nesta aba (`sessionStorage`, chave `vitrynow.reel.<slug>.<reelId>.<tipo>.<origem>`): rolar para cima e para baixo não infla o número. Nada de quem assistiu é enviado.
  4. A prévia da Aparência não passa `onReelEvent` e não manda nada.
- **O que mostra:** nada.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** nenhum.
- **Tempo real:** não se aplica.
- **Backend:** `POST /stores/:slug/reels/:reelId/events` → 202 `{ counted }` (o excesso é aceito e não conta; 1 por origem, vídeo, tipo e minuto); 404 `REEL_NOT_FOUND`; 400 `VALIDATION_ERROR`. Tipos e origens em `REEL_EVENT_TYPES` e `REEL_EVENT_SOURCES` (shared-types). Pronto, só local.
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), toques em `ReelsMenu.tsx`, `ReelsFeed.tsx`, `ReelMedia.tsx` e `LojaPage.tsx`; `fluxos.ts`, caixa "Cardápio Reels".
- **Pronto quando:**
  - [ ] `reelMetrics.test.ts` passa.
  - [ ] Assistir a um vídeo na vitrine soma 1 visualização (origem `MENU`); na mesa soma também na parte "na mesa" (origem `TABLE`).
  - [ ] Voltar ao mesmo vídeo na mesma aba não soma de novo.
  - [ ] Com a rota de métrica bloqueada, o vídeo toca e o carrinho funciona.
  - [ ] A prévia da Aparência não faz nenhuma chamada de métrica.

#### REELS-03 · Números de cada vídeo na página Reels
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/reels/ReelsPage.tsx` (`statsLine`, estado `stats`).
- **O que fazer:** revisar e assumir a linha de números embaixo de cada vídeo. Usa a classe `reels-panel__muted` que já existia.
- **Como funciona:** depois de carregar a lista, a página busca `GET /api/reels/stats?days=30`. Cada vídeo publicado (ou com números) ganha a linha dos últimos 30 dias, no fuso da loja.
- **O que mostra:** "30 dias: N visualizações · N até o fim · N toques em pedir" e, havendo uso na mesa, " · na mesa: N visualizações, N pedidos". Sem uso: "Sem visualizações nos últimos 30 dias". Plurais e milhares em pt-BR.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** falha ao buscar os números → a lista aparece igual, sem a linha; resposta atrasada de uma recarga anterior é descartada.
- **Tempo real:** não se aplica (atualiza ao recarregar a página).
- **Backend:** `GET /api/reels/stats?days=` (1 a 90, padrão 30) → `{ days, stats: [{ reelId, views, completions, adds, tableViews, tableAdds }] }` (`ReelStatsView`). Mesma permissão da página Reels. Pronto, só local (tabela `ReelStat`, migração `20261218120000_reserva_cliente_metricas_reels`).
- **Fonte:** PARA-O-FRONTEND, "Mesa até a cozinha…" (15/12), toque em `features/reels/ReelsPage.tsx`; `fluxos.ts`, caixa "Cardápio Reels".
- **Pronto quando:**
  - [ ] `ReelsPage.test.tsx` passa.
  - [ ] Vídeo publicado sem uso mostra "Sem visualizações nos últimos 30 dias".
  - [ ] Depois de uso na vitrine e na mesa, os números batem com `GET /api/reels/stats`.
  - [ ] Com a rota de números fora do ar, a lista carrega normal.
  - [ ] O texto da parte "na mesa" foi decidido (ver Dúvidas, item 7).

### 3.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `POST /stores/:slug/reels/:reelId/events` (`type`: `view`, `complete`, `add`; `source`: `MENU`, `TABLE`) | Pronto, só local (tabela `ReelStat`, migração `20261218120000_reserva_cliente_metricas_reels`; teste `apps/api/tests/reels-stats.test.ts`) |
| `GET /api/reels/stats?days=` | Pronto, só local |
| `GET /stores/:slug/reels`, publicar, tirar e remover vídeo | Pronto, na main |
| `REELS_ENABLED=true` e o recurso `reels` no plano | Configuração do servidor |
| Pedido gravado com a origem "Reels" (para contar pedidos de verdade, não toques) | Não existe e não foi definido |

---

---

## 4. Salão 3D

**Resumo:** É o mapa 3D do salão e existe só no plano Premium (`floor_3d`). Sem esse plano, `GET /api/floor` responde 402 e a tela mostra o bloqueio. O mapa mostra o estado de cada mesa, os chamados, a conta, o garçom, as pessoas e as reservas, e o dono organiza o salão por ali. **A cena 3D não muda visualmente (regra do dono).** Toda tarefa deste módulo mexe só nas faixas do topo, no painel lateral da mesa, na gaveta de reservas ou no comportamento.

**Telas e arquivos:** a rota `/dashboard/salao` (`apps/web/app/dashboard/salao/page.tsx`) carrega estes arquivos de `apps/web/features/salao/`:
- `SalaoPage.tsx`: a página e o painel da mesa.
- `SalaoExtras.tsx`: garçom, pessoas, "Adicionar pedido" e gaveta de reservas.
- `useSalao.ts`: carga e tempo real.
- `types.ts`, `groups.ts`, `dropTable.ts` e `salao.css`.
- `scene/`: a cena 3D. Não mexer.

Peças de fora usadas aqui: `features/operacao/servir/ServeAlert.tsx`, `features/pedidos/components/ConnectionNotice.tsx` e `packages/shared-types/src/floor.ts`.

### 4.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Mapa 3D com a cor do estado de cada mesa e o resumo por estado | `SalaoPage.tsx`, `scene/` | PARA-O-FRONTEND 3e |
| Filtro por área | `SalaoPage.tsx` | PARA-O-FRONTEND 3e |
| Painel da mesa: pedidos da conta, total, chamados com "Atendido" e "Fechar conta" (abre `/dashboard/mesas?mesa=…`) | `SalaoPage.tsx` (painel da mesa) | PARA-O-FRONTEND 3e |
| Juntar e separar mesas, até `TABLE_JOIN_MAX` (8). Uma mesa solta que encosta em outra se junta sozinha | `SalaoPage.tsx`, `groups.ts`, `dropTable.ts` | PARA-O-FRONTEND 3e e linha 1142 |
| "Organizar salão": arrastar, girar, elementos e formato da sala (retângulo, quadrado, U). A recarga das mesas não desfaz o layout das mesas | `SalaoPage.tsx`, `scene/roomPlan.ts`, `useSalao.ts` (`setHoldLayout`) | PARA-O-FRONTEND linhas 1160 e 1204 |
| Garçom da mesa (o dono escolhe; o funcionário usa "Assumir mesa" e "Largar mesa"), pessoas na mesa e próxima reserva | `SalaoExtras.tsx` (TableCrew), `SalaoPage.tsx` | PARA-O-FRONTEND 3e.1 |
| "Adicionar pedido" com opções e chave de idempotência. Produto esgotado fica bloqueado, sem "lançar mesmo assim" | `SalaoExtras.tsx` (AddOrderDialog) | PARA-O-FRONTEND 3g e linha 100 |
| Gaveta de reservas: criar, "Chegou", "Não veio" e "Cancelar" | `SalaoExtras.tsx` (ReservationsDrawer) | PARA-O-FRONTEND 3e.1 |
| Tela de bloqueio sem o plano Premium | `SalaoPage.tsx` | PARA-O-FRONTEND 3e |

### 4.2 Tarefas

#### SALAO-01 · Revisar a faixa de conexão e o selo "Paga, aguardando pratos"
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `SalaoPage.tsx` (topo da página e cabeçalho do painel da mesa) e `features/pedidos/components/ConnectionNotice.tsx`.
- **O que fazer:** conferir os dois toques e assumir o código. Ajuste só o acabamento, com os mesmos componentes.
- **Como funciona:**
  - A faixa de conexão usa o `ConnectionNotice`. Ele lê o estado da conexão por `watchConnection`, que não abre conexão nova. É a mesma peça do quadro de Pedidos e do Modo cozinha.
  - O selo vem de `paidAwaitingOrders`, que `GET /api/tables` manda: pedidos de conta já recebida e ainda não entregues. A contagem vale só nas últimas `TABLE_PAID_AWAITING_HOURS` (6 h) depois do pagamento. Com valor maior que zero, o painel mostra o selo ao lado do estado.
- **O que mostra:**
  - Faixa: "Sem internet neste aparelho." (tom de perigo) ou "Sem conexão com o servidor. Tentando de novo…" (tom de aviso).
  - Selo: `StatusBadge` de aviso com `TABLE_PAID_AWAITING_LABEL` ("Paga, aguardando pratos").
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** a faixa some quando a conexão volta. O selo some quando o último prato é entregue.
- **Tempo real:** `order.*` e `table.updated` recarregam as mesas. O selo muda sem recarregar a página.
- **Backend:** pronto.
- **Fonte:** PARA-O-FRONTEND Fase 1 (P14 e P15); `falhas.ts` E13 e E14.
- **Pronto quando:**
  - [ ] Com o servidor parado, a faixa aparece; quando ele volta, a faixa some.
  - [ ] Uma mesa recebida com prato ainda em preparo mostra o selo no painel. Depois de "Entregue na mesa", o selo some sem F5.
  - [ ] A cena 3D continua igual: nenhuma cor nova, nenhum objeto novo.

#### SALAO-02 · Revisar a gaveta de Reservas: pedido do cliente, chave do link e contador
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `SalaoExtras.tsx` (ReservationsDrawer) e o botão "Reservas" em `SalaoPage.tsx`.
- **O que fazer:** conferir o fluxo novo de pedido de reserva pelo link do cliente e assumir o código.
- **Como funciona:**
  - O cliente pede a reserva no link público (`POST /stores/:slug/reservations`). O pedido chega com o estado REQUESTED.
  - Para REQUESTED, a gaveta mostra a escolha da mesa, "Confirmar" e "Recusar". "Confirmar" envia `PATCH /api/reservations/:id` com `{ status: "BOOKED", tableId? }`. "Recusar" envia o estado CANCELED.
  - Para BOOKED, a gaveta mostra "Chegou" (SEATED), "Não veio" (NO_SHOW) e "Cancelar".
  - Só o dono vê a chave "Receber pedidos de reserva pelo link". O valor vem de `GET /api/reservations` (`settings.online`) e é salvo por `POST /api/reservations/settings`.
  - O botão "Reservas" mostra quantos pedidos esperam resposta (`reservationRequests` de `GET /api/tables`).
- **O que mostra:** os estados pelo `RESERVATION_STATUS_LABEL`: "Aguardando confirmação", "Reservada", "Chegou", "Cancelada" e "Não veio". O contador é um `StatusBadge` de aviso no botão.
- **Botões, modais e avisos:**
  - "Confirmar", "Recusar", "Chegou", "Não veio", "Cancelar" e a chave `Switch` do dono.
  - Erros pelo catálogo: `RESERVATIONS_OFFLINE`, `RESERVATION_TIME_INVALID` e `RESERVATION_REQUESTS_FULL`.
- **Estados visuais:** sem pedidos, o botão fica sem contador. Com a chave desligada, o link público recusa novos pedidos (`RESERVATIONS_OFFLINE`).
- **Tempo real:** o pedido do cliente publica `table.updated` com `tableId: "*"`, e o Salão recarrega mesas, contador e salão. Ver SALAO-03, porque essa recarga hoje desfaz o "Organizar salão".
- **Backend:** pronto. Uma lacuna: o `PATCH` aceita qualquer troca de estado (A14). A tela já oferece só as trocas válidas; o backend ainda precisa validar.
- **Fonte:** PARA-O-FRONTEND "Mesa até a cozinha" (linhas 316–335) e 3e.1; `achados.ts` A14.
- **Pronto quando:**
  - [ ] Um pedido feito pelo link aparece na gaveta como "Aguardando confirmação" e o contador sobe sem F5.
  - [ ] "Confirmar" com mesa escolhida vira "Reservada" e a próxima reserva aparece no painel da mesa.
  - [ ] Funcionário não vê a chave do link. Com a chave desligada, o cliente recebe a mensagem de `RESERVATIONS_OFFLINE`.
  - [ ] `ReservationsDrawer.test.tsx` passa.

#### SALAO-03 · "Organizar salão" perde o que não foi salvo quando chega reserva ou reconexão
- **Tipo:** Adaptação proposta · **Prioridade:** P1 · **Publicado:** na main
- **Onde:** `useSalao.ts` (`reloadFloor` e a assinatura do tempo real).
- **O que fazer:** em "Organizar salão" (trava `holdLayout` ligada), a recarga do salão não pode trocar os elementos nem o formato da sala. Guarde a recarga e faça ao sair da edição, quando "Salvar" ou "Cancelar" desligam a trava.
- **Como funciona hoje:**
  - `useSalao.ts` chama `reloadFloor` em todo resync e em todo `table.updated` com `tableId: "*"`.
  - `reloadFloor` chama `setElements` e `setRoomShape` sem olhar a trava. Só `mergeTables` respeita a trava, e ela protege apenas o layout das mesas.
  - O gatilho do resync já está na main.
  - O que está só local piora o problema: o pedido de reserva do cliente também publica `table.updated` com `"*"` (`apps/api/src/routes/reservations.ts`, linha 195). Um cliente pedindo reserva apaga os elementos e o formato que o dono mexeu e ainda não salvou.
- **O que mostra:** nada novo.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** nenhum novo. A cena não muda.
- **Tempo real:** fora da edição, tudo igual. Na edição, as mesas continuam atualizando estado e conta (como hoje); só elementos e formato esperam.
- **Backend:** pronto. Nada a mudar.
- **Fonte:** PARA-O-FRONTEND "Salão 3D: recarga não desfaz o que está sendo organizado" (07/12, linha 1160) e "Mesa até a cozinha" (pedido de reserva pelo link).
- **Pronto quando:**
  - [ ] Em "Organizar salão", mova um elemento e troque o formato da sala. Faça um pedido de reserva pelo link em outra aba: nada volta.
  - [ ] Derrube e religue a conexão durante a edição: nada volta.
  - [ ] Ao salvar ou cancelar, o salão recarrega e mostra o que está no servidor.
  - [ ] Um teste em `useSalao.test.ts` cobre os dois gatilhos.

#### SALAO-04 · Aviso de pedido de cancelamento e de item esgotado no painel da mesa
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** o painel lateral da mesa em `SalaoPage.tsx`, na lista "Pedidos da conta". Nunca na cena 3D.
- **O que fazer:** mostrar, no pedido da conta, que há um pedido de cancelamento aberto (P7) e que um item pendente esgotou (P12). Use os mesmos textos do quadro de Pedidos.
- **Como funciona:** igual ao quadro de Pedidos (ver módulo 9). O Salão só avisa; decidir continua na tela Pedidos.
- **O que mostra:** um `StateMessage` de aviso no pedido, com o texto do quadro.
- **Botões, modais e avisos:** um link "Ver pedido" para a tela Pedidos, se o dono quiser.
- **Estados visuais:** sem pedido de cancelamento ou sem esgotado, nada aparece.
- **Tempo real:** os mesmos eventos `order.*` que já recarregam a conta.
- **Backend:** falta. `GET /api/tables/:id/account` não manda `cancelRequest` nem `soldOutItems`. A lista `GET /api/orders` manda os dois (`orders.view.ts`), mas o Salão não a usa.
- **Fonte:** PARA-O-FRONTEND P7, "Ficou para depois: o aviso no Salão 3D (painel lateral)"; P12, "o Modo cozinha e o Salão não mostram o aviso do pedido pendente".
- **Pronto quando:**
  - [ ] Pedido com cancelamento pedido mostra o aviso no painel da mesa.
  - [ ] Pedido pendente com item esgotado mostra o aviso.
  - [ ] A cena 3D não muda.

#### SALAO-05 · Aceitar o pedido pendente dentro do Salão
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** o painel lateral da mesa em `SalaoPage.tsx`. Hoje o painel mostra o link "Aceitar pedidos", que leva para `/dashboard/pedidos`.
- **O que fazer:** aceitar ou recusar o pedido pendente da mesa no próprio painel, com o mesmo `ordersGateway.transition` do quadro.
- **Como funciona:** os pedidos pendentes da mesa vêm de `GET /api/orders` (filtrados por `tableId`), com `allowedTransitions`. Aceitar usa `POST /api/orders/:id/transition`.
- **O que mostra:** os pedidos pendentes da mesa, com o botão de aceitar.
- **Botões, modais e avisos:** "Aceitar". Recusar usa a folha de motivo que já existe no quadro (`cancel-dialog`). Os erros vêm pelo catálogo (`explainOrderError`).
- **Estados visuais:** "Aceitando…" enquanto envia.
- **Tempo real:** `order.*` já recarrega a conta e as mesas.
- **Backend:** pronto. As rotas aceitam a área Pedidos ou Mesas.
- **Fonte:** `fluxos.ts`, passo "aceite" ("Em parte": "o aceite NÃO é feito dentro do Salão 3D"); `achados.ts` A10. É controle novo numa tela sua, e a decisão do dono é "só comportamento": aguarde o sinal. Ver MESA-05.
- **Pronto quando:**
  - [ ] Garçom com área Mesas aceita o pedido do QR sem sair do Salão.
  - [ ] A mesa sai de "pedido pendente" sem F5.

### 4.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Mesas com estado, `paidAwaitingOrders`, `waiter`, `joinedToId`, `nextReservation` e `reservationRequests` (`GET /api/tables`) | Pronto (só local) |
| Conta da mesa (`GET /api/tables/:id/account`) | Pronta. Não manda `cancelRequest` nem `soldOutItems` (SALAO-04) |
| Salão e formato da sala (`GET` e `PUT /api/floor`, `floor_3d`; o `PUT` publica `table.updated "*"`) | Pronto (na main) |
| Reservas: lista, chave do link, confirmar e recusar (`/api/reservations*`, `floor_3d`) | Pronto (só local) |
| Validação da troca de estado da reserva (A14) | Falta: o `PATCH` aceita qualquer estado |
| Pedido de reserva do cliente publica `table.updated "*"` | Pronto. Causa a recarga de SALAO-03 |
| Aceitar pedido pela área Mesas (`POST /api/orders/:id/transition`) | Pronto |

---

## 5. Painel do balcão (Pedidos)

**Resumo:** é o quadro de Pedidos. O balcão recebe, confere, aceita e avança cada pedido em 5 faixas, com o detalhe ao lado. Inclui o Novo pedido do balcão e os pedidos do iFood. A base está na main. As faixas de impressão e de diferença de caixa, o link "Modo cozinha", o aviso "Pagamento para conferir" e o "Histórico do pedido" estão só no local.

**Telas e arquivos:**
- `/dashboard/pedidos`: `features/pedidos/PedidosPage.tsx`, `hooks/usePedidos.ts`, `kanban.ts`, `orderActions.ts`, `components/OrderCard.tsx`, `components/OrderActions.tsx`, `components/UndoToast.tsx`.
- Detalhe (`?pedido=<id>`): `features/pedidos/detail/OrderDetailPanel.tsx`, `OrderDetailView.tsx`, `OrderExtraActions.tsx`, `OrderTimeline.tsx`, `PixReceivedAction.tsx`, `PaymentProofView.tsx`.
- `/dashboard/pedidos/novo`: `features/pedidos/novo/ManualOrderPage.tsx`, `novo/ManualCatalog.tsx`.
- Faixa de impressão: `features/impressoras/PrintHealthBanner.tsx`, `hooks/usePrintHealth.ts`, `printHealth.ts`.
- CSS: `features/pedidos/pedidos-acoes.css`, `pedidos-detalhe.css`.

Fora deste módulo:
- Cancelar o pedido, pedir cancelamento (inclusive a faixa "N pedidos de cancelamento esperando sua decisão"), cancelar ou acrescentar item, voltar um passo com motivo, devolução do pedido pago, refazer prato e desfazer entrega: ver módulo 9 e módulo 11.
- Esgotado, pedido duplicado e faixa de conexão: ver módulo 11.
- Quem pode cada ação: ver módulo 12.
- Mesas e Salão: ver módulos 4, 6 e 10.

### 5.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Quadro com 5 faixas: Novos, Aceitos, Em preparo, Prontos e em entrega, Concluídos | `features/pedidos/kanban.ts`, `PedidosPage.tsx` | código |
| Botão do passo e motivo do bloqueio vêm do servidor (`allowedTransitions`, `blocked`) | `orderActions.ts`, `components/OrderActions.tsx` | Pedidos de ponta a ponta (12/12) |
| "Aceitar" com dois toques não dá mais "Este pedido já mudou" | `hooks/usePedidos.ts` | Pedidos de ponta a ponta (12/12) |
| "Desfazer" logo depois do toque (8 s, manda "Toque errado"), com botão de fechar | `components/UndoToast.tsx`, `PedidosPage.tsx` | FASE 1 (PARA-O-FRONTEND) |
| Detalhe pela URL `?pedido=`: ao lado a partir de 1100 px, folha (`Modal`) abaixo disso; também para pedido fora do quadro | `PedidosPage.tsx`, `detail/OrderDetailPanel.tsx` | Pedidos de ponta a ponta (12/12) |
| "Reimprimir tíquete" e "Imprimir comprovante" (escondidos no pedido cancelado) | `detail/OrderExtraActions.tsx`; `POST /api/orders/:id/reprint`, `POST /api/orders/:id/customer-receipt` | código |
| "Observação interna (só a equipe vê)", até 500 caracteres | `detail/OrderExtraActions.tsx`; `POST /api/orders/:id/internal-note` | código |
| Selo "Não impresso" e seção "Impressão" ("Impresso às HH:MM" ou "Ainda não impresso") no detalhe | `detail/OrderDetailView.tsx` | código |
| Pix pela chave: selos "Pix a conferir" e "Pix recebido" no cartão; botão "Pix recebido" no detalhe | `components/OrderCard.tsx`, `detail/PixReceivedAction.tsx`; `POST /api/orders/:id/pix-received` | 3p (PARA-O-FRONTEND) |
| Comprovante do Pix: selo "Comprovante" no cartão e "Ver comprovante" no detalhe | `components/OrderCard.tsx`, `detail/PaymentProofView.tsx`; `GET /api/orders/:id/payment-proof` | Comprovante do Pix pela chave fixa (12/12) |
| iFood: selo, prazo "Aceite em até N min ou o iFood cancela", dados do iFood no detalhe | `components/OrderCard.tsx`, `detail/OrderDetailView.tsx` | 3t, as 5 propostas aplicadas em 10/12 |
| Entregador no cartão de entrega; recusa do servidor aparece no aviso da página | `components/OrderCard.tsx`, `hooks/usePedidos.ts`; `POST /api/orders/:id/deliverer` | Pedidos de ponta a ponta (12/12) |
| Links do topo: Histórico, Pix pendentes, Agendados, Novo pedido | `PedidosPage.tsx` | código |
| Novo pedido do balcão: "Como o cliente vai receber?", "Por onde o cliente pediu?", produto simples com um toque, pagamento aberto, troco e gorjeta em R$ | `novo/ManualOrderPage.tsx`, `novo/ManualCatalog.tsx` | FACIL-2 (03/12) |

### 5.2 Tarefas

#### BALCAO-01 · Revisar as faixas novas do quadro: impressão e diferença de caixa
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/pedidos/PedidosPage.tsx`, `features/pedidos/hooks/usePedidos.ts`, `features/impressoras/PrintHealthBanner.tsx`, `features/impressoras/hooks/usePrintHealth.ts`, `features/impressoras/printHealth.ts`.
- **O que fazer:** revisar texto, ordem e cor das duas faixas e do link "Modo cozinha" no topo. Ajustar só o acabamento. Não criar componente.
- **Como funciona:**
  1. Ao abrir o quadro, a tela pede `GET /api/print-jobs/health`. Repete a cada 60 s e quando a aba volta a ficar visível.
  2. Loja sem impressora (`NO_PRINTER`) ou tudo certo (`OK`): nenhuma faixa.
  3. `OFFLINE`: faixa vermelha. `FAILING`: vermelha se há tíquete que falhou; amarela se só há tíquete parado ou esperando.
  4. O link da faixa leva à Fila de impressão. Para o dono, com a impressora sem resposta, leva a Impressoras.
  5. Quando um caixa fecha com diferença acima da tolerância, o dono vê a faixa do caixa até tocar em "Fechar". Ela não volta ao recarregar a página.
- **O que mostra:**
  - "A impressora não responde. Os pedidos aparecem só aqui na tela." e, se houver, "N pedidos ainda não foram impressos."
  - "N pedidos não foram impressos. Confira na fila de impressão."
  - "Um caixa foi fechado com diferença acima da tolerância."
- **Botões, modais e avisos:** link da faixa de impressão (`ds-button`); "Ver o caixa" e "Fechar" na faixa do caixa; link "Modo cozinha" no topo, ao lado de Agendados. Tudo em `StateMessage`.
- **Estados visuais:** sem faixa (OK, sem impressora, ou 401/403 na consulta de saúde); aviso (amarelo); perigo (vermelho).
- **Tempo real:** `print.*`, `device.*` e o resync local refazem a consulta de saúde (espera 500 ms para juntar eventos). `cashier.difference_over_tolerance` abre a faixa do caixa; só o dono recebe esse evento.
- **Backend:** `GET /api/print-jobs/health` → `{ mode, printers, printersOnline, failed, stale, waiting, problemOrderIds (até 50), status }`, para as áreas Pedidos ou Mesas. Pronto, só local. Evento de caixa: pronto.
- **Fonte:** P13 e P5 (`docs/AUDITORIA-EXCECOES.md`); PARA-O-FRONTEND, "FASE 1"; "Modo cozinha dentro de Pedidos".
- **Pronto quando:**
  - [ ] Loja sem impressora cadastrada nunca vê a faixa de impressão.
  - [ ] Com o programa da impressora fechado, a faixa vermelha aparece em até 60 s.
  - [ ] O funcionário vai para a fila; o dono, com a impressora sem resposta, vai para Impressoras.
  - [ ] O funcionário nunca vê a faixa do caixa.
  - [ ] As faixas usam `StateMessage` e tokens; nenhum CSS novo.

#### BALCAO-02 · Revisar o detalhe: "Pagamento para conferir" e "Histórico do pedido"
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/pedidos/detail/OrderDetailPanel.tsx`, `detail/OrderTimeline.tsx`, `detail/detailRefreshKey.ts`, `pedidos-detalhe.css` (`.pedido-timeline*`).
- **O que fazer:** revisar o aviso no topo do detalhe e a linha do tempo no fim. Conferir textos, espaçamento e as cores por tom.
- **Como funciona:**
  1. O detalhe carrega `GET /api/orders/:id`.
  2. Se `payment.reconcileRequired`, o aviso aparece antes de qualquer outro bloco.
  3. A linha do tempo lista as entradas de `timeline`. Sem entradas, a seção não aparece.
  4. A hora sai no fuso da loja. Entrada de outro dia mostra também o dia.
- **O que mostra:**
  - Aviso "Pagamento para conferir", com "Confira no app do provedor e com o cliente antes de devolver ou cobrar de novo."
  - "Histórico do pedido": hora, o que aconteceu, quem ("Nome (dono)", "Nome (equipe)", "Cliente", "Painel" ou "Sistema"; nunca o e-mail) e "Motivo:" quando houver.
  - Tons: cancelamento e item cancelado em um tom; desfazer e refazer em outro; o resto normal.
- **Botões, modais e avisos:** nenhum botão novo.
- **Estados visuais:** detalhe carregando e erro continuam como já eram; linha do tempo vazia some.
- **Tempo real:** o detalhe recarrega quando a chave de `detailRefreshKey.ts` muda (status, pagamento, entregador, "Desfazer", pedido de cancelamento e resposta da cozinha).
- **Backend:** `GET /api/orders/:id` traz `timeline: OrderTimelineEntry[]` (até 60) e `payment.reconcileRequired`. Pronto, só local.
- **Fonte:** P5 e PARA-O-FRONTEND, "FASE 1" (`OrderTimeline.tsx`, "Pagamento para conferir").
- **Pronto quando:**
  - [ ] Pedido com `reconcileRequired` mostra o aviso no topo.
  - [ ] Nenhuma linha do tempo mostra e-mail.
  - [ ] A hora bate com o fuso da loja, não com o do computador.
  - [ ] Pedido sem entradas não mostra a seção vazia.

#### BALCAO-03 · Corrigir o aviso flutuante cortado no celular
- **Tipo:** Adaptação proposta · **Prioridade:** P1 · **Publicado:** base na main
- **Onde:** `features/pedidos/pedidos-acoes.css` (regra `.pedidos-toast`).
- **O que fazer:** acrescentar `width: max-content;` em `.pedidos-toast`. Depois, remover a cópia `.cozinha .pedidos-toast { width: max-content; }` de `features/pedidos/cozinha/cozinha.css`.
- **Como funciona:** hoje o aviso centraliza com `left: 50%` e `translateX(-50%)`. A largura automática fica em meia tela e corta o botão em 390 px.
- **O que mostra:** o mesmo aviso, inteiro.
- **Botões, modais e avisos:** "Desfazer" e o fechar do `UndoToast`. Na main, o mesmo aviso é usado pelos avisos de tempo real (`RealtimeNotices`, ver BALCAO-06), que herdam a correção.
- **Estados visuais:** celular (390 px) e desktop, claro e escuro, texto comprido (o `max-width: calc(100% - 32px)` continua valendo).
- **Tempo real:** não se aplica.
- **Backend:** nenhum.
- **Fonte:** PARA-O-FRONTEND, "Modo cozinha dentro de Pedidos", item "Achado (não aplicado no quadro)".
- **Pronto quando:**
  - [ ] Em 390 px o "Desfazer" do quadro aparece inteiro.
  - [ ] O texto comprido quebra sem passar da tela.
  - [ ] O Modo cozinha continua certo sem a regra própria.

#### BALCAO-04 · Marcar "Não impresso" no cartão do quadro
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** base só local
- **Onde:** `features/pedidos/components/OrderCard.tsx`, `features/pedidos/PedidosPage.tsx`; helper pronto `isUnprinted(orderId, health)` em `features/impressoras/printHealth.ts`.
- **O que fazer:** passar ao cartão se o pedido está em `problemOrderIds` (a página já tem `printHealth.health`). Mostrar o selo "Não impresso" com a mesma classe do detalhe (`pedidos-card__badge pedidos-card__badge--warn`).
- **Como funciona:**
  1. A saúde da impressão lista até 50 pedidos abertos sem papel.
  2. O cartão desses pedidos ganha o selo.
  3. Quando o tíquete sai, a saúde é refeita e o selo some.
- **O que mostra:** selo "Não impresso" ao lado dos selos de pagamento.
- **Botões, modais e avisos:** nenhum. O caminho para resolver continua na faixa (BALCAO-01) e na fila.
- **Estados visuais:** sem selo quando a saúde não carregou, quando a loja não tem impressora ou quando o pedido não está na lista.
- **Tempo real:** `print.printed`, `print.job_failed` e `print.stale` refazem a saúde (o filtro `affectsPrintHealth` já existe).
- **Backend:** `GET /api/print-jobs/health` (`problemOrderIds`). Pronto, só local.
- **Fonte:** P13, descrição: "marca 'não impresso' no cartão do pedido" (`features/excecoes/falhas.ts`). A parte aplicada da P13 cobre só a faixa e o "Imprimir de novo".
- **Pronto quando:**
  - [ ] Pedido com tíquete que falhou mostra "Não impresso" no cartão.
  - [ ] Depois de "Imprimir de novo" e do papel sair, o selo some sem recarregar a página.
  - [ ] Loja sem impressora nunca mostra o selo.
  - [ ] Nenhuma classe nova de CSS.

#### BALCAO-05 · Data do comprovante do Pix no fuso da loja
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** base na main
- **Onde:** `features/pedidos/detail/PaymentProofView.tsx`, linha 36.
- **O que fazer:** trocar `toLocaleString("pt-BR", …)` sem fuso por `formatInStoreTimezone(proof.sentAt, timeZone, { day, month, hour, minute })` (`shared/format/storeTime.ts`), com `useStoreTimezone()` (`features/shell/useStoreTimezone`), como já faz `OrderTimeline.tsx`.
- **Como funciona:** igual a hoje; só muda o fuso da hora.
- **O que mostra:** "Comprovante do Pix enviado pelo cliente em DD/MM HH:MM", na hora da loja.
- **Botões, modais e avisos:** "Ver comprovante" sem mudança.
- **Estados visuais:** sem mudança.
- **Tempo real:** não se aplica.
- **Backend:** nenhum novo.
- **Fonte:** `docs/SSOT.md` D1 (fuso único: nenhuma data sem o fuso da loja). É o único ponto dos módulos 5, 7 e 8 que ainda formata data sem fuso.
- **Pronto quando:**
  - [ ] Com o computador em outro fuso, a hora do comprovante bate com a da loja.
  - [ ] Nenhum `toLocaleString` com data sobra em `features/pedidos/detail/`.

#### BALCAO-06 · Revisar os avisos de tempo real da main (A16) junto com as faixas do quadro
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** na main
- **Onde:** `features/shell/realtimeNotices/RealtimeNotices.tsx`, `realtimeNotices/realtimeNotice.ts`, `features/shell/DashboardShell.tsx` (na main, PR #290).
- **O que fazer:** revisar textos e posição do aviso. Depois da junção da main com o local, conferir o quadro e o Modo cozinha com os dois avisos ao mesmo tempo (ver "Dúvidas").
- **Como funciona:**
  1. Montado no painel inteiro. Mostra um aviso por vez, o mais novo.
  2. Some ao tocar no botão (que leva à página) ou no fechar.
  3. Não aparece se a pessoa não pode abrir a página de destino, nem se já está nela.
- **O que mostra:**
  - `print.job_failed`: "Um tíquete não imprimiu" (com o motivo, quando há código: sem conexão, sem papel, erro, não encontrada). Botão "Ver fila".
  - `print.stale`: "N tíquetes estão parados na fila de impressão". Botão "Ver fila".
  - `cashier.difference_over_tolerance`: "O caixa fechou com diferença acima da tolerância". Botão "Ver caixa".
  - `payment.refund_stuck`: "Um estorno travou e precisa da sua atenção". Botão "Ver pedidos".
  - `payment.reconcile_needed`: "Um pagamento precisa ser conferido". Botão "Ver pedidos".
- **Botões, modais e avisos:** o botão de ação e "Fechar aviso" (`Icon` close). Usa a classe `pedidos-toast`; nenhum visual novo.
- **Estados visuais:** sem aviso; um aviso; pessoa sem acesso à página de destino (não aparece).
- **Tempo real:** os 5 eventos acima.
- **Backend:** eventos já publicados (Apêndice A). Pronto.
- **Fonte:** achado A16 (`features/fluxos/achados.ts`); PR #290.
- **Pronto quando:**
  - [ ] Os 5 textos foram revisados.
  - [ ] Funcionário sem a área do destino não vê o aviso.
  - [ ] Depois da junção, o aviso não cobre o "Desfazer" no quadro nem no Modo cozinha.

#### BALCAO-07 · Som e destaque de pedido novo no quadro
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** base só local
- **Onde:** `features/pedidos/PedidosPage.tsx`; reaproveitar `features/pedidos/cozinha/chime.ts` e `cozinha/useArrivalChime.ts` (hoje só no Modo cozinha).
- **O que fazer:** tocar o som quando entra pedido novo em "Novos" e dar um botão "Som ligado/desligado" igual ao do Modo cozinha. O destaque visual ainda não foi definido: decidir com o dono, só com tokens.
- **Como funciona:**
  1. `useArrivalChime(ids, chave)` recebe os ids da faixa "Novos" (status `PENDENTE`).
  2. Id novo depois da primeira carga toca dois bipes gerados no navegador.
  3. A preferência fica no aparelho, com uma chave própria do quadro (a da cozinha é `vitrynow.cozinha.som`).
- **O que mostra:** botão "Som ligado" / "Som desligado" no topo.
- **Botões, modais e avisos:** o botão de som (`Button` com `aria-pressed`).
- **Estados visuais:** som ligado, som desligado.
- **Tempo real:** `order.created` recarrega o quadro; o som vem da lista nova, não do evento.
- **Backend:** pronto (nada novo).
- **Fonte:** PARA-O-FRONTEND, "Pedidos de ponta a ponta", PROPOSTAS (12/12, "decidir com o dono"); "Modo cozinha dentro de Pedidos", "Sugestão (não aplicada)".
- **Pronto quando:**
  - [ ] O dono aprovou.
  - [ ] Pedido novo toca uma vez; recarregar a página não toca pelos que já estavam.
  - [ ] A preferência do quadro não muda a do Modo cozinha.

#### BALCAO-08 · Entregador: bloquear antes do aceite e marcar quem está fora do turno
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** base na main
- **Onde:** `features/pedidos/components/OrderCard.tsx` (select do entregador); `core/domain/orders.ts` (tipo `Deliverer`, hoje sem `available`).
- **O que fazer:**
  - Desabilitar o select enquanto o pedido está `PENDENTE`.
  - Acrescentar `available` ao tipo `Deliverer` e marcar na opção quem está fora do turno.
- **Como funciona:** hoje o select aceita a escolha e o servidor recusa; a recusa aparece no aviso da página.
- **O que mostra:** o select desabilitado no pedido não aceito; o nome com a marca "fora do turno" nas opções.
- **Botões, modais e avisos:** os textos de recusa vêm do catálogo: `ORDER_NOT_ASSIGNABLE` ("Aceite o pedido antes de escolher o entregador."), `DELIVERER_UNAVAILABLE`, `DELIVERER_INACTIVE`.
- **Estados visuais:** desabilitado; normal; opção marcada.
- **Tempo real:** `order.updated` recarrega o quadro e libera o select depois do aceite.
- **Backend:** `GET /api/deliverers` já devolve `available`; `POST /api/orders/:id/deliverer` já recusa com os códigos acima. Pronto.
- **Fonte:** PARA-O-FRONTEND, "Pedidos de ponta a ponta", PROPOSTAS (12/12, "decidir com o dono").
- **Pronto quando:**
  - [ ] O dono aprovou.
  - [ ] Pedido em Novos não deixa escolher entregador.
  - [ ] Entregador fora do turno aparece marcado.

#### BALCAO-09 · Produto vendido por peso no Novo pedido
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** base na main
- **Onde:** `features/pedidos/novo/ManualCatalog.tsx`, `novo/ManualOrderPage.tsx`.
- **O que fazer:** esconder do catálogo do balcão o produto com `saleUnit` `KG` ou `HG` até existir a entrada de peso. A alternativa (campo de peso) é decisão do dono.
- **Como funciona:** hoje o produto por peso aparece. Ao lançar, o servidor recusa com 400 `WEIGHT_REQUIRED` ("Informe o peso."), porque a tela não manda `weightGrams`.
- **O que mostra:** o catálogo sem os produtos por peso.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** catálogo cheio; catálogo vazio depois do filtro (o aviso "sem produtos" que já existe).
- **Tempo real:** não se aplica.
- **Backend:** para esconder, pronto (`saleUnit` vem no produto). Para pesar, a API já aceita `weightGrams` por item (`lib/orderItems.ts`), com `WEIGHT_REQUIRED`, `WEIGHT_OUT_OF_RANGE` e `WEIGHT_STEP_INVALID`.
- **Fonte:** PARA-O-FRONTEND, "Pedidos de ponta a ponta", PROPOSTAS (12/12, "decidir com o dono").
- **Pronto quando:**
  - [ ] O dono escolheu: esconder ou pesar.
  - [ ] Nenhum lançamento do balcão termina em `WEIGHT_REQUIRED`.

#### BALCAO-10 · Nomes iguais para o mesmo conceito nas faixas do quadro
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** base na main
- **Onde:** `features/pedidos/kanban.ts`, `core/domain/orderLabels.ts`.
- **O que fazer:** unificar os rótulos numa fonte só (`orderLabels.ts`). Sugestão do achado: "Aceito" no lugar de "Aceitos"/"Confirmado"; "Saiu para entrega" no lugar de "Em entrega"; "Retirada" para o tipo do pedido.
- **Como funciona:** só texto.
- **O que mostra:** os mesmos nomes no quadro, no detalhe e no histórico.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** não se aplica.
- **Tempo real:** não se aplica.
- **Backend:** nenhum.
- **Fonte:** achado A18 (`features/fluxos/achados.ts`); PR #290 deixou A18 só como proposta, decisão do sócio.
- **Pronto quando:**
  - [ ] O sócio decidiu os nomes.
  - [ ] Nenhum rótulo de status repetido fora de `orderLabels.ts`.

### 5.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `GET /api/print-jobs/health` (BALCAO-01, BALCAO-04) | Pronto, só local |
| Evento `cashier.difference_over_tolerance` só para o dono (BALCAO-01) | Pronto |
| `timeline` e `payment.reconcileRequired` no `GET /api/orders/:id` (BALCAO-02) | Pronto, só local (migrações locais listadas na introdução) |
| Avisos de tempo real (BALCAO-06) | Pronto; o componente está na main e ainda não foi juntado ao local |
| `available` no `GET /api/deliverers` (BALCAO-08) | Pronto |
| `weightGrams` no pedido do balcão (BALCAO-09) | Pronto na API; falta a tela |

---

## 6. Atendimento por garçom

**Resumo:** O garçom atende por três caminhos:
- o Modo garçom (tela nova, feita para o celular);
- a faixa "Prato pronto para servir", no Salão e em Mesas;
- o Salão 3D, onde lança pedido e assume a mesa.

Limite combinado com o dono: não há push real. A tela recarrega sozinha e avisa com som, vibração e notificação do navegador enquanto está aberta. Lançar pedido na mesa só existe no Salão 3D, que é Premium (ver Dúvidas).

**Telas e arquivos:**
- `/dashboard/mesas/garcom` (`apps/web/app/dashboard/mesas/garcom/page.tsx`), com os arquivos de `features/operacao/garcom/`: `GarcomPage.tsx`, `useGarcom.ts`, `waiter.ts`, `notify.ts` e `garcom.css`. Mais `public/garcom-sw.js` e a entrada no menu em `core/navigation/panelNavigation.ts`.
- `features/operacao/servir/`: `ServeAlert.tsx`, `useServe.ts` e `servir.css`.
- No Salão: `features/salao/SalaoExtras.tsx` (TableCrew e AddOrderDialog).

### 6.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Garçom da mesa: o dono escolhe na lista; o funcionário usa "Assumir mesa" e "Largar mesa" (`POST /api/tables/:id/waiter`) | `features/salao/SalaoExtras.tsx` (TableCrew) | PARA-O-FRONTEND 3e.1 |
| Pessoas na mesa (`POST /api/tables/:id/guests`) | `SalaoExtras.tsx` (TableCrew) | PARA-O-FRONTEND 3e.1 |
| Lançar pedido na mesa ("Adicionar pedido"), com opções, observação e chave de idempotência (`POST /api/orders` com `type: "MESA"`) | `SalaoExtras.tsx` (AddOrderDialog) | PARA-O-FRONTEND 3g |
| Nome do garçom no painel da mesa (`waiter.name`, montado pelo servidor com `memberName`) | `SalaoPage.tsx` | PARA-O-FRONTEND 3g |
| "Atendido" no painel da mesa limpa o chamado de todas as mesas do grupo | `SalaoPage.tsx`, `useSalao.ts` (`clearAlert`) | PARA-O-FRONTEND 3e |
| Acrescentar item num pedido já feito | quadro de Pedidos | ver módulo 9 |
| "Novo pedido" de balcão, telefone e WhatsApp (não lança em mesa) | `features/pedidos/novo/` | ver módulo 5 |

### 6.2 Tarefas

#### GARCOM-01 · Revisar o Modo garçom (tela nova e entrada no menu)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** os arquivos de `features/operacao/garcom/`, `app/dashboard/mesas/garcom/page.tsx`, `public/garcom-sw.js` e a entrada "Modo garçom" em `core/navigation/panelNavigation.ts` (área Mesas, ícone sino).
- **O que fazer:** conferir a tela no celular e assumir o código. Ajuste só o acabamento, com os mesmos componentes.
- **Como funciona:**
  - A tela lê `GET /api/orders/waiter` (área Mesas): pratos de mesa prontos e chamados ("Chamar atendente" e "Pedir a conta"). As mesas do garçom logado vêm primeiro.
  - Ela recarrega com os eventos de pedido, pagamento, mesa e impressão (depois de 300 ms) e, por garantia, a cada 20 s (`WAITER_POLL_MS`).
  - "Atendido" chama `POST /api/tables/:id/alerts/clear` com `{ kind }`, só para aquela mesa.
  - "Entregue na mesa" usa `POST /api/orders/:id/transition` (de Pronto para Concluído), com a mesma regra do quadro.
  - Ficam guardados no aparelho o filtro (`vitrynow.garcom.filtro`), o som (`vitrynow.garcom.som`) e a notificação (`vitrynow.garcom.notificacao`).
  - A tela fica acesa (`useWakeLock`). Vibração e notificação do navegador só acontecem com a página em segundo plano. Mais de 3 chegadas juntas viram uma notificação só.
  - O service worker tem escopo `/dashboard/mesas/garcom`.
  - Sem push real: com o navegador fechado, a tela não avisa.
- **O que mostra:**
  - O título "Modo garçom" e o filtro "Todas as mesas" ou "Só as minhas".
  - As seções "Mesas chamando" e "Pratos prontos". Cada aviso mostra a mesa, o tipo do chamado ou os itens.
- **Botões, modais e avisos:**
  - "Som", "Notificações" e "Voltar para Mesas".
  - "Atendido" em cada chamado e "Entregue na mesa" em cada prato.
  - O aviso quando a notificação não é suportada ou foi negada.
  - Os erros vêm pelo catálogo (`explainOrderError`). Um 401 manda para `/login`.
- **Estados visuais:**
  - Carregando: "Carregando os avisos…".
  - Erro: "Não foi possível carregar os avisos.", com "Tentar de novo".
  - Sem conexão: "Sem conexão com o servidor agora…".
  - Vazio: "Tudo em dia." ou "Nenhum aviso das suas mesas.", com "Ver todas as mesas".
- **Tempo real:** eventos de pedido, pagamento, mesa e impressão, mais a recarga a cada 20 s.
- **Backend:** pronto.
- **Fonte:** PARA-O-FRONTEND "Modo garçom" (linhas 250–267).
- **Pronto quando:**
  - [ ] O garçom (Mesas e Pedidos) vê "Modo garçom" no menu. Quem não tem a área Mesas não vê.
  - [ ] O cliente toca "Chamar atendente" no QR e a mesa aparece em "Mesas chamando" sem F5. "Atendido" tira o chamado.
  - [ ] Um prato marcado Pronto na cozinha aparece em "Pratos prontos". "Entregue na mesa" tira o prato, e o pedido vai para Concluído.
  - [ ] "Só as minhas" mostra só as mesas do garçom logado e continua escolhido ao reabrir a tela.
  - [ ] Com a aba em segundo plano e a permissão dada, chega a notificação. Com a aba visível, há só som e vibração.
  - [ ] `GarcomPage.test.tsx` passa.

#### GARCOM-02 · Revisar a faixa "Prato pronto para servir" no Salão e em Mesas
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/operacao/servir/ServeAlert.tsx`, `useServe.ts` e `servir.css`. A faixa fica no topo de `SalaoPage.tsx` (escondida em "Organizar salão") e em `MesasPage.tsx` (abaixo da ajuda da tela).
- **O que fazer:** conferir a faixa nas duas telas e assumir o código.
- **Como funciona:**
  - A faixa lê `GET /api/orders/ready-to-serve` (área Pedidos ou Mesas): pedidos de mesa em Pronto, sem os itens cancelados.
  - Ela recarrega com os eventos (depois de 300 ms) e a cada 30 s (`SERVE_POLL_MS`).
  - "Entregue na mesa" usa `POST /api/orders/:id/transition` para Concluído.
- **O que mostra:**
  - O título "Prato pronto para servir" ou "N pratos prontos…".
  - Por pedido: a mesa, o garçom ("Sua mesa", "Garçom: nome" ou "Sem garçom definido"), o nome do cliente e os itens.
- **Botões, modais e avisos:** "Entregue na mesa", o liga e desliga do som e o aviso que se fecha.
- **Estados visuais:** sem prato pronto, a faixa não aparece. Os erros vêm pelo catálogo (`explainOrderError`). Um 401 manda para `/login`.
- **Tempo real:** eventos de pedido, pagamento, mesa e impressão, mais a recarga a cada 30 s.
- **Backend:** pronto.
- **Fonte:** PARA-O-FRONTEND "Aviso ao garçom" (linhas 271–285).
- **Pronto quando:**
  - [ ] O prato marcado Pronto aparece no Salão e em Mesas sem F5.
  - [ ] "Entregue na mesa" tira o prato, e o pedido vai para Concluído.
  - [ ] Em "Organizar salão", a faixa não aparece.
  - [ ] `ServeAlert.test.tsx` passa.

#### GARCOM-03 · A lista de garçons do dono usa o mesmo nome do painel, sem o e-mail
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** na main
- **Onde:** `features/salao/SalaoExtras.tsx` (TableCrew, a lista do dono) e `features/salao/types.ts` (`TeamMember`).
- **O que fazer:** trocar `u.email.split("@")[0]` por `memberName` (de `packages/shared-types/src/floor.ts`). `TeamMember` ganha `displayName`.
- **Como funciona:** o painel mostra o garçom escolhido pelo nome (`waiter.name`, que o servidor monta com `memberName`). A lista de escolha, porém, mostra o começo do e-mail. Quando o funcionário tem nome, a lista e o painel ficam diferentes.
- **O que mostra:** o mesmo nome nos dois lugares.
- **Botões, modais e avisos:** nenhum novo.
- **Estados visuais:** iguais aos de hoje.
- **Tempo real:** nada muda.
- **Backend:** pronto. `GET /api/users` (só o dono) já manda `displayName`.
- **Fonte:** PARA-O-FRONTEND 3g ("O salão mostra esse nome no garçom (`memberName`)"); regra "nunca o e-mail" (PARA-O-FRONTEND linha 192).
- **Pronto quando:**
  - [ ] Um funcionário com nome de exibição aparece com o mesmo nome na lista e no painel.
  - [ ] Nenhum trecho de e-mail aparece quando há nome.

#### GARCOM-04 · "Mudar de mesa" também no Salão 3D e no Modo garçom
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** no Salão, a lista "Pedidos da conta" do painel lateral em `SalaoPage.tsx`, nunca a cena 3D. No Modo garçom, onde o dono indicar.
- **O que fazer:** reaproveitar `features/operacao/MoveOrderDialog.tsx`, com a mesma folha e os mesmos motivos. Não criar outra folha.
- **Como funciona:** igual a MESA-01.
- **O que mostra:** o botão "Mudar de mesa" em cada pedido e o texto de resultado (`movedText`).
- **Botões, modais e avisos:** os de MESA-01.
- **Estados visuais:** os de MESA-01.
- **Tempo real:** a rota publica `order.updated` e `table.updated` das duas mesas. O Salão já recarrega com esses eventos.
- **Backend:** pronto (`POST /api/orders/:id/move-table`, área Mesas). Falta o sinal do dono.
- **Fonte:** PARA-O-FRONTEND P9, "Ficou para depois: […] o botão no Salão 3D e no Modo garçom" (linha 162).
- **Pronto quando:**
  - [ ] Pelo painel da mesa no Salão, um pedido muda de mesa com motivo, e as duas mesas atualizam sem F5.
  - [ ] A cena 3D não muda.

#### GARCOM-05 · Garçom e caixa pedirem o desfazer da entrega ou o refazer do prato
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** no Modo garçom, na faixa "Prato pronto" ou no detalhe do pedido, conforme o dono decidir.
- **O que fazer:** deixar o garçom e o caixa pedirem o desfazer ou o refazer. O dono ou o gerente aprova, no mesmo molde do pedido de cancelamento da P7 (ver módulo 9).
- **Como funciona:** hoje `POST /api/orders/:id/undo` (entrega, nos primeiros 15 min) e `POST /api/orders/:id/remake` são só do dono e do gerente (`REMAKE_FORBIDDEN`). O garçom avisa por fora.
- **O que mostra:** a definir com o dono.
- **Botões, modais e avisos:** usar a folha `cancel-dialog` e os motivos que já existem (`UNDO_REASON_CODES` e `REMAKE_REASON_LABELS`).
- **Estados visuais:** a definir.
- **Tempo real:** a definir com o backend.
- **Backend:** falta a rota de pedido e de aprovação.
- **Fonte:** PARA-O-FRONTEND P10, "Ficou para depois: o garçom e o caixa pedirem o desfazer ou o refazer pela tela" (linha 182).
- **Depende de decisão:** funcionário sem função (PERM-04): o selo da Equipe mostra "Funcionário" e o "Mudar acesso" abre com Gerente marcado, mas o sistema não o trata como gerente. Isso muda quem aprova.
- **Pronto quando:**
  - [ ] O dono definiu a regra e o backend publicou a rota.

### 6.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Quadro do garçom (`GET /api/orders/waiter`, área Mesas) | Pronto (só local) |
| Pratos prontos (`GET /api/orders/ready-to-serve`, área Pedidos ou Mesas) | Pronto (só local) |
| "Entregue na mesa" (`POST /api/orders/:id/transition`) | Pronto |
| Limpar chamado (`POST /api/tables/:id/alerts/clear` com `{ kind }`) | Pronto |
| Garçom da mesa (`POST /api/tables/:id/waiter`): sem trava de plano; o funcionário só assume ou larga a própria mesa (403 `FORBIDDEN_ROLE`) | Pronto |
| Equipe com `displayName` (`GET /api/users`, só o dono) | Pronto |
| Mudar de mesa (`POST /api/orders/:id/move-table`, área Mesas) | Pronto (só local) |
| Garçom ou caixa pedir o desfazer ou o refazer | Falta |
| Push real com o navegador fechado | Fora do combinado com o dono |

---

## 7. Cozinha (KDS / Modo cozinha)

**Resumo:** o Modo cozinha é uma tela dentro de Pedidos, feita a pedido do dono (15/12). Mostra só os pedidos aceitos e em preparo, em cartões grandes, com um botão para o próximo passo. Avisa cancelamento, item cancelado, prato a refazer e pedido de cancelamento. Tudo está só no local.

**Telas e arquivos:**
- `/dashboard/pedidos/cozinha`: `app/dashboard/pedidos/cozinha/page.tsx` → `features/pedidos/cozinha/CozinhaPage.tsx`.
- Lógica: `cozinha/useCozinha.ts`, `cozinha/kitchen.ts`, `cozinha/useArrivalChime.ts`, `cozinha/chime.ts`, `cozinha/useWakeLock.ts`.
- CSS: `cozinha/cozinha.css` (só tokens; quebra em 800 px).
- Menu: item "Modo cozinha" em `core/navigation/panelNavigation.ts` (área Pedidos); link no topo de `PedidosPage.tsx`.

Fora deste módulo:
- O aceite do pedido novo continua no quadro (módulo 5).
- Decidir o pedido de cancelamento, cancelar item e refazer prato: ver módulo 9.
- Faixa de conexão: ver módulo 11.

### 7.1 O que já existe (só conferir)

Tudo do Modo cozinha está só no local. A revisão está em KDS-01 a KDS-03; aqui ficam as peças que só pedem conferência.

| Funcionalidade | Onde | Fonte |
|---|---|---|
| O passo ("Iniciar preparo", "Pronto") vem de `allowedTransitions`, pela mesma rota do quadro | `cozinha/kitchen.ts` (`kitchenAdvance`); `POST /api/orders/:id/transition` | Modo cozinha dentro de Pedidos |
| Mesmos textos de erro do quadro (`explainOrderError`) | `cozinha/useCozinha.ts` | Modo cozinha dentro de Pedidos |
| Tela acesa enquanto aberta (Wake Lock, quando o navegador tem) | `cozinha/useWakeLock.ts` | Modo cozinha dentro de Pedidos |
| "Desfazer" inteiro no celular | `cozinha/cozinha.css` (`.cozinha .pedidos-toast`) | Modo cozinha dentro de Pedidos, "Achado" |
| O cartão não traz telefone, endereço, valores nem pagamento | API `GET /api/orders/kitchen` | Modo cozinha dentro de Pedidos |
| O link da faixa de impressão vai sempre para a fila | `CozinhaPage.tsx` (`PrintHealthBanner` sem `owner`) | FASE 1, "Diferenças do proposto" |
| Pedido pendente com produto esgotado não aparece (a cozinha só vê o aceito) | API | P12 (FASE 2) |

### 7.2 Tarefas

#### KDS-01 · Revisar a tela Modo cozinha
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/pedidos/cozinha/CozinhaPage.tsx`, `useCozinha.ts`, `kitchen.ts`, `useArrivalChime.ts`, `chime.ts`, `useWakeLock.ts`, `cozinha.css`.
- **O que fazer:** revisar o visual (cartão, colunas, cores das etapas, quebra em 800 px), os textos e os botões do topo. Não mudar a regra.
- **Como funciona:**
  1. Carrega `GET /api/orders/kitchen`.
  2. Duas colunas: "A preparar" (`CONFIRMADO`) e "Em preparo" (`EM_PREPARO`). Quem espera há mais tempo fica no topo.
  3. Cada cartão tem um botão grande com o passo que o servidor libera. Toque manda `POST /api/orders/:id/transition`.
  4. Depois do toque, "Desfazer" por 8 s; manda o motivo `TOQUE_ERRADO`.
  5. Pronto sai da tela.
  6. Pedido não aceito não aparece; só a linha "N pedidos novos esperando o aceite no balcão".
  7. Com mais de 20 pedidos, mostra os mais antigos e avisa.
- **O que mostra:**
  - Número, quem (mesa, "Retirada · nome" ou "Entrega · nome") e há quanto tempo está na etapa (aviso aos 10 min, alerta aos 20).
  - "Observação:" do pedido; itens com quantidade, adicionais, opções e "Obs.:" do item.
  - "A tela mostra os N pedidos mais antigos. Os outros aparecem conforme estes saírem."
- **Botões, modais e avisos:**
  - Topo: "Som ligado"/"Som desligado" (preferência no aparelho, `vitrynow.cozinha.som`); "Tela cheia"/"Sair da tela cheia" (some se o navegador não suporta); "Voltar para Pedidos" (some em tela cheia).
  - Cartão: botão do passo (ocupado durante o envio).
  - Aviso de erro do passo (`pedidos__notice`, com "Fechar aviso"); "Desfazer" (`UndoToast`).
  - Faixa de impressão (`PrintHealthBanner`, P13). Faixa de conexão: ver módulo 11.
- **Estados visuais:** carregando ("Carregando pedidos…"); erro ("Não foi possível carregar os pedidos. Verifique sua internet." com "Tentar de novo"); coluna vazia ("Nenhum pedido aqui."); botão ocupado; tela cheia.
- **Tempo real:** mesmo filtro do quadro (`affectsBoard`: `order.*`, `payment.*`, `table.*`, `print.printed` e o resync), recarga 300 ms depois; reserva a cada 60 s. `print.*` e `device.*` refazem a faixa de impressão. O som toca quando entra um id novo na tela.
- **Backend:** `GET /api/orders/kitchen` → `KitchenBoardView { orders, canceled, waitingAccept, capped, serverNow }`, para as áreas Pedidos ou Mesas. Pronto, só local. `POST /api/orders/:id/transition` e `POST /api/orders/:id/undo`: na main.
- **Fonte:** PARA-O-FRONTEND, "Modo cozinha dentro de Pedidos" (15/12); P13 (faixa de impressão).
- **Pronto quando:**
  - [ ] Funcionário com a área Pedidos vê o item "Modo cozinha" no menu e abre a tela.
  - [ ] Aceitar no quadro faz o pedido aparecer em "A preparar" sem recarregar.
  - [ ] "Pronto" tira o cartão; "Desfazer" o devolve.
  - [ ] A tela funciona em 800 px ou menos, com uma coluna.
  - [ ] O som respeita a preferência depois de recarregar.

#### KDS-02 · Revisar o cartão de pedido cancelado
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/pedidos/cozinha/CozinhaPage.tsx` (`CanceledCard`), `kitchen.ts` (`canceledInLane`, `canceledReasonText`, `kitchenChimeIds`), `useCozinha.ts` (`markCanceledSeen`), `cozinha.css` (`.cozinha-card--canceled`).
- **O que fazer:** revisar o cartão riscado e o texto. Conferir que ele se distingue bem de um cartão ativo.
- **Como funciona:**
  1. O pedido aceito ou em preparo que é cancelado fica na coluna onde estava, no topo.
  2. Toca o som, como pedido novo.
  3. Fica até alguém tocar em "Ok, vi" neste aparelho, ou por 10 min (o servidor deixa de mandar).
- **O que mostra:** número, quem, há quanto tempo; "Cancelado. Pare o preparo." e "Motivo: …" quando o motivo é da lista da loja (motivo do sistema, de pagamento ou do iFood, não aparece); itens e adicionais riscados.
- **Botões, modais e avisos:** "Ok, vi".
- **Estados visuais:** cartão cancelado; coluna só com cancelado (não mostra "Nenhum pedido aqui.").
- **Tempo real:** `order.updated` do cancelamento recarrega a tela; o cartão vem em `canceled`.
- **Backend:** `canceled: KitchenCanceledView[]` (janela de 10 min) em `GET /api/orders/kitchen`. Pronto, só local.
- **Fonte:** P4 (aplicada em 15/12); PARA-O-FRONTEND, "FASE 1".
- **Pronto quando:**
  - [ ] Cancelar um pedido em preparo faz o cartão riscado aparecer na coluna "Em preparo", com som.
  - [ ] "Ok, vi" tira o cartão só deste aparelho.
  - [ ] Depois de 10 min o cartão some sozinho.

#### KDS-03 · Revisar o que o cartão mostra quando o pedido muda
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/pedidos/cozinha/CozinhaPage.tsx` (`KitchenCard`), `useCozinha.ts` (`answerCancelRequest`), `cozinha.css`.
- **O que fazer:** revisar os três blocos de mudança no cartão. As regras (quem pede, quem decide, quem refaz) estão no módulo 9.
- **Como funciona:**
  - Pedido de cancelamento (P7): a cozinha responde se já preparou; o dono ou o gerente decide no quadro.
  - Item cancelado com o pedido em andamento (P6, D6): fica no cartão, riscado.
  - Refazer (P10): enquanto a última mudança do pedido for "Refazer", o cartão mostra os pratos; some quando a cozinha marca Pronto.
- **O que mostra:**
  - "Pediram o cancelamento. Motivo: …. Segure o preparo até o dono ou o gerente decidir."
  - Item riscado com "Cancelado. Não preparar."
  - "REFAZER: 1× Pizza" (mesma classe da observação).
- **Botões, modais e avisos:** "Já preparado" e "Ainda não começou" (`aria-pressed` na resposta dada; desabilitados durante o envio).
- **Estados visuais:** sem pedido de cancelamento; pedido aberto; respondido; item riscado; faixa REFAZER.
- **Tempo real:** `order.updated` recarrega o cartão com `cancelRequest`, `items[].canceled` e `remake`.
- **Backend:** `POST /api/orders/:id/cancel-request/kitchen` `{ answer: "PREPARADO" | "NAO_COMECEI" }` → `{ order }`; campos `cancelRequest`, `items[].canceled` e `remake` em `GET /api/orders/kitchen`. Pronto, só local.
- **Fonte:** P7, P6 e P10 (PARA-O-FRONTEND, "FASE 2").
- **Pronto quando:**
  - [ ] Pedir cancelamento no quadro faz o bloco aparecer no Modo cozinha sem recarregar.
  - [ ] A resposta da cozinha aparece no quadro ("· Cozinha: Já preparado").
  - [ ] Item cancelado aparece riscado, e o resto do pedido continua normal.
  - [ ] "REFAZER" some quando a cozinha marca Pronto.

### 7.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `GET /api/orders/kitchen` com `canceled`, `cancelRequest`, `remake`, `items[].canceled`, `waitingAccept`, `capped` | Pronto, só local |
| `POST /api/orders/:id/cancel-request/kitchen` | Pronto, só local |
| Migrações `20261219120000_pedido_cancelamento`, `20261220120000_alteracao_item_pedido`, `20261222140000_refazer_prato` | Só local; precisam subir junto |
| Cancelar pela cozinha antes do preparo (D2) | A regra existe no servidor; o Modo cozinha não tem botão de cancelar (ver "Dúvidas") |

---

## 8. Impressoras

**Resumo:** a página Impressoras (só o dono) liga o programa da impressora, escolhe o modo de impressão e mostra os alertas. A Fila de impressão (dono e área Pedidos) mostra cada tíquete e retoma os que falharam ou pararam. A base e o download do programa estão na main. "Imprimir de novo", a saúde da impressão, o modo fila como padrão (D3) e as "impressões antigas" estão só no local.

**Telas e arquivos:**
- `/dashboard/impressoras`: `features/impressoras/ImpressorasPage.tsx`, `components/PrintClientDownloadPanel.tsx`, `components/PrintConfigurationPanel.tsx`, `components/NewTokenCard.tsx`, `components/TokenRow.tsx`, `components/CustomerReceiptPanel.tsx`, `components/DeviceAlertsPanel.tsx`, `hooks/useImpressoras.ts`, `printClientDownload.ts`, `impressoras.css`.
- `/dashboard/impressoras/fila`: `features/impressoras/PrintQueuePage.tsx`.
- Saúde da impressão (usada no quadro e no Modo cozinha): `printHealth.ts`, `hooks/usePrintHealth.ts`, `PrintHealthBanner.tsx`.
- Instalador: `apps/web/public/downloads/Vitry-Impressao-Setup.exe`.

### 8.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Chaves de impressora: "Nova chave", lista e revogar com confirmação | `ImpressorasPage.tsx`, `components/NewTokenCard.tsx`, `components/TokenRow.tsx` | código |
| Modo de impressão (legado ou fila), trocado pelo dono; a troca reconcilia os tíquetes | `components/PrintConfigurationPanel.tsx`; `GET`/`PUT /api/store/print-mode` | código; FASE 1 (D3) |
| Comprovante do cliente liga/desliga | `components/CustomerReceiptPanel.tsx`; `PUT /api/store/print-receipt` | código |
| Alertas do programa da impressora para o dono | `components/DeviceAlertsPanel.tsx` | código |
| Fila: status ("Na fila", "Em impressão", "Impresso", "Falhou", "Cancelado", "Aguardando retomada"), tipo ("Segunda via" etc.), "Imprimir agora" para o parado, "Imprimir teste" (dono), "Atualizar" | `PrintQueuePage.tsx`; `GET /api/print-jobs`, `POST /api/print-jobs/test` | código |
| Loja nova nasce no modo fila (D3); nenhuma tela mudou | API (`routes/auth.ts`), só local | FASE 1, "Diferenças do proposto" |
| Impressões antigas: imprime sozinho só o que ficou imprimível nas últimas 12 h; nenhuma tela mudou | API (`lib/printJobs.ts`, `routes/device.ts`), só local | FASE 1, "Impressões antigas" |
| Alerta "fila sem impressora" só para loja com impressora cadastrada | API (`jobs/queueWatch.ts`), só local | FASE 1 (D3) |

### 8.2 Tarefas

#### IMP-01 · Revisar a fila de impressão: "Imprimir de novo" e o aviso de retomada
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `features/impressoras/PrintQueuePage.tsx` (e `PrintQueuePage.test.tsx`).
- **O que fazer:** revisar o botão novo e a descrição da página. Conferir o aviso de retomada com a regra nova.
- **Como funciona:**
  1. Tíquete "Falhou" ganha "Imprimir de novo"; tíquete "Aguardando retomada" continua com "Imprimir agora".
  2. Os dois mandam `POST /api/print-jobs/:id/print-now`. O tíquete volta para a fila e a lista recarrega.
  3. O aviso "N tíquetes aguardam retomada" vem de `GET /api/print-jobs/summary`. Agora conta só as últimas 24 h e é 0 em loja sem impressora cadastrada.
- **O que mostra:** descrição "…retome os que ficaram parados ou falharam."; o aviso de retomada; o botão por tíquete.
- **Botões, modais e avisos:** "Imprimir de novo", "Imprimir agora", "Atualizar", "Imprimir teste" (dono).
- **Estados visuais:** carregando, lista vazia, erro, botão ocupado; sem aviso de retomada quando o resumo é 0.
- **Tempo real:** não se aplica hoje (botão "Atualizar"); ver IMP-03.
- **Backend:** `POST /api/print-jobs/:id/print-now` aceita `STALE` e `FAILED` (30 por minuto); erro 409 `PRINT_JOB_NOT_STALE`. `GET /api/print-jobs/summary` → `{ stale }`. Pronto, só local.
- **Fonte:** P13 (aplicada); PARA-O-FRONTEND, "FASE 1" (`PrintQueuePage.tsx` e "Impressões antigas").
- **Pronto quando:**
  - [ ] Tíquete que falhou sai de novo pelo "Imprimir de novo".
  - [ ] Loja sem impressora cadastrada não vê "tíquetes aguardam retomada".
  - [ ] Tíquete parado há mais de 24 h não entra na contagem.

#### IMP-02 · Revisar o painel "Programa da impressora"
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** na main
- **Onde:** `features/impressoras/components/PrintClientDownloadPanel.tsx`, `printClientDownload.ts` (`PRINT_CLIENT_DOWNLOAD_URL`), `ImpressorasPage.tsx`, `impressoras.css` (`.print-download__steps`).
- **O que fazer:** revisar texto, passos e posição do painel (abaixo do "Como fazer", fora do bloco das chaves).
- **Como funciona:**
  1. "Baixar para Windows" baixa `/downloads/Vitry-Impressao-Setup.exe`, servido pelo próprio app.
  2. Os passos pedem para instalar, colar o endereço do servidor e colar a chave gerada em "Nova chave".
  3. "Copiar endereço" copia `API_URL`.
- **O que mostra:** "Instale no computador com Windows que fica ligado à impressora da loja."; os 3 passos; o endereço; o aviso "O Windows protegeu o computador" > "Mais informações" > "Executar assim mesmo".
- **Botões, modais e avisos:** "Baixar para Windows" (`ds-button ds-button--primary`), "Copiar endereço" (`Button` com ícone); "Endereço copiado." ou "Selecione e copie o endereço manualmente.".
- **Estados visuais:** padrão; copiado; cópia recusada pelo navegador; lista de chaves com 403 (o painel continua visível).
- **Tempo real:** não se aplica.
- **Backend:** nenhum endpoint; arquivo estático. O instalador servido ainda não tem os tíquetes da versão 6 (ver 8.3).
- **Fonte:** PARA-O-FRONTEND, "Programa da impressora para baixar na página Impressoras" (15/12); PR #289.
- **Pronto quando:**
  - [ ] O download funciona no domínio de produção.
  - [ ] O endereço copiado é o do servidor de produção.
  - [ ] O painel está certo em claro, escuro e celular.

#### IMP-03 · Fila de impressão atualizar sozinha
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** base na main
- **Onde:** `features/impressoras/PrintQueuePage.tsx`; reaproveitar `realtime.subscribe` (`usePanelServices`) e `affectsPrintHealth` (`features/impressoras/printHealth.ts`, só local).
- **O que fazer:** assinar o tempo real na fila e recarregar a lista e o resumo quando chegar evento de impressão. Manter o botão "Atualizar".
- **Como funciona:**
  1. Evento `print.*` (ou resync) chega.
  2. A tela espera um instante para juntar eventos (como o quadro, 300 ms) e recarrega.
  3. A recarga não apaga a lista enquanto busca.
- **O que mostra:** o status de cada tíquete mudando sozinho ("Na fila" → "Em impressão" → "Impresso" ou "Falhou").
- **Botões, modais e avisos:** sem mudança.
- **Estados visuais:** os que já existem; sem piscar "carregando" a cada evento.
- **Tempo real:** `print.available`, `print.claimed`, `print.printed`, `print.job_failed`, `print.stale` e o resync.
- **Backend:** eventos publicados para o painel (Apêndice A). Pronto.
- **Fonte:** E12 ("a fila de impressão não atualiza sozinha"), `features/excecoes/falhas.ts`. A P13 resolve a E12, mas o texto aplicado não cobre a fila (ver "Dúvidas").
- **Pronto quando:**
  - [ ] Com a fila aberta, imprimir um tíquete muda o status sem tocar em "Atualizar".
  - [ ] Uma rajada de eventos faz uma recarga só.
  - [ ] Sair da página encerra a assinatura.

#### IMP-04 · Nome próprio para os tíquetes de ALTERAÇÃO, MESA ALTERADA e REFAZER na fila
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** base só local
- **Onde:** `features/impressoras/PrintQueuePage.tsx` (rótulo do tipo); `core/gateways/PrintQueueGateway.ts` (tipo `PrintJob`).
- **O que fazer:** quando a API disser qual é o tíquete, mostrar um rótulo próprio no lugar de "Segunda via".
- **Como funciona:** os três tíquetes novos usam o tipo `ORDER_REPRINT`, o mesmo da 2ª via. Hoje a fila mostra "Segunda via" para todos.
- **O que mostra:** o rótulo do tipo do tíquete. Os textos ainda não foram definidos.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** não se aplica.
- **Tempo real:** não se aplica.
- **Backend:** falta. O banco guarda `PrintJob.alteration` (`{ removed, added, tableFrom?, remake? }`, só local), mas a visão do trabalho em `GET /api/print-jobs` não o devolve.
- **Fonte:** P6, "Ficou para depois: na fila de impressão, o tíquete de alteração aparece como 'Segunda via'" (PARA-O-FRONTEND, "FASE 2"); P9 e P10 (MESA ALTERADA e REFAZER, schema 6).
- **Pronto quando:**
  - [ ] O backend devolve o campo e o dono aprovou os nomes.
  - [ ] A fila mostra o rótulo certo para cada um dos três.
  - [ ] A 2ª via comum continua "Segunda via".

### 8.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| `GET /api/print-jobs/health` | Pronto, só local |
| `POST /api/print-jobs/:id/print-now` para `FAILED` | Pronto, só local |
| Resumo de retomada (24 h, só loja com impressora) e impressão automática só das últimas 12 h | Pronto, só local |
| Loja nova no modo fila (D3) | Pronto, só local |
| Campo na visão do trabalho que diga ALTERAÇÃO, MESA ALTERADA ou REFAZER (IMP-04) | Falta |
| Tíquete de cancelamento no modo legado (P4) | Falta ("ficou para depois"); no legado, o quadro mostra "Avise a cozinha" (módulo 9) |
| Tíquete de alteração no modo legado (P6) | Falta ("ficou para depois") |
| Instalador com os tíquetes da versão 6 (`TICKET_SCHEMA_VERSION` 6: ALTERAÇÃO, MESA ALTERADA, REFAZER) | Falta: o instalador não foi refeito; o `CHANGELOG.md` do print-client deixa os tíquetes em "Próxima versão (ainda sem release)". O programa antigo imprime "2ª VIA" com o resumo na observação |
| Assinatura digital do instalador | Falta (certificado; "Pendências de distribuição" no `CHANGELOG.md` do print-client) |

---

## 9. Cancelamentos e alterações

**Resumo:** Cancelar o pedido inteiro já funciona na main: motivo, estorno, caixa fechado e "Avise a cozinha". Em 15/12/2026 entrou, só no local: pedir cancelamento (P7), cancelar e acrescentar item (P6), motivo para voltar um passo (P2), devolução do pedido pago à mão (P16) e os avisos de cancelamento no Modo cozinha (P4). Quase tudo aqui é revisão. Ficam abertos o aviso "Desfazer" cortado no celular, dois achados (A12, A15) e duas pendências que esperam o backend.

**Telas e arquivos** (caminhos a partir de `apps/web/features/`, salvo indicação):
- Quadro de Pedidos: `pedidos/PedidosPage.tsx`, `pedidos/hooks/usePedidos.ts`, `pedidos/components/OrderCard.tsx`, `pedidos/components/OrderActions.tsx`, `pedidos/orderActions.ts`.
- Folhas e aviso: `pedidos/components/CancelOrderDialog.tsx`, `CancelRequestDialog.tsx`, `CancelItemDialog.tsx`, `UndoReasonDialog.tsx` e `UndoToast.tsx`. Classes `cancel-dialog` e `pedidos-toast` em `pedidos/pedidos-acoes.css`.
- Detalhe do pedido: `pedidos/detail/OrderDetailPanel.tsx`, `CancelRequestBox.tsx`, `OrderItemsSection.tsx`, `OrderDetailView.tsx`, `detailFormat.ts`, `OrderTimeline.tsx`, `detailRefreshKey.ts`, `OrderExtraActions.tsx`, `ManualRefundAction.tsx`.
- Regras da tela: `pedidos/cancelReasons.ts`, `pedidos/cancelRequest.ts`, `pedidos/orderItemEdit.ts`, `pedidos/orderErrors.ts`.
- Novo pedido no modo "Acrescentar ao pedido": `pedidos/novo/ManualOrderPage.tsx` e `apps/web/app/dashboard/pedidos/novo/page.tsx`.
- Histórico: `pedidos/historico/HistoricoPage.tsx`.
- Modo cozinha (só a parte de cancelamento; o resto é do módulo 7): `pedidos/cozinha/CozinhaPage.tsx`, `useCozinha.ts`, `kitchen.ts`, `cozinha.css`.
- Caixa: `caixa/cashReasons.ts`, `controlecaixa/components/MovementsList.tsx`, `apps/web/core/domain/cashier.ts`.

### 9.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Cancelar o pedido com motivo da lista; a frase ao cliente sai do motivo | `pedidos/components/CancelOrderDialog.tsx`, `pedidos/cancelReasons.ts` | arquivos (main) |
| "Cancelar" bloqueado com o motivo: mesa recebida, caixa fechado (equipe), preparo começado | `pedidos/orderActions.ts` (`BLOCK_REASON_TEXT`), `pedidos/components/OrderActions.tsx` | `apps/api/src/lib/orderStateMachine.ts` (`blocked`) |
| Pedido pago online: só o dono cancela, com o código de segurança | `pedidos/hooks/usePedidos.ts` (`runProtected("refund")`), `seguranca/SecurityConfirmProvider.tsx` | PARA-O-FRONTEND §3s; rota `POST /api/orders/:id/cancel` |
| Pedido de caixa já fechado: caixa "Entendo que isso altera o caixa já fechado" | `CancelOrderDialog.tsx`, `PedidosPage.tsx`, `HistoricoPage.tsx` | PARA-O-FRONTEND, "Pedidos de ponta a ponta" (12/12) |
| "Avise a cozinha" na folha de cancelar, no modo antigo de impressão (LEGACY) com tíquete impresso | `CancelOrderDialog.tsx` (`KITCHEN_NOT_WARNED_MESSAGE`), `orderActions.ts` (`kitchenNotWarned`) | `pedidos/orderActions.ts` (API-67) |
| Estorno travado: tentar de novo, devolução manual e encerrar | `pedidos/detail/OrderExtraActions.tsx`, `pedidos/detail/ManualRefundAction.tsx` | arquivos (main) |
| Aviso "Desfazer" por 8 s, com "×" para fechar | `pedidos/components/UndoToast.tsx` (`UNDO_TOAST_MS`) | PARA-O-FRONTEND, "Pedidos: botões de impressão e aviso Desfazer" (09/12) |
| "Voltar um passo" pelo `canUndo`: equipe até 2 min, dono sem prazo | `orderActions.ts`, `OrderActions.tsx` | `orderStateMachine.ts` (`UNDO_WINDOW_MS`) |
| Cancelar e desfazer também pelo Histórico | `pedidos/historico/HistoricoPage.tsx` | arquivo (main) |

### 9.2 Tarefas

#### CANC-01 · Pedir e decidir cancelamento no quadro e no detalhe
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/orderActions.ts`, `components/OrderActions.tsx`, `components/OrderCard.tsx`, `components/CancelRequestDialog.tsx` (nova), `components/CancelOrderDialog.tsx`, `detail/CancelRequestBox.tsx` (novo), `PedidosPage.tsx`, `hooks/usePedidos.ts` (`requestCancel`), `cancelRequest.ts` (novo), `detail/detailRefreshKey.ts`. CSS `.pedidos-card__cancel-request` em `pedidos-acoes.css`.
- **O que fazer:** Revisar o fluxo e assumir o código. Conferir por papel junto com a PERM-03.
- **Como funciona:**
  - Quem não pode cancelar pede. Na prática: a equipe, depois que o preparo começou.
  - O dono e o gerente decidem (D1). Aprovar é o cancelamento de sempre. Recusar exige motivo.
  - Um pedido de cancelamento aberto por vez. Concluir o pedido fecha o que estava aberto.
  - O cliente do QR não pede (D5). O entregador não pede: não tem a área Pedidos.
- **O que mostra:**
  - Cartão: faixa "Cancelamento pedido", com "· Cozinha: Já preparado" quando a cozinha respondeu.
  - Menu ⋯: "Pedir cancelamento" ou o texto "Cancelamento pedido. Aguardando o dono ou o gerente.". Nesses dois casos o "Cancelar" bloqueado sai do menu.
  - Quadro: faixa `StateMessage` "N pedidos de cancelamento esperando sua decisão." com "Ver", só para quem decide.
  - Detalhe, no topo: quem pediu, quando, o motivo e a resposta da cozinha.
- **Botões, modais e avisos:**
  - Folha "Pedir cancelamento" (classes `cancel-dialog`, mesmos motivos da folha de cancelar), com "Pedir cancelamento" e "Voltar".
  - No detalhe, para todos: os botões de resposta da cozinha.
  - Para quem decide: "Cancelar o pedido" abre a folha normal já com o motivo pedido. Se a cozinha disse "Já preparado", o desperdício vem marcado (D6).
  - "Recusar" abre o campo `Field` "Por que o pedido segue? (quem pediu vê)".
  - Quem decide mas não pode aprovar (gerente com pedido pago online) vê o motivo do bloqueio.
- **Estados visuais:** sem pedido de cancelamento; aberto sem resposta; com resposta da cozinha; recusado (a faixa sai, fica a linha do tempo); aprovado (pedido cancelado). Botões ocupados enquanto envia.
- **Tempo real:** pedir, responder e recusar publicam `order.updated`. O quadro recarrega (`affectsBoard`). O detalhe recarrega porque `detailRefreshKey` inclui o id do pedido de cancelamento e a resposta da cozinha.
- **Backend:** pronto (só local).
  - `POST /api/orders/:id/cancel-request` `{ reason: { code, text? } }`.
  - `POST /api/orders/:id/cancel-request/kitchen` `{ answer: "PREPARADO" | "NAO_COMECEI" }`.
  - `POST /api/orders/:id/cancel-request/reject` `{ text }` (obrigatório, até 200).
  - As três devolvem `{ order }`. Pedido com `cancelRequest`, `canRequestCancel` e `canDecideCancelRequest`.
  - Erros: `CANCEL_REQUEST_EXISTS`, `CANCEL_REQUEST_NOT_NEEDED`, `CANCEL_REQUEST_NOT_ALLOWED`, `CANCEL_REQUEST_NOT_FOUND`, `CANCEL_REQUEST_REJECT_REASON_REQUIRED`.
- **Fonte:** PARA-O-FRONTEND, "P7 + parte da P11"; P7, E5; D1, D5.
- **Pronto quando:**
  - [ ] Garçom com pedido em preparo pede o cancelamento, e a faixa aparece no cartão em outra aba sem recarregar.
  - [ ] Dono e gerente veem a faixa do quadro com "Ver"; caixa, garçom e cozinha não veem.
  - [ ] "Cancelar o pedido" abre a folha preenchida; "Recusar" sem texto não envia.
  - [ ] Gerente com pedido pago online vê o motivo do bloqueio e não aprova.
  - [ ] Pedir de novo o mesmo pedido mostra o texto de `CANCEL_REQUEST_EXISTS`, sem texto escrito na tela.

#### CANC-02 · Avisos de cancelamento no Modo cozinha
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/cozinha/CozinhaPage.tsx`, `useCozinha.ts`, `kitchen.ts`, `cozinha.css`. O Modo cozinha inteiro é novo e só local; o resto dele está no módulo 7.
- **O que fazer:** Revisar os três avisos de cancelamento do cartão da cozinha.
- **Como funciona:**
  - Pedido aceito ou em preparo que foi cancelado vira cartão "Cancelado" na coluna onde estava. Fica 10 min (`KITCHEN_CANCELED_WINDOW_MIN`) ou até "Ok, vi" neste aparelho. Apita (P4).
  - Pedido com cancelamento pedido mostra o aviso e os botões de resposta (P7).
  - Item cancelado com o pedido em andamento fica no cartão, riscado (P6).
- **O que mostra:**
  - "Cancelado. Pare o preparo." com o motivo e os itens riscados.
  - "Pediram o cancelamento. Motivo: …. Segure o preparo até o dono ou o gerente decidir."
  - No item: "Cancelado. Não preparar.", com borda `--danger`.
- **Botões, modais e avisos:** "Ok, vi"; "Já preparado" e "Ainda não começou".
- **Estados visuais:** cartão normal; com pedido de cancelamento, antes e depois da resposta; cartão cancelado; item riscado. Com o som desligado, não apita.
- **Tempo real:** `order.updated` recarrega pelo mesmo filtro do quadro (`affectsBoard`). Recarga de reserva a cada 60 s.
- **Backend:** pronto (só local). `GET /api/orders/kitchen` traz `canceled` (pedidos cancelados recentes), `cancelRequest` em cada pedido e o item cancelado com `canceled: true`. A resposta vai por `POST /api/orders/:id/cancel-request/kitchen`.
- **Fonte:** PARA-O-FRONTEND, "FASE 1" (Modo cozinha), "P7 + parte da P11" e "P6"; P4, P6, P7; D6.
- **Pronto quando:**
  - [ ] Cancelar no quadro um pedido em preparo mostra o cartão "Cancelado" no Modo cozinha de outra aba, com apito.
  - [ ] "Ok, vi" tira o cartão só deste aparelho; sem toque, ele sai em 10 min.
  - [ ] "Já preparado" aparece no cartão do quadro e marca o desperdício na folha de cancelar.
  - [ ] O item cancelado fica riscado com "Cancelado. Não preparar." e não some do cartão.

#### CANC-03 · Cancelar item no detalhe do pedido
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/detail/OrderItemsSection.tsx` (novo), `components/CancelItemDialog.tsx` (novo), `detail/OrderDetailPanel.tsx`, `orderItemEdit.ts` (novo), `pedidos-detalhe.css` (`.is-canceled`, `.pedido-detalhe__item-cancel`).
- **O que fazer:** Revisar. Dois pontos sem regra estão em Dúvidas: **Por que não aparece "Cancelar item"** e **Modo antigo de impressão e itens**.
- **Como funciona:**
  - Mesma regra do pedido: antes do preparo, qualquer um da equipe; depois, o dono e o gerente.
  - Só com o pedido aberto e antes de sair para entrega. Fora: iFood, cupom, pedido com pagamento, mesa já recebida.
  - O último item ativo não se cancela: cancela-se o pedido.
  - O item fica riscado, nunca apagado. Sai do total, da conta da mesa e dos relatórios.
  - O estoque volta. Se "o item já foi feito", vira desperdício (D6).
  - Na fila de impressão (D3), com o tíquete já impresso, sai o tíquete de ALTERAÇÃO.
- **O que mostra:** item riscado (`li.is-canceled`, "Item cancelado:" para leitor de tela) com "Cancelado por <nome> às 12:30 · Item em falta · desperdício". Pedido bloqueado mostra o aviso com o texto do catálogo (`itemEdit.block`).
- **Botões, modais e avisos:**
  - "Cancelar item" em cada item ativo, quando `itemEdit.canCancel` e não é o último.
  - Folha "Cancelar item do pedido" (classes `cancel-dialog`): a linha do item e o valor, 5 motivos (`ITEM_CANCEL_REASON_CODES`), "O item já foi feito" só em Em preparo ou Pronto. Botões "Cancelar item" e "Voltar".
- **Estados visuais:** item ativo; item cancelado; pedido bloqueado com aviso; folha enviando; erro na folha.
- **Tempo real:** a ação publica `order.updated` e o quadro recarrega. O detalhe recarrega depois da própria ação. Outro aparelho: ver Dúvidas, **Detalhe não recarrega com itens e total**.
- **Backend:** pronto (só local).
  - `POST /api/orders/:id/items/:itemId/cancel` `{ reason: { code, text? }, stockWasted? }`, devolve `{ order }`.
  - Detalhe: `canceled` e `addedAt` em cada item; `itemEdit { block, canCancel, canAdd }`.
  - Erros: `ITEM_EDIT_CLOSED`, `ITEM_EDIT_IFOOD`, `ITEM_EDIT_COUPON`, `ITEM_EDIT_PAID`, `ITEM_EDIT_RECEIVED`, `ITEM_CANCEL_FORBIDDEN`, `ITEM_NOT_FOUND`, `ITEM_ALREADY_CANCELED`, `ITEM_LAST_ACTIVE`.
- **Fonte:** PARA-O-FRONTEND, "P6"; P6, E1; D6.
- **Pronto quando:**
  - [ ] Garçom cancela item de pedido aceito; o total e a conta da mesa mudam.
  - [ ] Em preparo, o garçom não vê "Cancelar item"; o dono e o gerente veem.
  - [ ] Pedido do iFood, com cupom ou pago mostra o aviso do bloqueio e nenhum botão.
  - [ ] O último item ativo não tem "Cancelar item".
  - [ ] "O item já foi feito" só aparece em Em preparo e Pronto.

#### CANC-04 · Acrescentar item a um pedido já feito
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** link "Acrescentar item" em `pedidos/detail/OrderItemsSection.tsx`; modo `addTo` de `pedidos/novo/ManualOrderPage.tsx`; `apps/web/app/dashboard/pedidos/novo/page.tsx` (lê `?acrescentar=<id>`).
- **O que fazer:** Revisar o modo "Acrescentar ao pedido". O texto de sucesso no modo antigo de impressão está em Dúvidas.
- **Como funciona:**
  - Qualquer um da equipe acrescenta. Mesmas exclusões do CANC-03.
  - O preço vem do servidor. Até 50 itens por vez e 100 no pedido.
  - O estoque baixa na hora. Produto esgotado pede "Lançar mesmo assim" (EXC-03).
  - Sem internet no aparelho, não envia (EXC-05).
  - Não é página própria: sem o pedido, não serve. Não entra no menu nem na busca.
- **O que mostra:** "Acrescentar ao pedido #…", "Itens a acrescentar" e "Valor dos itens acrescentados", sem dados do cliente nem taxa. No detalhe, "Acrescentado às HH:MM". Sucesso: "O total foi refeito. Se a cozinha já tinha o pedido, sai um tíquete de alteração."
- **Botões, modais e avisos:** "← Voltar ao pedido" e "Acrescentar ao pedido". No sucesso, "Abrir pedido" e "Acrescentar mais".
- **Estados visuais:** enviando (botão travado); sucesso; erro; resultado incerto, com "Não deu para confirmar se os itens entraram. Abra o pedido e confira antes de tentar de novo."
- **Tempo real:** `order.updated`; o quadro recarrega.
- **Backend:** pronto (só local). `POST /api/orders/:id/items` `{ items, confirmSoldOut? }`, devolve `{ order }`. Erros: 400 `ITEM_UNAVAILABLE`, 409 `ITEM_SOLD_OUT` (com `details.items`), `ORDER_ITEMS_LIMIT` e os `ITEM_EDIT_*`. Sem chave contra envio repetido (EXC-09).
- **Fonte:** PARA-O-FRONTEND, "P6"; P6.
- **Pronto quando:**
  - [ ] "Acrescentar item" abre `/dashboard/pedidos/novo?acrescentar=<id>` e "← Voltar ao pedido" volta.
  - [ ] O item novo aparece no detalhe com "Acrescentado às …" e o total muda.
  - [ ] Com `itemEdit.canAdd` falso, o link não aparece.
  - [ ] Sem internet, a tela avisa e não envia.

#### CANC-05 · "Voltar um passo" com motivo
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/components/UndoReasonDialog.tsx` (nova), `PedidosPage.tsx`, `historico/HistoricoPage.tsx`, `hooks/usePedidos.ts` (`undo(id, reason?)`), `apps/web/core/gateways/OrdersGateway.ts` e `http/HttpOrdersGateway.ts`.
- **O que fazer:** Revisar a folha no quadro, no detalhe e no Histórico.
- **Como funciona:**
  - "Voltar um passo" (cartão e detalhe) abre a folha de motivo.
  - O "Desfazer" do aviso de 8 s manda "Toque errado" direto, sem folha.
  - Dentro de 2 min o motivo é opcional para a API. Depois (só o dono), é obrigatório.
  - Desfazer não avisa o iFood nem a impressora.
- **O que mostra:** folha "Voltar um passo no pedido #…" com Toque errado, Marcado antes da hora, Cliente mudou o pedido e Outro (texto até 200). A linha do tempo registra o motivo (PERM-01).
- **Botões, modais e avisos:** "Voltar um passo" (enviando: "Voltando…") e "Voltar".
- **Estados visuais:** sem motivo escolhido (botão inativo); "Outro" sem texto (botão inativo); enviando; erro.
- **Tempo real:** `order.updated`; o quadro recarrega. `canUndo` está em `detailRefreshKey`.
- **Backend:** pronto (só local). `POST /api/orders/:id/undo` `{ reason: { code: "TOQUE_ERRADO" | "ANTES_DA_HORA" | "CLIENTE_MUDOU" | "OUTRO", text? } }`. Erros: 400 `UNDO_REASON_REQUIRED`, 409 `UNDO_WINDOW_EXPIRED`, `NOTHING_TO_UNDO`. Lista e rótulos em `UNDO_REASON_CODES` e `UNDO_REASON_LABELS` (shared-types).
- **Fonte:** PARA-O-FRONTEND, "FASE 1"; P2, E7.
- **Pronto quando:**
  - [ ] "Voltar um passo" no cartão, no detalhe e no Histórico abre a folha.
  - [ ] "Desfazer" do aviso volta o passo sem folha e a linha do tempo mostra "Toque errado".
  - [ ] O dono, depois de 2 min, não consegue enviar sem motivo.

#### CANC-06 · Devolução do pedido pago à mão e cancelado
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/detail/OrderDetailView.tsx` (seção Cancelamento), `pedidos/detail/detailFormat.ts` (`paidReturnText`), `apps/web/core/domain/orderDetail.ts` (`paidReturn`). Correção no Caixa: `caixa/cashReasons.ts` (`movementReasonLabel`), `apps/web/core/domain/cashier.ts`, `controlecaixa/components/MovementsList.tsx`.
- **O que fazer:** Revisar a linha da devolução e a correção do Caixa. A correção resolve um erro que existe na main: a lista de movimentações quebrava com uma movimentação DEVOLUCAO.
- **Como funciona:**
  - Vale para pedido pago à mão (dinheiro, maquininha, Pix pela chave, vale) e depois cancelado.
  - Dinheiro do caixa aberto vira DEVOLUÇÃO nesse caixa. O esperado não muda.
  - Cartão, Pix pela chave e vale: o pedido mostra o lembrete; a auditoria guarda forma, valor e motivo.
  - Dinheiro de caixa já fechado segue o fluxo antigo (só o dono, com confirmação).
  - Fora: pagamento online (estorno pelo provedor), mesa (ver módulo 10) e iFood.
- **O que mostra:** "Devolução de R$ 40,00 em dinheiro registrada no caixa." ou "Devolver R$ 40,00 ao cliente no cartão (crédito)." (Pix: "pelo Pix"). No Caixa, a movimentação aparece como "Devolução ao cliente".
- **Botões, modais e avisos:** nenhum novo. O formulário de movimentação continua só com suprimento e sangria.
- **Estados visuais:** sem devolução (linha não aparece); devolução no caixa; devolução por fora.
- **Tempo real:** sem evento próprio; vem com o `order.updated` do cancelamento.
- **Backend:** pronto (só local). O `cancel` do pedido ganha `paidReturn: { method, amountCents, inCash } | null`.
- **Fonte:** PARA-O-FRONTEND, "P16"; P16, E16.
- **Pronto quando:**
  - [ ] Cancelar pedido pago em dinheiro com caixa aberto mostra a devolução no detalhe e "Devolução ao cliente" no Caixa.
  - [ ] Cancelar pedido pago no cartão mostra "Devolver R$ X ao cliente…".
  - [ ] A lista de movimentações do Caixa abre com uma DEVOLUCAO sem quebrar.

- **Aviso "Desfazer" cortado no celular.** É a mesma tarefa do **BALCAO-03** (módulo 5); está descrita só lá.

#### CANC-08 · Motivo "Agendamento não atendido" na folha de cancelar
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito (base na main)
- **Onde:** `pedidos/cancelReasons.ts` (`CancelReasonCode` e `CANCEL_REASONS`).
- **O que fazer:** Acrescentar `AGENDAMENTO_NAO_ATENDIDO` à lista de motivos da folha de cancelar. A frase ao cliente vem do catálogo (`packages/shared-types/src/errorMessages.ts`, entrada `AGENDAMENTO_NAO_ATENDIDO`); não copie o texto.
- **Como funciona:** a API já aceita o código como motivo humano. A tela Agendados manda cancelar pelo detalhe do pedido com esse motivo (comentário em `pedidos/ScheduledOrdersPage.tsx`). Se o motivo deve aparecer só no pedido agendado: ver Dúvidas.
- **O que mostra:** mais uma opção na lista de motivos.
- **Botões, modais e avisos:** os da folha de cancelar, sem mudança.
- **Estados visuais:** os da folha.
- **Tempo real:** não se aplica.
- **Backend:** pronto (na main). `HUMAN_REASON_CODES` em `apps/api/src/lib/orderStateMachine.ts`.
- **Fonte:** A15.
- **Pronto quando:**
  - [ ] Cancelar um pedido agendado com esse motivo funciona e o cliente vê a frase do catálogo.
  - [ ] O motivo não aparece na folha de cancelar item (a lista de item é outra: `ITEM_CANCEL_REASON_CODES`).

#### CANC-09 · Estorno encerrado aparece como em andamento
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito (base na main)
- **Onde:** `isRefundPending` em `pedidos/orderActions.ts`. É usada no cartão, nas ações e em `components/CancelOrderDialog.tsx`.
- **O que fazer:** Usar só `payment.refundPending`. Deixar de tratar `payment.status === "ESTORNO_PENDENTE"` como estorno em curso.
- **Como funciona:** a API já calcula `refundPending` sem o estorno encerrado e manda `refundAbandoned` à parte. Hoje a tela olha também o status e mostra "em andamento" para estorno que o dono encerrou.
- **O que mostra:** estorno encerrado deixa de aparecer como em curso.
- **Botões, modais e avisos:** sem mudança.
- **Estados visuais:** estorno em curso; estorno encerrado; sem estorno.
- **Tempo real:** `payment.refund_pending`, `payment.refund_done` e `payment.refund_stuck` já recarregam o quadro.
- **Backend:** pronto (na main). `apps/api/src/modules/orders/orders.view.ts` (`refundPending`, `refundAbandoned`).
- **Fonte:** A12.
- **Pronto quando:**
  - [ ] Pedido com estorno encerrado (`refundAbandoned`) não mostra estorno em andamento.
  - [ ] Pedido com estorno em curso continua mostrando.

#### CANC-10 · Pedido de cancelamento de um item só
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** não feito
- **Onde:** detalhe do pedido (`pedidos/detail/OrderItemsSection.tsx`) e o cartão do Modo cozinha.
- **O que fazer:** Nada antes do sinal do dono e da rota no backend.
- **Como funciona:** hoje, com o preparo começado, a equipe pede o cancelamento do pedido inteiro. O pedido por item ficou para depois na P6 e na P7.
- **O que mostra:** não definido.
- **Botões, modais e avisos:** não definidos.
- **Estados visuais:** não definidos.
- **Tempo real:** não definido.
- **Backend:** não existe.
- **Fonte:** PARA-O-FRONTEND, "P6", **Ficou para depois**; P6, P7.
- **Pronto quando:**
  - [ ] O dono definiu a regra e o backend publicou a rota.

#### CANC-11 · Marcar "devolvido" e lista do dia das devoluções
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** não feito
- **Onde:** detalhe do pedido (seção Cancelamento). A lista do dia não tem tela definida.
- **O que fazer:** Nada antes do sinal do dono e do backend.
- **Como funciona:** hoje a devolução no cartão, no Pix ou no vale é só um lembrete no pedido (CANC-06). Ficou para depois: marcar como devolvido e listar as devoluções do dia.
- **O que mostra:** não definido.
- **Botões, modais e avisos:** não definidos.
- **Estados visuais:** não definidos.
- **Tempo real:** não definido.
- **Backend:** não existe.
- **Fonte:** PARA-O-FRONTEND, "P16", **Ficou para depois**; P16 (o mesmo pendente aparece na P8, ver módulo 10).
- **Pronto quando:**
  - [ ] O dono definiu a regra e o backend publicou os campos.

### 9.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Pedido de cancelamento, cancelar e acrescentar item, motivo do desfazer, devolução do pago (CANC-01 a CANC-06) | Pronto, só local. Sobe com as migrações `20261219120000_pedido_cancelamento` e `20261220120000_alteracao_item_pedido`. |
| Textos de erro novos (`CANCEL_REQUEST_*`, `ITEM_EDIT_*`, `ITEM_CANCEL_FORBIDDEN`, `ITEM_NOT_FOUND`, `ITEM_ALREADY_CANCELED`, `ITEM_LAST_ACTIVE`, `UNDO_REASON_REQUIRED`) | Rascunho no catálogo (`e(...)`, não revisado). A tela mostra a frase da API até a revisão. |
| Motivo `AGENDAMENTO_NAO_ATENDIDO` (CANC-08) | Pronto, na main. |
| `refundPending` sem o estorno encerrado e `refundAbandoned` (CANC-09) | Pronto, na main. |
| Pedido de cancelamento de um item (CANC-10) | Não existe. Aguarda o dono. |
| Marcar "devolvido" e lista do dia (CANC-11) | Não existe. Aguarda o dono. |
| Tíquete de cancelamento e de alteração no modo antigo (LEGACY) | Não existe (P4 e P6, ficou para depois). Ver módulo 8. |
| Desfazer avisar o iFood e a impressora | Não existe (P2, ficou para depois). O iFood não tem como desconfirmar. |
| Aviso do pedido de cancelamento no Salão 3D | Não existe (P7, ficou para depois). Ver módulo 4. |
| Código de segurança no estorno | Na main. Sem `MFA_ENFORCED=true` passa sem código (A7); em produção a API não sobe sem a variável. A decisão do dono de pedir o código só com e-mail configurado ainda não foi aplicada, e o e-mail de produção ainda não está ligado. |

---

---

## 10. Gerenciamento de mesas

**Resumo:** A tela Mesas (`/dashboard/mesas`) é onde a conta da mesa é vista, mudada e recebida, em qualquer plano. Em 15/12 ela ganhou:
- "Mudar de mesa" (P9);
- o estorno do recebimento (P8);
- o motivo obrigatório do desconto (P2);
- o aviso de prato não entregue (P15).

Juntar e separar mesas continuam só no Salão 3D (ver módulo 4). Receber parte da conta, a conta impressa e a troca de garçom com rastro são da fase 3 e esperam o dono.

**Telas e arquivos:** a rota `/dashboard/mesas` (`apps/web/app/dashboard/mesas/page.tsx`) carrega estes arquivos de `apps/web/features/operacao/`:
- `MesasPage.tsx`, `TableCloseForm.tsx`, `tableClose.ts`, `splitBill.ts`, `TableQr.tsx` e `operacao.css`.
- `MoveOrderDialog.tsx` e `RecentReceipts.tsx`, que são novos.

Também entram:
- a folha `cancel-dialog` de `features/pedidos/pedidos-acoes.css`;
- `core/domain/manualOrder.ts` (`DISCOUNT_REASON_LABELS`);
- os textos e códigos de `packages/shared-types`.

### 10.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Mesas por estado, com filtros. Mesa junta mostra "Junta com X" | `MesasPage.tsx` | PARA-O-FRONTEND 3n e 3q |
| Conta em duas colunas: pedidos e fechamento | `MesasPage.tsx`, `TableCloseForm.tsx` | PARA-O-FRONTEND linha 1213 |
| Dividir a conta: uma pessoa, igual ou por valores (até 10 pessoas). "Pelo que cada um comeu" saiu por decisão | `TableCloseForm.tsx`, `splitBill.ts` | PARA-O-FRONTEND linha 1213 |
| Taxa de serviço e desconto, com limite de desconto do funcionário (`DISCOUNT_ABOVE_LIMIT`). Dinheiro exige caixa aberto (`CASH_REQUIRED`) | `TableCloseForm.tsx`; `apps/api/src/routes/tables.ts` | PARA-O-FRONTEND 3n |
| Dividir o pagamento em várias formas só com `tab_service` (402 `FEATURE_LOCKED`) | `apps/api/src/routes/tables.ts` | `apps/api/src/routes/tables.ts` |
| Abrir a mesa que veio do Salão (`?mesa=`) | `MesasPage.tsx` | PARA-O-FRONTEND 3e |
| Faixa de chamado da mesa, com "Ver mesa" e "Dispensar" | `MesasPage.tsx` | PARA-O-FRONTEND 3n |
| QR da mesa e configurações | `TableQr.tsx` | PARA-O-FRONTEND 3n |
| Recebimento separa as mesas juntas e grava a auditoria `table.receive` na mesma transação | `apps/api/src/routes/tables.ts` | `apps/api/src/routes/tables.ts` |

### 10.2 Tarefas

#### MESA-01 · Revisar "Mudar de mesa" (P9)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `MesasPage.tsx` (botão "Mudar de mesa" em cada pedido da conta) e `MoveOrderDialog.tsx`.
- **O que fazer:** conferir a folha e o resultado e assumir o código.
- **Como funciona:**
  - É um `Modal` com as classes `cancel-dialog`.
  - O campo "Mesa nova" lista só as mesas ativas, menos a do pedido.
  - Os motivos vêm de `TABLE_MOVE_REASON_LABELS`: "Lançado na mesa errada", "O cliente mudou de mesa" e "Outro" (com texto).
  - A folha envia `POST /api/orders/:id/move-table` com `{ tableId, reason: { code, text? } }`. Precisa da área Mesas.
  - Um pedido Concluído também muda. Um pedido recebido, pago ou cancelado não muda.
- **O que mostra:** depois de mudar, aparece o `movedText`:
  - "A cozinha recebe o tíquete MESA ALTERADA.", quando a loja está na fila e o tíquete já saiu;
  - "Avise a cozinha: o prato vai para a mesa X.", no modo antigo.
- **Botões, modais e avisos:**
  - "Mudar de mesa" e, na folha, confirmar e voltar.
  - As dicas "Escolha a mesa nova para continuar" e a do motivo.
  - Os erros pelo catálogo: `TABLE_MOVE_NOT_TABLE`, `TABLE_MOVE_CLOSED`, `TABLE_MOVE_SAME`, `TABLE_MOVE_INACTIVE` e `TABLE_NOT_FOUND`.
- **Estados visuais:** "Mudando…" enquanto envia. O botão de confirmar fica marcado como indisponível (`aria-disabled`) sem mesa ou sem motivo.
- **Tempo real:** o servidor publica `order.updated` e `table.updated` das duas mesas. As duas contas atualizam em todas as telas abertas.
- **Backend:** pronto (`apps/api/src/modules/orders/orders.tableMove.ts`).
- **Fonte:** PARA-O-FRONTEND P9 (linhas 149–162); `falhas.ts` E6.
- **Pronto quando:**
  - [ ] O pedido muda de mesa com motivo, e as duas contas atualizam sem F5.
  - [ ] Com a impressão na fila, sai o tíquete MESA ALTERADA. No modo antigo, aparece o aviso para a cozinha.
  - [ ] Um pedido de conta já recebida mostra a mensagem de `TABLE_MOVE_CLOSED`.
  - [ ] `MoveOrderDialog.test.tsx` passa.

#### MESA-02 · Revisar "Recebimentos recentes" e "Estornar e reabrir a conta" (P8)
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `RecentReceipts.tsx`, embaixo dos pedidos da conta, em `MesasPage.tsx`.
- **O que fazer:** conferir a lista, a folha do estorno e o resultado, e assumir o código.
- **Como funciona:**
  - `GET /api/tables/:id/account` manda `recentReceipts`: recebimentos das últimas 24 h, ainda não estornados, no máximo 5.
  - Só o dono vê "Estornar e reabrir a conta".
  - A folha (`Modal` com as classes `cancel-dialog`) pede o motivo por `RECEIPT_REVERSE_REASON_LABELS`. "Outro" pede texto, até `UNDO_REASON_TEXT_MAX`.
  - A folha envia `POST /api/receipts/:id/reverse` com `{ reason: { code, text? } }`, por `runProtected("refund", …)`.
  - Com `MFA_ENFORCED`, a tela pede o código de segurança (`MFA_REQUIRED`, finalidade refund).
  - Os pedidos voltam para a conta aberta.
- **O que mostra:**
  - Na lista: "Recebido às HH:MM", as formas de pagamento, o número de pedidos e o total.
  - Depois do estorno, o `reversedText`: quanto saiu do caixa em dinheiro e quanto devolver ao cliente.
- **Botões, modais e avisos:**
  - "Estornar e reabrir a conta", os motivos e o confirmar.
  - A dica "Escolha um motivo para continuar".
  - Os erros pelo catálogo: `RECEIPT_REVERSE_TEXT_REQUIRED`, `RECEIPT_NOT_FOUND`, `RECEIPT_ALREADY_REVERSED` e `CASH_REQUIRED`.
- **Estados visuais:** "Estornando…" enquanto envia. Sem recebimento recente, o bloco não aparece.
- **Tempo real:** a conta recarrega com `order.*` e com a reconexão.
- **Backend:** pronto (`requireOwner`).
- **Fonte:** PARA-O-FRONTEND P8 (linhas 133–146); `falhas.ts` E2.
- **Pronto quando:**
  - [ ] Um funcionário não vê o botão de estorno.
  - [ ] O dono estorna com motivo, a conta reabre com os pedidos e aparece quanto devolver.
  - [ ] Um segundo estorno do mesmo recebimento mostra a mensagem de `RECEIPT_ALREADY_REVERSED`.
  - [ ] Com `MFA_ENFORCED` ligado, o código de segurança é pedido antes do estorno.
  - [ ] `RecentReceipts.test.tsx` passa.

#### MESA-03 · Revisar o fechamento: motivo do desconto e prato ainda não entregue
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `TableCloseForm.tsx` e `tableClose.ts`.
- **O que fazer:** conferir os dois toques no fechamento e assumir o código.
- **Como funciona:**
  - Com desconto, o campo "Motivo do desconto" é obrigatório. As opções vêm de `DISCOUNT_REASON_LABELS`: "Cortesia", "Erro do pedido", "Cliente frequente", "Promoção do dia" e "Outro".
  - `buildReceiveBody` manda `discountReason`. Sem o motivo, a tela avisa antes (`DISCOUNT_REASON_MISSING`). O servidor também recusa, com 400 `VALIDATION_ERROR` em `fields.discountReason`.
  - Um pedido aceito e ainda não entregue (Confirmado, Em preparo ou Pronto) não impede o recebimento. A conta mostra o aviso `undeliveredText`, e a mesa fica como "Paga, aguardando pratos" até a entrega.
  - Um pedido pendente (ainda não aceito) desliga o botão de receber. O servidor responde `PENDING_ORDERS`.
- **O que mostra:** o campo de motivo junto do desconto e o aviso do prato não entregue.
- **Botões, modais e avisos:** os erros pelo catálogo: `NOTHING_TO_RECEIVE`, `TOTAL_CHANGED`, `DISCOUNT_TOO_HIGH`, `DISCOUNT_ABOVE_LIMIT`, `PAYMENTS_MISMATCH`, `CHANGE_TOO_LOW`, `CASH_REQUIRED`, `ORDER_STATE_CHANGED` e `FEATURE_LOCKED`.
- **Estados visuais:** o botão de receber fica desligado com pedido pendente ou com desconto sem motivo.
- **Tempo real:** a conta recarrega com `order.*`. Se o total mudar no meio, o servidor responde `TOTAL_CHANGED`.
- **Backend:** pronto.
- **Fonte:** PARA-O-FRONTEND Fase 1 (P2 e P15); `falhas.ts` E19 (a parte do desconto) e E14.
- **Pronto quando:**
  - [ ] Um desconto sem motivo não envia. Com motivo, o recebimento grava o motivo.
  - [ ] Uma conta com prato em preparo recebe, e a mesa aparece como "· Paga, aguardando pratos" na lista.
  - [ ] Com um pedido pendente, aparece o aviso e o botão fica desligado.
  - [ ] `TableCloseForm.test.tsx` e `tableClose.test.ts` passam.

- **Faixa de conexão também em Mesas.** Está no **EXC-06** (módulo 11), que cobre Mesas e Histórico juntos.

#### MESA-05 · Aceitar o pedido pendente direto na conta da mesa (A10)
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `MesasPage.tsx`, na conta da mesa, e `TableCloseForm.tsx` (o aviso de pedido pendente).
- **O que fazer:** deixar aceitar ou recusar o pedido pendente da mesa ali mesmo, com o mesmo `ordersGateway.transition` do quadro.
- **Como funciona:**
  - Hoje o pedido pendente bloqueia o receber (`PENDING_ORDERS`), e Mesas não oferece "Aceitar".
  - O perfil Garçom (Mesas e Pedidos) vai até a tela Pedidos. Quem tem só a área Mesas fica preso.
  - A conta manda só a contagem (`pendingOrders`). Os pedidos vêm de `GET /api/orders`, filtrados por `tableId`.
- **O que mostra:** os pedidos pendentes da mesa, com "Aceitar".
- **Botões, modais e avisos:** "Aceitar". Recusar usa a folha de motivo que já existe (`cancel-dialog`). Os erros vêm pelo catálogo.
- **Estados visuais:** "Aceitando…" enquanto envia.
- **Tempo real:** `order.*` já recarrega a conta.
- **Backend:** pronto. `GET /api/orders` e `POST /api/orders/:id/transition` aceitam a área Pedidos ou Mesas.
- **Fonte:** `achados.ts` A10 ("Garçom só com Mesas fica preso"). É controle novo numa tela sua, e a decisão do dono é "só comportamento": aguarde o sinal. Ver SALAO-05.
- **Pronto quando:**
  - [ ] Um funcionário só com a área Mesas aceita o pedido do QR e recebe a conta sem sair de Mesas.

#### MESA-06 · Receber parte da conta (P17, fase 3)
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `TableCloseForm.tsx`.
- **O que fazer:** receber uma parte da conta e deixar o resto aberto, por exemplo um cliente que sai antes.
- **Como funciona:** hoje `POST /api/tables/:id/receive` recebe a conta toda. Dividir é só uma calculadora (E20).
- **O que mostra:** a definir com o dono, usando os mesmos campos do fechamento.
- **Botões, modais e avisos:** a definir.
- **Estados visuais:** a definir.
- **Tempo real:** a definir com o backend.
- **Backend:** falta o recebimento parcial.
- **Fonte:** `falhas.ts` P17 ("Receber parte da conta e conta impressa", fase 3) e E20; `cenarios.ts` (linha 501, "Falta").
- **Pronto quando:**
  - [ ] O dono deu o sinal da fase 3 e o backend publicou a rota.

#### MESA-07 · Conta impressa da mesa (P17, fase 3)
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `MesasPage.tsx` (a conta da mesa).
- **O que fazer:** imprimir a pré-conta para o cliente conferir e o comprovante do recebimento.
- **Como funciona:** hoje a mesa não tem conta impressa (E22). Passaria pela fila de impressão (ver módulo 8).
- **O que mostra:** a definir.
- **Botões, modais e avisos:** a definir.
- **Estados visuais:** a definir.
- **Tempo real:** os eventos de impressão do módulo 8.
- **Backend:** falta o tíquete de conta.
- **Fonte:** `falhas.ts` P17 e E22; `cenarios.ts` (linha 504, "Falta").
- **Pronto quando:**
  - [ ] O dono deu o sinal da fase 3 e o backend publicou o tíquete.

#### MESA-08 · Trocar o garçom na tela Mesas, com rastro (P18, fase 3)
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `MesasPage.tsx` (a conta da mesa).
- **O que fazer:** mostrar e trocar o garçom da mesa fora do Salão 3D, que é Premium, e mostrar quem era o anterior.
- **Como funciona:**
  - Usa a mesma regra do Salão: o dono escolhe; o funcionário só assume ou larga a própria mesa (403 `FORBIDDEN_ROLE`). O usuário desconhecido dá `USER_NOT_FOUND`.
  - Os nomes vêm por `memberName`, nunca o e-mail (ver GARCOM-03).
- **O que mostra:** o garçom atual e a troca.
- **Botões, modais e avisos:** os mesmos do TableCrew no Salão.
- **Estados visuais:** iguais ao Salão.
- **Tempo real:** `table.updated`.
- **Backend:**
  - Em parte pronto: `POST /api/tables/:id/waiter` (sem trava de plano), `waiter` em `GET /api/tables` e auditoria com `previousWaiterUserId`.
  - Falta uma leitura do rastro para a tela e a "ocorrência de entrega com auditoria".
- **Fonte:** `falhas.ts` P18 ("Trocar o garçom também na tela Mesas, registrando o anterior; ocorrência de entrega com auditoria") e E18; `AUDITORIA-EXCECOES.md`, cenário 8.
- **Depende de decisão:** funcionário sem função (PERM-04): o selo da Equipe mostra "Funcionário" e o "Mudar acesso" abre com Gerente marcado, mas o sistema não o trata como gerente. Hoje só o dono escolhe outro garçom.
- **Pronto quando:**
  - [ ] O dono deu o sinal da fase 3.
  - [ ] Em Mesas, a troca grava o garçom anterior, e o rastro aparece.

#### MESA-09 · Pendências do estorno (P8, "ficou para depois")
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `RecentReceipts.tsx` e os relatórios.
- **O que fazer:** são quatro pontos definidos e não feitos:
  - o gerente e o caixa pedem o estorno ao dono;
  - as mesas que estavam juntas voltam a se juntar no estorno;
  - as vendas estornadas aparecem à parte nos relatórios;
  - marcar "devolvido" no cartão ou no Pix.
- **Como funciona:** hoje só o dono estorna (`requireOwner`). As mesas não se juntam de novo, e o "devolvido" não existe.
- **O que mostra:** a definir com o dono.
- **Botões, modais e avisos:** usar a folha `cancel-dialog`.
- **Estados visuais:** a definir.
- **Tempo real:** a definir com o backend.
- **Backend:** falta o pedido de estorno, a junção de novo, o relatório e o "devolvido".
- **Fonte:** PARA-O-FRONTEND P8, "Ficou para depois" (linha 146).
- **Depende de decisão:** funcionário sem função (PERM-04): o selo da Equipe mostra "Funcionário" e o "Mudar acesso" abre com Gerente marcado, mas o sistema não o trata como gerente.
- **Pronto quando:**
  - [ ] O dono deu o sinal e o backend publicou as rotas.

#### MESA-10 · Mudar só um item de mesa (P9, "ficou para depois")
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** ainda não existe
- **Onde:** `MoveOrderDialog.tsx`.
- **O que fazer:** escolher os itens que mudam de mesa, em vez do pedido inteiro.
- **Como funciona:** hoje `POST /api/orders/:id/move-table` muda o pedido todo.
- **O que mostra:** a lista de itens na mesma folha.
- **Botões, modais e avisos:** os de MESA-01.
- **Estados visuais:** os de MESA-01.
- **Tempo real:** o mesmo de MESA-01.
- **Backend:** falta mudar por item.
- **Fonte:** PARA-O-FRONTEND P9, "Ficou para depois: mover um item só" (linha 162).
- **Pronto quando:**
  - [ ] O dono deu o sinal e o backend aceita os itens.

### 10.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Conta da mesa com `undeliveredOrders`, `recentReceipts` e `tableId` por pedido (`GET /api/tables/:id/account`) | Pronta (só local) |
| Receber com `discountReason`, prato não entregue e auditoria na transação (`POST /api/tables/:id/receive`) | Pronto (só local) |
| Mudar de mesa (`POST /api/orders/:id/move-table`) | Pronto (só local) |
| Estorno (`POST /api/receipts/:id/reverse`, só o dono, MFA com `MFA_ENFORCED`) | Pronto (só local) |
| Aceitar pedido pela área Mesas | Pronto |
| Trocar o garçom com o anterior na auditoria | Gravação pronta; falta a leitura do rastro |
| Receber parte da conta (P17) | Falta |
| Conta impressa (P17) | Falta |
| Pedido de estorno, junção de novo, relatório de estornados e "devolvido" (P8) | Falta |
| Mudar um item só (P9) | Falta |
| Juntar e separar com motivo (E19) | Falta: as rotas não pedem motivo |

---

## 11. Tratamento de exceções

**Resumo:** A fase 1 (15/12/2026) trouxe a proteção contra pedido repetido no QR (P3), o aviso de conexão (P14) e os botões e alertas que dizem a verdade (P5). A fase 2 trouxe o esgotado pelo estoque (P12) e o erro de entrega na mesa (P10). Tudo está só no local e é revisão. Faltam duas propostas pequenas (reenvio no QR, faixa de conexão em Mesas e Histórico) e três itens que esperam o dono ou o backend.

**Telas e arquivos** (caminhos a partir de `apps/web/features/`, salvo indicação):
- Vitrine e QR, só a proteção contra repetição, o envio sem internet e a conferência do cardápio: `loja/orderAttempt.ts`, `loja/hooks/useOrderFlow.ts`, `loja/hooks/useMenuAutoRefresh.ts`, `loja/hooks/useMenu.ts`, `loja/LojaPage.tsx`, `operacao/MesaCardapioPage.tsx`. O resto dessas telas é dos módulos 1 a 3.
- Conexão: `pedidos/components/ConnectionNotice.tsx`, `pedidos/hooks/useConnection.ts`, `apps/web/shared/net/deviceOnline.ts`.
- Painel: `pedidos/PedidosPage.tsx`, `pedidos/hooks/usePedidos.ts`, `pedidos/components/OrderCard.tsx`, `pedidos/detail/OrderDetailPanel.tsx`, `pedidos/novo/ManualOrderPage.tsx`, `pedidos/novo/ManualCatalog.tsx`, `catalogo/components/ProductRow.tsx`.
- Erro de entrega na mesa: `pedidos/detail/RemakeAction.tsx`, `pedidos/cozinha/CozinhaPage.tsx`, `pedidos/orderActions.ts`, `pedidos/orderErrors.ts`.
- Entregas: `entregadores/tabs/DeliveriesTab.tsx`.

### 11.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Vitrine: pedido repetido depois de queda de rede devolve o mesmo pedido (chave `Idempotency-Key`) | `loja/orderAttempt.ts`, `loja/hooks/useOrderFlow.ts` | PARA-O-FRONTEND, "Pedidos de ponta a ponta" (12/12) |
| Tempo real que reconecta sozinho e recarrega no `RESYNC` | `apps/web/core/gateways/http/WebSocketRealtimeGateway.ts`, `pedidos/hooks/usePedidos.ts` | PARA-O-FRONTEND, "Pedidos de ponta a ponta" (12/12) |
| Esgotado manual (`soldOut`, `soldOutUntil`) no Cardápio | `catalogo/components/ProductRow.tsx` | PARA-O-FRONTEND, "P12" (o manual continua à parte) |
| "Cancelar" bloqueado com o motivo para mesa recebida e, na equipe, caixa fechado | `pedidos/orderActions.ts` (`ORDER_ALREADY_RECEIVED`, `CASH_CLOSED_OWNER_ONLY`) | `apps/api/src/lib/orderStateMachine.ts` |
| Erro de ação no pedido com recarga quando outro aparelho já mudou | `pedidos/orderErrors.ts` (`explainOrderError`) | arquivo (main) |
| Textos de erro pelo catálogo único | `apps/web/core/http/FetchHttpClient.ts` (`extractErrorMessage`) | PARA-O-FRONTEND §2 |
| Ocorrência de entrega: registrar e "Resolver ocorrência" | `entregadores/tabs/DeliveriesTab.tsx`; `POST /api/orders/:id/delivery-issue` e `/resolve` | `excecoes/matriz.ts` (ação "ocorrencia"); E25 |

### 11.2 Tarefas

#### EXC-01 · Pedido do QR e da vitrine não sai duas vezes
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `loja/orderAttempt.ts`, `loja/hooks/useOrderFlow.ts`, `operacao/MesaCardapioPage.tsx`.
- **O que fazer:** Revisar a chave da tentativa na vitrine e no QR.
- **Como funciona:**
  - A chave fica na aba (`sessionStorage`: `order-attempt:<loja>` e `order-attempt:<loja>:mesa:<token>`), por até 24 h. Sobrevive a recarregar.
  - O QR passou a mandar `idempotency-key`. Mesmo conteúdo depois de falha de rede reusa a chave; resposta definitiva encerra.
  - O servidor devolve o pedido já gravado em vez de criar outro.
- **O que mostra:** no QR, depois de 408 ou 5xx: "Não foi possível confirmar o envio. Abra Meus pedidos para conferir antes de reenviar.". Ao abrir Meus pedidos: "Confira se o pedido aparece em Meus pedidos antes de reenviar."
- **Botões, modais e avisos:** os de sempre; o envio fica travado até abrir Meus pedidos (CARD-06).
- **Estados visuais:** enviando; enviado; resultado incerto; erro definitivo.
- **Tempo real:** não se aplica.
- **Backend:** pronto (só local). A rota de pedido do QR aceita `Idempotency-Key`.
- **Fonte:** PARA-O-FRONTEND, "FASE 1"; P3, E4, E23.
- **Pronto quando:**
  - [ ] Cortar a rede no envio pelo QR e reenviar não cria segundo pedido.
  - [ ] Recarregar a página no meio mantém a mesma chave.
  - [ ] Mudar o carrinho gera chave nova.

- **QR: liberar o reenvio depois de 408 ou 5xx.** É a mesma tarefa do **CARD-06** (módulo 2); está descrita só lá.

#### EXC-03 · Esgotado pelo estoque em todas as telas
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `catalogo/components/ProductRow.tsx`, `pedidos/components/OrderCard.tsx` (`.pedidos-card__sold-out`), `pedidos/detail/OrderDetailPanel.tsx`, `pedidos/novo/ManualCatalog.tsx`, `pedidos/novo/ManualOrderPage.tsx`, `loja/hooks/useMenuAutoRefresh.ts` (novo), `loja/hooks/useMenu.ts`, `loja/LojaPage.tsx`, `operacao/MesaCardapioPage.tsx`.
- **O que fazer:** Revisar os avisos de esgotado no painel e a conferência do cardápio aberto do cliente.
- **Como funciona:**
  - Insumo acompanhado (já teve compra ou contagem) com saldo zero ou negativo esgota o produto sozinho (D4). Insumo só de custo nunca esgota.
  - É calculado na leitura: a compra ou a contagem seguinte traz o produto de volta. O esgotado manual continua à parte.
  - Vitrine e QR recusam (`ITEM_UNAVAILABLE`). Balcão e "Acrescentar" pedem "Lançar mesmo assim". O Salão bloqueia (ver módulo 4).
  - Pedido ainda não aceito (inclusive iFood e agendado) com produto que esgotou depois ganha o aviso.
  - O cardápio aberto do cliente confere a cada 60 s (aba visível) e ao voltar para a aba depois de 15 s, sem apagar o carrinho.
- **O que mostra:**
  - Cardápio: `StatusBadge` (tom `warning`) "Sem estoque: Carne".
  - Quadro: "Esgotado: Pizza" no cartão.
  - Detalhe: `StateMessage` "Esgotado: …" com "Este pedido chegou antes de o produto esgotar. Confira com a cozinha antes de aceitar; se não houver, cancele o item ou o pedido."
  - Novo pedido: "Sem estoque: Carne" no lugar de "Esgotado no cardápio"; o produto continua escolhível.
- **Botões, modais e avisos:** caixa "Lançar mesmo assim (esgotado: X)" (classe `manual-check`) no Novo pedido e no "Acrescentar".
- **Estados visuais:** disponível; esgotado manual; sem estoque; os dois juntos. Pedido pendente com e sem aviso.
- **Tempo real:** não há evento de esgotado. O quadro recebe ao recarregar (qualquer evento de pedido recarrega). Vitrine e QR conferem a cada 60 s.
- **Backend:** pronto (só local).
  - `GET /api/catalog/categories`: `stockOut` em cada produto.
  - Pedido: `soldOutItems`, preenchido só em PENDENTE.
  - `POST /api/orders` e `POST /api/orders/:id/items` aceitam `confirmSoldOut`.
  - 409 `ITEM_SOLD_OUT` com `details.items`.
- **Fonte:** PARA-O-FRONTEND, "P12"; P12, E10, E11; D4.
- **Pronto quando:**
  - [ ] Zerar um insumo acompanhado mostra "Sem estoque" no Cardápio e bloqueia o produto na vitrine aberta em até 60 s, sem apagar o carrinho.
  - [ ] Novo pedido com produto sem estoque mostra a caixa; marcada, o pedido entra.
  - [ ] Pedido pendente com produto que esgotou mostra o aviso no cartão e no detalhe; depois de aceito, não mostra.
  - [ ] Insumo nunca comprado nem contado não esgota nada.

#### EXC-04 · Erro de entrega na mesa: desfazer a entrega e refazer o prato
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/detail/RemakeAction.tsx` (novo), `pedidos/detail/OrderDetailPanel.tsx`, `pedidos/orderActions.ts` e `pedidos/orderErrors.ts` (`DELIVERY_UNDO_EXPIRED`), `pedidos/cozinha/CozinhaPage.tsx` (faixa REFAZER), `pedidos/detail/OrderTimeline.tsx`.
- **O que fazer:** Revisar os dois caminhos.
- **Como funciona:**
  - Desfazer "Entregue na mesa": pedido de mesa em Concluído logo depois de "Entregue", conta aberta. Só o dono e o gerente. Só nos primeiros 15 min, para o dono também. Sempre com motivo. Volta para Pronto e o prato volta ao aviso do garçom. Usa "Voltar um passo" e a folha do CANC-05.
  - Refazer prato: o dono e o gerente, em pedido de mesa Pronto ou Concluído, conta aberta. Escolhe os pratos e o motivo. O pedido volta para Em preparo sem cobrar de novo. Na fila, sai o tíquete REFAZER.
  - "O prato feito se perdeu" lança os insumos como desperdício. Vem marcado em "mesa errada" e "devolveu".
- **O que mostra:**
  - Depois de 15 min, "Voltar um passo" bloqueado com "A entrega só volta nos primeiros 15 min.".
  - "Refazer prato" só com `canRemake`. O resultado aparece ao lado do botão e o detalhe recarrega.
  - Modo cozinha: "REFAZER: 1× Pizza" (classe `cozinha-card__notes`) até a cozinha marcar Pronto.
  - Linha do tempo: "Refazer: 1× Pizza" com o motivo.
- **Botões, modais e avisos:** "Refazer prato" abre a folha (classes `cancel-dialog`) com os pratos, o motivo (faltou, mesa errada, devolveu, outro; "Outro" exige texto) e "O prato feito se perdeu".
- **Estados visuais:** sem botão (sem `canRemake`); folha; enviando; resultado; erro.
- **Tempo real:** `order.updated`. O quadro e o Modo cozinha recarregam.
- **Backend:** pronto (só local).
  - `POST /api/orders/:id/undo` com `reason` (o de sempre).
  - `POST /api/orders/:id/remake` `{ itemIds, reason: { code, text? }, stockWasted? }`.
  - Detalhe com `canRemake`; `GET /api/orders/kitchen` com `remake`.
  - Erros: `DELIVERY_UNDO_EXPIRED`, `REMAKE_FORBIDDEN`, `REMAKE_INVALID`, `REMAKE_TEXT_REQUIRED`.
- **Fonte:** PARA-O-FRONTEND, "P10"; P10, E9.
- **Pronto quando:**
  - [ ] Gerente desfaz "Entregue na mesa" em até 15 min, com motivo; depois, o botão vem bloqueado com o texto do prazo.
  - [ ] Garçom e caixa não veem "Refazer prato".
  - [ ] Refazer leva o pedido para Em preparo e a faixa REFAZER aparece no Modo cozinha de outra aba.
  - [ ] O erro do refazer mostra o texto do catálogo (por exemplo, `REMAKE_INVALID`).

#### EXC-05 · Aviso de conexão e envio sem internet
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/components/ConnectionNotice.tsx` e `pedidos/hooks/useConnection.ts` (novos), `apps/web/shared/net/deviceOnline.ts` (novo), `pedidos/PedidosPage.tsx`, `pedidos/cozinha/CozinhaPage.tsx`, `pedidos/novo/ManualOrderPage.tsx`, `operacao/MesaCardapioPage.tsx`, `loja/hooks/useOrderFlow.ts`. No Salão, ver módulo 4.
- **O que fazer:** Revisar a faixa e o bloqueio de envio.
- **Como funciona:**
  - Sem rede no aparelho, a faixa aparece na hora. Sem tempo real por mais de 5 s, aparece a faixa do servidor. As duas somem sozinhas.
  - Sem rede, balcão, "Acrescentar", QR e vitrine não tentam enviar.
  - Queda só do servidor não bloqueia o envio: a chave evita o duplicado.
- **O que mostra:** "Sem internet neste aparelho." (tom de perigo) e "Sem conexão com o servidor. Tentando de novo…" (tom de atenção). Envio bloqueado: o texto de `OFFLINE_SEND_MESSAGE`.
- **Botões, modais e avisos:** nenhum botão.
- **Estados visuais:** online (sem faixa); sem rede; sem servidor.
- **Tempo real:** `watchConnection`, método opcional do `RealtimeGateway`. Não abre conexão: segue as do `subscribe`.
- **Backend:** não precisa.
- **Fonte:** PARA-O-FRONTEND, "FASE 1"; P14, E13. Cobre a proposta "Selo Sem conexão em tempo real" de "Pedidos de ponta a ponta" (12/12).
- **Pronto quando:**
  - [ ] Em modo avião, a faixa aparece na hora no quadro e no Modo cozinha e some quando a rede volta.
  - [ ] Com a API parada, a faixa do servidor aparece depois de 5 s.
  - [ ] Sem rede, o Novo pedido avisa e não envia; o QR e a vitrine também.

#### EXC-06 · Faixa de conexão também em Mesas e Histórico
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito (base só local)
- **Onde:** `operacao/MesasPage.tsx` e `pedidos/historico/HistoricoPage.tsx`.
- **O que fazer:** Colocar o `<ConnectionNotice />` (`features/pedidos/components/ConnectionNotice.tsx`) no topo das duas telas, como no quadro e no Salão. É a mesma peça, sem CSS novo. Hoje Mesas não avisa quando perde o tempo real, e a conta aberta pode ficar velha sem ninguém perceber.
- **Como funciona:** o componente não recebe parâmetro e não abre conexão. Mesas e Histórico já usam o tempo real.
- **O que mostra:** as mesmas duas faixas do EXC-05.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** os do EXC-05.
- **Tempo real:** `watchConnection`.
- **Backend:** não precisa.
- **Fonte:** PARA-O-FRONTEND, "FASE 1", **PROPOSTAS para você revisar**; P14.
- **Pronto quando:**
  - [ ] Em modo avião, Mesas e Histórico mostram a faixa e a tiram quando a rede volta.

#### EXC-07 · Botões e alertas que dizem a verdade
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/detail/OrderDetailPanel.tsx` ("Pagamento para conferir"), `pedidos/PedidosPage.tsx` e `pedidos/hooks/usePedidos.ts` (`cashAlert`, `dismissCashAlert`).
- **O que fazer:** Revisar os dois avisos novos. O bloqueio do "Cancelar" já existia (11.1).
- **Como funciona:**
  - "Pagamento para conferir" aparece quando `payment.reconcileRequired`.
  - O dono é avisado no quadro quando um caixa fecha com diferença acima da tolerância. O evento só vai para o dono.
- **O que mostra:** `StateMessage` "Pagamento para conferir" no detalhe. No quadro: "Um caixa foi fechado com diferença acima da tolerância".
- **Botões, modais e avisos:** "Ver o caixa" e "Fechar".
- **Estados visuais:** sem aviso; com aviso; aviso fechado.
- **Tempo real:** `cashier.difference_over_tolerance` e `payment.reconcile_needed`. O detalhe aberto não recarrega sozinho com a conferência: ver Dúvidas, **Detalhe não recarrega com itens e total**.
- **Backend:** pronto (na main): os dois eventos já eram publicados (A16). A tela é só local.
- **Fonte:** PARA-O-FRONTEND, "FASE 1"; P5, E15, E21; A11, A16.
- **Pronto quando:**
  - [ ] Pedido com `payment.reconcileRequired` mostra "Pagamento para conferir".
  - [ ] Caixa fechado com diferença acima da tolerância avisa só o dono, com "Ver o caixa".
  - [ ] Garçom com mesa recebida vê "Cancelar" bloqueado com o motivo, sem erro no clique.

- **Garçom e caixa pedirem para desfazer a entrega ou refazer o prato.** É a mesma tarefa do **GARCOM-05** (módulo 6); está descrita só lá.

#### EXC-09 · Chave contra envio repetido no "Acrescentar"
- **Tipo:** Nova implementação · **Prioridade:** P3 · **Publicado:** não feito
- **Onde:** modo `addTo` de `pedidos/novo/ManualOrderPage.tsx` e `addItems` em `apps/web/core/gateways/OrdersGateway.ts`.
- **O que fazer:** Nada antes do backend aceitar a chave em `POST /api/orders/:id/items`.
- **Como funciona:** hoje o botão trava enquanto envia. Se a rede cai no meio, a tela pede para abrir o pedido e conferir. A chave seguiria o padrão do Novo pedido.
- **O que mostra:** não definido.
- **Botões, modais e avisos:** não definidos.
- **Estados visuais:** não definidos.
- **Tempo real:** não se aplica.
- **Backend:** não existe.
- **Fonte:** PARA-O-FRONTEND, "P6", **Ficou para depois**; P6.
- **Pronto quando:**
  - [ ] O backend aceita a chave e o reenvio depois de queda não acrescenta os itens duas vezes.

#### EXC-10 · Ocorrência de entrega com rastro
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** não feito (base na main)
- **Onde:** `entregadores/tabs/DeliveriesTab.tsx` ("Resolver ocorrência").
- **O que fazer:** Nada antes do sinal do dono (fase 3) e do backend.
- **Como funciona:** proposta: a ocorrência ganha auditoria e "resolver" deixa de apagar o texto. Hoje resolver apaga, e o rastro fica só no histórico do entregador. A outra metade da P18 (troca de garçom): ver módulo 10.
- **O que mostra:** não definido além de manter o texto depois de resolvida.
- **Botões, modais e avisos:** "Resolver ocorrência" continua.
- **Estados visuais:** não definidos.
- **Tempo real:** `order.updated`, como hoje.
- **Backend:** não existe (fase 3).
- **Fonte:** P18, E25.
- **Pronto quando:**
  - [ ] O dono deu o sinal da fase 3 e o backend publicou o novo formato.

### 11.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Chave do QR (`Idempotency-Key` na rota de pedido do QR) | Pronto, só local. |
| Esgotado pelo estoque (EXC-03) | Pronto, só local. Sobe com a migração `20261221120000_esgotado_pelo_estoque`. |
| Esgotado: a ficha de uma opção (adicional) não esgota a opção; não há aviso de esgotado em tempo real | Não existe (P12, ficou para depois). |
| Desfazer a entrega e refazer prato (EXC-04) | Pronto, só local. Sobe com `20261222140000_refazer_prato` e `20261222150000_desperdicio_pedido_refeito`. |
| Tíquete REFAZER impresso | O instalador do programa da impressora não foi refeito; as versões antigas imprimem o resumo na observação. Ver módulo 8. |
| Eventos `cashier.difference_over_tolerance` e `payment.reconcile_needed` | Na main. |
| Garçom e caixa pedirem desfazer ou refazer (GARCOM-05) | Não existe. |
| Chave no "Acrescentar" (EXC-09) | Não existe. |
| Ocorrência com rastro (EXC-10) | Não existe. Fase 3, aguarda o dono. |
| Faixa de conexão | Só tela. O método opcional `watchConnection` do gateway está só no local. |

---

---

## 12. Permissões e auditoria

**Resumo:** Funções e áreas da equipe, o menu por área e a página Auditoria já estão na main. Em 15/12/2026, só no local, entraram a linha do tempo do pedido (P1), os rótulos novos da auditoria e a hierarquia de cancelamento (D1, D2, P11 em parte). O gerente cancela e decide; o resto da equipe cancela antes do preparo e pede depois. Falta o dono decidir o funcionário sem função. Dois achados (A8, A9) pedem só comportamento.

**Telas e arquivos** (caminhos a partir de `apps/web/features/`, salvo indicação):
- Equipe: `equipe/components/MemberRow.tsx`, `equipe/components/AccessPicker.tsx`.
- Menu e guarda: `apps/web/core/navigation/panelNavigation.ts` (`ownerOnly`, `staffSeesRoute`), `shell/StaffAreaGuard.tsx`.
- Início: `inicio/hooks/useInicioData.ts`.
- Auditoria: `auditoria/AuditoriaPage.tsx`, `apps/web/core/domain/auditLabels.ts`.
- Linha do tempo do pedido: `pedidos/detail/OrderTimeline.tsx`.
- Código de segurança: `seguranca/SecurityConfirmProvider.tsx`.
- Documentação (só em desenvolvimento): `/dev/excecoes`, com os dados em `excecoes/matriz.ts`, `falhas.ts` e `cenarios.ts`.

### 12.1 O que já existe (só conferir)

| Funcionalidade | Onde | Fonte |
|---|---|---|
| Funções (Garçom, Cozinha, Caixa, Entregador, Gerente) e áreas por funcionário; "Mudar acesso" | `equipe/`, `equipe/components/AccessPicker.tsx` | PARA-O-FRONTEND §3u |
| Menu mostra só as páginas da área e esconde as "só do dono" | `panelNavigation.ts` (`availablePanelRoutes`) | PARA-O-FRONTEND §3u |
| Página fora da área, aberta pelo endereço, mostra "Esta parte do painel não está no seu acesso" | `shell/StaffAreaGuard.tsx` | PARA-O-FRONTEND §3u |
| API recusa fora da área com 403 `STAFF_AREA_FORBIDDEN` | `apps/api/src/lib/staffAreas.ts` | PARA-O-FRONTEND §3u |
| Auditoria da loja: últimas 200 ações, só o dono, com filtros | `auditoria/AuditoriaPage.tsx` | arquivo (main) |
| Código de segurança para estorno e outras ações sensíveis (`runProtected`) | `seguranca/SecurityConfirmProvider.tsx` | PARA-O-FRONTEND §3s |
| Botão bloqueado com o motivo vindo do servidor (`blocked`) | `pedidos/orderActions.ts`, `pedidos/components/OrderActions.tsx` | `apps/api/src/lib/orderStateMachine.ts` |

### 12.2 Tarefas

#### PERM-01 · Linha do tempo do pedido
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `pedidos/detail/OrderTimeline.tsx` (novo), no fim de `pedidos/detail/OrderDetailPanel.tsx`. Estilo `.pedido-timeline*` em `pedidos-detalhe.css`.
- **O que fazer:** Revisar a seção "Histórico do pedido".
- **Como funciona:** cada linha diz o quê, quem, quando e o motivo. Até 60 linhas. Tipos: avanço, desfazer, cancelamento, sistema, pedido de cancelamento (pedido, resposta da cozinha, recusa), item cancelado, item acrescentado, troca de mesa e refazer.
- **O que mostra:** o nome de exibição com "(dono)" ou "(equipe)", ou só o papel. Nunca o e-mail. Exemplos: "Pediu o cancelamento", "Item cancelado: 1× Coca", "Acrescentou: 2× Pizza", "Mudou de mesa: 01 → 05", "Refazer: 1× Pizza".
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** pedido sem `timeline` (API antiga); linhas por tom (cancelamento, desfazer).
- **Tempo real:** recarrega junto com o detalhe (`detailRefreshKey`).
- **Backend:** pronto (só local). `GET /api/orders/:id` traz `timeline: OrderTimelineEntry[]`. Rótulos de motivo em `UNDO_REASON_LABELS`, `CANCEL_REQUEST_KITCHEN_LABELS`, `REMAKE_REASON_LABELS` e `TABLE_MOVE_REASON_LABELS` (shared-types).
- **Fonte:** PARA-O-FRONTEND, "FASE 1"; P1, E8, E24.
- **Pronto quando:**
  - [ ] Cada ação de CANC-01 a CANC-05 e de EXC-04 aparece com quem e o motivo.
  - [ ] Nenhuma linha mostra e-mail.
  - [ ] Pedido sem `timeline` abre o detalhe sem erro.

#### PERM-02 · Rótulos novos na página Auditoria
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** `apps/web/core/domain/auditLabels.ts` e o teste `auditLabels.test.ts`. Aparecem em `auditoria/AuditoriaPage.tsx`.
- **O que fazer:** Revisar os rótulos.
- **Como funciona:** ações novas: `order.paid_return`, `order.cancel_request`, `order.cancel_request_kitchen`, `order.cancel_request_reject`, `order.item_cancel`, `order.item_add`, `order.table_move`, `order.remake`, `table.receive_reverse`, `table.waiter`, `table.alert_clear`, `reservation.request` e `reservation.settings`. A auditoria guarda só códigos; o texto do motivo fica na linha do tempo.
- **O que mostra:** frase legível no lugar do código (por exemplo, "pediu cancelamento de pedido").
- **Botões, modais e avisos:** os filtros de sempre.
- **Estados visuais:** ação conhecida; ação sem rótulo.
- **Tempo real:** não se aplica.
- **Backend:** pronto (só local).
- **Fonte:** PARA-O-FRONTEND, "P6", "P8", "P9", "P10" e "P16"; P1.
- **Pronto quando:**
  - [ ] Cada ação nova aparece com a frase, não com o código.
  - [ ] O filtro por ação encontra as novas.

#### PERM-03 · Conferir o que cada papel pode nas telas de pedido
- **Tipo:** Adaptação já aplicada (revisar) · **Prioridade:** P1 · **Publicado:** só local
- **Onde:** quadro, detalhe, Histórico e Modo cozinha.
- **O que fazer:** Entrar com cada papel e conferir a tabela 12.4 na tela. A tela só lê os campos do servidor; não recalcula a regra.
- **Como funciona:** "gerente" é o funcionário com a função Gerente escolhida (`staffFunction === "GERENTE"`, em `actorOf` de `apps/api/src/modules/orders/orders.module.ts`). Funcionário sem função recebe todas as áreas, mas não conta como gerente.
- **O que mostra:** botões liberados, bloqueados com motivo ou trocados por "Pedir cancelamento", conforme o papel.
- **Botões, modais e avisos:** os do CANC-01 a CANC-05 e do EXC-04.
- **Estados visuais:** um por papel (lista abaixo).
- **Tempo real:** não muda.
- **Backend:** pronto (só local). Campos `allowedTransitions`, `blocked`, `canUndo`, `canRequestCancel`, `canDecideCancelRequest`, `itemEdit` e `canRemake`.
- **Fonte:** PARA-O-FRONTEND, "P7 + parte da P11"; P11 (em parte); D1, D2; `excecoes/matriz.ts`.
- **Pronto quando:**
  - [ ] Dono: cancela em qualquer estado aberto; pedido pago online pede o código de segurança.
  - [ ] Gerente: cancela depois do preparo (menos pago online), decide pedido de cancelamento, cancela item depois do preparo, desfaz a entrega e manda refazer.
  - [ ] Caixa, garçom e cozinha: cancelam antes do preparo, sem pagamento online; depois, veem "Pedir cancelamento"; não veem "Refazer prato".
  - [ ] Cozinha: responde "Já preparado" ou "Ainda não começou" no Modo cozinha.
  - [ ] Entregador: não abre Pedidos, só Entregas.
  - [ ] Funcionário sem função: abre tudo, mas age como equipe (pede depois do preparo).
  - [ ] Equipe: "Voltar um passo" fica bloqueado depois de 2 min.

#### PERM-04 · Funcionário sem função: "Gerente" ou "Sem função"
- **Tipo:** Adaptação proposta · **Prioridade:** P3 · **Publicado:** não feito (base na main)
- **Onde:** `equipe/components/MemberRow.tsx` e `equipe/components/AccessPicker.tsx` (`accessSummary`).
- **O que fazer:** Esperar a decisão do dono. São dois caminhos:
  - a tela mostra "Sem função" e obriga a escolher uma função; ou
  - o backend passa a contar o funcionário sem função como gerente, e a tela não muda.
- **Como funciona:** o selo do cartão mostra "Funcionário". "Mudar acesso" abre com Gerente marcado (`user.staffFunction ?? "GERENTE"`). Salvar sem mexer o torna gerente. O convite novo sem função já grava Gerente (`apps/api/src/modules/users/users.service.ts`).
- **O que mostra:** depende da decisão.
- **Botões, modais e avisos:** "Mudar acesso".
- **Estados visuais:** com função; sem função.
- **Tempo real:** não se aplica.
- **Backend:** o primeiro caminho não precisa de backend. O segundo muda `actorOf` em `orders.module.ts`.
- **Fonte:** PARA-O-FRONTEND, "P7 + parte da P11", **Para decidir**; P11, **Ficou para depois**.
- **Pronto quando:**
  - [ ] O dono decidiu e a tela Equipe mostra a mesma coisa que o sistema faz.

#### PERM-05 · Página só do dono aberta pelo endereço
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito (base na main)
- **Onde:** `shell/StaffAreaGuard.tsx`. Hoje ele só olha a área (`staffSeesRoute`), não o `ownerOnly` de `panelNavigation.ts`.
- **O que fazer:** Barrar também a página `ownerOnly` para quem não é dono, com o mesmo aviso.
- **Como funciona:** o menu já esconde essas páginas (Equipe, Auditoria, Impressoras, Pagamentos, Lucro e outras). Pelo endereço, o funcionário abre a página e cada tela trata o 403 do seu jeito.
- **O que mostra:** "Esta parte do painel não está no seu acesso" com "Peça ao dono da loja para liberar a área em Equipe." (o aviso que já existe).
- **Botões, modais e avisos:** nenhum novo.
- **Estados visuais:** dono (abre); funcionário (aviso).
- **Tempo real:** não se aplica.
- **Backend:** pronto (na main): a API já recusa.
- **Fonte:** A8.
- **Pronto quando:**
  - [ ] Funcionário que digita `/dashboard/equipe` vê o aviso, não a página.
  - [ ] O dono continua abrindo todas.

#### PERM-06 · Início chama rotas de outras áreas
- **Tipo:** Adaptação proposta · **Prioridade:** P2 · **Publicado:** não feito (base na main)
- **Onde:** `inicio/hooks/useInicioData.ts` e os cartões do Início que usam esses dados.
- **O que fazer:** Só carregar o cartão quando o funcionário tem a área da rota.
- **Como funciona:** o Início pede `orders.awaitingPayments()` (área Pedidos) e `orders.list()` (Pedidos ou Mesas). Funcionário só com Relatórios recebe recusa nesses cartões.
- **O que mostra:** o cartão some ou mostra o estado de sem acesso, no padrão do Início.
- **Botões, modais e avisos:** nenhum.
- **Estados visuais:** com a área; sem a área.
- **Tempo real:** não se aplica.
- **Backend:** pronto (na main). Áreas por rota em `apps/api/src/lib/staffAreas.ts`.
- **Fonte:** A9.
- **Pronto quando:**
  - [ ] Funcionário só com Relatórios abre o Início sem nenhum erro de acesso.

### 12.3 Dependências do backend

| Item | Estado no backend |
|---|---|
| Gerente cancela e decide (D1); cozinha cancela antes do preparo (D2) | Pronto, só local (`actorOf` em `orders.module.ts`; `orderStateMachine.ts`). |
| Linha do tempo (`timeline`) no detalhe | Pronto, só local. |
| Ações novas gravadas na auditoria | Pronto, só local. |
| Matriz de permissões como fonte única no código | Não existe (P11, ficou para depois). A regra mora em `staffAreas.ts` e `orderStateMachine.ts`; `matriz.ts` é documentação. |
| A cozinha não pausar a loja | Não existe (P11, ficou para depois). |
| Funcionário sem função (PERM-04) | Aguarda o dono. |
| Lacunas da auditoria: convite, troca de senha, entrada, saída e cadastro não são registrados | Não feito (A23). |
| A8 e A9 (PERM-05, PERM-06) | Pronto: a API já recusa; falta a tela. |
| Código de segurança (A7) | Ver 9.3. |

### 12.4 Quem pode o quê hoje

Resumo de `apps/web/features/excecoes/matriz.ts`, conferido com o código local. Quando a matriz e o código divergem, vale o código (ver Dúvidas, **Dados desatualizados em /dev/excecoes**). "Gerente" = função Gerente escolhida. A tabela não tem "Atendente": essa função não existe (ver Dúvidas, **"Atendente"**).

| Ação | Dono | Gerente | Caixa | Garçom | Cozinha | Entregador | Cliente | Limite |
|---|---|---|---|---|---|---|---|---|
| Lançar pedido | Pode | Pode | Pode | Pode | Pode | Não | Pode | Cliente pela vitrine e pelo QR. |
| Avançar status | Pode | Pode | Pode | Pode | Pode | Não | Não | — |
| Desfazer o último passo | Pode | Com limite | Com limite | Com limite | Com limite | Não | Não | Equipe até 2 min. Dono sem prazo; depois de 2 min, com motivo. |
| Cancelar antes do preparo | Pode | Com limite | Com limite | Com limite | Com limite | Não | Com limite | Equipe só sem pagamento online. Cliente só Pendente, pela vitrine. |
| Cancelar em preparo, pronto ou saiu | Pode | Com limite | Pede | Pede | Pede | Não | Não | Gerente: menos pedido pago online. |
| Cancelar pedido pago online | Com limite | Não | Não | Não | Não | Não | Não | Só o dono, com código de segurança. |
| Pedir cancelamento | Aprova | Aprova | Pede | Pede | Pede | Não | Não | Um aberto por vez. |
| Cancelar ou acrescentar item | Pode | Pode | Com limite | Com limite | Com limite | Não | Não | Equipe cancela item só antes do preparo; acrescentar, qualquer um. Último item: cancelar o pedido. |
| Mudar pedido de mesa | Pode | Pode | Pode | Pode | Não | Não | Não | Ver módulo 10. |
| Juntar e separar mesas | Pode | Pode | Pode | Pode | Não | Não | Não | Ver módulo 10. |
| Trocar o garçom da mesa | Pode | Com limite | Com limite | Com limite | Não | Não | Não | Equipe só assume ou larga a própria mesa; só no Salão 3D. |
| Receber a mesa | Pode | Com limite | Com limite | Com limite | Não | Não | Não | Desconto até o % do dono; dinheiro exige caixa aberto. |
| Estornar recebimento | Com limite | Não | Não | Não | Não | Não | Não | Só o dono, com código e motivo. Ver módulo 10. |
| Desfazer entrega ou refazer prato | Com limite | Com limite | Não | Não | Não | Não | Não | Desfazer só nos primeiros 15 min, com motivo. Refazer com conta aberta. |
| Ocorrência de entrega | Pode | Pode | Pode | Pode | Pode | Pode | Não | — |
| Marcar esgotado | Pode | Pode | Pode | Pode | Pode | Não | Não | O estoque zerado também esgota sozinho (D4). |
| Reimprimir tíquete | Pode | Com limite | Com limite | Com limite | Com limite | Não | Não | Equipe até 24 h; até 10 vias; só no modo fila. |
| Abrir, fechar, sangria e suprimento | Pode | Pode | Pode | Não | Não | Não | Não | Diferença acima de R$ 5 exige motivo. |

**Legenda:** **Pode** = faz direto. **Com limite** = faz, com a restrição da última coluna. **Não** = bloqueado. **Pede** = não faz; pede a quem decide. **Aprova** = decide o pedido (cancela ou recusa). Áreas de cada função: Gerente, todas; Caixa, Caixa, Pedidos e Mesas; Garçom, Mesas e Pedidos; Cozinha, Pedidos e Estoque; Entregador, Entregas. Funcionário sem função tem todas as áreas, mas segue a coluna da equipe, não a do gerente.

---

## Dúvidas e inconsistências encontradas na auditoria

Pontos em que os documentos e o código não batem, ou em que a regra não foi definida. Nada disso virou tarefa: confirme com o dono antes.

### Dúvidas e inconsistências (módulos 1 a 3)

1. **Botão "Reservar mesa" no cardápio.** Os comentários da API (`apps/api/src/routes/reservations.ts` e `apps/api/src/plugins/menuRevalidation.ts`) falam no botão "do linktree e do cardápio", mas o web só o mostra nos links da loja e da mesa. Nenhum documento define o botão dentro do cardápio. Decidir se existe.
2. **"← Voltar" da reserva** vai sempre para os links da loja, mesmo quando o cliente veio pelos links da mesa (o código da mesa se perde no caminho de volta).
3. **Telefone da reserva** não usa a máscara nem as props do telefone do checkout (`PHONE_INPUT_PROPS`, `maskPhoneInput`; §3b e SSOT D9). O servidor confere com a mesma regra (`isValidBrPhone`) e recusa com "Confira os dados da reserva.", sem dizer qual campo (a tela não lê `fields`). Decidir se entra na revisão do CARD-03.
4. **Nome do cliente no QR.** Os fluxos marcam "Em parte" (opcional e pedido só no fim), mas não há definição do que deve mudar (pedir ao abrir o cardápio? obrigatório?).
5. **"Trocar QR" e a etiqueta NFC.** A confirmação diz que o QR e o link anteriores param de abrir o cardápio, mas não lembra que a etiqueta NFC precisa ser gravada de novo. Sem texto definido.
6. **Links da mesa com mesa desativada ou código trocado:** o aviso "Esta mesa está indisponível…" aparece, mas "Fazer pedido" e "Ver pratos em vídeo" continuam e levam à tela de erro do cardápio da mesa.
7. **Métricas do Reels:** na página Reels, a parte "na mesa: N pedidos" conta toques em pedir (`tableAdds`), não pedidos enviados; a parte geral chama o mesmo número de "toques em pedir". O "add" também conta quando o prato tem opções e o toque só abre o detalhe. Não existe métrica de pedido realmente enviado pelo Reels (o pedido não guarda essa origem). Decidir o texto e se a origem deve existir.
8. **"Ver em vídeo" na mesa** aparece com qualquer produto, mesmo sem vídeo publicado (o Reels mostra fotos), enquanto os links da mesa só mostram "Ver pratos em vídeo" com vídeo publicado.
9. **Pix pela chave sem comprovante (A2):** se o cliente sai da página antes de enviar o comprovante, não tem como voltar (o token do pedido só vive em memória, NG-16), e o pedido nem chega à loja nem expira. Não há definição de tela para esse caso. (O reenvio sem `proofRequired`, que piorava o quadro, foi corrigido em 16/12/2026.)
10. **Endereço da mesa em dois lugares:** a API monta `qrPath` (`/loja/${slug}/m/${token}` em `apps/api/src/routes/tables.ts`) e o web tem `tableMenuPath` em `features/loja/publicPaths.ts`, cujo comentário diz "um lugar só".
11. **Cabeçalho `Referrer-Policy: no-referrer`:** em `next.config.mjs` ele vale para `/loja/:slug/m/:token`, mas não para `/loja/:slug/m/:token/links`. Os links da mesa dependem só da meta `referrer` da página.
12. **Testes no Node 26:** sem `NODE_OPTIONS=--no-experimental-webstorage`, 25 testes de 8 arquivos falham por ambiente (`localStorage`/`sessionStorage` indefinidos), entre eles `MesaCardapioPage.test.tsx`, `ReservaForm.test.tsx` e `ReelEngagement.test.tsx`. Com a opção, a suíte inteira do web passou em 15/12/2026 (209 arquivos, 1753 testes). O §3q já registrava isso.
13. **§1 (cores) e §2 (textos de erro) do PARA-O-FRONTEND:** os subitens ainda estão escritos como proposta ("Sugestão", "Proposta para o web"), mas o cabeçalho e o código mostram aplicado (`shared/errors/catalogMessage.ts`; cores da vitrine em `--loja-*`). Nos módulos 1 a 3 não há nada a fazer; vale limpar o texto do documento.

### Dúvidas e inconsistências (módulos 4, 6 e 10)

- **Juntar, separar e lançar pedido só no Salão 3D (Premium).**
  - Mesas só mostra "Junta com X". "Novo pedido" (ver módulo 5) não lança em mesa. Sem o plano Premium, ninguém junta mesas nem lança pedido de mesa pelo painel.
  - Não há proposta para isso. O dono decide se Mesas ganha essas ações.
- **Juntar e separar sem motivo.** E19 cita desconto, juntar e separar. A P2 tratou só o desconto, e nenhuma proposta pede motivo para juntar ou separar.
- **Fuso da reserva.** A reserva criada no painel usa a hora do aparelho ("hora deste aparelho"). O pedido do cliente usa o fuso da loja (`docs/SSOT.md`). Com o aparelho em outro fuso, os horários não batem.
- **"Atendido" diferente.** No Salão, "Atendido" limpa o chamado de todas as mesas do grupo. No Modo garçom, limpa só a mesa do aviso. Falta definir qual vale.
- **Recebimento de mesas juntas.** O recebimento aparece só na mesa principal do grupo. Quem abre a outra mesa não vê o estorno.
- **Texto do limite do funcionário.** `staffLimits.ts` diz: "Criar mesas, mudar mesas e o QR é só com o dono". Isso pode ser lido como se "Mudar de mesa" fosse só do dono, mas o funcionário pode. O texto também não diz que o estorno é só do dono.
- **Cenário desatualizado.** `features/excecoes/cenarios.ts`, linha 54, ainda marca "Mesa errada" como "Falta", mas a P9 foi aplicada.
- **Conexões em dobro (A17).** Salão e Mesas agora abrem duas conexões de tempo real cada, porque a faixa "Prato pronto" assina à parte.
- **Nome do garçom.** Mesmo com GARCOM-03, `memberName` cai no começo do e-mail quando o funcionário não tem nome. A regra "nunca o e-mail" está escrita para o histórico do pedido (PARA-O-FRONTEND linha 192). Falta o dono dizer se vale para toda tela.
- **Código de segurança do estorno.** O código só é pedido com `MFA_ENFORCED` ligado (A7).
- **Funcionário sem função.** O PARA-O-FRONTEND diz que ele "aparece como Gerente" na tela Equipe. No código, o selo mostra "Funcionário"; é o "Mudar acesso" que abre com Gerente marcado. O sistema não o trata como gerente. Decisão pendente (PERM-04). Isso afeta GARCOM-05, MESA-08 e MESA-09.
- **Aceite dentro do Salão e em Mesas (SALAO-05 e MESA-05).** São controles novos nas suas telas, e a decisão é "só comportamento". Por isso estão como P3 até o dono decidir.

### Dúvidas e inconsistências (módulos 5, 7 e 8)

- **Aviso em dobro depois da junção com a main.** A main tem o aviso flutuante de tempo real (A16). O local tem as faixas do quadro e do Modo cozinha (P5, P13). Juntos, a diferença de caixa e a falha de impressão aparecem duas vezes em Pedidos (faixa e aviso). O aviso flutuante e o "Desfazer" usam a mesma classe e a mesma posição (`bottom: 88px`), então um cobre o outro. Decidir qual fica em cada tela.
- **Tempo real em conflito na junção.** O local acrescentou `watchConnection` ao `WebSocketRealtimeGateway` (faixa de conexão). A main reescreveu o mesmo arquivo para uma conexão por aba (A17), sem `watchConnection`. A junção precisa juntar os dois.
- **Download para quem não é dono.** O painel diz "quem não é dono também consegue baixar", mas a página Impressoras é só do dono: some do menu e, na main (A8), a rota também barra o funcionário.
- **D2 sem botão.** O dono decidiu que a cozinha cancela antes do preparo, mas o Modo cozinha não tem botão de cancelar. A cozinha cancela pelo quadro. Confirmar se basta.
- **"Ok, vi" vale só na aba.** Fica na memória da aba: recarregar a página traz de volta o cartão cancelado (até os 10 min). Confirmar se é o esperado.
- **Fila que não atualiza.** A E12 cita a fila parada e o cartão sem "não impresso". A P13 resolve a E12, mas a parte aplicada não cobre nenhum dos dois (viraram IMP-03 e BALCAO-04).
- **Painel de divergências.** O cenário 15 de `docs/AUDITORIA-EXCECOES.md` propõe "um painel do dia com as divergências abertas" (marcado "Falta"), sem proposta P nem dono. Não virou tarefa.
- **Venda por peso.** O Salão diz que "o peso se lança pela tela de Pedidos" (`features/salao/SalaoExtras.tsx` e PARA-O-FRONTEND 3g), mas o Novo pedido não tem campo de peso e o servidor recusa com `WEIGHT_REQUIRED` (BALCAO-09).
- **Pix pela chave no tíquete.** O ponto aberto da 3p (o tíquete mostra "A COBRAR" no Pix pela chave) continua sem decisão. É do programa da impressora, não do web.
- **Sinais no tempo do cartão.** O tempo do cartão da cozinha usa caracteres de texto (sinal de proibido e triângulo) em vez de `Icon`. Trocar é decisão do sócio.
- **`ping`.** Está no contrato (`WsServerMessage`, público "both"), mas nenhuma rota da API o publica.

### Dúvidas e inconsistências (módulos 9, 11 e 12)

1. **Funcionário sem função.** O PARA-O-FRONTEND diz que ele "aparece como Gerente" na tela Equipe. No código, o selo mostra "Funcionário" (`accessSummary`); é o "Mudar acesso" que abre com Gerente marcado, e salvar sem mexer o torna gerente. A decisão do dono segue pendente (PERM-04).
2. **Detalhe não recarrega com itens e total.** `detailRefreshKey` não inclui itens, total nem `payment.reconcileRequired`. Item cancelado ou acrescentado em outro aparelho não aparece no detalhe aberto até reabrir. Não há regra escrita: confirmar se entra na chave.
3. **Histórico sem "Pedir cancelamento".** `HistoricoPage.tsx` não passa `onRequestCancel` ao detalhe. Para a equipe, o pedido em preparo aberto pelo Histórico não mostra o "Cancelar" bloqueado nem o "Pedir cancelamento". A P7 cita só quadro, detalhe e Modo cozinha.
4. **Por que não aparece "Cancelar item".** Depois do preparo, a equipe não vê o botão nem a explicação: `itemEdit.block` traz só os bloqueios do pedido, não o de papel (`ITEM_CANCEL_FORBIDDEN`). Não há regra para esse aviso.
5. **Modo antigo de impressão e itens.** Cancelar item e acrescentar não mostram "Avise a cozinha" no LEGACY, ao contrário do cancelamento do pedido. E o sucesso do "Acrescentar" diz "sai um tíquete de alteração", o que não vale no LEGACY. O tíquete de alteração no LEGACY ficou para depois (P6). Falta definir o aviso.
6. **Item acrescentado no Modo cozinha.** O cartão não marca o item novo, e `GET /api/orders/kitchen` não traz `addedAt`. O cenário "Alterar na cozinha" (`cenarios.ts`) cita "Modo cozinha destaca ALTERADO", sem proposta que o cubra.
7. **Erros que pedem recarga.** `explainOrderError` não conhece os códigos novos (`CANCEL_REQUEST_*`, `ITEM_*`, `REMAKE_*`): mostra o texto e não recarrega o pedido. `RemakeAction.tsx` chama `FetchHttpClient` direto, fora do `OrdersGateway` e do `explainOrderError`. Confirmar se deve seguir o padrão das outras ações.
8. **Dados desatualizados em /dev/excecoes.** Em `matriz.ts`, "Desfazer" diz "Sem motivo" (a P2 pede motivo depois de 2 min, e a P10 pede na entrega). Em `ESTADOS`, Concluído diz "desfazer: Não" (a P10 permite em 15 min) e Cancelado fala em "pedido novo ligado ao antigo" (não existe). `cenarios.ts` e `docs/AUDITORIA-EXCECOES.md` ainda marcam "Falta" em itens já feitos: "Muda direto", "Tíquete de ALTERAÇÃO", "Pede o cancelamento" e "Mesa errada".
9. **Itens sem regra nos cenários.** "Aviso de possível duplicado", "Painel de divergências" e "Pedido de alteração: a cozinha aceita ou recusa" estão como "Falta" em `cenarios.ts`, sem proposta P. A Auditoria mostra só as últimas 200 ações, sem regra para ver mais. Nada disso virou tarefa.
10. **"Agendamento não atendido" (CANC-08).** Mostrar em todo pedido ou só no agendado? O pedido do quadro não traz marca de agendado; mostrar só no agendado exige um campo novo no backend.
11. **Quem corrige A8, A9, A12 e A15.** Resolvido: a PR #290 corrigiu os quatro (ver "Atualização" no início). São achados de `/plataforma/fluxos` em telas suas. Pela decisão do dono (nas suas telas, só comportamento), ficaram como tarefa sua. Confirmar se é você ou o lado backend.
12. **"Atendente".** Essa função não existe. Lido como Caixa no balcão (áreas Caixa, Pedidos e Mesas) ou Garçom no salão (Mesas e Pedidos). Confirmar com o dono.
13. **Faixa de decisão do gerente.** A faixa "N pedidos de cancelamento esperando sua decisão" conta todo pedido com `canDecideCancelRequest`. O gerente também conta os pagos online, que ele só pode recusar. Confirmar se esses entram na conta dele.
14. **Quem pediu não é avisado da recusa.** A recusa fica só na linha do tempo, e a faixa do cartão some. O campo diz "quem pediu vê", mas não há aviso a quem pediu.
15. **Textos de erro em rascunho.** Os códigos novos das fases 1 e 2 estão como rascunho (`e(...)`) no catálogo. A tela mostra a frase da API até a revisão. Falta definir quem revisa.

---

## Apêndice A. Eventos em tempo real

Contrato: `wsServerMessageSchema` em `packages/shared-types/src/index.ts`. O painel ouve em `/ws/panel`. Quem recebe:
- `print.available` e `ping` vão ao painel e ao programa da impressora.
- O resto vai só ao painel.
- `cashier.difference_over_tolerance`, `payment.refund_stuck` e `device.alert` de dinheiro (`DEVICE_ALERT_MONEY_CODES`) vão só ao dono (`apps/api/src/realtime/hub.ts`).

O local ainda abre uma conexão por assinatura; a main abre uma por aba (A17). As reações abaixo são do local (`teste/tudo-local`); "Main" marca o aviso flutuante (A16), que só está lá.

Filtro do quadro (`affectsBoard`, em `features/pedidos/hooks/usePedidos.ts`): `order.*`, `payment.*`, `table.*`, `print.printed` e o resync. Ele recarrega 300 ms depois do evento e vale para:
- o quadro;
- o Modo cozinha;
- o aviso "Prato pronto" (`useServe`, em Mesas e no Salão) e o Modo garçom.

Filtro da saúde da impressão (`affectsPrintHealth`): `print.*`, `device.*` e o resync. Ele refaz a faixa de impressão no quadro e no Modo cozinha.

| Evento | Quando o servidor manda (verificado) | Telas do web que reagem e como |
|---|---|---|
| `order.created` `{ orderId }` | Pedido criado (`orders.create.ts`); Pix online aprovado (`payments.service.ts`); comprovante do Pix pela chave libera o pedido (`orders.service.ts`); agendado liberado no horário (`jobs/scheduleRelease.ts`) | Recarregam: quadro, Modo cozinha, "Prato pronto", Modo garçom, Mesas, Salão (mesas), Agendados, Entregadores, Estoque |
| `order.updated` `{ orderId }` | Toda mudança de status, cancelamento, item, mudar de mesa, refazer, entregador, conta da mesa (`orders.service.ts`, `orders.items.ts`, `orders.tableMove.ts`, `orders.remake.ts`, `routes/deliveries.ts`, `routes/tables.ts`) | As mesmas telas de `order.created` |
| `order.cancel_notice` `{ orderId }` | Pedido cancelado que já tinha sido impresso (`orders.service.ts`) | Recarregam: quadro, Modo cozinha, "Prato pronto", Modo garçom, Mesas, Salão, Agendados. Entregadores e Estoque ignoram |
| `payment.refund_pending` `{ orderId }` | Estorno pedido ao provedor (`orders.service.ts`) | Quadro, Modo cozinha, "Prato pronto" e Modo garçom recarregam |
| `payment.refund_done` `{ orderId }` | Estorno confirmado (`orders.service.ts`) | Igual a `payment.refund_pending` |
| `payment.refund_stuck` `{ orderId }` (só dono) | Estorno que não fecha (`orders.service.ts`) | Igual a `payment.refund_pending`. Main: aviso "Um estorno travou e precisa da sua atenção" com "Ver pedidos" |
| `payment.reconcile_needed` `{ orderId }` | Divergência de pagamento: conciliação (`jobs/paymentReconcile.ts`), estorno (`orders.service.ts`), aviso do provedor com o pedido em outro estado (`payments.service.ts`) | Igual a `payment.refund_pending`; o detalhe mostra "Pagamento para conferir" ao recarregar. Main: aviso "Um pagamento precisa ser conferido" |
| `print.available` (painel e impressora) | Tíquete entrou na fila: pedido, item, mudar de mesa, refazer, aviso de cancelamento, agendado, Pix, 2ª via, comprovante, "Imprimir agora/de novo", teste | O programa da impressora busca tíquetes. Web: faixa de impressão refeita |
| `print.claimed` `{ jobId }` | Impressora pegou um tíquete (`printJobs.service.ts`) | Faixa de impressão refeita |
| `print.printed` `{ jobId, orderId? }` | Impressora confirmou o papel (`printJobs.service.ts`) | Quadro, Modo cozinha, "Prato pronto" e Modo garçom recarregam; faixa de impressão refeita |
| `print.job_failed` `{ jobId, code? }` | Impressora avisou falha, ou o tíquete esgotou as tentativas sem resposta da impressora (`printJobs.service.ts`) | Faixa de impressão refeita. Main: aviso "Um tíquete não imprimiu" com "Ver fila" |
| `print.stale` `{ count }` | Tíquetes viraram "aguardando retomada", na busca da impressora ou no resumo da fila (`printJobs.service.ts`) | Faixa de impressão refeita. Main: aviso "N tíquetes estão parados na fila de impressão" com "Ver fila" |
| `cashier.difference_over_tolerance` `{ sessionId }` (só dono) | Caixa fechado com diferença acima da tolerância (`routes/cashier.ts`) | Quadro: faixa do caixa até "Fechar". Main: aviso "O caixa fechou com diferença acima da tolerância" com "Ver caixa" |
| `device.alert` `{ code }` | Alerta do programa da impressora (`POST /api/device/alerts`) ou da vigia da fila (`jobs/queueWatch.ts`), gravado por `deviceAlerts.service.ts` | Faixa de impressão refeita. O painel de alertas em Impressoras não escuta: só atualiza ao abrir |
| `table.alert` `{ tableId, kind }` | Cliente do QR: "Chamar atendente" (`CALL_WAITER`), "Pedir a conta" (`ASK_BILL`), ou muitos pedidos pendentes na mesa (`BURST`) (`routes/tables.ts`) | Mesas: aviso "chamou o atendente", "pediu a conta" ou "tem vários pedidos pendentes" e recarga. Salão: recarrega as mesas. Quadro, Modo cozinha, "Prato pronto" e Modo garçom recarregam |
| `table.updated` `{ tableId }` | Mesa mudou: abrir, juntar, separar, receber, reserva, mudar de mesa (`routes/tables.ts`, `routes/reservations.ts`, `orders.tableMove.ts`) | Mesas e Salão (mesas) recarregam; com `tableId` `"*"`, o Salão recarrega a planta. Quadro, Modo cozinha, "Prato pronto" e Modo garçom recarregam |
| `stock.low` `{ ingredientId, kind }` | Insumo ficou baixo ou negativo: pedido criado, item acrescentado, passo do pedido, comprovante do Pix e movimentos de `routes/stock.ts` | Estoque recarrega. Nenhum aviso no quadro |
| `ping` (painel e impressora) | Nenhum publicador na API | Nenhuma tela reage |
| `realtime.resync` (só no web, não vem do servidor) | O web cria ao reconectar e a cada 30 s sem conexão | Todas as telas acima recarregam |
