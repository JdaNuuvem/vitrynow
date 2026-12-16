# Auditoria do sistema inteiro — 15/12/2026

Leitura do código de ponta a ponta (painel da loja, cardápio do cliente, pagamentos, impressão, integrações, plataforma, parceiros, acesso e landing), feita sobre o `main` (até o PR #280) mais os PRs #281 e #282 do sócio. **Nada foi alterado no comportamento do sistema**: os pontos de atenção são propostas.

## Onde ver

- **Fluxogramas interativos:** `/dev/fluxos` (só em desenvolvimento, ao lado de `/dev/design-system`). Cada caixa é um passo que existe no código; clicar mostra o que ela faz, o arquivo e os pontos de atenção daquele passo.
- **Fonte única dos dados:**
  - fluxos: `apps/web/features/fluxos/fluxos.ts`
  - pontos de atenção (34): `apps/web/features/fluxos/achados.ts`
  - Situação de cada achado (corrigido, em parte, proposta, adiado) também está lá.
  - Este documento não repete a lista para não ficar duas cópias; ela está na aba "Todos os achados".
- **Guarda:** `apps/web/features/fluxos/fluxos.test.ts` reprova se uma seta apontar para caixa inexistente, se duas caixas ocuparem o mesmo lugar, se um ponto citado não existir ou se um arquivo citado sumir do repositório.
- **Exceções da operação** (erros, cancelamentos, correções, quem pode o quê): auditoria à parte em `docs/AUDITORIA-EXCECOES.md` e na página `/dev/excecoes`.

## Fluxos documentados

0. **Restaurante: mesa até a cozinha** (roteiro do dono). É a primeira aba e mostra, passo a passo, o que já existe e o que existe em parte. Situação em 15/12/2026:
   - **Feito nesta data:**
     - links da mesa para o NFC (`/loja/<loja>/m/<código>/links`; em Mesas, "Copiar link do NFC");
     - Reels em tela cheia também no cardápio da mesa, com o pedido indo para a mesa;
     - métricas dos Reels (visualizações, até o fim, toques em pedir, parte "na mesa") na página Reels;
     - reserva pedida pelo cliente, confirmada ou recusada pela equipe em Salão 3D > Reservas.
   - **Decisões do dono:**
     - a avaliação no Google fica fora da plataforma;
     - a tela da cozinha é a tela de Pedidos, com o "Modo cozinha" dentro dela (Pedidos › Modo cozinha: aceitos e em preparo, letra grande, botão Pronto, som e tela cheia). Prato pronto avisa o garçom no Salão 3D e em Mesas ("Prato pronto para servir", com bipe e "Entregue na mesa") e no "Modo garçom" do celular (Mesas › Modo garçom: pratos prontos e mesas chamando, bipe, vibração, notificação do navegador e tela sempre acesa; sem push com o navegador fechado); o caminho inteiro está na aba "Restaurante: da chegada à entrega".
   - **Ainda em parte:**
     - o nome do cliente é opcional e só é pedido no fim;
     - o aceite não é feito dentro do Salão 3D.
1. Mapa do sistema (quem fala com quem)
2. Pedido no cardápio (do cardápio ao pedido criado)
3. Ciclo do pedido (status no painel)
4. Pagamento Pix (status do pagamento no Mercado Pago)
5. Impressão (do pedido ao tíquete)
6. Caixa (abrir, movimentar, fechar)
7. Mesa e QR (pedido pela mesa até a conta)
8. Acesso do lojista (cadastro, login, duas etapas, senha)
9. Plano e assinatura (teste, pagamento, consulta, suspensão)
10. Plataforma e parceiros (back-office, comissão, portal)
11. iFood e WhatsApp (pedidos de fora e avisos ao cliente)

## Visual

A página usa só o que o sócio já fez:
- o componente de fluxograma da Saúde do sistema (`features/plataforma/saude/FlowChart.tsx`, importado sem alteração);
- `PageHeading`, `Panel`, `Tabs`, `DataTable`, `StatusBadge` e `StateMessage`;
- os tokens de `tokens.css`.

O CSS próprio (`fluxos.css`) só arruma espaçamento e usa apenas tokens. Funciona nos temas claro e escuro e no celular.

## Prioridades sugeridas

As três de gravidade alta que foram conferidas no código:
- **A2:** Pix pela chave sem comprovante nunca expira e some das listas.
- **A3:** `notification_url` não é enviada ao Mercado Pago.
- **A7:** a confirmação por código só vale com `MFA_ENFORCED=true`. Conferir a variável em produção.

A **A1** (domínio próprio não fecha pedido) também é de gravidade alta, mas saiu só da leitura do código. Vale testar num domínio real antes de decidir.

## Limites desta auditoria

- Foi leitura de código. Os itens marcados "A confirmar" na página ainda precisam ser reproduzidos.
- A página roda só em desenvolvimento (`app/dev/layout.tsx`), igual ao catálogo do design system.
