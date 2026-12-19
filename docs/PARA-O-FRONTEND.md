# Para o frontend (apps/web) — leia ao receber esta atualização

**Para:** o agente/dev que cuida do `apps/web` (telas do sócio). **De:** o lado backend/infra. **Atualizado:** 25/11/2026.

**Regra combinada:** o backend não altera o que já existe no `apps/web`, EXCETO quando o dono do produto autoriza. Em 25/11 ele autorizou: sanitização dos campos (§3b), 3 telas corrigidas (§3b) e as cores do §1 — **tudo isso JÁ ESTÁ APLICADO no main**; revise e ajuste o visual se quiser.

## O QUE FICOU PARA VOCÊ (resumo)
1. ~~Tela nova: importação de produtos por planilha~~ — **FEITO** (§3c, PR #178).
2. **Ligar o catálogo de erros** (§2) — **textos revisados em 27/11/2026**: 240 aprovados (`ok`), 55 ficam com a frase da API (`api`, mais específica), 0 rascunhos (`docs/textos-de-erro-para-revisar.md`). **LIGADO em 27/11/2026 (autorizado):** `shared/errors/catalogMessage.ts` (+ teste) e `extractErrorMessage` em `core/http/FetchHttpClient.ts` consulta o catálogo pelo `code` antes de usar o texto da API. Ficou em `extractErrorMessage` (e não só em `toResult`) para valer também nos 5 lugares que a chamam direto (campanha, sangria, lucro, operação, relatórios). O 5xx genérico do Fastify continua com a frase padrão. Teste ajustado em `FetchHttpClient.test.ts` (STORE_UNAVAILABLE agora tem texto aprovado). Conferido no navegador: cadastro com e-mail já usado mostra "Este e-mail já tem cadastro. Entre com ele ou use outro." no lugar de "este e-mail já está cadastrado".
3. **z-index e breakpoints** (§3) — **APLICADO em 27/11/2026 (autorizado)**: revisar.
4. **Revisar o que foi aplicado nas suas telas**: §1 (cores), §3b (máscaras/limites e 3 telas).
5. ~~**iFood (§3t):** tela nova `/dashboard/conta/ifood` e 5 propostas para o card/detalhe do pedido e Minha loja.~~ **DESLIGADO em 16/12/2026** (decisão do dono): ver a seção "iFood desligado no produto" logo abaixo.
6. ~~Conferir se as telas criadas pelo backend seguem o seu padrão~~ — **CONFERIDO em 27/11/2026**: estoque/lucro, relatórios, salão, prato 3D, Reels, importação, equipe e caixa já usam `PageHeading`, `StateMessage` e `ds-button`. A exceção era `operacao/` (Mesas, Horários, QR da mesa), com um estilo de botão próprio (`.operacao button`, `operacao__primary`, `operacao__button`): **trocado** por `ds-button` / `--primary` / `--quiet` em `MesasPage.tsx`, `HorariosPage.tsx` e `TableQr.tsx`; `operacao.css` agora só estiliza botão SEM `ds-button`. `MesaCardapioPage` (tela do cliente, estilo da loja) não mudou. Espaçamento em px é o mesmo padrão das suas telas (catálogo, início), então ficou.

---

## Prato 3D em STAND-BY — 2 toques no existente (18/12/2026, a pedido do dono)

**Decisão do dono:** "vamos deixar a feature de prato 3D off por enquanto, em stand by". Nada foi apagado: tudo fica atrás de UMA chave, no mesmo padrão do iFood.

**Chave única:** `DISH3D_ENABLED` em `packages/shared-types/src/constants.ts` (hoje `false`). Web e API leem a MESMA constante. **Para religar:** trocar para `true`; menu, página, guia, checklist, planos e o "Ver em 3D" do cardápio voltam sozinhos, e os testes seguem a chave.

Arquivos do `apps/web` tocados (só uma condição pela chave; nenhum layout, CSS ou componente mudou):
1. `core/navigation/panelNavigation.ts` — o item "Pratos 3D" (Cardápio) só entra em `PANEL_ROUTES` com a chave ligada: some do menu, das abas, de "Todas as páginas" e da busca. Teste: `panelNavigation.test.ts` (índice de páginas ignora `/dashboard/pratos-3d` com a chave desligada + teste da chave).
2. `app/dashboard/pratos-3d/page.tsx` — com a chave desligada, o endereço antigo **redireciona para `/dashboard`**. A tela `features/pratos3d/` continua inteira.

**Sem mudança no web, porque vem da API:** o cardápio não mostra "Ver em 3D"/"Ver na mesa" (a API manda `model3dUrl: null` mesmo em prato publicado); a lista de planos e os recursos do plano não trazem `dish_3d` (o Premium mostra só o Salão 3D a mais); o guia de uso não tem o passo "Prato em 3D" (`ONBOARDING_GUIDE` em shared-types); o checklist não cobra a medida do 3D; as rotas do 3D e a compra de créditos respondem 503 `DISH3D_UNAVAILABLE`. **Ficou como está:** a concessão manual de créditos no back-office (só equipe da plataforma) e os rótulos da Auditoria (histórico).
## Robô de WhatsApp: tela e conexão refeitas (18/12/2026, a pedido do dono) — tela criada pelo backend
- **Segurança (API):** `GET /api/store/whatsapp/bot` **não devolve mais `pairing`** (URL do webhook + token GLOBAL da Evolution: qualquer dono de loja via o token de todas). A seção "Configuração técnica" saiu da tela; quem cuida do servidor configura pela própria API (o webhook é posto sozinho no `connect`).
- **Contrato novo de `connection`:** `{ state, number, connectedNumber, profileName, sameNumber }` — `connectedNumber`/`profileName` = o aparelho de fato conectado (só com `state: "open"`); `sameNumber: false` = conectaram um celular diferente do de Minha loja.
- **Conectar (`POST …/bot/connect`):** corpo opcional `{ method: "qrcode" | "code" }`. `code` devolve `pairingCode` (8 caracteres) para digitar no MESMO celular (WhatsApp ▸ Aparelhos conectados ▸ Conectar aparelho ▸ Conectar com número de telefone), usando o número de Minha loja; sem número: 400. Limite subiu de 3 para 10/min (o QR é renovado).
- **Desconectar (`POST …/bot/disconnect`):** também cancela uma conexão em andamento (`connecting`); `{ reset: true }` apaga a instância para "começar do zero". Auditoria nova: `whatsapp.disconnected`, `whatsapp.connect_canceled`, `whatsapp.connection_reset` (rótulos em `core/domain/auditLabels.ts`).
- **Tela (`features/conta/whatsapp/`):** `WhatsAppBotPage.tsx` reorganizada (conexão primeiro → modo teste → mensagens → teste de envio); NOVOS `BotConnectionPanel.tsx` (escolha QR × código, QR renovado a cada 30 s com contagem, espera de até 3 min com "Gerar de novo", Cancelar, confirmação na própria tela em vez de `window.confirm`, "Problemas para conectar?" com "Começar do zero") e `botModel.ts` (+ teste: badge, número "(21) 99999-9999", código "WZYE-H1YY"). Aviso quando o modo teste está ligado com o WhatsApp conectado. O teste de envio aceita "(21) 99999-9999" (põe o 55 sozinho). CSS só com tokens (`whatsapp-bot.css`).

## Programa de impressão: login pelo navegador (19/12/2026, a pedido do dono)
**Pedido do dono:** o lojista não digita mais o endereço do servidor; clica em "Entrar com a Vitry" no programa e autoriza no navegador, ou cola a chave do painel.
- **Tela NOVA** `/conectar-impressora` (`app/conectar-impressora/`, `features/impressoras/conectar/`): o programa abre com `?porta&estado&desafio&computador`; o dono vê a loja e o computador e clica em Autorizar; a tela volta para `http://127.0.0.1:<porta>/retorno`. Funcionário vê que só o dono autoriza; no limite do plano, escolhe qual impressora substituir. CSS só com tokens.
- **Toques no existente:**
  - `features/auth/hooks/useLogin.ts`: depois de entrar, vai para `takeReturnAfterLogin()` (NOVO, `features/auth/returnAfterLogin.ts`) em vez de sempre `/dashboard`. Só aceita `/conectar-impressora`, por 10 minutos, na mesma aba; sem isso, continua `/dashboard`.
  - `features/impressoras/components/PrintClientDownloadPanel.tsx`: saiu o "Endereço do servidor" com o botão Copiar; os passos falam em "Entrar com a Vitry". `ImpressorasPage.test.tsx` acompanha.
  - `core/gateways/DeviceTokensGateway.ts` e `http/HttpDeviceTokensGateway.ts`: método `authorizeLink`.
- **API nova:** `POST /api/device-tokens/link` (dono; `{ challenge, label?, replaceTokenId? }` ⇒ `{ code }`, vale 5 minutos, uma vez) e `POST /api/printer-link/exchange` (pública, usada pelo programa; `{ code, verifier }` ⇒ `{ token, storeName }`; erro 400 `PRINTER_LINK_INVALID`).
- **Endereço reservado:** `conectar-impressora` não pode ser endereço de loja (`RESERVED_SLUGS`).

## Robô de WhatsApp: conectar só por QR Code (19/12/2026, decisão do dono)
- **`BotConnectionPanel.tsx`:** saiu a opção "Usar código no celular"; ficou um botão só, "Escanear QR Code". A API continua aceitando `{ method: "code" }` em `POST …/bot/connect`, sem uso na tela.

## Robô de WhatsApp: aviso da Evolution API (19/12/2026, a pedido do dono) — NÃO REMOVER
- **`WhatsAppBotPage.tsx`:** linha discreta no rodapé, "O robô de WhatsApp utiliza a Evolution API". A licença da Evolution exige esse aviso visível no sistema; pode mudar o estilo, não pode tirar enquanto ela for o motor do robô.
- **Só backend:** o limite do webhook passou a ser por loja (120 mensagens/min); nada muda nas telas.

## Cobranças da PLATAFORMA agora pela AbacatePay (18/12/2026, decisão do dono) — nada quebra no web; 1 PROPOSTA
- **O que mudou (só backend):** a mensalidade do plano e a compra de créditos de Pratos 3D geram o Pix pela **AbacatePay** (antes: conta da plataforma no Mercado Pago). O **Mercado Pago** fica só para as LOJAS cobrarem os clientes (Pix e cartão no cardápio).
- **Contrato igual:** `POST /api/store/subscription/checkout` e `POST /api/store/credits/purchase` devolvem o mesmo `payment`/`purchase` (`pixQrCode` = copia e cola, `pixQrCodeBase64` = só o base64 da imagem, sem `data:`; `expiresAt`). O `PixCheckoutModal` e o `BuyCreditsDialog` funcionam sem mudança. Sem a chave da AbacatePay: 503 `PLATFORM_PIX_UNAVAILABLE` e `credits.packages: []`, como antes.
- **PROPOSTA (não aplicada):** `features/plataforma/cobranca/billingModel.ts:29` rotula todo pagamento automático como "Mercado Pago". Os novos são da AbacatePay; sugestão: "Pix automático" (vale para os antigos e os novos). Os textos "fora do Mercado Pago" em `ManualPaymentDialog.tsx` (comentário e linha 141) viram "fora do Pix automático". O comentário de `features/pratos3d/BuyCreditsDialog.tsx:12` ("quando o Mercado Pago confirma") vira "quando o Pix é confirmado".

## Cartão de crédito pelo site (Mercado Pago da loja) — APLICADO em 18/12/2026 (a pedido do dono)
- **Fluxo:** no checkout, o bloco "Pagar agora" ganha **Cartão de crédito pelo site** (só quando o cardápio diz `store.payment.cardAvailable: true`). O pedido é criado aguardando pagamento (como o Pix) e abre a tela NOVA `features/loja/components/CardPaymentScreen.tsx` com o formulário do Mercado Pago (Card Payment Brick, só crédito, até 12x). Aprovado ⇒ a tela de resultado de sempre ("O pagamento com cartão foi aprovado."); recusado ⇒ a frase do banco e um formulário novo (até 5 tentativas por pedido); em análise ⇒ "Estamos confirmando…" e o mesmo polling do Pix.
- **Arquivos NOVOS:** `CardPaymentScreen.tsx` (+ teste), `features/loja/mercadoPagoSdk.ts` (carrega `https://sdk.mercadopago.com/js/v2` só nessa tela).
- **Toques no existente:**
  - `checkoutForm.ts`: `CheckoutForm.payOnline?`, a opção nova em `PAYMENT_GROUPS` (`payOnline: true`), `isOptionSelected`, `paymentLabel(method, payOnline)`; `toPlaceOrderInput` manda `payOnline` só com CREDITO.
  - `CheckoutDrawer.tsx`: prop `cardAvailable`; as opções de cada bloco são filtradas (PIX por `pixAvailable`, cartão por `cardAvailable`); o rádio marca por método **e** `payOnline` (o crédito na entrega e o pelo site são opções diferentes); `CARD_UNAVAILABLE` esconde a opção, como o `PIX_UNAVAILABLE`.
  - `useOrderFlow.ts`: `placed.card` / `placed.cardProcessing` e `payCard()`; o aviso de "não feche a página" também vale com o cartão na tela.
  - `OrderResultScreen.tsx`: prop opcional `paidWithCard` (só troca a frase do pago).
  - `LojaPage.tsx`: mostra `CardPaymentScreen` enquanto o cartão não foi pago; passa `cardAvailable`.
  - Domínio/gateway: `CardPayment`, `CardPaymentRequest`, `isCardPayment`, `PaymentStatusResponse.paymentKind`, `PlaceOrderInput.payOnline`; `HttpStorefrontGateway.payOrderWithCard`.
  - `lib/securityHeaders.mjs`: opção `mercadoPago` (ligada no `next.config.mjs`) com hosts EXPLÍCITOS do Mercado Pago em script/connect/frame/style/font (`MERCADO_PAGO_ORIGINS`). **Conferir no teste com credenciais TEST-...**: host faltando aparece como "Refused to …" no console e o formulário não abre.
- **API:** `POST /stores/:slug/orders` aceita `payOnline: true` (só com `CREDITO`) e responde `payment: { kind: "CARD", publicKey, amountCents, expiresAt }`. `POST /stores/:slug/orders/:orderId/card-payment` (cabeçalho `x-order-token`) com `{ attemptId (uuid), token, paymentMethodId, issuerId?, installments, payer: { email, identification? } }` ⇒ 200 `{ result: "APPROVED" | "PENDING" }`; 402 `CARD_REJECTED` (frase do motivo + `details.attemptsLeft`); 409 `ORDER_NOT_PAYABLE` / `CARD_PAYMENT_IN_PROGRESS` / `CARD_UNAVAILABLE`; 422 `CARD_DATA_INVALID`; 429 `CARD_TOO_MANY_ATTEMPTS`; 502 `CARD_PAYMENT_FAILED`. `payment-status` ganhou `paymentKind`. No painel, o `payment` do pedido traz `kind: "CARD"`, `cardBrand`, `cardLastFour`, `installments`.
- **Propostas (NÃO aplicadas):** (1) no card/detalhe do pedido do painel, mostrar "Cartão online · visa final 4242 · 2x" quando `payment.kind === "CARD"` (hoje aparece só "Crédito", igual ao da maquininha); (2) em `paymentStatus.ts`, a frase do EXPIRADO fala em "PIX": para `paymentKind === "CARD"` usar "O tempo para pagar acabou e o pedido não foi concluído."

## Compra de créditos em Pratos 3D (Pix) e limite de 20.000 — APLICADO em 18/12/2026 (a pedido do dono)
- **O que mudou na tela (`features/pratos3d/`):** no quadro "Seus créditos" entra o botão **Comprar créditos** (e o aviso "Créditos insuficientes" ganha o mesmo botão e o texto "Compre créditos aqui mesmo, por Pix."). O botão abre `BuyCreditsDialog.tsx` (NOVO): os pacotes à venda, quantos pratos cada um dá e o preço; o pacote que passaria do saldo máximo fica desligado. "Pagar R$ X com Pix" gera o Pix, que abre na MESMA janela do Pix do plano (`PixCheckoutModal`); a confirmação é automática (consulta a cada 4 s, `useCreditPurchase.ts`, NOVO) e a lista recarrega com o saldo novo.
- **Sem pacotes configurados** (`CREDIT_PACKAGES` vazio no servidor), nada aparece: continua o "Fale com o suporte".
- **Toque no existente:** `planos/components/PixCheckoutModal.tsx` ganhou a prop opcional `doneMessage` (texto da confirmação); sem ela, o texto do plano é o mesmo de antes. `Pratos3dPage.tsx` importa `planos.css` (estilos da janela do Pix). CSS novo em `pratos3d.css` (`.pratos3d-buy*`), só com tokens.
- **API:** `GET /api/dish3d` agora manda em `credits` também `max` (20.000), `room` (quanto ainda cabe, contando os Pix em aberto) e `packages` (`{ credits, priceCents }[]`). `POST /api/store/credits/purchase { credits }` gera o Pix (201 `{ purchase }`); `GET /api/store/credits/purchases/:id` dá `{ status, credits, balance }`. Erros: `CREDIT_BALANCE_LIMIT` (409, a mensagem diz quanto ainda cabe), `CREDIT_PACKAGE_UNKNOWN` (422), `CREDIT_PURCHASE_UNAVAILABLE` (503), `CREDIT_PIX_FAILED` (502), `EMAIL_NOT_VERIFIED` (403).
- **Limites:** um lançamento no back-office vai até **20.000** créditos (antes 1.000) e o saldo de uma loja nunca passa de **20.000** (a concessão que passaria disso volta 409 `CREDIT_BALANCE_LIMIT`).

## Auditoria das telas em produção: 47 achados (17/12/2026) — API pronta, PROPOSTAS para o web

Os números BUG-0xx são os da auditoria. **Já aplicado neste PR** (só no que é do lado backend/infra): Salão 3D (adicionais no Adicionar pedido, "Mesa 1" sem repetir, campos da reserva com moldura), página `/loja/[slug]/reservar` (legível no tema escuro; abre no próximo dia possível) e a página nova `app/not-found.tsx` (404 em português, vale para o site todo).

### Campos e códigos novos da API
- `GET /stores/:slug/orders/:id/tracking` → `order` ganhou `totalCents` e `items: [{ name, quantity }]` (sem os cancelados). A `timeline` não traz mais etapa desfeita nem repetida.
- `GET …/my-orders` da mesa → cada pedido tem `cancelReason: { customerMessage } | null`.
- `POST /api/catalog/import/preview` → `totals.existing` = linhas que já existem no cardápio e não serão criadas.
- Códigos novos no catálogo de erros: `RESERVATION_IN_PAST` e `CUSTOM_DOMAIN_INVALID` (os dois vêm com `error` em texto).

### Propostas (NÃO aplicadas), por prioridade
**Média**
1. **BUG-004, carrinho some ao recarregar** (`features/loja/hooks/useCart.ts`): guardar `cart` em `sessionStorage` por loja; ao abrir, descartar linhas de produto que saiu do cardápio; limpar no `clear()`.
2. **BUG-012, acompanhamento some ao recarregar** (`useOrderHistory.ts`, `OrdersScreen.tsx`): `PlacedOrder` guarda só `code`; guardar também o `orderId` e, ao abrir Meus pedidos, ler o acompanhamento com o token do aparelho que já existe.
3. **BUG-013, total e itens antigos no cliente** (`OrderTrackingPanel.tsx`, `OrderResultScreen.tsx`): mostrar `order.totalCents` e `order.items` do acompanhamento em vez dos valores do envio.
4. **BUG-011, erro do troco fora da tela** (`CheckoutDrawer.tsx`): ao recusar o envio, levar o foco e a rolagem ao primeiro campo com erro (`FIELD_ID`).
5. **BUG-019, fechamento da mesa sem troco** (`TableCloseForm.tsx`): em Dinheiro, mostrar "Troco: R$ x" e avisar quando o valor recebido for menor que a conta.
6. **BUG-023, pedido pendente sem botão na conta** (`MesasPage.tsx`, aviso `account.pendingOrders`): listar o pedido com Aceitar e Recusar, ou pôr um link para ele em Pedidos.
7. **BUG-025, Meus pedidos da mesa parado** (`MesaCardapioPage.tsx`, leitura de `my-orders`): reler a cada 15 s com a aba visível e mostrar `cancelReason.customerMessage`.
8. **BUG-021, Mudar de mesa** (`MoveOrderDialog.tsx`): os botões de escolha herdam a largura de campo de texto da página Mesas; limitar a regra a campos de texto. Com `tables` vazio, dizer "Não há outra mesa ativa".
9. **BUG-041, passo 6 do cadastro**: mostra 18:00–23:00 como se estivesse salvo. Enquanto não houver grade, rotular como sugestão. (A API já não marca o passo como concluído só com o texto.)
10. **BUG-032, Lucro** (`features/estoque/LucroPage.tsx`): o topo soma pedidos concluídos e a margem por prato soma pedidos aceitos. Dizer isso na tela: "Inclui pedidos aceitos e ainda não concluídos". (A API já devolve margem `null` sem receita.)
11. **BUG-001, verificação do endereço lenta** (`/cadastro`): depois de 3 s, trocar o texto para "Ainda verificando…" e oferecer tentar de novo.

**Baixa**
12. **BUG-010**: `/login` com sessão ativa deve ir para `/dashboard`.
13. **BUG-015** (`OrderResultScreen.tsx`): esconder Cancelar pedido quando o acompanhamento não estiver mais em `PENDENTE`.
14. **BUG-017** (`ImportacaoPage.tsx:171`): mostrar `totals.existing` ("já existem") e tirar esse número das prontas.
15. **BUG-018** (`TableCloseForm.tsx`): o texto de `problem` só aparece ao enviar, e o botão fica apagado; mostrar o texto junto do campo.
16. **BUG-020** (`MesasPage.tsx:348`): depois de renomear, o título compara o nome velho da conta com o novo e vira "Mesas Mesa 1"; recarregar a conta ao renomear. Os avisos de sucesso aparecem fora da tela.
17. **BUG-033** (`FetchHttpClient.ts:29`): a mensagem mostra o nome interno do campo ("name: Preencha este campo."); mostrar só a mensagem quando não houver rótulo em português.
18. **BUG-034** (`ManualOrderPage.tsx`): com desconto, mostrar o total a pagar antes de confirmar.
19. **BUG-039** (`panelNavigation.ts:42`): acrescentar `"cupom"` às palavras-chave de Cupons.
20. **BUG-040** (`DeliveryZonesPage.tsx`): erro do bairro sem nome fica fora da vista; levar o foco ao campo.
21. **BUG-043** (`HealthPanels.tsx:45`): usar vírgula em "21,2 ms" e completar a frase "95% responderam em até x".
22. **BUG-044** (`FlowChart.tsx`): abrir com zoom mínimo legível (perto de 80%) e rolagem, em vez de caber tudo em 42%.
23. **BUG-046** (`StorePartnerPanel.tsx`): sem parceiros, dizer isso e apontar para a tela Parceiros.
24. **BUG-047** (`ManualPaymentDialog.tsx`): mostrar na revisão a observação e o novo vencimento.
25. **BUG-055** (`CheckoutDrawer.tsx`, `LojaPage.tsx`): **APLICADO a pedido do dono (17/12/2026).** A página guarda nome, telefone, bairro, endereço e horário enquanto estiver aberta; some ao concluir o pedido.
26. **BUG-052** (`mesa-cardapio.css`): **APLICADO a pedido do dono (17/12/2026).** O vídeo da mesa começa abaixo da faixa fixa (`--loja-ribbon-height`).
27. **BUG-053** (`EstoquePage.tsx`): **APLICADO a pedido do dono (17/12/2026).** `RecipesTab` recebe `version` e recarrega ao fechar a receita.
28. **BUG-051** (`SuspendedStoreBanner.tsx`, novo, montado no `DashboardShell.tsx`): **APLICADO a pedido do dono (17/12/2026).** A suspensão pela plataforma aparece em todas as telas; o Início segue com a `PlanStatusBanner`.
29. **BUG-049**: esconder do funcionário os atalhos e avisos de áreas que ele não tem (Cardápio na barra de baixo, Conectar Mercado Pago, Abrir o caixa, Mandar o link do cardápio).
30. **BUG-050**: a ajuda da Equipe diz que o funcionário usa caixa e produtos e que só o dono faz mesas, estoque e entregas. O acesso é por área de cada função; reescrever.
31. **BUG-054** (`Pratos3dPage.tsx`): sem `dish_3d` no plano, mostrar o painel "faz parte do plano Premium" (como no Salão 3D) no lugar do guia e da falha de carregamento.
32. **BUG-061** (`OrderCard.tsx`, `OrderDetailView.tsx`, `HistoricoPage.tsx`): **APLICADO a pedido do dono (17/12/2026).** O pedido de mesa mostra o nome dela. A API manda `tableLabel` ("Mesa 12", ou `null`) na lista, no detalhe e no histórico; sem o campo, segue "Mesa".
33. **BUG-062** (`MesasPage.tsx`, `TableCloseForm.tsx`): **APLICADO a pedido do dono (17/12/2026).** A recusa do servidor ao receber aparece junto do botão Receber (`serverError`), não mais no topo.
34. **BUG-063** (`TableCloseForm.tsx`): **APLICADO a pedido do dono (17/12/2026).** Desconto, troco e valor por pessoa usam a digitação dos outros campos de dinheiro (`moneyFieldValue`, de `shared/ui/MoneyInput.tsx`): 1000 = R$ 10,00.
35. **BUG-059** (`OnboardingPage.tsx`): **APLICADO a pedido do dono (17/12/2026).** "Confirme seu e-mail" só aparece para o dono.
36. **BUG-058** (`setupCheck.ts`, `SetupHints.tsx`, `useCatalogo.ts`): **APLICADO a pedido do dono (17/12/2026).** Os avisos releem ao mudar o catálogo. Outra tela que resolva um aviso pode chamar `refreshSetupCheck()`.
37. **BUG-060** (`StoreHeader.tsx`, `HorariosPage.tsx`): **APLICADO a pedido do dono (17/12/2026).** O garçom não pausa, fecha nem reabre a loja: a API recusa (`403 STORE_PAUSE_FORBIDDEN`) e os botões somem. Usar `useMayPauseStore()` (`core/session/staffFunction.tsx`) em qualquer botão novo de pausa. O "Modo ocupado" continua liberado.
38. **Modo garçom** (`GarcomPage.tsx`, novo `GarcomTables.tsx`, `Bottombar.tsx`): **APLICADO a pedido do dono (17/12/2026).** Lista de mesas com "Fazer pedido", "Assumir mesa" e "Largar mesa"; o dono escolhe o garçom de cada mesa. Na barra de baixo, "Cardápio" do garçom abre `/dashboard/mesas/garcom?pedido=escolher`, com a escolha da mesa.
39. **Novo pedido "Na mesa"** (`ManualOrderPage.tsx`, novo `useOrderTables.ts`): **APLICADO a pedido do dono (17/12/2026).** Envia `type: "MESA"` e `tableId`, sem cliente nem pagamento (a conta é paga no fechamento). Para o garçom já abre nessa opção. Garçom que lança em mesa sem garçom passa a atendê-la.
40. **Taxa dos garçons** (novo `/dashboard/garcons`, só dono; aba de Relatórios): **APLICADO a pedido do dono (17/12/2026).** `GET /api/reports/waiter-fees` e `PATCH /api/receipts/:id/waiter` (`userId` ou `null`). No fechamento (`TableCloseForm.tsx`, `waiterName`) aparece com quem fica a taxa. Mesa de outro garçom com conta aberta: `409 TABLE_HAS_WAITER`.
41. **Fila do Início** (`inicio/components/CurrentOrdersCard.tsx`): **APLICADO a pedido do dono (17/12/2026).** O pedido de mesa mostra o nome dela ("#0002 · Mesa 1"), como o quadro de Pedidos (resto do BUG-061, visto em produção). Usa o `tableLabel` do histórico; sem ele, segue "Mesa".
25. **Só visual:** BUG-007 (Agendados colado nas abas), BUG-008 (barra do pé cobre o botão do produto no computador), BUG-009 (contorno duplo na busca), BUG-016 (número do pedido quebra), BUG-022 (menu "…" espreme o botão principal), BUG-026 (faixa Prato pronto desalinhada).

**Aguarda decisão do dono:** BUG-035. `HorariosPage.tsx:220` diz "Continue recebendo pedidos", mas a regra atual do modo ocupado fecha a loja.

---

## Modalidades por loja (Entrega, Retirada, Mesa) — backend PRONTO, faltam as telas (17/12/2026, a pedido do dono)

**Pedido do dono:** cada loja usa só o que oferece (só entrega, só mesa, só retirada, duas ou as três), na mesma plataforma. Diagnóstico completo: `docs/ANALISE-MODALIDADES.md`. **Nada foi mexido no `apps/web`.**

**O que a API passou a entregar e a recusar:**
- `GET`/`POST /api/store/settings`: campo novo `tableEnabled` (a loja atende nas mesas) e `serviceModes`, a lista pronta (`["DELIVERY", "PICKUP", "TABLE"]`, só as ligadas). O `POST` aceita `tableEnabled`.
- Cardápio público (`store.serviceModes`) e `GET /api/tables` (`settings.tableEnabled`).
- Pedido novo de modalidade desligada: 409 `DELIVERY_DISABLED`, `PICKUP_DISABLED` ou `TABLE_DISABLED`. **Agora também no Novo pedido do painel e no Salão.** Exceção: venda no balcão (canal Balcão, Outro ou sem canal) sempre passa; telefone e WhatsApp contam como retirada.
- Mesa desligada: o QR abre o cardápio com `qr.orderingEnabled: false`, e "Chamar atendente"/"Pedir a conta" só funcionam enquanto a mesa tiver pedido em aberto. O pedido de reserva pelo link também desliga.
- Nomes e tipos: `SERVICE_MODES`, `SERVICE_MODE_INFO`, `serviceModesOf` em `@meucardapio/shared-types/constants`. Leia `serviceModes`; não recalcule a partir das chaves.

**Todas as lojas começam com Mesa ligada**, e hoje só a API desliga: sem a chave do item 1 o dono não tem como mudar.

**Proposta para o front (NÃO aplicada), na ordem de valor:**
1. `features/conta/components/StoreSettingsCard.tsx` + `contaForm.ts` + `core/domain/store.ts`: terceira chave, **"Atende nas mesas"** (`tableEnabled`), ao lado de "Aceita entrega" e "Aceita retirada".
2. `features/onboarding/comecar/steps.tsx` (passo "Como o pedido chega"): terceira opção "Mesa" e trocar a trava `!delivery && !pickup` por "nenhuma das três". Hoje a loja só de mesa não passa deste passo.
3. `features/loja/LojaPage.tsx`: sem `DELIVERY` nem `PICKUP` em `serviceModes`, mostrar o cardápio só para consulta ("Peça na mesa, pelo QR"), sem carrinho. Hoje o cliente monta o carrinho e só descobre no fechamento.
4. `core/navigation/panelNavigation.ts`: campo opcional `mode` na rota, filtrado em `availablePanelRoutes` como o `area`. `TABLE`: Mesas e QR, Salão 3D, Modo garçom. `DELIVERY`: Entregadores e Áreas de entrega. Com mesa aberta ou entrega em andamento, mantenha a página até terminar.
5. `features/pedidos/novo/ManualOrderPage.tsx`: "Entrega" só com `DELIVERY`; telefone e WhatsApp com "Retira no balcão" só com `PICKUP`.
6. `features/operacao/MesaCardapioPage.tsx`: tratar `TABLE_DISABLED` igual a `QR_ORDERING_DISABLED` (recarregar o cardápio).

## "O quanto você economizou ao usar a Vitry" — backend PRONTO, falta o card no Início (16/12/2026, a pedido do dono)

**Pedido do dono:** "colocar o quanto a pessoa economizou por utilizar o app fora do iFood: cada pedido feito, pegar o total do pedido, tirar 25%, somar o resultado de tudo e mostrar na dashboard como 'o quanto você economizou ao usar a Vitry'". **Nada foi mexido no `apps/web`:** a tela é sua.

**Rota:** `GET /api/reports/savings`. Só o **dono** (dinheiro, RN-R-06): STAFF recebe 403 e sem sessão 401. Não tem parâmetros. Resposta (tipo `VitrySavings`, exportado de `@meucardapio/shared-types`):
```json
{
  "commissionPercent": 25,
  "allTime":   { "orderCount": 4, "revenueCents": 16000, "savedCents": 4000, "since": "2026-11-06T15:20:00.000Z" },
  "thisMonth": { "orderCount": 3, "revenueCents": 15000, "savedCents": 3750, "from": "2026-12-01" }
}
```
- `savedCents` é o número do card (centavos; formate com `formatCents`). Use `allTime` como número principal; `thisMonth` serve de linha de apoio ("R$ 37,50 só este mês").
- `since` é a primeira venda que entrou na conta (null se a loja ainda não vendeu). `thisMonth.from` é o dia 1 do mês no fuso da loja.
- `commissionPercent` serve para o texto de rodapé ("considerando 25% de comissão do iFood"), sem fixar 25 no web. A regra mora em `packages/shared-types/src/savings.ts` (`IFOOD_COMMISSION_PERCENT`, `savedCentsFor`).

**Regra (igual à do relatório, API-21):** venda = pedido confirmado em diante, fora de "aguardando pagamento"; faturamento = total − gorjeta. Entram **entrega e retirada** (cardápio online, reels e pedido lançado no painel). Ficam de fora o pedido de **mesa** (o iFood não atende o salão) e o que **veio pelo iFood** (esse já pagou a comissão). Economia = 25% do faturamento somado.

**Proposta para o front (NÃO aplicada):**
1. `core/gateways/ReportsGateway.ts` + `HttpReportsGateway.ts`: `getSavings()` → `this.http.get<VitrySavings>("/api/reports/savings")`.
2. `features/inicio`: um card no padrão do `StatCard`, título **"O quanto você economizou ao usar a Vitry"**, valor `allTime.savedCents`, apoio `thisMonth.savedCents` e rodapé com `commissionPercent`. Só para o dono: o STAFF nem chama a rota. Respeitar o "esconder valores" (`useHiddenValues`), como os outros cards de dinheiro.
3. Loja sem vendas (`allTime.orderCount === 0`): mostrar R$ 0,00 ou esconder o card, à sua escolha.
## Mesa (QR/NFC): telefone opcional para promoções — 1 campo novo no existente (16/12/2026, a pedido do dono)

**Pedido do dono:** "ao colocar o nome, ele também pode colocar o número de telefone para receber promoções ou cupons; colocar o telefone é opcional."

Tela tocada: `features/operacao/MesaCardapioPage.tsx`, folha "Revisar pedido da mesa" (o único lugar onde o cliente da mesa põe o nome; o QR e o NFC abrem a mesma página).
1. Campo novo **"Seu telefone (opcional)"** logo abaixo de "Seu nome (opcional)", com os MESMOS componentes e classes do formulário (`loja__label`, `loja__field`), a máscara e os atributos do checkout (`maskPhoneInput` e `PHONE_INPUT_PROPS` de `shared/format/phone`) e a linha de ajuda `loja__hint` "Para receber promoções e cupons da loja. Deixe em branco se não quiser.". Nenhum CSS novo.
2. Envio: `customerPhone` vai no corpo do pedido só quando preenchido. Telefone incompleto não envia e mostra "Confira o telefone com DDD ou deixe o campo em branco." no aviso que a folha já tem.
3. Teste novo em `MesaCardapioPage.test.tsx`.

**API:** `createTableOrderSchema` aceita `customerPhone` (mesma regra do checkout). O pedido grava o telefone e `promoOptInAt` (data do consentimento; mandar o telefone é autorizar). O telefone **não** vai para o tíquete da cozinha, e o robô de WhatsApp continua sem avisar pedido de mesa. Anonimizar o cliente apaga o telefone e o consentimento juntos.

**Ainda não existe** uma lista de contatos para mandar as promoções: os telefones ficam gravados nos pedidos da mesa, com a data do consentimento. Se o dono quiser a lista, é tela NOVA.
## Salão 3D, etapa 3 (modo construção) — APLICADO em 16/12/2026 (a pedido do dono)
Tudo isto vale só dentro de **"Organizar salão"**: fora dele nada muda (arrastar a cena continua girando a câmera, clicar na mesa abre a mesa). Nada é gravado até **Salvar**; **Cancelar** volta ao que estava salvo.
- **Colisão** (`features/salao/construcao/collision.ts`, NOVO, funções puras): cada peça vira um retângulo girado (mesa com a área das cadeiras; parede, balcão, planta, porta) e a sobreposição é testada pelo método dos eixos separadores. A porta pode ficar na parede. A área das cadeiras de uma mesa não pode invadir a de outra mesa, exceto quando as duas estão juntas no mesmo grupo. Quando o lugar escolhido não serve, `freeSpot` procura o lugar livre mais perto, em anéis de 25 cm, até 8 m.
- **Arrastar:** enquanto arrasta, uma sombra no piso mostra a marca da peça: verde se cabe, vermelha com "Sem espaço aqui" se bate em algo, na cor da marca com "Solte para juntar" quando vai juntar mesas (CSS `.salao-ghost`, cores de `statusColor`, nada novo na paleta). Ao soltar onde não cabe, a peça vai para o lugar livre mais perto e aparece um aviso ("Perto demais da mesa X…", "Em cima do balcão não dá…").
- **Girar, duplicar, remover:** os botões que já existiam no painel lateral, mais **Duplicar** e **Remover** no painel do elemento. A cópia de um elemento cai ao lado, em lugar livre, e respeita o limite de elementos. Mesas não se duplicam nem se removem aqui: o aviso manda para a tela Mesas, que é onde elas são criadas.
- **Atalhos** (`construcao/shortcuts.ts`, NOVO): R gira (Shift+R para o outro lado), Delete/Backspace remove, Ctrl+D duplica, setas movem 25 cm (com Shift, 1 m), Ctrl+Z desfaz, Ctrl+Y ou Ctrl+Shift+Z refaz, Esc solta a seleção. As setas seguem a tela, não o mapa: a seta para cima afasta a peça da câmera, seja qual for o ângulo (vem de `CameraApi.azimuth()`, novo em `scene/CameraRig.tsx`). Os atalhos são ignorados enquanto se digita num campo ou com um diálogo aberto (`[role="dialog"][aria-modal="true"]`). Mover pelas setas não atravessa móvel: se bater, a peça fica e aparece o motivo. A dica dos atalhos aparece embaixo da barra de elementos e some em tela de toque.
- **Desfazer / Refazer** (`construcao/history.ts`, NOVO): botões no cabeçalho do modo organizar, até 60 passos. Toques seguidos no mesmo controle (girar várias vezes, digitar os lugares) contam como um passo só. Juntar ou separar mesas grava na hora na API, então isso **zera o histórico** (não dá para desfazer o que já foi salvo). Salvar e Cancelar também zeram. Depois de desfazer, a mesa continua selecionada.
- **Operação continua visível:** no modo organizar o aviso de mesa chamando e o HUD agora ficam na tela (antes o HUD sumia). As figuras continuam escondidas enquanto se organiza.
- Mudanças em `scene/SalaoCanvas.tsx` (props novas `onDragStart`, `onDropElement`, `cameraRef`; componente `DragGhost`), `SalaoPage.tsx` e `salao.css` (`.salao-ghost`, `.salao__hint`). Nenhuma rota nova na API.
- Testes: `construcao/construcao.test.ts` (colisão, lugar livre, mesas do mesmo grupo, histórico com agrupamento de passos e atalhos pela direção da câmera).

---

## Salão 3D, etapa 2 (figuras, HUD e tempo médio) — APLICADO em 16/12/2026 (a pedido do dono)
Decisões do dono: figuras feitas em código (estilizadas, sem modelo baixado) e **animação só de evento real**; incluir o tempo médio de atendimento.
- **Figuras** (`features/salao/scene/People.tsx`, NOVO): clientes e garçons desenhados com `InstancedMesh` (uma chamada de desenho por parte do corpo para todas as figuras). Cores de roupa, pele e cabelo geradas em HSL no código (nenhuma cor nova na paleta). Somem no modo "Organizar salão".
- **O que aparece** (`sim/crowd.ts`, NOVO, função pura): clientes só em mesa ocupada, aguardando, chamando ou pedindo a conta. A quantidade é a de pessoas informadas (sem número, 1). Comem quando a conta já tem prato entregue; quem chamou o garçom acena; quem pediu a conta levanta a mão. Garçom: uma figura por tarefa real (chamou, pediu a conta, prato pronto); os garçons atribuídos às mesas esperam no balcão. Pratos prontos aparecem no balcão. **Sem fila na entrada** (a chegada não é registrada no sistema).
- **Movimento** (`sim/agents.ts` + `sim/navGrid.ts`, NOVOS): na primeira carga todos já aparecem no lugar (nada de chegada inventada). Depois: cliente novo entra pela porta e senta; mesa recebida, o cliente levanta, sai e some; prato pronto, o garçom passa no balcão, pega o prato e leva à mesa, e volta quando o pedido é entregue. O caminho é calculado em grade com A* e desvia de mesas, cadeiras, balcões, plantas, paredes e do vão do U: **ninguém atravessa móvel**. O tempo de cada quadro (delta-time) entra no cálculo. Parada, a cena não redesenha; gestos contínuos (comer, acenar) redesenham a ~8 quadros/s. Com `prefers-reduced-motion`, tudo aparece direto no lugar, sem gesto.
- **HUD** (`features/salao/SalaoHud.tsx`, NOVO; CSS `.salao-hud*`): indicadores em cima da cena: quem está chamando (primeiro), ocupação (mesas e %), pessoas, na cozinha, prontos, preparo médio e serviço médio de hoje. Some no modo organizar. No celular vira uma linha que rola de lado.
- **API nova:** `GET /api/tables/service-time` (painel; área Mesas da equipe) devolve `{ since, prepAvgSeconds, prepCount, serveAvgSeconds, serveCount }` de HOJE no fuso da loja. Considera pedidos de mesa não cancelados. Preparo = do aceite até ficar pronto; serviço = do pedido até a entrega. Marcos e tipo em `shared-types` (`SERVICE_TIME_MARKS`, `ServiceTimeSummary`). O HUD recarrega no máximo a cada 20 s.
- Testes: `sim/sim.test.ts` (caminho sem atravessar móvel, quem aparece, primeira carga sem caminhada, entrar/sentar/sair, ciclo do prato pronto), `SalaoHud.test.ts`, `apps/api/tests/service-time.test.ts`.

---

## Salão 3D, etapa 1 (câmera, seleção, status) — APLICADO em 16/12/2026 (a pedido do dono: "evolução do Salão 3D")
O Salão 3D é tela criada pelo lado backend; o dono pediu que ela evolua para uma visão de gestão "tipo jogo". Esta é a 1ª etapa (cena, câmera, seleção e interação com mesas). Personagens, modo construção e HUD de gestão vêm nas próximas etapas.
- **Câmera** (`features/salao/scene/CameraRig.tsx`, NOVO): troca o `OrbitControls` por `CameraControls` do drei (já instalado; sem dependência nova). Abre em visão isométrica, com transição suave; limites de inclinação, distância e área (o alvo não sai do salão). Tocar numa mesa leva a câmera até ela. Botões no canto da cena: girar ±45°, visão geral, aproximar e afastar. Respeita `prefers-reduced-motion` (sem animação).
- **Seleção**: passar o mouse destaca a mesa (contorno de luz quente, cursor de mão); a selecionada ganha contorno na cor da marca (`Outlines` do drei, espessura em pixels).
- **Status sem depender de cor** (`scene/statusIcons.tsx`, NOVO): a etiqueta da mesa tem ícone por status. Ficou **compacta** (ícone + número + tempo) e mostra o texto completo ao passar o mouse ou selecionar.
- **Etapa da cozinha na mesa** (dado real): `GET /api/tables` agora manda `kitchen: { CONFIRMADO, EM_PREPARO, PRONTO }` por mesa (pedidos da conta ainda não recebida). A mesa ocupada mostra "Na cozinha" ou "Em preparo"; prato pronto sem entregar ganha a plaquinha verde "Pronto". Regra e textos em `shared-types` (`tableKitchenStage`, `TABLE_KITCHEN_LABEL`). O status da mesa não mudou.
- **Painel da mesa**: cada pedido da conta mostra a etapa (mesmo texto do 3D; os outros status com `statusLabel`).
- **Correção**: com "Organizar salão" aberto, um pedido de reserva do cliente ou a volta da conexão recarregavam a planta e **apagavam paredes, balcões e formato ainda não salvos**. Agora a recarga respeita a edição (teste `useSalaoFloor.test.tsx`).
- CSS novo em `salao.css`: `.salao-view`, `.salao-camera`, `.salao-ready`, `.salao-tag__icon`, `.salao-tag--hover`, `.salao-tag__soft` (o antigo `.salao-tag__dot` virou `.salao-tag__icon`).

---

## iFood desligado no produto — 3 toques no existente (16/12/2026, a pedido do dono)

**Decisão do dono:** "Vamos tirar a integração com o iFood da nossa plataforma; isso vai ficar para o futuro. Tire visualmente." O código da integração **não foi apagado**: tudo fica atrás de UMA chave.

**Chave única:** `IFOOD_ENABLED` em `packages/shared-types/src/constants.ts` (hoje `false`). Web e API leem a MESMA constante (não há env nem flag separada do web: `docs/SSOT.md` §2). **Para religar:** trocar para `true` e configurar `IFOOD_CLIENT_ID`/`IFOOD_CLIENT_SECRET` na API; menu, Minha loja, página e Saúde voltam sozinhos, e os testes seguem a chave (não precisam mudar).

Telas/arquivos do `apps/web` tocados (só uma condição pela chave; nenhum layout, CSS ou componente mudou):
1. `core/navigation/panelNavigation.ts` — o item "iFood" de "Minha loja" só entra em `PANEL_ROUTES` com a chave ligada. Por quê: some do menu, das abas, de "Todas as páginas" e da busca de uma vez (todos leem a mesma lista). Teste: `panelNavigation.test.ts` (o índice de páginas ignora `/dashboard/conta/ifood` com a chave desligada + teste novo da chave).
2. `features/conta/ContaPage.tsx` — o atalho "iFood — Receber os pedidos do iFood no painel" (só do dono) só aparece com a chave ligada.
3. `app/dashboard/conta/ifood/page.tsx` — com a chave desligada, o endereço antigo **redireciona para `/dashboard/conta`** (Minha loja). A tela `features/conta/ifood/IfoodPage.tsx` continua inteira, sem mudança.

**O que NÃO mudou (de propósito):** em Pedidos, o selo "iFood #1234", o prazo de aceite (`OrderCard`), o bloco "Pagamento e cupons do iFood" (`OrderDetailView`) e o aviso de cancelamento pedido ao iFood (`usePedidos`) aparecem **só em pedidos que vieram do iFood**; com a integração desligada não entram pedidos novos de lá, e os antigos continuam mostrando a origem certa. Rótulos da Auditoria (`auditLabels.ts`) ficam pelo histórico. Não há filtro de origem iFood em Pedidos nem menção ao iFood em Planos.

**Saúde da plataforma (`features/plataforma/saude`):** sem mudança no web. O passo "Pedido do iFood" do caminho do pedido vem da API (`apps/api/src/lib/health/orderFlow.ts`), que não o manda mais com a chave desligada; os jobs `ifood.poll`/`ifood.sync` não são registrados, então também não aparecem na lista de trabalhos automáticos.

**Fora do web:** API — `ifoodConfig()` devolve `null` com a chave desligada (rotas `/api/store/ifood` respondem `available: false`/503 `IFOOD_UNAVAILABLE`, como antes sem credenciais); `registeredJobs` sem os 2 jobs do iFood. Landing — o item "iFood" saiu do menu da demonstração (`apps/landing/site/demo/painel.html`, bundle estático). `apps/web/features/fluxos` (lista de achados) não foi tocado: outra frente cuida.

## Achados de auditoria A7, A20, A23, A33, A34 e A1: lado API pronto, PROPOSTAS para o web (15/12/2026)

1. **Auditoria (A23): rótulos novos. APLICADO neste PR em `core/domain/auditLabels.ts` (só rótulos, sem tela).** A API passou a gravar 6 ações; proposta para `AUDIT_ACTION_LABELS` (`core/domain/auditLabels.ts`):
   - `"store.register": "criou a loja (cadastro)"`
   - `"auth.login": "entrou no painel"`
   - `"auth.logout": "saiu do painel"`
   - `"auth.logout_all": "saiu de todos os aparelhos"`
   - `"user.invite": "convidou alguém para a equipe"`
   - `"user.password_changed": "trocou a senha"`
2. **Faixa do plano (A20).** `GET /api/store/subscription` → `subscription` ganhou `reason` (`trial` | `trial_expired` | `active` | `canceled_until` | `paid_expired`) e `platformSuspended` (boolean). Proposta: "Seu teste grátis terminou" só com `reason === "trial_expired"`; `paid_expired` → "Sua assinatura venceu"; `canceled_until` → aviso "Assinatura cancelada: vale até `currentPeriodEnd`"; consulta x suspensão pelo `phase` (`READ_ONLY` x `SUSPENDED`); `platformSuspended` → faixa própria "Loja suspensa pela plataforma, fale com o suporte" (não é falta de pagamento). `state` continua igual (compatível).
3. **Código por e-mail que não saiu (A34).** `POST /api/mfa/challenge`, `/api/platform/auth/login`, `/api/platform/mfa/challenge` e `/api/partner/auth/login` agora respondem **503 `EMAIL_NOT_SENT`** (já no catálogo) quando o e-mail não saiu, em vez de 201/202. Proposta: mostrar o texto do catálogo e não abrir a caixa de "digite o código".
4. **Confirmação por código (A7).** Com o e-mail configurado (RESEND_API_KEY) a confirmação liga sozinha: estorno, troca de senha, remover usuário, cancelar assinatura e conectar pagamento passam a responder 403 `MFA_REQUIRED` sem o cabeçalho `x-mfa-challenge`. O web já trata `MFA_REQUIRED`? **Conferido em 16/12/2026: sim.** Todas as rotas com `requireMfa`/`mfaProofAccepted` passam por `runProtected` (SecurityConfirmProvider): troca de senha, remover usuário, cancelar assinatura, conectar/desconectar pagamento, criar/revogar token de impressora, estornos (pedido, mesa, recebimento), exportar/anonimizar cliente. `invite_owner` não tem tela (o web não convida dono). Ligar o e-mail não exige mudança no web. Saúde da plataforma: alerta novo `mfa-off` (aparece na lista de alertas, sem mudança de tela).
5. **Loja suspensa (A33).** Com a loja suspensa pela plataforma, a API agora aceita: pagar o plano (`/api/store/subscription/checkout`), trocar a senha (com `/api/mfa/*`) e "sair de todos os aparelhos". Proposta: deixar esses 3 botões ativos na faixa de suspensão. **APLICADO em 16/12/2026 (só comportamento e texto):** o painel não tinha faixa nenhuma para essa suspensão (nem lia `platformSuspended`). Agora `usePlanStatus` leva `platformSuspended` de `GET /api/store/subscription` e a faixa do plano que já existe (`features/planos/planBanner.ts`, mesmo componente, mesmas cores de erro e o mesmo link "Ver planos") aparece com a frase `PLATFORM_SUSPENDED_MESSAGE`, antes das frases do plano. Os 3 botões não estavam desligados no web: era a API que recusava, e desde o PR 291 ela aceita. Sugestão para o sócio, se quiser: um atalho para Conta (senha e sessões) na faixa.
6. **Domínio próprio (A1).** A API aceita no CORS o domínio próprio VERIFICADO (e `<slug>.PLATFORM_SUBDOMAIN_BASE`) nas rotas públicas `/stores/:slug/...` da MESMA loja. ~~Falta no web: traduzir o host do domínio próprio para o slug~~ **FEITO em 16/12/2026 (lado backend/infra, sem tela):** `apps/web/middleware.ts` (novo) + `core/routing/customDomain.ts` + `lib/storeHost.ts`. Só age quando o Caddy marca a requisição como domínio próprio (`x-vitry-site: dominio-proprio`); no site da plataforma e no dev nada muda. No domínio próprio a raiz é o cardápio, `/loja/<slug>/...` da mesma loja continua (pedido, mesa, links) e o resto (painel, login, plataforma, parceiro, outras lojas) é 404. Detalhes e o que configurar: `docs/RUNBOOK-infra.md` §8c. Também mudou, sem efeito visual: `lib/serverMenu.ts` passou a importar o acesso interno à API de `lib/internalApi.ts` (mesmas funções, reexportadas) e a CSP aceita a origem da API em `media-src` (vídeos no domínio próprio).
   - **PROPOSTA (não aplicada) para `features/conta/dominios/DomainsPage.tsx`:** o passo "crie um registro CNAME … apontando para …" (`PointingStep`) só aparece quando `payload.platform` vem preenchido, e em produção ele vem `null` (não há subdomínio por loja), então o dono não vê para onde apontar o domínio. A API agora devolve `dnsTarget` (host do app, ex. `app.vitryfood.com.br`) em `GET /api/store/domains`. Sugestão: `const platformHost = payload?.dnsTarget ?? (payload?.platform ? hostOf(payload.platform.url) : null);` (e `dnsTarget?: string | null` no tipo `DomainsPayload`). Opcional: para domínio raiz (sem subdomínio, ex. `sualoja.com.br`), dizer que o CNAME não vale e que é preciso um registro A para o IP do servidor. Com o domínio `VERIFIED`, mostrar o link `https://<host>/` ("Abrir pelo seu domínio").
## Achados da auditoria (A8–A28): correções de COMPORTAMENTO no web (15/12/2026, autorizado pelo dono) — sem mudar o visual

Regra: só lógica, mensagens, regras e permissões; mesmas cores, componentes e CSS. Lista oficial em `features/fluxos/achados.ts`.

- **A8 (guarda de rota):** `core/navigation/panelNavigation.ts` ganhou `panelRouteBlock(pathname, role, areas)`, a MESMA regra do menu (página só do dono, privacidade e campanha só do dono, áreas da equipe), valendo também em subpáginas. `features/shell/StaffAreaGuard.tsx` passou a usá-la: funcionário que digita `/dashboard/equipe` vê o `StateMessage` "sem acesso" que já existia (com a frase "Esta página é só do dono da loja." no lugar de "peça para liberar a área").
- **A9 (Início):** `features/inicio/hooks/useInicioData.ts` recebe o acesso (`InicioPage.tsx` passa `useCurrentAccess()`): Pix pendentes só para quem tem Pedidos, a lista do kanban (legado) só para Pedidos ou Mesas, e nada é pedido antes de saber quem é. Sem a área, o cartão mostra o mesmo "Acesso indisponível para esta conta." de antes, sem chamar a API. `promoCards.test.tsx` passou a simular o acesso.
- **A10 (Mesas):** `features/operacao/MesasPage.tsx` mostra "Aceitar pedido" (`ds-button ds-button--primary`, já usado na tela) em cada pedido PENDENTE da conta da mesa; usa `orders.transition(id, "CONFIRMADO")` do gateway existente (`features/operacao/tableAccept.ts`). **Depende da API** liberar a transição para quem só tem a área Mesas (outra frente); até lá, a recusa aparece na mensagem de erro da tela.
- **A12 (estorno encerrado):** `features/pedidos/orderActions.ts` `isRefundPending` respeita `payment.refundAbandoned` (a API já manda) e usa `refundPending` quando vier; o status sozinho só vale para API antiga. Tipo `OrderPayment.refundAbandoned` em `core/domain/orders.ts`. Obs.: o `blocked: REFUND_PENDING` que a API calcula (`orderStateMachine.ts`) ainda olha só o status: ajuste do lado da API.
- **A15:** `features/pedidos/cancelReasons.ts` ganhou "Agendamento não atendido" (`AGENDAMENTO_NAO_ATENDIDO`, aceito pela API), com a frase ao cliente lida do catálogo único (`catalogMessage`). A API não manda `scheduledFor` no pedido do kanban, então o motivo aparece para todo pedido (proposta: a API marcar o agendado para a tela filtrar).
- **A16 (avisos em tempo real):** componente novo `features/shell/realtimeNotices/RealtimeNotices.tsx` (montado em `features/shell/DashboardShell.tsx`) mostra falha de impressão, tíquetes parados, diferença de caixa, estorno travado e conciliação com o MESMO toast do "Desfazer" (`pedidos-toast` de `pedidos-acoes.css`), com o botão que leva à página onde resolver. Só aparece se a pessoa pode abrir essa página (regra do A8). `RealtimeEvent` (`core/gateways/RealtimeGateway.ts`) ganhou os campos opcionais `orderId`, `jobId`, `sessionId`, `code`, `count`.
- **A17 (uma conexão por aba):** `core/gateways/http/WebSocketRealtimeGateway.ts` abre UM WebSocket por instância (uma por aba, criada em `createHttpPanelServices`) e reparte os eventos a todas as assinaturas; fecha quando a última sai. Interface igual; reconexão, RESYNC e "aba visível" iguais. Testes novos no `.test.ts` existente.
- **A19 (login):** `features/auth/loginErrors.ts` (novo) + `features/auth/hooks/useLogin.ts`: só 401/400 vira "E-mail ou senha inválidos."; 5xx/servidor ocupado/sem rede dizem que o servidor não respondeu (catálogo `SERVER_BUSY` quando vier); 429 usa o texto do bloqueio. Na segunda etapa, código trancado (`TWO_FACTOR_LOCKED`) ou vencido volta para a senha, também ao pedir reenvio (antes só o vencido voltava). Erros de rede não deixam o botão preso em "carregando".
- **A20 (faixa do plano):** `features/planos/usePlanStatus.tsx` junta ao resumo (`/api/store/plan`) o detalhe que a API JÁ devolve em `/api/store/subscription` (estado, fim do período, fase). `features/planos/planBanner.ts`: paga vencida = "Sua assinatura venceu", paga terminada = "Sua assinatura terminou", teste = "Seu teste grátis terminou", cancelada no período = aviso "Sua assinatura foi cancelada e termina em N dias" (antes não aparecia), e a fase acrescenta "A loja está só para consulta" / "A loja está suspensa". Sem o detalhe (falha na leitura), a faixa diz só "Seu plano venceu". `PlanStatusBanner.tsx` usa `shouldShowPlanBanner`. Mesmas classes `plan-banner--*`. **Proposta para a API:** devolver o estado detalhado e a fase em `/api/store/plan` para evitar a segunda chamada.
- **A25 (indicação do parceiro):** a validade de 30 dias já existia; agora `clearPartnerReferral()` (`features/auth/partnerReferral.ts`) apaga a indicação quando o cadastro conclui (`features/auth/RegisterPage.tsx`).
- **A28 (checkout):** `features/loja/checkoutErrors.ts` (novo) + `features/loja/components/CheckoutDrawer.tsx`: cupom recusado é reconhecido pelo código `COUPON_*` quando a API manda (o texto "cupom" continua como reserva); erro de validação "campo: mensagem" mostra o nome em português ("Telefone: …") ou só a mensagem, nunca `customerPhone`. **Depende da API** mandar `code` nos erros de cupom e validação (outra frente).

### Propostas (NÃO aplicadas)
- **A18 — mesmo conceito com nomes diferentes:** unificar os rótulos numa fonte só (`core/domain/orderLabels.ts`) e usar nos dois lugares: "Aceitos" (coluna em `features/pedidos/kanban.ts`) × "Confirmado" (status) → sugerimos **"Aceito"** nos dois; "Em entrega" × "Saiu para entrega" → **"Saiu para entrega"**; "Retirada" × "Balcão" → **"Retirada"** para o tipo do pedido (balcão é onde se pede, não como recebe); "Entrada/Saída" × "Suprimento/Sangria" no caixa (`features/caixa`) → **"Entrada (suprimento)" / "Saída (sangria)"** no primeiro uso e o termo curto depois. Decisão de texto do sócio.
- **A26 — landing não capta contato:** "Pedir cotação" e "Quero ser parceiro" em `apps/landing/site` (`vitry.js:317-346`) são simulação e os preços estão fixos no HTML. Precisa de um **endpoint público de captação** na API (ex.: `POST /api/public/leads` com nome, contato, tipo cotação/parceiro, limite por IP e captcha) e de ler os preços de `GET /api/plans`. Nada foi mudado na landing.
## Achados de pagamentos/pedidos (A2, A3, A4, A21, A22, A27, A28, A29) — só API; PROPOSTAS para o web (15/12/2026)

Nada foi alterado no `apps/web`. O que mudou na API e o que o web pode aproveitar:
- **A2 — Pix pela chave sem comprovante:** agora expira em 30 min (cancelado pelo sistema, `PAGAMENTO_NAO_APROVADO`) e aparece em `GET /api/orders/awaiting-payment` com `expiresAt`/`secondsLeft`. A resposta do pedido (`payment.kind = "PIX_KEY"`) passou a trazer `expiresAt` (antes `null`). **Proposta:** a tela do cliente pode mostrar o prazo para enviar o comprovante (hoje `useOrderFlow` ignora o `expiresAt` do PIX_KEY).
- **A27:** com Pix expirado/cancelado que o provedor aprova depois, `payment-status` e `tracking` passam a dizer "O pagamento chegou depois do cancelamento do pedido." + linha de estorno (antes "não foi aprovado"). Nada a mudar.
- **A28:** erros do pedido público agora têm `code` (`VALIDATION_ERROR`, `MIN_ORDER`, `COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_MIN_ORDER`, `CHANGE_ONLY_CASH`, `CHANGE_TOO_LOW`), todos já no catálogo. Para a mensagem com o VALOR continuar aparecendo, `MIN_ORDER` e `COUPON_MIN_ORDER` passaram de `ok(...)` para `api(...)` no catálogo (o web mostra a frase da API, com o mínimo em reais; vale também para mesa e pedido manual, que já mandavam `MIN_ORDER`). Os demais códigos mostram a frase aprovada do catálogo (iguais ou equivalentes).
- **A29 (iFood):** `GET /api/store/ifood` ganhou `lostOrders` (pedidos do iFood NÃO importados nos últimos 7 dias). **Proposta:** na tela `/dashboard/conta/ifood`, um aviso "N pedidos do iFood não chegaram aqui. Confira no Portal do Parceiro." quando `lostOrders > 0`; rótulo de auditoria `"ifood.order_lost": "não recebeu um pedido do iFood (detalhes não chegaram)"` em `core/domain/auditLabels.ts`. Aviso em tempo real exigiria um tipo novo no canal WS (decisão pendente).
- **A22:** auditoria nova `subscription.period_reverted` (mensalidade estornada devolveu o período). **Proposta:** rótulo "teve o período da mensalidade devolvido (estorno)".
## Achados de pedidos A5, A6, A10, A11, A13, A14, A31 — só API; PROPOSTAS para o web (15/12/2026)

Nada mudou no `apps/web`. O que a API passou a fazer e o que o web pode usar:
- **A6 (mesa/QR):** `POST /stores/:slug/tables/:qrToken/orders` aceita o cabeçalho OPCIONAL `Idempotency-Key` (mesmo formato da vitrine: `^[A-Za-z0-9._:-]{8,100}$`). Repetir com a mesma chave e o mesmo corpo devolve **200** com o MESMO `{ orderId, code, status, token, deviceToken?, replay: true }`; corpo diferente => 409 `IDEMPOTENCY_KEY_REUSED`; chave inválida => 400 `IDEMPOTENCY_KEY_INVALID`. **Proposta:** `MesaCardapioPage` gera uma chave por "Enviar pedido" (como o `orderAttempt` da loja) e reenvia com ela quando a rede falha.
- **A10 (garçom só com Mesas):** a API JÁ permitia a área MESAS em `POST /api/orders/:id/transition` e `/cancel`. Novo: `GET /api/tables/:id/account` devolve `pendingOrderList: [{ id, code, createdAt, customerName, totalCents }]` (além de `pendingOrders`). **Proposta:** em `MesasPage`, listar os pendentes com "Aceitar" (`transition` `{ to: "CONFIRMADO" }`) e "Recusar" (`cancel`) antes de "Receber".
- **A11:** `blocked` agora traz `ORDER_ALREADY_RECEIVED` (mesa já recebida; o "Cancelar" some de `allowedTransitions`, inclusive para o dono) e `CASH_CLOSED_OWNER_ONLY` (funcionário, pedido de caixa fechado). Os textos já estão no catálogo de motivos do web.
- **A13:** concluir pedido em DINHEIRO (ainda não pago) sem caixa aberto => 409 `CASH_REQUIRED` (já no catálogo, com o atalho "Abrir o caixa").
- **A14:** reserva só troca de situação pela tabela `RESERVATION_TRANSITIONS` (shared-types: Reservada -> Chegou/Cancelada/Não veio; Cancelada -> Reservada; Não veio -> Reservada/Chegou; Chegou é final). O resto => 409 `RESERVATION_INVALID_TRANSITION` (código novo, rascunho no catálogo). **Proposta:** a tela de reservas usar `canChangeReservationStatus` para esconder botões inválidos.
- **A5 / A31:** sem impacto no web (WhatsApp não avisa pedido do iFood; importação repetida após falha não duplica).

## Conceder cortesia na Cobrança da loja (Plataforma) — diálogo NOVO + 1 botão (15/12/2026, a pedido do dono)

- **O que é:** só ADMIN. A loja fica no plano escolhido (só os à venda), **sem cobrança**, até o fim do dia escolhido (no máximo 5 anos). Vale para loja em teste ou ativa (desfaz cancelamento); nunca encurta um período já pago; não registra pagamento nem gera comissão de parceiro. Motivo obrigatório, código por e-mail e senha (como o pagamento manual). Auditado como `subscription.courtesy`.
- **API:** `POST /api/platform/stores/:id/subscription/courtesy` `{ planCode, until, reason, password }` + cabeçalho `x-mfa-challenge` (propósito `platform_billing`). Erro novo no catálogo: `COURTESY_UNTIL_INVALID`.
- **Web (telas da Plataforma, criadas pelo lado backend):** `features/plataforma/cobranca/CourtesyDialog.tsx` (+ teste), `billingApi.grantCourtesy`, `addYearsInput`/`courtesyUntilFromInput` em `billingModel.ts`; botão "Conceder cortesia" no painel Cobrança (`StoreBilling.tsx`, entre "Trocar plano" e cancelar/desfazer); rótulos na Auditoria. Ajuste o visual se quiser.

## Limite de requisições (429) agora em português + cadastro direto ao assistente (14/12/2026, verificação de rotas a pedido do dono)

- **O que mudou na API (nada no `apps/web`):** o limite do Fastify (teto global de 300 req/min por cliente e o `config.rateLimit` das rotas: login, cadastro, mídia, domínios etc.) respondia `{ statusCode: 429, error: "Too Many Requests", message: "Rate limit exceeded, retry in 1 minute" }`, sem `code`, e o painel mostrava o inglês cru (visto no card "Itens do cardápio" da Visão geral). Agora todo 429 tem o corpo único `{ error: "Muitas tentativas. Aguarde um minuto e tente de novo.", code: "RATE_LIMITED" }`, o mesmo do `tooMany()` (`RATE_LIMITED_BODY` em `apps/api/src/lib/slidingLimit.ts`), com `Retry-After`. O `extractErrorMessage` já resolve `RATE_LIMITED` pelo catálogo: nada a mudar no web.
- **APLICADO em 14/12/2026 (a pedido do dono), toque no existente:** depois do cadastro, `features/auth/RegisterPage.tsx` fazia `router.replace("/dashboard/primeiros-passos")` e, um instante depois, o `SetupWizardGate` trocava para `/dashboard/comecar` (o dono via o checklist piscar antes do assistente). Agora o cadastro vai direto para `SETUP_WIZARD_HREF` (importado de `features/onboarding/comecar/SetupWizardGate.tsx`). Nada se perde: o dono já caía no assistente, e ele sai para `/dashboard`. Teste novo `features/auth/RegisterPage.test.tsx` (vai ao assistente; cadastro recusado fica na tela com o erro). O roteiro de QA (`scripts/qa/smoke.mjs`) espera o assistente e marca "fazer depois" pela API (`POST /api/store/profile/wizard-seen`).
- **Roteiros de QA atualizados (`scripts/qa`, lado backend/infra):** `smoke.mjs`, `storefront.mjs` e `platform-acceptance.cjs` acompanham as telas atuais (cardápio na raiz, Caixa por ações, "Mesas e QR", "Opções de produtos", menu por grupos, assistente "Começar", Aparência sem o campo de URL da capa, vitrine sem seletor de tema). `compose-platform-fixture.ps1` funciona no Windows PowerShell 5.1. Rodadas seguidas do `smoke.mjs` precisam de ~1 min entre elas (o teto de 300 req/min vale para 127.0.0.1).

## Portal do parceiro (/parceiro) — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **O que é:** o parceiro entra no próprio portal para acompanhar as lojas que indicou e as comissões. Entrada com **e-mail + senha + código enviado por e-mail** (sem app autenticador). A senha é criada pelo próprio parceiro, por um link que a equipe manda da ficha do parceiro (convite) ou que ele pede em "Esqueci a senha" (só quem já tem acesso recebe).
- **Telas novas** (`features/parceiro/*`, layout `app/parceiro/layout.tsx` com `noindex` e `no-referrer`; reaproveitam `platform.css` e `parceiros.css`, e o resto fica em `features/parceiro/parceiro.css`, só com tokens):
  - **`/parceiro/entrar`** (`PartnerLogin.tsx`): e-mail e senha → código do e-mail. Senha errada mostra "E-mail ou senha incorretos."; código vencido ou bloqueado volta para a senha.
  - **`/parceiro/senha#token=…`** (`PartnerSetPassword.tsx`): cria a senha (10+ caracteres, `MIN_PASSWORD_LENGTH`). O token vem no fragmento e sai da barra de endereço assim que é lido. Link vencido leva ao "Esqueci a senha".
  - **`/parceiro/esqueci`** (`PartnerForgot.tsx`): a resposta é a mesma para qualquer e-mail.
  - **`/parceiro`** (`PartnerPortal.tsx`): totais (a receber, já recebido, regra), link de indicação com "Copiar link" (desligado se a parceria estiver pausada), **Suas lojas** (nome, plano, desde quando, situação resumida), **Extrato de comissões**, **Pagamentos recebidos** e **Seus dados** (o parceiro muda só o telefone; e-mail e chave Pix ficam com a equipe). As tabelas têm poucas colunas (detalhe em letra menor embaixo) para caber no celular sem rolar para o lado. Sem sessão, volta para `/parceiro/entrar`.
  - Na ficha do parceiro (`/plataforma/parceiros/[id]`), painel novo **"Portal do parceiro"**: situação (sem acesso, convite enviado, convite vencido, com acesso e a última entrada), "Mandar convite" / "Mandar link de senha nova" e "Tirar acesso" / "Cancelar convite" (com motivo). Tudo pede senha + código por e-mail (`PortalAccessDialogs.tsx`).
- **Toques no existente:**
  - `core/domain/auditLabels.ts`: rótulos de `partner.portal_access` ("equipe mandou acesso ao portal do parceiro") e `partner.portal_revoke` ("equipe tirou o acesso de um parceiro ao portal"); o teste dos rótulos exige.
  - `features/plataforma/auditoria/auditModel.ts`: frases e detalhes das duas ações ("mandou acesso ao portal do parceiro · Maria Souza · convite").
- **Para saber:** `parceiro` e `parceiros` entraram em `RESERVED_SLUGS` (nenhuma loja pode ter esse endereço) e `/parceiro` entrou na lista de páginas de topo do Caddy (fora do limite do cardápio).
- **API:** `POST /api/partner/auth/{login,verify,logout,password,forgot}`, `GET /api/partner/me`, `GET /api/partner/portal`, `POST /api/partner/phone`; na equipe, `POST /api/platform/partners/:id/{portal-access,portal-revoke}`. Sessão própria (cookie `mc_partner_session`), separada da loja e da plataforma. Migração `20261217120000_portal_parceiro` (`Partner.passwordHash`, `tokenVersion`, `lastLoginAt` e a tabela `PartnerPasswordLink`).

## Parceiros (vendedores que trazem lojas) — telas NOVAS + 6 toques no existente (14/12/2026, a pedido do dono)

- **Regra do negócio:** o parceiro ganha **30% da taxa de implementação** e **5% de cada mensalidade** das lojas que trouxe, enquanto a loja pagar. Desativar o parceiro só fecha o link de indicação: as lojas que ele já trouxe continuam rendendo.
- **Telas novas** (`features/plataforma/parceiros/*`), só para a equipe ADMIN:
  - **`/plataforma/parceiros`** (`app/plataforma/(interno)/parceiros/page.tsx`): lista com código, número de lojas, quanto há a pagar e quanto já foi pago. Botão "Novo parceiro" (nome, e-mail, telefone, chave Pix, observação; o código é gerado se ficar vazio).
  - **`/plataforma/parceiros/[id]`**: dados, **link de indicação** com "Copiar link", totais, lojas do parceiro (e como chegaram: link ou vínculo pela equipe), extrato de comissões (a pagar, paga, cancelada; estorno aparece negativo) e pagamentos feitos a ele. "Editar", "Desativar/Reativar" e "Registrar pagamento ao parceiro" (paga TODAS as comissões em aberto até hoje; se o total mudar entre a revisão e a confirmação, a tela mostra o valor novo e pede para confirmar de novo).
  - **Painel "Parceiro e implementação"** (`StorePartnerPanel.tsx`) na ficha da loja: vincular, trocar ou tirar o parceiro (com motivo) e **registrar a taxa de implementação** recebida (valor, forma, data; mostra a comissão antes de confirmar).
  - Toda mudança pede a mesma confirmação da cobrança: código por e-mail + a senha de quem faz (`ReauthForm.tsx`, genérico).
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Parceiros" no menu (depois de Equipe), só para ADMIN.
  - `features/plataforma/PlatformStoreDetail.tsx`: o painel "Parceiro e implementação" antes dos créditos, só para ADMIN.
  - `features/auth/RegisterPage.tsx`: lê a indicação (`usePartnerReferral`, arquivo novo `features/auth/partnerReferral.ts`), manda `partnerCode` no cadastro e mostra "Indicação do parceiro CÓDIGO" embaixo do botão. O código do link `/cadastro?parceiro=CODIGO` fica guardado 30 dias no navegador (chave `vitry:parceiro`), então vale mesmo se a pessoa navegar antes de se cadastrar. Código inválido ou de parceiro desativado é ignorado sem erro: o cadastro nunca falha por causa dele.
  - `core/domain/auditLabels.ts`: rótulos das 8 ações novas (`partner.*`, `store.partner_link`, `store.implementation_payment`; o teste dos rótulos exige).
  - `features/plataforma/auditoria/auditModel.ts` (+ teste): frases e detalhes das ações de parceiro ("registrou pagamento ao parceiro · Maria Souza · R$ 522,50 por Pix direto · 6 comissões · ganhas até 14/12/2026"), e a comissão gerada aparece no detalhe do pagamento manual da mensalidade.
- **API:** `GET/POST /api/platform/partners`; `GET /api/platform/partners/:id`; `POST /api/platform/partners/:id/{update,disable,enable,payouts}`; `GET/POST /api/platform/stores/:id/partner`; `POST /api/platform/stores/:id/implementation-payments`. Escritas com senha no corpo e o código no cabeçalho `x-mfa-challenge` (propósito `platform_partner`; a implementação usa `platform_billing`, como a cobrança).
  - Regras em `@meucardapio/shared-types`: `PARTNER_COMMISSION_RATE_BPS` (3000 e 500), `partnerCommissionCents`, `partnerReferralPath`, `PARTNER_CODE_PATTERN`, schemas `platformPartner*`, `platformStorePartnerSchema`, `platformImplementationPaymentSchema`, e os códigos de erro `PARTNER_*` e `STORE_PARTNER_UNCHANGED` (em rascunho, para revisar).
  - `registerStoreSchema` ganhou `partnerCode` opcional.
  - Migração `20261216120000_parceiros`: tabelas `Partner`, `PartnerCommission`, `PartnerPayout`, `ImplementationPayment` e as colunas `Store.partnerId`, `partnerLinkedAt`, `partnerSource`.

## Equipe na Plataforma — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **Telas novas** (`features/plataforma/equipe/*`):
  - **`/plataforma/equipe`** (`app/plataforma/(interno)/equipe/page.tsx`), só para a equipe ADMIN. Lista quem entra na plataforma: papel, situação (Ativo, Convite enviado, Convite vencido, Falta a primeira entrada, Sem acesso), até quando vale o link e a última entrada.
  - Botão "Convidar pessoa" e, em cada linha, "Gerenciar": trocar o papel, mandar link de senha nova (ou reenviar o convite), zerar o app autenticador, tirar e devolver o acesso. Tirar, devolver e zerar pedem motivo.
  - Toda mudança passa pela mesma confirmação da cobrança: código por e-mail + a senha de quem faz. A própria conta não tem "Gerenciar" (só outro ADMIN muda).
  - **`/plataforma/senha`** (`app/plataforma/senha/page.tsx`), pública: a pessoa abre o link do e-mail e cria a PRÓPRIA senha (12+ caracteres). O token vem depois do `#` e sai da barra de endereço assim que é lido. Não abre sessão: depois vem a entrada normal (senha → código do e-mail → app).
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Equipe" no menu (depois de Auditoria), só para ADMIN.
  - `core/domain/auditLabels.ts`: rótulos das 8 ações novas (`team.*` e `platform.password_set`; o teste dos rótulos exige).
- **Auditoria** (`auditoria/auditModel.ts`, tela nossa): frases e detalhes das ações da equipe ("trocou o papel na equipe · bia@… · Suporte → Administrador").
- **API:** `GET /api/platform/team`; `POST /api/platform/team` (convite); `POST /api/platform/team/:id/{role,disable,enable,reset-2fa,password-link}`; `POST /api/platform/auth/password` (pública, com o token do link). As mudanças levam a senha no corpo e o código no cabeçalho `x-mfa-challenge` (propósito `platform_team`).
  - Regras e textos em `@meucardapio/shared-types`: `PLATFORM_ROLES`, `PLATFORM_MIN_PASSWORD_LENGTH` (12), `PLATFORM_PASSWORD_LINK_HOURS` (24), schemas `platformTeam*` e os códigos de erro `TEAM_*` e `PLATFORM_LINK_INVALID` (em rascunho, para revisar).
  - Migração: `PlatformAdmin.passwordHash` pode ficar vazio (convidada que ainda não criou a senha) e tabela nova `PlatformPasswordLink`.

## Auditoria na Plataforma — tela NOVA + 4 toques no existente (14/12/2026, a pedido do dono)

- **Tela nova:** `/plataforma/auditoria` (`app/plataforma/(interno)/auditoria/page.tsx` + `features/plataforma/auditoria/*`), só para a equipe ADMIN da plataforma.
  - Mostra o que a equipe fez: quando, quem, o que fez, em qual loja, os detalhes (ex.: "Básico, 3 meses, R$ 540,00 por Pix direto · vale até 10/03/2027") e o motivo.
  - Abas: Alterações (padrão), Consultas, Entradas e Tudo. Filtros: pessoa (inclui quem foi desativado), ação e período.
  - Os filtros ficam na URL (`?tipo=&acao=&pessoa=&loja=&de=&ate=&pagina=`), então um link abre a tela já filtrada.
  - Abrir a tela também fica registrado.
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Auditoria" no menu (depois de Saúde do sistema), só para ADMIN.
  - `features/plataforma/PlatformStoreDetail.tsx`: botão "O que a equipe fez nesta loja" no painel Operação (só ADMIN). Abre a auditoria daquela loja, na aba Tudo.
  - `features/plataforma/platform.css`: até 1099 px, o menu da plataforma quebra em mais linhas e cada item fica inteiro. Com 5 itens, "Auditoria" saía da tela em 390 px e "Saúde do sistema" quebrava em três linhas.
  - `core/domain/auditLabels.ts`: rótulo de `platform_audit.view` (o teste dos rótulos exige).
- **Frases:** `auditoria/auditModel.ts` escreve as ações na voz da equipe ("suspendeu a loja"), porque a linha já mostra quem fez. `core/domain/auditLabels.ts` continua na voz do dono, para a Auditoria do painel da loja.
- **API:** `GET /api/platform/audit?kind=&action=&adminId=&storeId=&from=&to=&page=&pageSize=` (só ADMIN; SUPPORT recebe 403). As datas são dias no fuso padrão da operação, com o "até" inclusive.
  - A lista de ações e o tipo de cada uma ficam em `@meucardapio/shared-types` (`PLATFORM_AUDIT_ACTIONS`). `platformAudit()` só aceita ações dessa lista: ação nova sem tipo não compila.
  - Migração nova só cria um índice (`PlatformAuditLog.createdAt`).

## Cobrança da loja na Plataforma — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **Telas novas** (`features/plataforma/cobranca/*`), só para a equipe ADMIN da plataforma:
  - **Registrar pagamento** (`ManualPaymentDialog.tsx`): dinheiro que entrou fora do Mercado Pago (Pix direto, transferência, dinheiro, boleto, cartão, outra forma). Plano, meses (1 a 12), valor (sugere preço × meses até a pessoa mexer), data do pagamento, referência e observação. Mexe com dinheiro, então pede revisão, código por e-mail e senha (igual à concessão de créditos) e usa chave de idempotência: repetir depois de uma falha conclui o MESMO registro. Cada mês soma 30 dias a partir do fim do período pago (ou de hoje, se já venceu).
  - **Trocar plano / Cancelar assinatura / Desfazer cancelamento** (`SubscriptionChangeDialog.tsx`): com motivo (vai para a auditoria). Trocar plano só com período pago correndo, sem cobrança proporcional; cancelar mantém o acesso até o fim do período pago.
  - **Painel "Cobrança"** (`StoreBilling.tsx`): os botões acima (escolhidos pela situação da assinatura) e o histórico com data do pagamento, plano, meses, forma (Mercado Pago ou manual, com referência, observação e quem registrou), situação e valor. SUPPORT vê o histórico, sem os botões.
- **Toques no existente:**
  - `features/plataforma/PlatformStoreDetail.tsx`: o painel "Pagamentos da assinatura" foi trocado por `<StoreBilling>` (saíram `PAYMENT_LABELS`, `DataTable`, `Panel` e `formatCents` desse arquivo).
  - `features/plataforma/platformApi.ts`: `subscriptionPayments` agora é `PlatformSubscriptionPayment[]` (de `@meucardapio/shared-types`; ganhou `planName`, `paidAt`, `manual`, `method`, `reference`, `note`, `periods`, `recordedBy`). A tabela mostra o nome do plano (antes, o código, ex.: "BASICO").
- **Gestão** (tela nova de 13/12): cada cliente da lista ganhou "Registrar pagamento", que abre o mesmo registro; ao concluir, a gestão recarrega.
- **API:** `GET /api/platform/plans`; `POST /api/platform/stores/:id/subscription/payments` (senha + cabeçalho `x-mfa-challenge` com finalidade `platform_billing` + `idempotencyKey`); `POST .../subscription/plan`, `.../cancel`, `.../resume` (motivo). Tudo só ADMIN e auditado (`subscription.manual_payment`, `subscription.change_plan`, `subscription.cancel_by_platform`, `subscription.resume`, com rótulos em `core/domain/auditLabels.ts`). Códigos de erro novos entraram como rascunho no catálogo (`docs/textos-de-erro-para-revisar.md`).
- **Campo de dinheiro na plataforma (BUG que já existia):** a base de `.money-input` (o `MoneyInput`) só existe em `features/caixa/caixa.css`, que não carrega na plataforma. Resultado: "R$" numa linha e o valor sem borda, inclusive no "Valor opcional" de **Registrar créditos**. `features/plataforma/cobranca/cobranca.css` estiliza `.platform-field .money-input` e corrige os dois na ficha da loja. **Proposta (não aplicada):** levar a base de `.money-input` para um CSS do próprio `shared/ui/MoneyInput.tsx`, para valer em qualquer tela.
- **Mudou junto:** o pagamento agora guarda `paidAt` (aprovação do Mercado Pago ou data informada no registro manual) e a Gestão conta o "recebido por mês" por essa data.

## Cardápio na raiz do app (app.vitryfood.com.br/<loja>) — APLICADO em 14/12/2026 (a pedido do dono)

- **O que mudou:** o endereço público do cardápio passou de `/loja/<slug>` para `/<slug>` (ex.: `app.vitryfood.com.br/pizzaria`; o domínio raiz `vitryfood.com.br` fica para a landing page).
  - O endereço antigo `/loja/<slug>` redireciona (308) para o novo, com os parâmetros (`?reels=1`, `?reel=`).
  - Pedido (`/loja/<slug>/pedido/...`), mesa (`/loja/<slug>/m/...`) e links (`/loja/<slug>/links`) **não mudaram**.
- **Como:** `next.config.mjs` serve `/<slug>` pela rota `app/loja/[slug]` (só quando nenhuma rota real atende o caminho) e redireciona o endereço antigo. A fonte única do endereço é `storeMenuPath(slug)` em `@meucardapio/shared-types`, usada pelo web e pela API (e-mail de boas-vindas, robô de WhatsApp, subdomínio).
- **Toques no existente (só o link do cardápio, agora por `storeMenuPath`):** `app/loja/[slug]/links/page.tsx`, `features/conta/aparencia/AppearancePage.tsx`, `features/home/HomePage.tsx` (demonstração), `features/inicio/components/StoreOperations.tsx`, `features/loja/OrderLinkPage.tsx`, `features/loja/reels/ReelEngagement.tsx` (link compartilhado do prato), `features/onboarding/comecar/SetupWizardPage.tsx`, `features/onboarding/OnboardingPage.tsx`, `features/onboarding/WhyNotShowingPage.tsx`, `features/plataforma/PlatformStoreDetail.tsx`, `features/reels/ReelsPage.tsx`, `features/shell/components/StoreHeader.tsx` (link para copiar e mandar no WhatsApp) e o exemplo do cadastro em `features/auth/RegisterPage.tsx` ("Exemplo: /minha-loja"). Testes ajustados: `ReelsPage`, `ReelEngagement`, `ReelsMenu`, `StoreHeader`.
- **Página nova no topo do web (ex.: `app/novidades`):** o nome precisa entrar em `RESERVED_SLUGS` (senão uma loja com esse slug some atrás da página) e, se a pasta tiver `page.tsx`, na lista `not path` do `@cardapio` no `infra/Caddyfile` (senão a página entra no limite de acessos do cardápio). A guarda `core/routing/storeRoutes.test.ts` reprova os dois casos. `RESERVED_SLUGS` ganhou agora as rotas e pastas de topo que faltavam (`media`, `dev`, `esqueci-senha`, `reset-senha`, `verificar-email`, `stores`, `ws`, `campanhas`, `fonts`, `local-ramenku` e os nomes de arquivo especiais do Next).
- **Borda (Caddy):** o limite de 120 acessos por minuto por IP do cardápio vale também para a raiz, no mesmo balde do endereço antigo; painel e API ficam fora.

## Gestão na Plataforma — tela NOVA + 1 toque no existente (13/12/2026, a pedido do dono)

- **Tela nova:** `/plataforma/gestao` (`app/plataforma/(interno)/gestao/page.tsx` + `features/plataforma/gestao/*`), só para a equipe ADMIN da plataforma (mostra receita). Mostra:
  - **MRR em destaque** (pagantes em dia × preço do plano), ticket médio e ARR;
  - **cartões:** recebido no mês (com a variação contra o mês anterior), previsão dos próximos 30 dias, devendo (em Consulta), suspensas por falta de pagamento, perto de vencer (janela de 3, 7, 15 ou 30 dias), em teste (com a conversão de 90 dias), renovação de 90 dias e recebido em 12 meses;
  - **recebido por mês** (12 meses, com dica no mouse ou nas setas e botão "Ver tabela");
  - **lojas por situação**, **receita por plano** e **como a previsão é calculada** (com as suposições escritas);
  - **Clientes** em abas (Devendo, Perto de vencer, Em teste, Pagantes, Inativas, Bloqueadas, Todas), com busca, vencimento ("venceu há 3 dias"), último pagamento, total pago e botão de WhatsApp com a mensagem pronta (`whatsappHref`, SSOT D9).
- **Toque no existente:** `features/plataforma/PlatformShell.tsx` ganhou o item "Gestão" no menu da plataforma (entre Lojas e Avisos), visível só para ADMIN.
- **API:** `GET /api/platform/business?dueDays=` e `GET /api/platform/business/accounts?group=&dueDays=&q=&page=` (ADMIN; SUPPORT recebe 403; cada consulta vai para a auditoria). A situação de cada loja é calculada só no servidor (`apps/api/src/lib/business/platformBusiness.ts`); a lista de situações e abas está em `@meucardapio/shared-types` (`BUSINESS_SITUATIONS`, `BUSINESS_GROUPS`); os rótulos ficam no web (`gestao/businessModel.ts`).
- **Estilo:** `features/plataforma/gestao/gestao.css`, só tokens; cor de situação sempre com ícone e texto; gráfico de uma série com barras finas.

## Entrada da plataforma com app autenticador — APLICADO em 13/12/2026 (a pedido do dono: "aberto com login + código e 2fa")

- **Por quê:** o back-office (`/plataforma`) passou a ser aberto à internet. A entrada da equipe agora tem TRÊS etapas: senha → código do e-mail → código do **app autenticador** (obrigatório). Só a última etapa abre a sessão.
- **API:**
  - `POST /api/platform/auth/verify` não devolve mais `{ ok, role }` nem cria o cookie. Agora responde `PlatformVerifyResult` (em `@meucardapio/shared-types`):
    - `{ step: "totp", ticket }` quando o app já está ligado;
    - `{ step: "totp_setup", ticket, secret, otpauthUrl }` na primeira entrada.
  - `POST /api/platform/auth/totp` (novo) recebe `{ ticket, code }`, responde `{ ok, role }` e cria o cookie.
  - Erros:
    - `PLATFORM_TOTP_INVALID` (novo, rascunho no catálogo);
    - `TWO_FACTOR_TICKET_EXPIRED` e `TWO_FACTOR_LOCKED` (os mesmos da loja): a tela volta ao começo.
- **Telas (toque no existente, autorizado):**
  - `features/plataforma/PlatformLogin.tsx`:
    - passou a ter as três etapas;
    - na primeira entrada, mostra o QR (`shared/ui/QrSvg`) e a chave em grupos de 4;
    - o botão do código do e-mail virou "Continuar" e o do app é "Confirmar entrada";
    - "Voltar e entrar de novo" recomeça.
  - `platformApi.ts`: o tipo de `verifyLogin` mudou e entrou `confirmTotp`.
  - `platform.css`: novas classes `.platform-auth__totp`, `__qr` e `__key`.
  - `core/domain/auditLabels.ts`: novo rótulo `platform.totp_enabled`.
- **Teste:** `PlatformLogin.test.tsx` foi reescrito para as três etapas, com o QR na primeira entrada e o ticket vencido voltando ao começo.
- **PROPOSTA (não aplicada):** uma tela da conta da equipe para trocar o app sem passar pelo servidor. Hoje a troca é pelo script; veja `docs/RUNBOOK-infra.md` §18.

---

# Para o frontend (apps/web) — leia ao receber esta atualização

**Para:** o agente/dev que cuida do `apps/web` (telas do sócio). **De:** o lado backend/infra. **Atualizado:** 25/11/2026.

**Regra combinada:** o backend não altera o que já existe no `apps/web`, EXCETO quando o dono do produto autoriza. Em 25/11 ele autorizou: sanitização dos campos (§3b), 3 telas corrigidas (§3b) e as cores do §1 — **tudo isso JÁ ESTÁ APLICADO no main**; revise e ajuste o visual se quiser.

## O QUE FICOU PARA VOCÊ (resumo)
1. ~~Tela nova: importação de produtos por planilha~~ — **FEITO** (§3c, PR #178).
2. **Ligar o catálogo de erros** (§2) — **textos revisados em 27/11/2026**: 240 aprovados (`ok`), 55 ficam com a frase da API (`api`, mais específica), 0 rascunhos (`docs/textos-de-erro-para-revisar.md`). **LIGADO em 27/11/2026 (autorizado):** `shared/errors/catalogMessage.ts` (+ teste) e `extractErrorMessage` em `core/http/FetchHttpClient.ts` consulta o catálogo pelo `code` antes de usar o texto da API. Ficou em `extractErrorMessage` (e não só em `toResult`) para valer também nos 5 lugares que a chamam direto (campanha, sangria, lucro, operação, relatórios). O 5xx genérico do Fastify continua com a frase padrão. Teste ajustado em `FetchHttpClient.test.ts` (STORE_UNAVAILABLE agora tem texto aprovado). Conferido no navegador: cadastro com e-mail já usado mostra "Este e-mail já tem cadastro. Entre com ele ou use outro." no lugar de "este e-mail já está cadastrado".
3. **z-index e breakpoints** (§3) — **APLICADO em 27/11/2026 (autorizado)**: revisar.
4. **Revisar o que foi aplicado nas suas telas**: §1 (cores), §3b (máscaras/limites e 3 telas).
5. **iFood (§3t):** tela nova `/dashboard/conta/ifood` e 5 propostas para o card/detalhe do pedido e Minha loja.
6. ~~Conferir se as telas criadas pelo backend seguem o seu padrão~~ — **CONFERIDO em 27/11/2026**: estoque/lucro, relatórios, salão, prato 3D, Reels, importação, equipe e caixa já usam `PageHeading`, `StateMessage` e `ds-button`. A exceção era `operacao/` (Mesas, Horários, QR da mesa), com um estilo de botão próprio (`.operacao button`, `operacao__primary`, `operacao__button`): **trocado** por `ds-button` / `--primary` / `--quiet` em `MesasPage.tsx`, `HorariosPage.tsx` e `TableQr.tsx`; `operacao.css` agora só estiliza botão SEM `ds-button`. `MesaCardapioPage` (tela do cliente, estilo da loja) não mudou. Espaçamento em px é o mesmo padrão das suas telas (catálogo, início), então ficou.
7. **Revisar a fase 1 das exceções** (seção logo abaixo): toques no quadro e no detalhe do pedido, Histórico, Modo cozinha, fechar conta, Mesas, Salão (painel lateral), QR da mesa, vitrine e fila de impressão, mais 2 propostas.
8. **Revisar a fase 2 das exceções** (seção logo abaixo, aplicada; a P11 em parte): pedido de cancelamento no quadro, no detalhe do pedido e no Modo cozinha; cancelar e acrescentar item no detalhe, no modo "Acrescentar ao pedido" da tela Novo pedido e no Modo cozinha (P6); esgotado pelo estoque no Cardápio, no quadro, no detalhe, no Novo pedido e na vitrine (P12); a devolução do pedido pago e cancelado no detalhe (P16); o estorno do recebimento na conta da mesa (P8); "Mudar de mesa" na conta da mesa (P9); "Refazer prato" no detalhe, REFAZER no Modo cozinha e o prazo de desfazer a entrega (P10).
9. **Lista completa do que revisar, adaptar e implementar:** `docs/FRONTEND_AJUSTES.md` (16/12/2026). Organiza por módulo (NFC, cardápio, Reels, Salão, balcão, garçom, cozinha, impressoras, cancelamentos, mesas, exceções e permissões) tudo o que está neste documento e na auditoria de exceções, com prioridade (P1 a P3), dependência do backend e critério de conclusão de cada tarefa. Comece pelo índice "Visão geral".

---

## Exceções da operação, FASE 2 — APLICADA em 15/12/2026, a P11 em parte (a pedido do dono: "corrige as impressões antigas e começa a fase 2")

Decisões do dono aplicadas nesta fase: D1 (o gerente também aprova), D2 (a cozinha cancela antes do preparo), D4 (estoque zerado esgota o produto sozinho), D5 (o cliente do QR não pede cancelamento), D6 (item já preparado vira desperdício). Ordem: P7 + P11, depois P6, P12 e por fim P16, P8, P9 e P10. Mesmo padrão visual da fase 1 (classes `cancel-dialog` e `pedido-refund`, `StateMessage`, `Button`; CSS novo só com tokens). O Salão 3D não mudou.

### P7 + parte da P11: pedido de cancelamento — APLICADO em 15/12/2026
- **Quem cancela:** o dono, sempre. O **gerente** (funcionário com a função Gerente escolhida) cancela em qualquer estado aberto, menos pedido pago online (o estorno continua só do dono). O resto da equipe (inclusive a cozinha, D2) cancela antes do preparo; depois, **pede**. Funcionário sem função NÃO conta como gerente (veja "Para decidir" abaixo).
- **API nova:** `POST /api/orders/:id/cancel-request` `{ reason: { code, text? } }` (mesmos códigos do cancelamento), `POST .../cancel-request/kitchen` `{ answer: "PREPARADO" | "NAO_COMECEI" }` e `POST .../cancel-request/reject` `{ text }` (obrigatório, até 200). As 3 devolvem `{ order }`. Aprovar é o `/cancel` de sempre: ele marca o pedido de cancelamento como aprovado na mesma transação. Concluir o pedido fecha o pedido de cancelamento em aberto. O pedido do painel e do Modo cozinha ganha `cancelRequest` (`{ id, at, by, reasonCode, reasonText, kitchenAnswer, kitchenAnsweredAt }` ou `null`), `canRequestCancel` e `canDecideCancelRequest`. A linha do tempo ganha `CANCEL_REQUEST`, `CANCEL_REQUEST_KITCHEN` e `CANCEL_REQUEST_REJECTED`. Erros novos no catálogo: `CANCEL_REQUEST_EXISTS`, `CANCEL_REQUEST_NOT_NEEDED`, `CANCEL_REQUEST_NOT_ALLOWED`, `CANCEL_REQUEST_NOT_FOUND` e `CANCEL_REQUEST_REJECT_REASON_REQUIRED`.
- **Toques nas suas telas:**
  - `features/pedidos/orderActions.ts`: o bloqueio agora diz "Só o dono ou o gerente pode cancelar depois que o preparo começou."; `deriveCardActions` devolve `cancelRequest` (`"CAN_REQUEST"`, `"WAITING"` ou `null`) e, nesses dois casos, o "Cancelar" bloqueado sai do menu ⋯.
  - `components/OrderActions.tsx`: o menu ⋯ ganha "Pedir cancelamento" (prop nova e opcional `onRequestCancel`) ou o texto "Cancelamento pedido. Aguardando o dono ou o gerente.".
  - `components/OrderCard.tsx`: faixa "Cancelamento pedido" (com "· Cozinha: Já preparado" quando houver resposta). CSS `.pedidos-card__cancel-request` em `pedidos-acoes.css`, com o mesmo desenho da faixa do iFood.
  - `components/CancelRequestDialog.tsx` (NOVO): a folha de pedir, com as classes `cancel-dialog` e os mesmos motivos da folha de cancelar.
  - `components/CancelOrderDialog.tsx`: com pedido de cancelamento aberto, a folha abre com o motivo pedido e, se a cozinha disse "Já preparado", com o desperdício marcado (D6).
  - `detail/CancelRequestBox.tsx` (NOVO), no topo do detalhe: quem pediu, quando, o motivo e a resposta da cozinha; os botões da cozinha; para quem decide, "Cancelar o pedido" (abre a folha normal) e "Recusar" com motivo.
  - `PedidosPage.tsx`: faixa `StateMessage` "N pedidos de cancelamento esperando sua decisão" com "Ver" (só para quem decide) e a folha nova. `hooks/usePedidos.ts`: `requestCancel`. `detail/detailRefreshKey.ts`: o pedido de cancelamento entra na chave (pedir não muda o status do pedido).
  - `detail/OrderTimeline.tsx`: "Pediu o cancelamento", "Cozinha respondeu: …" e "Pedido de cancelamento recusado", com o motivo.
  - Modo cozinha (`cozinha/CozinhaPage.tsx`, `useCozinha.ts`, `cozinha.css`): o cartão mostra "Pediram o cancelamento. Motivo: …. Segure o preparo até o dono ou o gerente decidir." e os botões "Já preparado" e "Ainda não começou".
  - `core/gateways/OrdersGateway.ts` e `http/HttpOrdersGateway.ts`: `requestCancel`, `answerCancelRequest` e `rejectCancelRequest`; `CancelBody` ganha `stockWasted`. `core/domain/orders.ts`: os 3 campos novos do pedido.
- Ficou para depois: o aviso no Salão 3D (painel lateral) e o pedido de cancelamento por item (vem com a P6). O entregador não pede (não tem a área Pedidos).
- **Para decidir:** o funcionário convidado sem função aparece como "Gerente" na tela Equipe, mas não decide cancelamento. Ou a tela passa a mostrar "Sem função", ou ele passa a contar como gerente.

### P6: cancelar um item ou acrescentar itens num pedido já feito (D6) — APLICADO em 15/12/2026
- **Quem e quando:** cancelar item tem a mesma regra de cancelar o pedido. Antes do preparo, qualquer um da equipe. Depois, o dono e o gerente. Acrescentar: qualquer um da equipe. Os dois valem só com o pedido aberto e antes de sair para entrega. Ficam de fora:
  - pedido do iFood (muda pelo iFood);
  - pedido com cupom (o desconto não bateria);
  - pedido com pagamento, online, Pix confirmado ou "já pago";
  - pedido de mesa com a conta já recebida.

  Nesses casos o jeito é cancelar e lançar de novo. O último item ativo não se cancela: cancele o pedido.
- **O que acontece:**
  - **Item cancelado:** fica no pedido, riscado no detalhe, com quem, quando e o motivo. Sai do total, da conta da mesa, dos relatórios e do lucro por prato. O desconto manual em % é refeito sobre o que ficou; taxa de entrega e gorjeta não mudam.
  - **Estoque, item não feito:** os insumos voltam ao estoque.
  - **Estoque, item já feito** (marcado na folha): os insumos não voltam e entram como desperdício.
  - **Item acrescentado:** baixa o estoque na hora e mostra "Acrescentado às HH:MM".
  - **Cozinha:** loja em fila (D3) com o tíquete da cozinha já impresso recebe um **tíquete de ALTERAÇÃO**. Ele traz "SAIU (NÃO PREPARAR)", "ENTROU" e o pedido como ficou. Ele não conta como 2ª via e a 2ª via pedida depois continua sendo a "1". Se o tíquete ainda estava na fila, ele sai já certo e não há tíquete de alteração.
- **API nova:**
  - `POST /api/orders/:id/items/:itemId/cancel` `{ reason: { code, text? }, stockWasted? }`: mesmos códigos de motivo do cancelamento; a tela oferece 5 deles.
  - `POST /api/orders/:id/items` `{ items }`: mesmo formato de item do pedido manual, até 50 por vez e 100 no pedido. O preço vem do servidor.

  As duas devolvem `{ order }`. Mudanças nas respostas:
  - O **detalhe** traz todos os itens; cada um ganha `canceled` (`{ at, by, reasonCode, reasonText, stockWasted }` ou `null`) e `addedAt`. O pedido ganha `itemEdit` (`{ block, canCancel, canAdd }`); `block` é o código do catálogo de erros que explica o bloqueio.
  - O **quadro**, a lista e as respostas das ações trazem só os itens ativos.
  - O **Modo cozinha** traz o item cancelado com `canceled: true`.
  - A **linha do tempo** ganha `ITEM_CANCEL` e `ITEM_ADD`, com o campo `item` ("1× Coca").

  Erros novos no catálogo: `ITEM_EDIT_CLOSED`, `ITEM_EDIT_IFOOD`, `ITEM_EDIT_COUPON`, `ITEM_EDIT_PAID`, `ITEM_EDIT_RECEIVED`, `ITEM_CANCEL_FORBIDDEN`, `ITEM_NOT_FOUND`, `ITEM_ALREADY_CANCELED`, `ITEM_LAST_ACTIVE` e `ORDER_ITEMS_LIMIT`. Tíquete: `ticketSchemaVersion` 5, com o bloco `alteration`. O programa da impressora antigo ignora esse bloco e imprime o tíquete como "2ª VIA", com o resumo "ALTERAÇÃO — SAIU: … — ENTROU: …" na observação. O programa novo já desenha o bloco (`TicketBuilder.cs`, autoteste ok).
- **Toques nas suas telas:**
  - `detail/OrderDetailView.tsx`: a seção Itens virou `detail/OrderItemsSection.tsx` (NOVO). Ela é igual à anterior, mais:
    - o item cancelado vem riscado (`li.is-canceled`, com "Item cancelado:" para leitor de tela) e com "Cancelado por Ana às 12:30 · Item em falta · desperdício";
    - "Acrescentado às …";
    - o botão "Cancelar item" em cada item ativo, quando o servidor deixa e não é o último;
    - o aviso do bloqueio, com o texto do catálogo;
    - o link "Acrescentar item".

    `DetailHandlers` ganha `onCancelItem` (opcional).
  - `detail/OrderDetailPanel.tsx`: abre `components/CancelItemDialog.tsx` (NOVO, classes `cancel-dialog`, com "O item já foi feito" só em preparo ou pronto), chama `orders.cancelItem` e recarrega o detalhe.
  - `pedidos-detalhe.css`: `.is-canceled`, `.pedido-detalhe__item-status`, `.pedido-detalhe__item-cancel` (cor `--danger`, área de toque de 44 px) e `.pedido-detalhe__add-item`. Só tokens.
  - `novo/ManualOrderPage.tsx`: prop nova e opcional `addTo`, que é a mesma tela no modo "Acrescentar ao pedido #…". Nesse modo:
    - não aparecem os dados do pedido nem a taxa;
    - envia por `orders.addItems`;
    - mostra o sucesso com "Abrir pedido";
    - "← Voltar ao pedido" volta ao pedido.

    Ela abre em `/dashboard/pedidos/novo?acrescentar=<id>`: `app/dashboard/pedidos/novo/page.tsx` lê o parâmetro. Não é página própria porque, sem o pedido, não serve; assim não entra no menu nem na busca.
  - `detail/OrderTimeline.tsx`: "Item cancelado: 1× Coca" (tom de cancelamento, com motivo) e "Acrescentou: 2× Pizza".
  - Modo cozinha (`cozinha/CozinhaPage.tsx`, `cozinha.css`): o item cancelado continua no cartão, riscado, com "Cancelado. Não preparar." e borda `--danger`.
  - `core/domain/orderDetail.ts` (`canceled`, `addedAt` e `itemEdit`), `core/gateways/OrdersGateway.ts` e `http/HttpOrdersGateway.ts` (`cancelItem` e `addItems`), `core/domain/auditLabels.ts` ("cancelou item de pedido" e "acrescentou itens a pedido"). Regras da tela em `features/pedidos/orderItemEdit.ts` (NOVO).
  - Testes: `orderItemEdit.test.ts` e `novo/AddItemsMode.test.tsx` (NOVOS), mais 5 em `OrderDetailPanel.test.tsx` e 1 em `CozinhaPage.test.tsx`.
- **Ficou para depois:**
  - pedido de cancelamento de UM item (hoje a equipe com o preparo começado pede ao gerente ou pede o cancelamento do pedido);
  - chave contra envio repetido ao acrescentar (o botão trava enquanto envia; se a rede cair no meio, a tela pede para abrir o pedido e conferir);
  - o tíquete de alteração no modo antigo de impressão (LEGACY);
  - na fila de impressão, o tíquete de alteração aparece como "Segunda via";
  - o instalador do programa da impressora com o desenho novo (precisa gerar de novo).

### P12: esgotado igual em todos os canais, e o estoque zerado esgota sozinho (D4) — APLICADO em 15/12/2026
- **A regra (servidor, fonte única `apps/api/src/lib/stockOut.ts`):** o produto fica esgotado pelo estoque quando um insumo da ficha técnica dele está ativo, **acompanhado** e com saldo zero ou negativo. Acompanhado (`Ingredient.stockControlled`, migração `20261221120000_esgotado_pelo_estoque`) = o insumo já teve compra ou contagem. Insumo cadastrado só para calcular o custo nunca esgota nada; sem isso, a loja que usa a ficha só para o lucro veria o cardápio inteiro esgotado. Não é gravado no produto: é calculado na leitura, então a compra ou a contagem seguinte traz o produto de volta sozinha. O esgotado manual (`soldOut`/`soldOutUntil`) continua à parte: um não desfaz o outro.
- **Por canal:**
  - **Vitrine e QR da mesa:** o cardápio já vem com `soldOut: true` (e some com "esconder esgotados"); o pedido é recusado com `ITEM_UNAVAILABLE`, como o esgotado manual. A vitrine é refeita sozinha quando um insumo acompanhado cruza o zero (a linha de revalidação entra na mesma transação da movimentação), quando a ficha muda e quando um insumo zerado é ativado ou desativado.
  - **Cardápio aberto do cliente (E11):** a vitrine e o cardápio da mesa conferem o cardápio a cada 60 s (só com a aba visível) e ao voltar para a aba depois de pelo menos 15 s, sem piscar a tela e sem apagar o carrinho. Ao enviar, o servidor ainda confere.
  - **Balcão (Novo pedido) e "Acrescentar item":** o servidor responde 409 `ITEM_SOLD_OUT` com `details.items` (`{ id, name }`) e o texto "Esgotado: X. Confira com a cozinha antes de lançar.". A tela mostra a caixa "Lançar mesmo assim (esgotado: X)"; marcada, reenvia com `confirmSoldOut: true` e o pedido entra. A auditoria guarda `soldOutConfirmed` (os produtos). A chave contra envio repetido não atrapalha: ela só é gravada quando o pedido é criado.
  - **Salão:** usa o cardápio público, que já vem com o esgotado pelo estoque, e bloqueia o produto como antes. Se a tela estiver velha, o servidor responde "Esgotado" (o Salão não oferece lançar mesmo assim).
  - **iFood e agendado:** entram (não há como recusar item no iFood), mas enquanto o pedido não for aceito ele traz `soldOutItems` (nomes dos itens) e o painel mostra o aviso.
- **API (mudanças nas respostas):**
  - `GET /api/catalog/categories` (Cardápio do painel): cada produto ganha `stockOut` (`{ ingredients: ["Carne"] }` ou `null`).
  - Quadro (`GET /api/orders`), `GET /api/orders/:id` e o detalhe: o pedido ganha `soldOutItems: string[]`, preenchido só em PENDENTE (o pedido aceito já baixou o estoque dele; a falta é de quem vem depois). Os outros status trazem `[]`.
  - `POST /api/orders` e `POST /api/orders/:id/items` aceitam `confirmSoldOut?: boolean`. Erro novo no catálogo: `ITEM_SOLD_OUT` (`api`: a frase da API traz os nomes).
- **Toques nas suas telas:**
  - `catalogo/components/ProductRow.tsx`: selo `StatusBadge` (tom `warning`) "Sem estoque: Carne" no produto ativo esgotado pelo estoque. `core/domain/catalog.ts` ganha `stockOut`.
  - `pedidos/components/OrderCard.tsx`: linha "Esgotado: Pizza" (`role="status"`) no cartão; CSS `.pedidos-card__sold-out` em `pedidos-acoes.css`, só tokens (`--warn-bg`/`--warn`). `core/domain/orders.ts` ganha `soldOutItems`.
  - `pedidos/detail/OrderDetailPanel.tsx`: `StateMessage` de aviso "Esgotado: …" com "Este pedido chegou antes de o produto esgotar. Confira com a cozinha antes de aceitar; se não houver, cancele o item ou o pedido."
  - `pedidos/novo/ManualCatalog.tsx`: o produto esgotado pelo estoque mostra "Sem estoque: Carne" no lugar de "Esgotado no cardápio" e continua escolhível.
  - `pedidos/novo/ManualOrderPage.tsx`: a caixa "Lançar mesmo assim" (classe `manual-check`, que já existia), nos modos Novo pedido e Acrescentar. `core/domain/manualOrder.ts` (`confirmSoldOut`), `OrdersGateway.ts` e `HttpOrdersGateway.ts` (`addItems(orderId, items, confirmSoldOut?)`).
  - `loja/hooks/useMenuAutoRefresh.ts` (NOVO) e `loja/hooks/useMenu.ts` (`silentRefresh`: recarrega sem o estado de carregando e só aplica se nenhuma carga explícita começou no meio). Ligado em `loja/LojaPage.tsx` e `operacao/MesaCardapioPage.tsx`.
  - Testes: `useMenuAutoRefresh.test.ts`, `ProductRow.test.tsx` e `novo/ManualCatalog.test.tsx` (NOVOS), mais 2 em `OrderCard.test.tsx` e 1 em `novo/AddItemsMode.test.tsx`.
- **Ficou para depois:**
  - a ficha técnica de uma opção (adicional) não esgota a opção, só o prato;
  - não há aviso em tempo real do esgotado para o painel: o quadro recebe ao recarregar a lista (qualquer evento de pedido já recarrega);
  - o Modo cozinha e o Salão não mostram o aviso do pedido pendente (a cozinha só vê o que foi aceito).

### P16: devolução registrada ao cancelar pedido pago (E16) — APLICADO em 15/12/2026
- **A regra (servidor, fonte única `apps/api/src/lib/paidReturn.ts`):** vale para o pedido pago "à mão" (dinheiro, maquininha, Pix pela chave da loja, vale) e depois cancelado. Tudo entra na mesma transação do cancelamento.
  - **Dinheiro recebido no caixa que está aberto:** vira DEVOLUÇÃO nesse caixa (aparece como "Devolução ao cliente", com quem lançou). O recebido continua contando e a devolução sai, então o esperado não muda. Antes o pedido sumia do esperado sem rastro.
  - **Dinheiro de caixa já fechado:** segue o fluxo que já existia (só o dono, com confirmação; a devolução sai do caixa atual).
  - **Cartão, Pix pela chave e vale:** não há o que lançar na gaveta. O pedido mostra "Devolver R$ X ao cliente" e a auditoria guarda forma, valor e motivo (`order.paid_return`).
  - **Fora:** pagamento online (o estorno é pelo provedor), mesa (o recebimento é que se estorna) e iFood.
- **API:** o `cancel` do pedido (quadro, lista e detalhe) ganha `paidReturn`: `{ method, amountCents, inCash }` ou `null`. `inCash` = a devolução já está lançada no caixa. O resumo do caixa passa a contar o pedido cancelado com devolução lançada como recebido; a devolução já entrava nas saídas.
- **Toques nas suas telas:**
  - `pedidos/detail/OrderDetailView.tsx`: na seção Cancelamento, uma linha a mais com o texto de `paidReturnText` (NOVO em `detail/detailFormat.ts`): "Devolução de R$ 40,00 em dinheiro registrada no caixa." ou "Devolver R$ 40,00 ao cliente no cartão (crédito)." (Pix: "pelo Pix").
  - `core/domain/orderDetail.ts` (`paidReturn` em `DetailCancel`) e `core/domain/auditLabels.ts` ("registrou devolução ao cliente de pedido pago").
  - **Correção no Caixa:** `controlecaixa/components/MovementsList.tsx` quebrava com uma movimentação DEVOLUCAO, porque `movementReasons["DEVOLUCAO"]` não existe. Ela já podia aparecer antes, no cancelamento de caixa fechado, e com a P16 aparece em todo cancelamento em dinheiro. Agora `caixa/cashReasons.ts` (`movementReasonLabel`) devolve "Devolução ao cliente" para esse tipo, e `core/domain/cashier.ts` aceita `DEVOLUCAO` no `CashMovement` lido. O formulário de movimentação continua só com suprimento e sangria.
  - Testes: `controlecaixa/components/MovementsList.test.tsx` (NOVO) e mais 1 em `detail/detailFormat.test.ts`.
- **Ficou para depois:** marcar "devolvido" no cartão ou no Pix (hoje é um lembrete no pedido) e uma lista do dia com as devoluções a fazer.

### P8: estornar o recebimento e reabrir a conta da mesa (E2) — APLICADO em 15/12/2026
- **A regra (servidor, `POST /api/receipts/:id/reverse` em `apps/api/src/routes/tables.ts`):** só o dono, com o código de segurança (o mesmo propósito `refund` do estorno de pedido) e um motivo da lista `RECEIPT_REVERSE_REASON_CODES` (shared-types; rótulos em `RECEIPT_REVERSE_REASON_LABELS`; "Outro" exige texto). Uma transação:
  - o recebimento fica marcado (`reversedAt`, quem, motivo, pedidos que voltaram), nunca apagado;
  - os pedidos voltam para a conta aberta da mesa (sem recebimento e sem "pago");
  - a parte em dinheiro sai do caixa aberto como DEVOLUÇÃO (sem caixa aberto: 409 `CASH_REQUIRED`, nada muda);
  - cartão, Pix e vale voltam em `toReturn` (a loja devolve pela maquininha ou pelo banco) e ficam na auditoria (`table.receive_reverse`);
  - o recebimento estornado sai das vendas, do resumo do caixa e dos relatórios.
- **API:** a conta da mesa (`GET /api/tables/:id/account`) ganha `recentReceipts`: até 5 recebimentos das últimas 24 h ainda não estornados, `{ id, receivedAt, totalCents, payments: [{ method, amountCents }], orders }`. A resposta do estorno: `{ reversed: { id, orderIds, cashCents, toReturn } }`. Erros novos no catálogo: `RECEIPT_NOT_FOUND`, `RECEIPT_ALREADY_REVERSED`, `RECEIPT_REVERSE_TEXT_REQUIRED`.
- **Toques nas suas telas:**
  - `operacao/MesasPage.tsx`: na coluna "Pedidos da mesa", logo depois da lista, o bloco NOVO `operacao/RecentReceipts.tsx` ("Recebimentos recentes": hora, formas, quantos pedidos e total). O botão "Estornar e reabrir a conta" só aparece para o dono e abre a mesma folha de cancelar (classes `cancel-dialog`, importa `pedidos/pedidos-acoes.css`), com o efeito, o que sai do caixa, o que devolver por fora e o motivo. O resultado aparece no aviso da conta (`closeNotice`) e o formulário de fechamento recomeça.
  - `operacao/TableCloseForm.tsx`: só o tipo `CloseAccount` ganha `recentReceipts?` (o formulário não muda).
  - `core/domain/auditLabels.ts`: "estornou o recebimento e reabriu a conta de mesa".
  - Teste: `operacao/RecentReceipts.test.tsx` (NOVO, 5 testes).
- **Ficou para depois:** gerente e caixa pedirem o estorno ao dono; mesas que estavam juntas não se juntam de novo (cada pedido volta à sua mesa); listar as vendas estornadas à parte nos relatórios; marcar "devolvido" no cartão ou no Pix (hoje é lembrete).


### P9: mudar o pedido de mesa (E6) — APLICADO em 15/12/2026
- **A regra (servidor, `POST /api/orders/:id/move-table` em `apps/api/src/modules/orders/orders.tableMove.ts`):** quem trabalha em Mesas (dono, gerente, caixa e garçom; a cozinha não), com um motivo da lista `TABLE_MOVE_REASON_CODES` (shared-types; rótulos em `TABLE_MOVE_REASON_LABELS`; "Outro" exige texto). Corpo: `{ tableId, reason: { code, text? } }` (`moveOrderTableSchema`). Só pedido de MESA, não cancelado, não recebido e não pago; a mesa nova precisa estar ativa, ser da loja e ser outra. Uma transação:
  - o pedido troca de mesa e a conta vai junto;
  - a troca fica numa tabela própria (`OrderTableMove`: de qual mesa para qual, quem, motivo) e entra na linha do tempo do pedido como `kind: "TABLE_MOVE"` com `item: "01 → 05"`; a auditoria (`order.table_move`) leva só códigos;
  - com o prato ainda na cozinha (Confirmado, Em preparo ou Pronto), a loja na fila (D3) e o tíquete já impresso, sai o tíquete MESA ALTERADA (`alteration.tableFrom`, schema 6); com o tíquete ainda na fila, ele já sai com a mesa nova; no modo antigo, a resposta pede para avisar a cozinha.
- **API:** resposta `{ order, move: { from, to, kitchenTicket, kitchenNotice } }`; eventos `order.updated` e `table.updated` das duas mesas. A conta da mesa (`GET /api/tables/:id/account`) passa a mandar `tableId` em cada pedido. Erros novos no catálogo: `TABLE_MOVE_NOT_TABLE`, `TABLE_MOVE_CLOSED`, `TABLE_MOVE_SAME`, `TABLE_MOVE_INACTIVE`, `TABLE_MOVE_TEXT_REQUIRED`.
- **Toques nas suas telas:**
  - `operacao/MesasPage.tsx`: botão "Mudar de mesa" em cada pedido da conta; abre a folha NOVA `operacao/MoveOrderDialog.tsx` (mesas ativas menos a atual, motivo; mesmas classes `cancel-dialog`, importa `pedidos/pedidos-acoes.css`). O resultado aparece no aviso da conta (`closeNotice`).
  - `operacao/TableCloseForm.tsx`: só o tipo dos pedidos da conta ganha `tableId?`.
  - `pedidos/detail/OrderTimeline.tsx`: linha "Mudou de mesa: 01 → 05" com o motivo.
  - `pedidos/pedidos-acoes.css`: `.cancel-dialog textarea` e `.cancel-dialog select` (com tokens), para a folha ter o seletor de mesa.
  - `core/domain/auditLabels.ts`: "mudou pedido de mesa".
  - Teste: `operacao/MoveOrderDialog.test.tsx` (NOVO, 4 testes).
- **Ficou para depois:** mover um item só; o botão no Salão 3D e no Modo garçom.

### P10: erro de entrega na mesa — desfazer a entrega e refazer prato (E9) — APLICADO em 15/12/2026
- **Desfazer a entrega (servidor, o `POST /api/orders/:id/undo` de sempre):** pedido de MESA em Concluído logo depois de "Entregue" (Pronto → Concluído), conta aberta (não recebida, não paga, sem estorno em curso). Só o dono e o gerente, nos primeiros 15 min (`DELIVERY_UNDO_WINDOW_MS`; vale para o dono também) e SEMPRE com motivo (`UNDO_REASON_CODES`). Volta para Pronto (o prato volta ao aviso do garçom). Depois do prazo: `blocked` traz `{ to: "PRONTO", kind: "UNDO", reason: "DELIVERY_UNDO_EXPIRED" }` e o desfazer responde 409 `DELIVERY_UNDO_EXPIRED`. O "Voltar um passo" e a folha de motivo que já existem funcionam sozinhos (`canUndo`).
- **Refazer prato (servidor, `POST /api/orders/:id/remake` em `apps/api/src/modules/orders/orders.remake.ts`):** dono e gerente; pedido de MESA em Pronto ou Concluído, conta aberta. Corpo: `{ itemIds, reason: { code, text? }, stockWasted? }` (`remakeOrderSchema`; motivos em `REMAKE_REASON_CODES`/`REMAKE_REASON_LABELS`: faltou, mesa errada, devolveu, outro; "Outro" exige texto). Uma transação:
  - o pedido volta para Em preparo, sem cobrar de novo; o histórico ganha uma linha `kind: "REMAKE"` com os pratos (`item: "1× Pizza"`) e o motivo;
  - `stockWasted` (o prato feito se perdeu): os insumos dos pratos refeitos saem como DESPERDÍCIO, motivo `PEDIDO_REFEITO` (o CMV da venda não muda);
  - com a loja na fila e o tíquete já impresso, sai o tíquete REFAZER (`alteration.remake` = o motivo, `alteration.added` = os pratos; schema 6); no modo antigo, a resposta pede para avisar a cozinha;
  - auditoria `order.remake` só com códigos.
- **API:** resposta `{ order (detalhe), remake: { items, kitchenTicket, kitchenNotice, stockWasted } }`. O detalhe do pedido ganha `canRemake` (só no detalhe). O Modo cozinha (`GET /api/orders/kitchen`) ganha `remake` em cada pedido: os pratos ("1× Pizza") enquanto a última mudança for o "Refazer"; some quando a cozinha marca Pronto. Erros novos no catálogo: `DELIVERY_UNDO_EXPIRED`, `REMAKE_FORBIDDEN`, `REMAKE_INVALID`, `REMAKE_TEXT_REQUIRED`.
- **Toques nas suas telas:**
  - `pedidos/detail/OrderDetailPanel.tsx`: depois das ações extras, o bloco NOVO `pedidos/detail/RemakeAction.tsx` (botão "Refazer prato" só com `canRemake`; folha com os pratos, o motivo e "O prato feito se perdeu", que já vem marcado em "mesa errada" e "devolveu"; mesmas classes `cancel-dialog`). O resultado aparece ao lado do botão e o detalhe recarrega.
  - `core/domain/orderDetail.ts`: `OrderDetail` ganha `canRemake?`.
  - `pedidos/detail/OrderTimeline.tsx`: linha "Refazer: 1× Pizza" com o motivo (tom de desfazer).
  - `pedidos/cozinha/CozinhaPage.tsx`: faixa "REFAZER: 1× Pizza" no cartão, com a mesma classe da observação (`cozinha-card__notes`; nenhum CSS novo).
  - `pedidos/orderActions.ts`, `pedidos/orderErrors.ts` e `core/domain/orders.ts`: o motivo de bloqueio `DELIVERY_UNDO_EXPIRED` ("A entrega só volta nos primeiros 15 min.").
  - `core/domain/stock.ts`: `SYSTEM_WASTE_REASONS` ganha `PEDIDO_REFEITO` ("Prato refeito (perdido)") para o Histórico do estoque e o Lucro.
  - `core/domain/auditLabels.ts`: "mandou refazer prato de mesa".
  - Testes: `pedidos/detail/RemakeAction.test.tsx` (NOVO, 5 testes); um caso a mais em `pedidos/cozinha/CozinhaPage.test.tsx` e em `pedidos/orderActions.test.ts`.
- **Programa da impressora:** tíquete REFAZER ("REFAZER", "MOTIVO:", a lista REFAZER e o pedido completo para conferir). O instalador NÃO foi refeito: as versões antigas imprimem o resumo no OBS.
- **Ficou para depois:** o garçom e o caixa pedirem o desfazer ou o refazer pela tela (hoje avisam o dono ou o gerente).

---

## Exceções da operação, FASE 1 — APLICADO em 15/12/2026 (a pedido do dono: "pode começar a fase 1 com as suas sugestões")

Propostas P1, P2, P3, P4, P5, P13, P14 e P15 da auditoria (`/dev/excecoes`, `docs/AUDITORIA-EXCECOES.md`). O dono autorizou mexer nas telas existentes nesta fase; abaixo, **cada toque** nas suas telas. Visual: só `StateMessage`, `StatusBadge`, `Button` e as classes que já existiam (a folha de motivo reaproveita as classes `cancel-dialog`); CSS novo só com tokens. O Salão 3D (a cena) não mudou.

**Telas e arquivos NOVOS (não mexem no existente):**
- `features/pedidos/components/UndoReasonDialog.tsx` — folha "Por que voltar um passo?" (Toque errado / Marcado antes da hora / Cliente mudou o pedido / Outro com texto até 200).
- `features/pedidos/detail/OrderTimeline.tsx` — "Histórico do pedido" no detalhe: o quê, quem (nome de exibição ou só o papel, **nunca o e-mail**), quando e motivo. Estilo `.pedido-timeline*` em `pedidos-detalhe.css`.
- `features/pedidos/components/ConnectionNotice.tsx` + `hooks/useConnection.ts` — faixa "Sem internet neste aparelho." (na hora) ou "Sem conexão com o servidor. Tentando de novo…" (depois de 5 s fora). Some sozinha quando volta.
- `shared/net/deviceOnline.ts` — `isDeviceOffline()` e o texto do bloqueio de envio.
- `features/impressoras/printHealth.ts`, `hooks/usePrintHealth.ts`, `PrintHealthBanner.tsx` — faixa "A impressora não responde…" / "N pedidos não foram impressos…" com link para a fila (o dono vai para Impressoras quando a impressora não responde).

**O que mudou no que já existia:**
- `features/pedidos/PedidosPage.tsx` — faixa de conexão, faixa de impressão, aviso ao dono "Um caixa foi fechado com diferença acima da tolerância" (link "Ver o caixa", botão "Fechar"); "Voltar um passo" (cartão e detalhe) abre a folha de motivo; o "Desfazer" do aviso manda "Toque errado".
- `features/pedidos/hooks/usePedidos.ts` — `cashAlert`/`dismissCashAlert` (evento `cashier.difference_over_tolerance`); `undo(id, reason?)`; opção `onEvent` (repassa cada evento do tempo real, para a faixa de impressão não abrir outra conexão).
- `features/pedidos/detail/OrderDetailPanel.tsx` — aviso "Pagamento para conferir" quando `payment.reconcileRequired`; linha do tempo no fim.
- `features/pedidos/historico/HistoricoPage.tsx` — "Voltar um passo" também pela folha de motivo.
- `core/gateways/OrdersGateway.ts` e `http/HttpOrdersGateway.ts` — `undo(orderId, reason?)` manda `{ reason: { code, text? } }`.
- `core/gateways/RealtimeGateway.ts` e `http/WebSocketRealtimeGateway.ts` — método **opcional** `watchConnection(listener)`: avisa quando o tempo real cai e volta (não abre conexão; segue as do `subscribe`). Eventos e reconexão não mudaram.
- `core/domain/orderDetail.ts` — `timeline?`. `core/domain/manualOrder.ts` — `DISCOUNT_REASON_LABELS` (os rótulos saíram de `ManualOrderPage.tsx`, que agora importa daqui).
- `features/pedidos/novo/ManualOrderPage.tsx` — sem internet no aparelho, não tenta enviar e avisa.
- `features/pedidos/cozinha/` (Modo cozinha) — cartão "Pedido X cancelado. Pare o preparo." com motivo e itens riscados, na coluna onde estava, por 10 min, até "Ok, vi"; apita no cancelamento; faixas de conexão e de impressão.
- `features/operacao/TableCloseForm.tsx` e `tableClose.ts` — com desconto, "Motivo do desconto" é obrigatório (mesma lista do balcão); aviso quando a mesa ainda tem pedido não entregue.
- `features/operacao/MesasPage.tsx` — estado da mesa ganha " · Paga, aguardando pratos". `features/salao/SalaoPage.tsx` (painel lateral, não a cena 3D) — selo "Paga, aguardando pratos" e faixa de conexão. `features/salao/types.ts` — `paidAwaitingOrders?`.
- `features/operacao/MesaCardapioPage.tsx` (QR da mesa) — manda `idempotency-key` e guarda a chave na aba (`features/loja/orderAttempt.ts`); sem internet não tenta enviar.
- `features/loja/hooks/useOrderFlow.ts` e `orderAttempt.ts` (vitrine) — chave da tentativa guardada na aba (sobrevive a recarregar); sem internet não tenta enviar.
- `features/impressoras/PrintQueuePage.tsx` — "Imprimir de novo" para tíquete que Falhou (antes só "Imprimir agora" para o Parado); descrição da página citando os dois.
- Testes ajustados nas suas telas: `PedidosPage`, `usePedidos`, `HistoricoPage`, `OrderDetailPanel`, `CozinhaPage`, `TableCloseForm`, `tableClose`, `MesaCardapioPage`, `useOrderFlow`, `PrintQueuePage`, `WebSocketRealtimeGateway`.

**API (o que já existe para as telas):**
- `POST /api/orders/:id/undo` aceita `{ reason: { code: "TOQUE_ERRADO"|"ANTES_DA_HORA"|"CLIENTE_MUDOU"|"OUTRO", text? } }`. Fora da janela de 2 min (só o dono) sem motivo ⇒ 400 `UNDO_REASON_REQUIRED`. Cancelar e desfazer gravam a auditoria na mesma transação.
- `GET /api/orders/:id` traz `timeline: OrderTimelineEntry[]` (até 60). `GET /api/orders/kitchen` traz `canceled: KitchenCanceledView[]`.
- `GET /api/tables` traz `paidAwaitingOrders` por mesa; a conta traz `undeliveredOrders`; receber com desconto exige `discountReason` (400 `VALIDATION_ERROR` em `fields.discountReason`). Trocar garçom, juntar, separar e receber auditados na mesma transação (o garçom anterior também).
- `GET /api/print-jobs/health` (áreas Pedidos ou Mesas) e `POST /api/print-jobs/:id/print-now` também para FAILED.
- Rota de pedido do QR aceita `Idempotency-Key` (reenvio devolve o pedido já gravado).
- A lista de pedidos já trazia `printMode` (faixa "Avise a cozinha"); o teste de campos permitidos (`orders-privacy`) agora o inclui.

**Diferenças do proposto (decididas na implementação):**
- Desfazer dentro da janela não obriga motivo (o "Desfazer" do aviso usa "Toque errado"); fora da janela é obrigatório. Juntar e separar mesas são auditados sem pedir motivo (rotina).
- O motivo do desconto da mesa fica só como código na auditoria (sem migração, sem texto livre).
- "Paga, aguardando pratos" é texto e selo: o status da mesa e a cena 3D não mudam, e o aviso some 6 h depois do pagamento.
- Envio bloqueado só quando o aparelho está sem rede nenhuma (`navigator.onLine`). Queda só do servidor não bloqueia: o envio tenta e a chave de idempotência evita o duplicado (bloquear por queda do WebSocket travaria lojas cuja rede barra WebSocket).
- No Modo cozinha o link da faixa de impressão vai sempre para a fila (lá não se busca o papel de quem está logado).
- D3 (o dono respondeu "o modo de impressão deve ser em fila"): **loja nova já nasce no modo fila**. Lojas antigas continuam como estão e trocam na tela Impressoras (a troca já reconcilia os tíquetes). O alerta "fila sem impressora", o atraso da fila e o aviso do checklist "A impressão automática está ligada, mas nenhuma impressora conectou" só contam loja que tem impressora cadastrada, para a loja recém-criada (que pode usar só a tela) não virar alerta. Nenhuma tela sua mudou por isso. Ficou para depois o tíquete de cancelamento no modo LEGACY (P4): nas lojas antigas a cozinha sabe pelo cartão no Modo cozinha e o quadro mostra "Avise a cozinha".
- Desfazer não avisa o iFood (o iFood não tem como desconfirmar) nem a impressora.
- **Impressões antigas (pedido do dono, 15/12/2026):** a impressora só imprime sozinha o pedido que ficou imprimível nas últimas 12 h (a mesma janela da fila). Vale para a 1ª impressora de uma loja no modo antigo e para a troca para a fila: o histórico de pedidos nunca impressos não sai mais de uma vez na cozinha. Na tela Fila de impressão, o aviso "N tíquetes aguardam retomada" conta só os das últimas 24 h e não aparece em loja sem impressora cadastrada. Nenhuma tela sua mudou.

**PROPOSTAS para você revisar:**
- QR da mesa: depois de 408/5xx o envio fica travado até abrir "Meus pedidos". Com a chave de idempotência, dá para liberar o reenvio direto; e hoje um 500 é tratado como "pode ter ido" (seguro, mas mais travado que o necessário).
- Se quiser, a faixa de conexão pode ir também para Mesas e Histórico (hoje: quadro, Modo cozinha e Salão).

---

## Exceções da operação em /dev/excecoes — NOVA tela de documentação, 15/12/2026 (a pedido do dono)

- Tela nova, só em desenvolvimento (`app/dev/excecoes`; os fluxos do sistema ficam em `/plataforma/fluxos`). Não muda nenhuma tela existente.
- É a auditoria de exceções que o dono pediu: **matriz central** de quem pode o quê (hoje e proposta), **estados do pedido × ações**, **15 cenários com fluxograma** (erro ao lançar, item errado, cancelar item, alterar na cozinha, cancelar em preparo, duplicado, transferir mesa, trocar garçom, reabrir mesa, dividir e juntar contas, produto indisponível, erro de entrega, falha de impressão, sem conexão, divergências), **25 falhas** e **18 propostas** em 3 fases. Resumo, mermaid de cada cenário e as 6 decisões do dono em `docs/AUDITORIA-EXCECOES.md`.
- Nos fluxogramas a cor diz o que existe hoje (verde já existe, amarelo em parte, vermelho é proposta, neutro é decisão ou fora do sistema), como na aba "Restaurante" de `/plataforma/fluxos`.
- Reaproveita **sem alterar** o `FlowChart`/`LevelChip` da Saúde do sistema, as classes de `features/fluxos/fluxos.css` e `PageHeading`, `Panel`, `Tabs`, `DataTable`, `StatusBadge`, `StateMessage`. CSS novo (`features/excecoes/excecoes.css`) só com tokens.
- Dados em `features/excecoes/` (`falhas.ts`, `matriz.ts`, `cenarios.ts`) com teste (`excecoes.test.ts`) que reprova id repetido, seta para caixa que não existe, falha sem proposta e arquivo citado que sumiu.
- **Nada foi implementado nesta entrega.** A fase 1 veio depois, com autorização do dono: ver a seção "FASE 1" acima.
- **Decisões do dono respondidas em 15/12/2026** (tabela no fim da tela; `DECISOES` em `matriz.ts` ganhou `resposta` e `efeito` no lugar de `sugestao`): D1 o gerente também aprova cancelamento; D2 a cozinha segue cancelando antes do preparo; D3 fila como padrão (aplicada); D4 estoque zerado esgota sozinho; D5 o cliente do QR **não** pede cancelamento; D6 item preparado e cancelado vira desperdício. A matriz proposta foi ajustada: a cozinha saiu da linha "Cancelar antes do preparo" e o cliente saiu de "pede".

---

## Modo garçom (tela nova para o celular do garçom) — APLICADO em 15/12/2026 (a pedido do dono)

**Tela nova `/dashboard/mesas/garcom`** (Mesas > **Modo garçom**, ao lado de "Salão 3D"): o garçom deixa aberta no celular e é avisado quando a cozinha toca "Pronto" num pedido de mesa ou quando uma mesa chama pelo QR.
- **Mesas chamando** ("Chamar atendente" e "Pedir a conta", tom de atenção como o aviso do Salão) com o botão **"Atendido"** (a mesma rota do Salão 3D, `POST /api/tables/:id/alerts/clear`, reaproveitando `clearAlert` de `features/salao/useSalao.ts`).
- **Pratos prontos** com **"Entregue na mesa"** (os mesmos itens da faixa "Prato pronto").
- "Sua mesa" primeiro; filtro **"Todas as mesas" / "Só as minhas"** guardado no aparelho (`vitrynow.garcom.filtro`). Com "Só as minhas" vazio, diz quantos avisos são de outras mesas e oferece "Ver todas as mesas".
- Aviso novo: **bipe** (o mesmo som e a mesma chave `vitrynow.garcom.som` da faixa), **vibração** e, se o garçom saiu da tela, **notificação do navegador** (botão "Ativar notificações" / "Notificações ligadas/desligadas", guardado em `vitrynow.garcom.notificacao`). Tela **sempre acesa** enquanto aberta.
- Atualiza em tempo real e a cada 20 s. Falha de carga: aviso com "Tentar de novo".
- **Limite combinado com o dono:** sem push de verdade. Com o navegador fechado não há aviso. No iPhone a notificação só existe com o site instalado na tela inicial; fora disso a tela explica e segue com som e tela acesa.
- Arquivos novos: `features/operacao/garcom/` (`GarcomPage.tsx`, `useGarcom.ts`, `waiter.ts`, `notify.ts`, `garcom.css`, teste), `app/dashboard/mesas/garcom/page.tsx` e **`public/garcom-sw.js`** (service worker só desta tela: no Android a notificação só existe por ele; não guarda cache, não intercepta requisição e não recebe push; escopo `/dashboard/mesas/garcom`).
- Reaproveitado (código meu, de hoje): `useServe` agora recebe a rota e o intervalo (e devolve `loadFailed`); a trava de tela acesa do Modo cozinha virou `features/pedidos/cozinha/useWakeLock.ts`; `useArrivalChime` ganhou um retorno opcional `onArrive` (vibração e notificação).
- Conferido no celular: a barra de baixo do painel cobria o último "Entregue na mesa". `garcom.css` e `cozinha.css` (Modo cozinha fora da tela cheia) ganharam espaço no fim da página até 800px, igual ao Início e a Mesas; o Modo garçom também usa a largura e a margem de página do design system (`--ds-page-width`, `--ds-page-gutter`), como `.mesas`.

**O que mudou no que já existia (mínimo):**
- `core/navigation/panelNavigation.ts`: entrada "Modo garçom" no grupo Mesas, depois de "Salão 3D" (ícone `bell`).
- `features/shell/components/SectionNav.test.tsx`: Mesas agora mostra 3 abas; teste novo garante que no Modo garçom a aba ativa é ele, não "Mesas e QR".

**API:** `GET /api/orders/waiter` → `WaiterBoardView` (`@meucardapio/shared-types`): os pratos prontos de `ready-to-serve` + `calls` (mesas ativas com chamado em aberto: mesa, tipo, desde quando, garçom responsável e `mine`). Funcionário: área Mesas.

---

## Aviso ao garçom ("Prato pronto") e o fluxo completo em /plataforma/fluxos — APLICADO em 15/12/2026 (a pedido do dono)

**Aviso ao garçom:** quando a cozinha toca "Pronto" num pedido de MESA, aparece a faixa **"Prato pronto para servir"** no topo do **Salão 3D** e de **Mesas e QR** (as áreas da função Garçom). Sem prato pronto, a faixa não aparece.
- Cada linha: mesa, número do pedido, "pronto há N min", de quem é a mesa ("Sua mesa" para o garçom responsável, que vem primeiro; senão "Garçom: nome"), nome do cliente e os itens.
- Botão **"Entregue na mesa"** (o passo vem do servidor; mesma rota do quadro, `POST /api/orders/:id/transition`): o pedido fica Concluído e sai da faixa. Pedido que outro aparelho já entregou: aviso de `explainOrderError` e recarga.
- **Bipe** quando um prato fica pronto com a tela aberta (abrir a tela não apita); "Som ligado/desligado" guardado no aparelho em `vitrynow.garcom.som`.
- Atualiza em tempo real (filtro `affectsBoard` do quadro) e a cada 30 s.
- Arquivos novos: `features/operacao/servir/ServeAlert.tsx`, `useServe.ts`, `servir.css` (tokens; mesmo formato do `salao-panel__alert`, no tom "ok").
- O bipe do Modo cozinha virou um hook reaproveitado pelos dois: `features/pedidos/cozinha/useArrivalChime.ts`.

**O que mudou no que já existia (mínimo):**
- `features/salao/SalaoPage.tsx`: `<ServeAlert />` logo abaixo das mensagens, fora do modo "Organizar salão".
- `features/operacao/MesasPage.tsx`: `<ServeAlert />` abaixo do "Como funciona".

**API:** `GET /api/orders/ready-to-serve` → `ServeBoardView` (`@meucardapio/shared-types`): pedidos de MESA em Pronto, com mesa, itens, garçom responsável e `mine`; sem telefone, valores nem pagamento. Funcionário com área Pedidos ou Mesas acessa.

**/plataforma/fluxos:** aba nova **"Restaurante: da chegada à entrega"** (logo depois de "Restaurante: mesa até a cozinha"): o caminho inteiro do pedido de mesa, em "S", da chegada até a mesa livre, com o aviso ao garçom e a entrega.

---

## Modo cozinha dentro de Pedidos — APLICADO em 15/12/2026 (a pedido do dono)

O dono decidiu que a tela da cozinha é a tela de Pedidos; a sugestão aceita foi um "modo cozinha" dentro dela, sem criar outro sistema.

**Tela nova:** `app/dashboard/pedidos/cozinha` → `features/pedidos/cozinha/CozinhaPage.tsx`.
- Duas colunas: **A preparar** (aceitos) e **Em preparo**. Quem espera há mais tempo fica no topo. Pronto sai da tela.
- Cartão grande: número, mesa (ou "Retirada · nome" / "Entrega · nome"), há quanto tempo está na etapa (aviso aos 10 min, alerta aos 20), observação do pedido em destaque, itens com adicionais, opções e observação do item.
- Um botão grande por pedido com o passo que o **servidor** libera (`allowedTransitions`: "Iniciar preparo", "Pronto"), pela mesma rota do quadro (`POST /api/orders/:id/transition`), com o mesmo "Desfazer" (`UndoToast`) e os mesmos textos de erro (`explainOrderError`).
- Pedido novo ainda não aceito NÃO aparece (o aceite continua no quadro): só o aviso "N pedidos novos esperando o aceite no balcão".
- Botões: **Som ligado/desligado** (dois bipes gerados no navegador quando chega pedido novo; preferência guardada no aparelho em `vitrynow.cozinha.som`), **Tela cheia** (só a área da cozinha, sem o menu; some se o navegador não suportar) e "Voltar para Pedidos". A tela fica acesa enquanto aberta (Wake Lock, quando o navegador tem).
- Atualiza em tempo real (mesmo filtro de eventos do quadro, `affectsBoard`) e a cada 60 s como reserva.
- Visual: classes e tokens do quadro (`pedidos__count`, `pedidos__notice`, `pedidos__loading`, cores das etapas); CSS em `features/pedidos/cozinha/cozinha.css`, só tokens, quebra em 800 px.

**O que mudou no que já existia (mínimo):**
- `features/pedidos/PedidosPage.tsx`: link "Modo cozinha" no topo, ao lado de Agendados.
- `core/navigation/panelNavigation.ts`: item "Modo cozinha" (área PEDIDOS), depois de "Pix pendentes". Aparece nas abas de Pedidos e na busca do menu; `SectionNav.test.tsx` atualizado com a aba nova.

**API (lado backend):** `GET /api/orders/kitchen` devolve `KitchenBoardView` (`@meucardapio/shared-types`): só aceitos e em preparo, com itens completos (adicionais e opções como no tíquete) e **sem** telefone, endereço, valores nem pagamento; `waitingAccept` = contagem dos novos. Funcionário com área Pedidos ou Mesas acessa.

**Achado (não aplicado no quadro):** no celular (390 px) o toast "Desfazer" de Pedidos corta o botão: `.pedidos-toast` centraliza com `left: 50%` + `translateX(-50%)`, e a largura automática fica em meia tela. No modo cozinha corrigi só dentro dele (`.cozinha .pedidos-toast { width: max-content; }`); a mesma linha em `pedidos-acoes.css` resolveria no quadro.

**Sugestão (não aplicada):** o quadro principal não tem aviso sonoro de pedido novo. Se quiser, `features/pedidos/cozinha/chime.ts` pode ser reaproveitado no quadro para os pedidos que chegam em "Novos".

---

## Mesa até a cozinha: links da mesa (NFC), Reels na mesa com métricas e reserva pelo cliente — APLICADO em 15/12/2026 (a pedido do dono)

O dono pediu o roteiro do restaurante: NFC na mesa → links → cardápio ou Reels que já sabem a mesa → balcão no Salão 3D → cozinha. A avaliação no Google fica **fora** da plataforma (decisão dele). Tudo reaproveita o visual que já existe; nada foi redesenhado.

**Telas novas**
- `app/loja/[slug]/m/[token]/links` (**links da mesa**, o endereço do NFC): mesmo visual do linktree. Mostra o nome da mesa (`features/loja/links/TableBadge.tsx`, via `GET /stores/:slug/tables/:qrToken`) e, antes das redes, os botões da casa: "Fazer pedido" (cardápio da mesa), "Ver pratos em vídeo" (Reels da mesa, `?reels=1`, só com vídeo publicado) e "Reservar mesa" (só com reserva pelo link ligada). Meta `referrer: no-referrer`, sem indexação.
- `app/loja/[slug]/reservar` (**reserva pelo cliente**): moldura do linktree + campos `loja__label`/`loja__field`/`loja__cta`. O cliente informa nome, telefone, pessoas, dia e hora (no fuso da LOJA, `zonedToUtc`) e acompanha a resposta na mesma página; o código fica só no aparelho (localStorage) e vai no corpo da consulta. CSS novo: `features/loja/reserva/reserva.css` (só tokens `--loja-*`).

**Toques no existente (pedidos pelo dono)**
- `app/loja/[slug]/links/page.tsx`: o desenho do linktree foi **movido sem mudar** para `features/loja/links/LinktreeView.tsx` (as duas páginas usam o mesmo). Diferença visível: botão "Reservar mesa" quando a loja aceita reserva pelo link.
- `features/operacao/MesaCardapioPage.tsx`: botão "Ver em vídeo" na barra da mesa (mesmo estilo de "Meus pedidos") abre o **mesmo `ReelsMenu` em tela cheia** do cardápio da loja. O carrinho é o da mesa: o pedido sai como pedido DESTA mesa. Abre direto em vídeo com `?reels=1` ou quando a loja escolheu o modelo Reels. CSS: 2 regras em `mesa-cardapio.css` (o vídeo vai até o pé da tela, ou até o carrinho). O nome da mesa ("Mesa 07") virou `tableDisplayName` em `features/loja/publicPaths.ts`.
- `features/loja/reels/ReelsMenu.tsx`: props opcionais `tableLabel` (chip da mesa no topo, `.reels-menu__table`) e `onReelEvent` (métricas). `ReelsFeed.tsx` (`ReelsViewer`) ganhou `onReelEvent`; `ReelMedia.tsx` ganhou `onStarted`/`onWatched` (uma vez por vez que o vídeo fica ativo; "assistiu" = 95 % da duração). A prévia do painel não manda métrica.
- `features/loja/LojaPage.tsx`: passa `onReelEvent` com origem `MENU` (só isso).
- `features/reels/ReelsPage.tsx`: linha de números em cada vídeo (últimos 30 dias: visualizações, até o fim, toques em pedir e a parte "na mesa"), de `GET /api/reels/stats`. Se a métrica falhar, a lista segue igual.
- `features/salao/SalaoExtras.tsx` (gaveta Reservas): pedidos do cliente chegam como **"Aguardando confirmação"** (tom `info`) com o telefone, um seletor de mesa, "Confirmar" e "Recusar"; no topo, a chave do dono **"Receber pedidos de reserva pelo link"** (`Switch` de `shared/ui`). `SalaoPage.tsx`: o botão "Reservas" mostra quantos pedidos aguardam (`StatusBadge` warning), vindo de `reservationRequests` em `GET /api/tables` (`useSalao`). CSS: `.salao-res__online` em `salao.css`.
- `features/operacao/MesasPage.tsx`: botão **"Copiar link do NFC"** ao lado de "Copiar link" (copia `qrPath + "/links"`).

**Backend (lado backend)**
- Migração `20261218120000_reserva_cliente_metricas_reels`: status `REQUESTED` em `ReservationStatus`, `Reservation.createdByUserId` opcional e `publicTokenHash`, `Store.reservationsOnline` (desligado por padrão) e a tabela `ReelStat` (só contadores por vídeo, dia e origem).
- Rotas: `POST /stores/:slug/reservations` (pedido; 2 por minuto por origem, até 30 aguardando por loja, horário entre 30 min e 60 dias, até 20 pessoas), `POST /stores/:slug/reservations/lookup`, `POST /api/reservations/settings` (só dono), `POST /stores/:slug/reels/:reelId/events` e `GET /api/reels/stats`. O cardápio público ganhou `store.reservations`. Textos de erro novos no catálogo: `RESERVATIONS_OFFLINE`, `RESERVATION_TIME_INVALID` e `RESERVATION_REQUESTS_FULL`.

**Cozinha (só sugestão, nada feito):** o dono decidiu que a tela da cozinha é a tela de Pedidos. Proposta para quando quiser: um "modo cozinha" dentro de Pedidos, com só Aceitos e Em preparo, cartões grandes, um botão "Pronto" e aviso sonoro. Seria uma variação da mesma tela, não uma tela nova.

## Fluxos do sistema (hoje em /plataforma/fluxos) — NOVA tela de documentação, 15/12/2026 (a pedido do dono)

- **Atualização (16/12/2026):** a tela foi para a plataforma, em `/plataforma/fluxos` (PR #286, só administrador da plataforma). A rota `/dev/fluxos` saiu na junção com a `main`; as abas "Restaurante: mesa até a cozinha" e "Restaurante: da chegada à entrega" entraram lá. Não muda nenhuma tela existente.
- Reaproveita **sem alterar** o `FlowChart` da Saúde do sistema (`features/plataforma/saude`) e os componentes `PageHeading`, `Panel`, `Tabs`, `DataTable` e `StatusBadge`. O CSS novo (`features/fluxos/fluxos.css`) só usa tokens.
- Conteúdo: 11 fluxogramas e 34 pontos de atenção da auditoria (`features/fluxos/achados.ts`). O resumo está em `docs/AUDITORIA-SISTEMA.md`.
- Vários pontos são de telas do sócio, por exemplo a faixa do plano, o login e os nomes das faixas do quadro. Ficam só como proposta, nada foi corrigido.

## Programa da impressora para baixar na página Impressoras — APLICADO em 15/12/2026 (a pedido do dono; feito sobre os PRs #281 e #282)

- **Toque no existente:** `features/impressoras/ImpressorasPage.tsx` ganhou o painel novo **"Programa da impressora"** (`components/PrintClientDownloadPanel.tsx`), logo abaixo do "Como fazer" e fora do bloco das chaves (quem não é dono também baixa). Tem o botão **"Baixar para Windows"** (link para o instalador), o **endereço do servidor** (`API_URL`) com "Copiar endereço", o lembrete de gerar a chave em "Nova chave" e o aviso do Windows ("O Windows protegeu o computador" > "Mais informações" > "Executar assim mesmo", porque o instalador ainda não tem assinatura digital). CSS: só `.print-download__steps` em `impressoras.css` (o resto reaproveita `impressoras-card__token` e `print-settings__*`). Testes novos em `ImpressorasPage.test.tsx` (link, copiar endereço, download visível com 403 nas chaves).
- **Instalador servido pelo próprio app:** o arquivo fica em `public/downloads/Vitry-Impressao-Setup.exe` (2,4 MB) e o link é `/downloads/Vitry-Impressao-Setup.exe`, fonte única em `features/impressoras/printClientDownload.ts` (`PRINT_CLIENT_DOWNLOAD_URL`), com o atributo `download`. `downloads` entrou em `RESERVED_SLUGS` (guarda de `core/routing/storeRoutes.test.ts`); o Caddy já manda esse caminho para o web fora do limite do cardápio. Teste novo `features/impressoras/printClientDownload.test.ts`: o arquivo existe e é um executável do Windows. Versão nova do programa só troca o `.exe` (`apps/print-client/tools/publish-web.ps1`; ver `apps/print-client/README.md`, "Publicar uma versão").
- **Texto do "Como fazer" (`packages/shared-types/src/tutorials.ts`, lado backend):** o passo 1 dizia "Peça o instalador à equipe VitryNow"; agora manda tocar em "Baixar para Windows".

## /api/privacy/status sem 404 no console — 1 toque no existente (15/12/2026, a pedido do dono)

- Com a privacidade desligada (padrão até o parecer jurídico), `GET /api/privacy/status` respondia 404 e o navegador mostrava erro no console em toda carga do painel. Agora responde 200 `{ enabled: false }` para o dono logado (`{ enabled: true, reauth }` quando ligada); as rotas de ação continuam 404 FEATURE_DISABLED.
- `privacyApi.status()` converte `enabled: false` em "indisponível" (a tela Privacidade não muda). **Toque no existente:** `features/shell/DashboardShell.tsx` passou a usar `privacyApi.status()` no lugar do `FetchHttpClient` próprio (sem isso o menu mostraria "Privacidade" desligada).

## Conceder cortesia na Cobrança da loja (Plataforma) — diálogo NOVO + 1 botão (15/12/2026, a pedido do dono)

- **O que é:** só ADMIN. A loja fica no plano escolhido (só os à venda), **sem cobrança**, até o fim do dia escolhido (no máximo 5 anos). Vale para loja em teste ou ativa (desfaz cancelamento); nunca encurta um período já pago; não registra pagamento nem gera comissão de parceiro. Motivo obrigatório, código por e-mail e senha (como o pagamento manual). Auditado como `subscription.courtesy`.
- **API:** `POST /api/platform/stores/:id/subscription/courtesy` `{ planCode, until, reason, password }` + cabeçalho `x-mfa-challenge` (propósito `platform_billing`). Erro novo no catálogo: `COURTESY_UNTIL_INVALID`.
- **Web (telas da Plataforma, criadas pelo lado backend):** `features/plataforma/cobranca/CourtesyDialog.tsx` (+ teste), `billingApi.grantCourtesy`, `addYearsInput`/`courtesyUntilFromInput` em `billingModel.ts`; botão "Conceder cortesia" no painel Cobrança (`StoreBilling.tsx`, entre "Trocar plano" e cancelar/desfazer); rótulos na Auditoria. Ajuste o visual se quiser.

## Limite de requisições (429) agora em português + cadastro direto ao assistente (14/12/2026, verificação de rotas a pedido do dono)

- **O que mudou na API (nada no `apps/web`):** o limite do Fastify (teto global de 300 req/min por cliente e o `config.rateLimit` das rotas: login, cadastro, mídia, domínios etc.) respondia `{ statusCode: 429, error: "Too Many Requests", message: "Rate limit exceeded, retry in 1 minute" }`, sem `code`, e o painel mostrava o inglês cru (visto no card "Itens do cardápio" da Visão geral). Agora todo 429 tem o corpo único `{ error: "Muitas tentativas. Aguarde um minuto e tente de novo.", code: "RATE_LIMITED" }`, o mesmo do `tooMany()` (`RATE_LIMITED_BODY` em `apps/api/src/lib/slidingLimit.ts`), com `Retry-After`. O `extractErrorMessage` já resolve `RATE_LIMITED` pelo catálogo: nada a mudar no web.
- **APLICADO em 14/12/2026 (a pedido do dono), toque no existente:** depois do cadastro, `features/auth/RegisterPage.tsx` fazia `router.replace("/dashboard/primeiros-passos")` e, um instante depois, o `SetupWizardGate` trocava para `/dashboard/comecar` (o dono via o checklist piscar antes do assistente). Agora o cadastro vai direto para `SETUP_WIZARD_HREF` (importado de `features/onboarding/comecar/SetupWizardGate.tsx`). Nada se perde: o dono já caía no assistente, e ele sai para `/dashboard`. Teste novo `features/auth/RegisterPage.test.tsx` (vai ao assistente; cadastro recusado fica na tela com o erro). O roteiro de QA (`scripts/qa/smoke.mjs`) espera o assistente e marca "fazer depois" pela API (`POST /api/store/profile/wizard-seen`).
- **Roteiros de QA atualizados (`scripts/qa`, lado backend/infra):** `smoke.mjs`, `storefront.mjs` e `platform-acceptance.cjs` acompanham as telas atuais (cardápio na raiz, Caixa por ações, "Mesas e QR", "Opções de produtos", menu por grupos, assistente "Começar", Aparência sem o campo de URL da capa, vitrine sem seletor de tema). `compose-platform-fixture.ps1` funciona no Windows PowerShell 5.1. Rodadas seguidas do `smoke.mjs` precisam de ~1 min entre elas (o teto de 300 req/min vale para 127.0.0.1).

## Portal do parceiro (/parceiro) — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **O que é:** o parceiro entra no próprio portal para acompanhar as lojas que indicou e as comissões. Entrada com **e-mail + senha + código enviado por e-mail** (sem app autenticador). A senha é criada pelo próprio parceiro, por um link que a equipe manda da ficha do parceiro (convite) ou que ele pede em "Esqueci a senha" (só quem já tem acesso recebe).
- **Telas novas** (`features/parceiro/*`, layout `app/parceiro/layout.tsx` com `noindex` e `no-referrer`; reaproveitam `platform.css` e `parceiros.css`, e o resto fica em `features/parceiro/parceiro.css`, só com tokens):
  - **`/parceiro/entrar`** (`PartnerLogin.tsx`): e-mail e senha → código do e-mail. Senha errada mostra "E-mail ou senha incorretos."; código vencido ou bloqueado volta para a senha.
  - **`/parceiro/senha#token=…`** (`PartnerSetPassword.tsx`): cria a senha (10+ caracteres, `MIN_PASSWORD_LENGTH`). O token vem no fragmento e sai da barra de endereço assim que é lido. Link vencido leva ao "Esqueci a senha".
  - **`/parceiro/esqueci`** (`PartnerForgot.tsx`): a resposta é a mesma para qualquer e-mail.
  - **`/parceiro`** (`PartnerPortal.tsx`): totais (a receber, já recebido, regra), link de indicação com "Copiar link" (desligado se a parceria estiver pausada), **Suas lojas** (nome, plano, desde quando, situação resumida), **Extrato de comissões**, **Pagamentos recebidos** e **Seus dados** (o parceiro muda só o telefone; e-mail e chave Pix ficam com a equipe). As tabelas têm poucas colunas (detalhe em letra menor embaixo) para caber no celular sem rolar para o lado. Sem sessão, volta para `/parceiro/entrar`.
  - Na ficha do parceiro (`/plataforma/parceiros/[id]`), painel novo **"Portal do parceiro"**: situação (sem acesso, convite enviado, convite vencido, com acesso e a última entrada), "Mandar convite" / "Mandar link de senha nova" e "Tirar acesso" / "Cancelar convite" (com motivo). Tudo pede senha + código por e-mail (`PortalAccessDialogs.tsx`).
- **Toques no existente:**
  - `core/domain/auditLabels.ts`: rótulos de `partner.portal_access` ("equipe mandou acesso ao portal do parceiro") e `partner.portal_revoke` ("equipe tirou o acesso de um parceiro ao portal"); o teste dos rótulos exige.
  - `features/plataforma/auditoria/auditModel.ts`: frases e detalhes das duas ações ("mandou acesso ao portal do parceiro · Maria Souza · convite").
- **Para saber:** `parceiro` e `parceiros` entraram em `RESERVED_SLUGS` (nenhuma loja pode ter esse endereço) e `/parceiro` entrou na lista de páginas de topo do Caddy (fora do limite do cardápio).
- **API:** `POST /api/partner/auth/{login,verify,logout,password,forgot}`, `GET /api/partner/me`, `GET /api/partner/portal`, `POST /api/partner/phone`; na equipe, `POST /api/platform/partners/:id/{portal-access,portal-revoke}`. Sessão própria (cookie `mc_partner_session`), separada da loja e da plataforma. Migração `20261217120000_portal_parceiro` (`Partner.passwordHash`, `tokenVersion`, `lastLoginAt` e a tabela `PartnerPasswordLink`).

## Parceiros (vendedores que trazem lojas) — telas NOVAS + 6 toques no existente (14/12/2026, a pedido do dono)

- **Regra do negócio:** o parceiro ganha **30% da taxa de implementação** e **5% de cada mensalidade** das lojas que trouxe, enquanto a loja pagar. Desativar o parceiro só fecha o link de indicação: as lojas que ele já trouxe continuam rendendo.
- **Telas novas** (`features/plataforma/parceiros/*`), só para a equipe ADMIN:
  - **`/plataforma/parceiros`** (`app/plataforma/(interno)/parceiros/page.tsx`): lista com código, número de lojas, quanto há a pagar e quanto já foi pago. Botão "Novo parceiro" (nome, e-mail, telefone, chave Pix, observação; o código é gerado se ficar vazio).
  - **`/plataforma/parceiros/[id]`**: dados, **link de indicação** com "Copiar link", totais, lojas do parceiro (e como chegaram: link ou vínculo pela equipe), extrato de comissões (a pagar, paga, cancelada; estorno aparece negativo) e pagamentos feitos a ele. "Editar", "Desativar/Reativar" e "Registrar pagamento ao parceiro" (paga TODAS as comissões em aberto até hoje; se o total mudar entre a revisão e a confirmação, a tela mostra o valor novo e pede para confirmar de novo).
  - **Painel "Parceiro e implementação"** (`StorePartnerPanel.tsx`) na ficha da loja: vincular, trocar ou tirar o parceiro (com motivo) e **registrar a taxa de implementação** recebida (valor, forma, data; mostra a comissão antes de confirmar).
  - Toda mudança pede a mesma confirmação da cobrança: código por e-mail + a senha de quem faz (`ReauthForm.tsx`, genérico).
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Parceiros" no menu (depois de Equipe), só para ADMIN.
  - `features/plataforma/PlatformStoreDetail.tsx`: o painel "Parceiro e implementação" antes dos créditos, só para ADMIN.
  - `features/auth/RegisterPage.tsx`: lê a indicação (`usePartnerReferral`, arquivo novo `features/auth/partnerReferral.ts`), manda `partnerCode` no cadastro e mostra "Indicação do parceiro CÓDIGO" embaixo do botão. O código do link `/cadastro?parceiro=CODIGO` fica guardado 30 dias no navegador (chave `vitry:parceiro`), então vale mesmo se a pessoa navegar antes de se cadastrar. Código inválido ou de parceiro desativado é ignorado sem erro: o cadastro nunca falha por causa dele.
  - `core/domain/auditLabels.ts`: rótulos das 8 ações novas (`partner.*`, `store.partner_link`, `store.implementation_payment`; o teste dos rótulos exige).
  - `features/plataforma/auditoria/auditModel.ts` (+ teste): frases e detalhes das ações de parceiro ("registrou pagamento ao parceiro · Maria Souza · R$ 522,50 por Pix direto · 6 comissões · ganhas até 14/12/2026"), e a comissão gerada aparece no detalhe do pagamento manual da mensalidade.
- **API:** `GET/POST /api/platform/partners`; `GET /api/platform/partners/:id`; `POST /api/platform/partners/:id/{update,disable,enable,payouts}`; `GET/POST /api/platform/stores/:id/partner`; `POST /api/platform/stores/:id/implementation-payments`. Escritas com senha no corpo e o código no cabeçalho `x-mfa-challenge` (propósito `platform_partner`; a implementação usa `platform_billing`, como a cobrança).
  - Regras em `@meucardapio/shared-types`: `PARTNER_COMMISSION_RATE_BPS` (3000 e 500), `partnerCommissionCents`, `partnerReferralPath`, `PARTNER_CODE_PATTERN`, schemas `platformPartner*`, `platformStorePartnerSchema`, `platformImplementationPaymentSchema`, e os códigos de erro `PARTNER_*` e `STORE_PARTNER_UNCHANGED` (em rascunho, para revisar).
  - `registerStoreSchema` ganhou `partnerCode` opcional.
  - Migração `20261216120000_parceiros`: tabelas `Partner`, `PartnerCommission`, `PartnerPayout`, `ImplementationPayment` e as colunas `Store.partnerId`, `partnerLinkedAt`, `partnerSource`.

## Equipe na Plataforma — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **Telas novas** (`features/plataforma/equipe/*`):
  - **`/plataforma/equipe`** (`app/plataforma/(interno)/equipe/page.tsx`), só para a equipe ADMIN. Lista quem entra na plataforma: papel, situação (Ativo, Convite enviado, Convite vencido, Falta a primeira entrada, Sem acesso), até quando vale o link e a última entrada.
  - Botão "Convidar pessoa" e, em cada linha, "Gerenciar": trocar o papel, mandar link de senha nova (ou reenviar o convite), zerar o app autenticador, tirar e devolver o acesso. Tirar, devolver e zerar pedem motivo.
  - Toda mudança passa pela mesma confirmação da cobrança: código por e-mail + a senha de quem faz. A própria conta não tem "Gerenciar" (só outro ADMIN muda).
  - **`/plataforma/senha`** (`app/plataforma/senha/page.tsx`), pública: a pessoa abre o link do e-mail e cria a PRÓPRIA senha (12+ caracteres). O token vem depois do `#` e sai da barra de endereço assim que é lido. Não abre sessão: depois vem a entrada normal (senha → código do e-mail → app).
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Equipe" no menu (depois de Auditoria), só para ADMIN.
  - `core/domain/auditLabels.ts`: rótulos das 8 ações novas (`team.*` e `platform.password_set`; o teste dos rótulos exige).
- **Auditoria** (`auditoria/auditModel.ts`, tela nossa): frases e detalhes das ações da equipe ("trocou o papel na equipe · bia@… · Suporte → Administrador").
- **API:** `GET /api/platform/team`; `POST /api/platform/team` (convite); `POST /api/platform/team/:id/{role,disable,enable,reset-2fa,password-link}`; `POST /api/platform/auth/password` (pública, com o token do link). As mudanças levam a senha no corpo e o código no cabeçalho `x-mfa-challenge` (propósito `platform_team`).
  - Regras e textos em `@meucardapio/shared-types`: `PLATFORM_ROLES`, `PLATFORM_MIN_PASSWORD_LENGTH` (12), `PLATFORM_PASSWORD_LINK_HOURS` (24), schemas `platformTeam*` e os códigos de erro `TEAM_*` e `PLATFORM_LINK_INVALID` (em rascunho, para revisar).
  - Migração: `PlatformAdmin.passwordHash` pode ficar vazio (convidada que ainda não criou a senha) e tabela nova `PlatformPasswordLink`.

## Auditoria na Plataforma — tela NOVA + 4 toques no existente (14/12/2026, a pedido do dono)

- **Tela nova:** `/plataforma/auditoria` (`app/plataforma/(interno)/auditoria/page.tsx` + `features/plataforma/auditoria/*`), só para a equipe ADMIN da plataforma.
  - Mostra o que a equipe fez: quando, quem, o que fez, em qual loja, os detalhes (ex.: "Básico, 3 meses, R$ 540,00 por Pix direto · vale até 10/03/2027") e o motivo.
  - Abas: Alterações (padrão), Consultas, Entradas e Tudo. Filtros: pessoa (inclui quem foi desativado), ação e período.
  - Os filtros ficam na URL (`?tipo=&acao=&pessoa=&loja=&de=&ate=&pagina=`), então um link abre a tela já filtrada.
  - Abrir a tela também fica registrado.
- **Toques no existente:**
  - `features/plataforma/PlatformShell.tsx`: item "Auditoria" no menu (depois de Saúde do sistema), só para ADMIN.
  - `features/plataforma/PlatformStoreDetail.tsx`: botão "O que a equipe fez nesta loja" no painel Operação (só ADMIN). Abre a auditoria daquela loja, na aba Tudo.
  - `features/plataforma/platform.css`: até 1099 px, o menu da plataforma quebra em mais linhas e cada item fica inteiro. Com 5 itens, "Auditoria" saía da tela em 390 px e "Saúde do sistema" quebrava em três linhas.
  - `core/domain/auditLabels.ts`: rótulo de `platform_audit.view` (o teste dos rótulos exige).
- **Frases:** `auditoria/auditModel.ts` escreve as ações na voz da equipe ("suspendeu a loja"), porque a linha já mostra quem fez. `core/domain/auditLabels.ts` continua na voz do dono, para a Auditoria do painel da loja.
- **API:** `GET /api/platform/audit?kind=&action=&adminId=&storeId=&from=&to=&page=&pageSize=` (só ADMIN; SUPPORT recebe 403). As datas são dias no fuso padrão da operação, com o "até" inclusive.
  - A lista de ações e o tipo de cada uma ficam em `@meucardapio/shared-types` (`PLATFORM_AUDIT_ACTIONS`). `platformAudit()` só aceita ações dessa lista: ação nova sem tipo não compila.
  - Migração nova só cria um índice (`PlatformAuditLog.createdAt`).

## Cobrança da loja na Plataforma — telas NOVAS + 2 toques no existente (14/12/2026, a pedido do dono)

- **Telas novas** (`features/plataforma/cobranca/*`), só para a equipe ADMIN da plataforma:
  - **Registrar pagamento** (`ManualPaymentDialog.tsx`): dinheiro que entrou fora do Mercado Pago (Pix direto, transferência, dinheiro, boleto, cartão, outra forma). Plano, meses (1 a 12), valor (sugere preço × meses até a pessoa mexer), data do pagamento, referência e observação. Mexe com dinheiro, então pede revisão, código por e-mail e senha (igual à concessão de créditos) e usa chave de idempotência: repetir depois de uma falha conclui o MESMO registro. Cada mês soma 30 dias a partir do fim do período pago (ou de hoje, se já venceu).
  - **Trocar plano / Cancelar assinatura / Desfazer cancelamento** (`SubscriptionChangeDialog.tsx`): com motivo (vai para a auditoria). Trocar plano só com período pago correndo, sem cobrança proporcional; cancelar mantém o acesso até o fim do período pago.
  - **Painel "Cobrança"** (`StoreBilling.tsx`): os botões acima (escolhidos pela situação da assinatura) e o histórico com data do pagamento, plano, meses, forma (Mercado Pago ou manual, com referência, observação e quem registrou), situação e valor. SUPPORT vê o histórico, sem os botões.
- **Toques no existente:**
  - `features/plataforma/PlatformStoreDetail.tsx`: o painel "Pagamentos da assinatura" foi trocado por `<StoreBilling>` (saíram `PAYMENT_LABELS`, `DataTable`, `Panel` e `formatCents` desse arquivo).
  - `features/plataforma/platformApi.ts`: `subscriptionPayments` agora é `PlatformSubscriptionPayment[]` (de `@meucardapio/shared-types`; ganhou `planName`, `paidAt`, `manual`, `method`, `reference`, `note`, `periods`, `recordedBy`). A tabela mostra o nome do plano (antes, o código, ex.: "BASICO").
- **Gestão** (tela nova de 13/12): cada cliente da lista ganhou "Registrar pagamento", que abre o mesmo registro; ao concluir, a gestão recarrega.
- **API:** `GET /api/platform/plans`; `POST /api/platform/stores/:id/subscription/payments` (senha + cabeçalho `x-mfa-challenge` com finalidade `platform_billing` + `idempotencyKey`); `POST .../subscription/plan`, `.../cancel`, `.../resume` (motivo). Tudo só ADMIN e auditado (`subscription.manual_payment`, `subscription.change_plan`, `subscription.cancel_by_platform`, `subscription.resume`, com rótulos em `core/domain/auditLabels.ts`). Códigos de erro novos entraram como rascunho no catálogo (`docs/textos-de-erro-para-revisar.md`).
- **Campo de dinheiro na plataforma (BUG que já existia):** a base de `.money-input` (o `MoneyInput`) só existe em `features/caixa/caixa.css`, que não carrega na plataforma. Resultado: "R$" numa linha e o valor sem borda, inclusive no "Valor opcional" de **Registrar créditos**. `features/plataforma/cobranca/cobranca.css` estiliza `.platform-field .money-input` e corrige os dois na ficha da loja. **Proposta (não aplicada):** levar a base de `.money-input` para um CSS do próprio `shared/ui/MoneyInput.tsx`, para valer em qualquer tela.
- **Mudou junto:** o pagamento agora guarda `paidAt` (aprovação do Mercado Pago ou data informada no registro manual) e a Gestão conta o "recebido por mês" por essa data.

## Cardápio na raiz do app (app.vitryfood.com.br/<loja>) — APLICADO em 14/12/2026 (a pedido do dono)

- **O que mudou:** o endereço público do cardápio passou de `/loja/<slug>` para `/<slug>` (ex.: `app.vitryfood.com.br/pizzaria`; o domínio raiz `vitryfood.com.br` fica para a landing page).
  - O endereço antigo `/loja/<slug>` redireciona (308) para o novo, com os parâmetros (`?reels=1`, `?reel=`).
  - Pedido (`/loja/<slug>/pedido/...`), mesa (`/loja/<slug>/m/...`) e links (`/loja/<slug>/links`) **não mudaram**.
- **Como:** `next.config.mjs` serve `/<slug>` pela rota `app/loja/[slug]` (só quando nenhuma rota real atende o caminho) e redireciona o endereço antigo. A fonte única do endereço é `storeMenuPath(slug)` em `@meucardapio/shared-types`, usada pelo web e pela API (e-mail de boas-vindas, robô de WhatsApp, subdomínio).
- **Toques no existente (só o link do cardápio, agora por `storeMenuPath`):** `app/loja/[slug]/links/page.tsx`, `features/conta/aparencia/AppearancePage.tsx`, `features/home/HomePage.tsx` (demonstração), `features/inicio/components/StoreOperations.tsx`, `features/loja/OrderLinkPage.tsx`, `features/loja/reels/ReelEngagement.tsx` (link compartilhado do prato), `features/onboarding/comecar/SetupWizardPage.tsx`, `features/onboarding/OnboardingPage.tsx`, `features/onboarding/WhyNotShowingPage.tsx`, `features/plataforma/PlatformStoreDetail.tsx`, `features/reels/ReelsPage.tsx`, `features/shell/components/StoreHeader.tsx` (link para copiar e mandar no WhatsApp) e o exemplo do cadastro em `features/auth/RegisterPage.tsx` ("Exemplo: /minha-loja"). Testes ajustados: `ReelsPage`, `ReelEngagement`, `ReelsMenu`, `StoreHeader`.
- **Página nova no topo do web (ex.: `app/novidades`):** o nome precisa entrar em `RESERVED_SLUGS` (senão uma loja com esse slug some atrás da página) e, se a pasta tiver `page.tsx`, na lista `not path` do `@cardapio` no `infra/Caddyfile` (senão a página entra no limite de acessos do cardápio). A guarda `core/routing/storeRoutes.test.ts` reprova os dois casos. `RESERVED_SLUGS` ganhou agora as rotas e pastas de topo que faltavam (`media`, `dev`, `esqueci-senha`, `reset-senha`, `verificar-email`, `stores`, `ws`, `campanhas`, `fonts`, `local-ramenku` e os nomes de arquivo especiais do Next).
- **Borda (Caddy):** o limite de 120 acessos por minuto por IP do cardápio vale também para a raiz, no mesmo balde do endereço antigo; painel e API ficam fora.

## Gestão na Plataforma — tela NOVA + 1 toque no existente (13/12/2026, a pedido do dono)

- **Tela nova:** `/plataforma/gestao` (`app/plataforma/(interno)/gestao/page.tsx` + `features/plataforma/gestao/*`), só para a equipe ADMIN da plataforma (mostra receita). Mostra:
  - **MRR em destaque** (pagantes em dia × preço do plano), ticket médio e ARR;
  - **cartões:** recebido no mês (com a variação contra o mês anterior), previsão dos próximos 30 dias, devendo (em Consulta), suspensas por falta de pagamento, perto de vencer (janela de 3, 7, 15 ou 30 dias), em teste (com a conversão de 90 dias), renovação de 90 dias e recebido em 12 meses;
  - **recebido por mês** (12 meses, com dica no mouse ou nas setas e botão "Ver tabela");
  - **lojas por situação**, **receita por plano** e **como a previsão é calculada** (com as suposições escritas);
  - **Clientes** em abas (Devendo, Perto de vencer, Em teste, Pagantes, Inativas, Bloqueadas, Todas), com busca, vencimento ("venceu há 3 dias"), último pagamento, total pago e botão de WhatsApp com a mensagem pronta (`whatsappHref`, SSOT D9).
- **Toque no existente:** `features/plataforma/PlatformShell.tsx` ganhou o item "Gestão" no menu da plataforma (entre Lojas e Avisos), visível só para ADMIN.
- **API:** `GET /api/platform/business?dueDays=` e `GET /api/platform/business/accounts?group=&dueDays=&q=&page=` (ADMIN; SUPPORT recebe 403; cada consulta vai para a auditoria). A situação de cada loja é calculada só no servidor (`apps/api/src/lib/business/platformBusiness.ts`); a lista de situações e abas está em `@meucardapio/shared-types` (`BUSINESS_SITUATIONS`, `BUSINESS_GROUPS`); os rótulos ficam no web (`gestao/businessModel.ts`).
- **Estilo:** `features/plataforma/gestao/gestao.css`, só tokens; cor de situação sempre com ícone e texto; gráfico de uma série com barras finas.

## Entrada da plataforma com app autenticador — APLICADO em 13/12/2026 (a pedido do dono: "aberto com login + código e 2fa")

- **Por quê:** o back-office (`/plataforma`) passou a ser aberto à internet. A entrada da equipe agora tem TRÊS etapas: senha → código do e-mail → código do **app autenticador** (obrigatório). Só a última etapa abre a sessão.
- **API:**
  - `POST /api/platform/auth/verify` não devolve mais `{ ok, role }` nem cria o cookie. Agora responde `PlatformVerifyResult` (em `@meucardapio/shared-types`):
    - `{ step: "totp", ticket }` quando o app já está ligado;
    - `{ step: "totp_setup", ticket, secret, otpauthUrl }` na primeira entrada.
  - `POST /api/platform/auth/totp` (novo) recebe `{ ticket, code }`, responde `{ ok, role }` e cria o cookie.
  - Erros:
    - `PLATFORM_TOTP_INVALID` (novo, rascunho no catálogo);
    - `TWO_FACTOR_TICKET_EXPIRED` e `TWO_FACTOR_LOCKED` (os mesmos da loja): a tela volta ao começo.
- **Telas (toque no existente, autorizado):**
  - `features/plataforma/PlatformLogin.tsx`:
    - passou a ter as três etapas;
    - na primeira entrada, mostra o QR (`shared/ui/QrSvg`) e a chave em grupos de 4;
    - o botão do código do e-mail virou "Continuar" e o do app é "Confirmar entrada";
    - "Voltar e entrar de novo" recomeça.
  - `platformApi.ts`: o tipo de `verifyLogin` mudou e entrou `confirmTotp`.
  - `platform.css`: novas classes `.platform-auth__totp`, `__qr` e `__key`.
  - `core/domain/auditLabels.ts`: novo rótulo `platform.totp_enabled`.
- **Teste:** `PlatformLogin.test.tsx` foi reescrito para as três etapas, com o QR na primeira entrada e o ticket vencido voltando ao começo.
- **PROPOSTA (não aplicada):** uma tela da conta da equipe para trocar o app sem passar pelo servidor. Hoje a troca é pelo script; veja `docs/RUNBOOK-infra.md` §18.

---

## Pedidos de ponta a ponta (auditoria de rotas) — APLICADO em 12/12/2026 (a pedido do dono: "tudo funcionando 100%")

- **Por quê:** auditoria de todas as rotas do pedido, da chegada à finalização, no cliente e no servidor. Os achados de tela abaixo foram corrigidos; o lado servidor (pagamento, impressão, idempotência) está no mesmo PR.
- **Tempo real que não reconectava (crítico):**
  - `core/gateways/http/WebSocketRealtimeGateway.ts`: o socket do painel agora reconecta sozinho (espera de 1 s a 30 s, com sorteio), tenta na hora quando a aba volta a ficar visível ou a rede volta, e fecha de verdade ao sair da tela. Antes, depois de um deploy, queda de Wi-Fi, tablet dormindo ou fim da sessão, o quadro parava de receber pedidos até recarregar a página.
  - `core/gateways/RealtimeGateway.ts`: evento NOVO do próprio painel, `RESYNC_EVENT` (`realtime.resync`) + `isResync()`. Vai para quem ouve ao reconectar e a cada 30 s enquanto estiver fora; quem ouve recarrega pelo HTTP.
  - Passaram a recarregar no `RESYNC`: `useEntregadores`, `useEstoque`, `MesasPage`, `useSalao` (mesas e planta), `ScheduledOrdersPage`. O `usePedidos` já recarregava em qualquer evento.
- **Quadro de pedidos (`features/pedidos/hooks/usePedidos.ts`):**
  - Recargas fora de ordem: só a mais nova vale (contador); a resposta velha que chega depois não volta o quadro no tempo.
  - Eventos: só o que muda o quadro recarrega (`affectsBoard`: `order.*`, `payment.*`, `table.*`, `print.printed`, RESYNC); rajada vira UMA recarga (300 ms). Antes cada `print.claimed`/`stock.low`/`ping` fazia um GET completo.
  - "Aceitar" com dois toques: o pedido segue ocupado até o quadro mostrar o novo estado (antes o 2º toque dava "Este pedido já mudou").
  - Entregador recusado pelo servidor (pedido ainda não aceito, fora do turno, inativo) aparece no aviso da página; antes o select só voltava. `assignDeliverer` devolve `true/false`.
  - `boardVersion` (novo): conta as recargas do quadro.
- **Detalhe de pedido fora do quadro (`PedidosPage.tsx`):** agendado retido e PIX aguardando não vêm no quadro; o detalhe deles recarrega a cada recarga do quadro (`refreshKey` = `fora-do-quadro:<boardVersion>`). Antes ficava parado no estado antigo depois de "Aceitar".
- **Cancelar pedido de caixa já fechado (`CancelOrderDialog.tsx`, `PedidosPage.tsx`, `historico/HistoricoPage.tsx`):** quando a API responde `CASH_CLOSED_ACK_REQUIRED`, a folha mostra "Este pedido em dinheiro é de um caixa que já foi fechado…" com a caixa "Entendo que isso altera o caixa já fechado"; só envia marcada e manda `acknowledgeClosedCash: true`. Antes não havia como confirmar. Novo resultado `needs-cash-ack` em `CancelOutcome`.
- **Loja online: pedido duplicado depois de queda de rede:**
  - `features/loja/orderAttempt.ts` (novo): chave da tentativa. Mesmo conteúdo depois de uma falha de rede reusa a chave; resposta definitiva encerra.
  - `useOrderFlow.ts` manda a chave; `HttpStorefrontGateway.placeOrder` a envia em `Idempotency-Key`. O servidor devolve o MESMO pedido (mesmo token e mesmo PIX) em vez de criar outro.
- **Acompanhar pedido na loja (`OrderTrackingPanel.tsx`):** depois do 1º "Acompanhar pedido", atualiza sozinho a cada 25 s até o pedido terminar (aba oculta não consulta; falha passageira não mostra erro).
- **Conta da mesa (`MesasPage.tsx`, `TableCloseForm.tsx`):** cada linha mostra o total com os adicionais e os nomes deles (`lineTotalCents` e `additionals`, novos na resposta de `GET /api/tables/:id/account`). Antes as linhas não somavam o total da conta.
- **Testes novos:** `WebSocketRealtimeGateway.test.ts`, `usePedidos.flow.test.tsx`, `CancelOrderDialog.cash.test.tsx`, `orderAttempt.test.ts`, `useOrderFlow.attempt.test.tsx`, `OrderTrackingPanel.test.tsx`.
- **PROPOSTAS (não aplicadas, decidir com o dono):**
  - Som e destaque de pedido novo no painel (hoje não há aviso sonoro; quem não olha a tela não vê o pedido).
  - Selo "Sem conexão em tempo real" no topo enquanto o socket estiver fora (o gateway já sabe; falta a tela).
  - Produto vendido por peso: não há como pedir pela loja, QR ou manual (falta a entrada de peso). Esconder até existir.
  - Select de entregador: desabilitar enquanto o pedido está PENDENTE e marcar quem está fora do turno.

## Saúde do sistema na Plataforma — tela NOVA + 1 toque no existente (12/12/2026, a pedido do dono)

- **Tela nova:** `/plataforma/saude` (`app/plataforma/(interno)/saude/page.tsx` + `features/plataforma/saude/*`), só para a equipe ADMIN da plataforma. Quatro visões: **Caminho do pedido** (fluxograma do cardápio ao fim, cada caixa com as rotas reais, os números do banco e o nível), **Requisição** (o caminho de toda requisição: rota, limite, login, permissão, validação, lógica, banco, resposta, com os desvios 404/429/401/403/4xx/5xx/abortada), **Servidor** (memória, event loop, CPU, banco, tempo real e trabalhos automáticos) e **Rotas** (tabela de todas as rotas com tráfego). Ao lado: alertas com "o que fazer" e eventos recentes com o código para achar no log.
- **Toque no existente:** `features/plataforma/PlatformShell.tsx` ganhou o item "Saúde do sistema" no menu da plataforma, visível só para ADMIN.
- **API:** `GET /api/platform/health?window=15m|1h|24h` (ADMIN; SUPPORT recebe 403). Sem dado pessoal: só o modelo da rota, contagens, latência e nome de loja.
- **Estilo:** `features/plataforma/saude/health.css`, só tokens (cor de situação sempre com ícone e texto).

## Modais que cortavam os botões em tela baixa — APLICADO em 12/12/2026 (a pedido do dono)

- **Varredura:** 38 páginas do painel + a loja, em 360 px, 768 px, 1280×600 e 1440 px, com 30 modais abertos (Novo produto, Editar produto, opções, cupom, entregador, ingrediente, bairro, Pratos 3D). Nenhuma página rola para os lados.
- **Defeito achado:** o modal do bairro (Entregas) cortava "Cancelar" e "Salvar bairro" no celular e em notebook baixo (o painel do modal tinha `overflow: hidden` e o formulário não rolava).
- **Correções:**
  - `shared/ui/ui.css`: `.ui-modal__panel` passa de `overflow: hidden` para `overflow-x: hidden; overflow-y: auto` (+ `overscroll-behavior: contain`). Quem já rola por dentro não muda; quem transbordava passa a rolar em vez de esconder o fim.
  - `features/loja/reels/reels.css`: o visor de Reels mantém `overflow: hidden` explícito (não deve rolar).
  - `features/conta/entrega/zones.css`: o formulário do bairro rola por dentro e a barra Cancelar/Salvar fica presa no fim (sticky).
- **Depois:** a mesma varredura (360×740, 360×560 e 1280×600) não acha nenhum botão inalcançável.

## Menu em 6 portas — APLICADO em 12/12/2026 (a pedido do dono: "facilitar para burro usar")

- **Por quê:** eram 39 páginas, 8 seções fixas no topo e 27 itens em "Todas as páginas". Agora o topo tem 6 portas por tarefa e cada porta mostra as páginas dela logo abaixo. Nenhuma página foi escondida e os endereços não mudaram.
- **As portas (`PAGE_GROUPS` em `core/navigation/panelNavigation.ts`):**
  - **Início:** Início; Configurar a loja (Cadastro, Primeiros passos, Por que não aparece?).
  - **Pedidos:** Pedidos (com Novo pedido e Agendados); Histórico; Pix pendentes; Impressão (Impressoras e Fila).
  - **Cardápio:** Produtos (com Opções e Importar); Cupons; Aparência (com Campanha); Reels; Pratos 3D; Estoque.
  - **Mesas:** Mesas e QR; Salão 3D.
  - **Dinheiro:** Caixa; Relatórios (com Lucro e margens); Pagamentos.
  - **Minha loja:** Dados da loja (com Domínios); Horários e preparo; Entregas; Equipe (com Auditoria e Privacidade); Robô de WhatsApp; iFood; Plano.
- **Mudou em `panelNavigation.ts`:** o `group` de cada página passou a ser a porta; "Horários" saiu do grupo de abas de Dados da loja (virou item próprio); o grupo Segurança se chama "Equipe". Novas funções: `panelSections`, `currentSection`, `routeForPath` (subpágina, ex.: editar produto, acha a porta pelo endereço mais próximo).
- **Telas:**
  - `Topbar.tsx`: no lugar das 8 seções fixas, as 6 portas (abrem na primeira página liberada; porta sem página liberada some). Os atalhos do "+" continuam.
  - `SectionNav.tsx` + `section-nav.css` (novos): barra das páginas da porta, abaixo do topo, em todos os tamanhos de tela (no celular rola para o lado). As abas antigas (`PageTabs`) continuam embaixo dela para as páginas irmãs.
  - `Bottombar.tsx` (celular): Início, Pedidos e Cardápio como portas (marca a porta em qualquer página dela).
  - `DashboardShell.tsx`: só inclui o `SectionNav` antes do `PageTabs`.
  - "Todas as páginas" agrupa pelas mesmas 6 portas (vem do `group`).
- **Testes:** `panelSections.test.ts` e `SectionNav.test.tsx` (novos); Bottombar em `SidebarNav.test.tsx`.

## Atalhos do menu de cima seguem o menu enxuto — APLICADO em 12/12/2026 (a pedido do dono)

- `features/shell/components/TopbarShortcuts.tsx`: a lista do "+" usa `panelMenuEntries` (igual à lateral). Páginas irmãs viram um item só (ex.: "Impressão" no lugar de Impressoras + Fila de impressão).
- `features/shell/topbarShortcuts.ts`: `parseShortcuts`/`readShortcuts` ganharam `normalize` opcional; atalho antigo de página que virou aba (ex.: "fila") passa a valer pelo item do grupo. Testes em `TopbarShortcuts.test.tsx`.

## Domínios e subdomínios não carregava — APLICADO em 09/12/2026 (a pedido do dono)

- `features/conta/dominios/DomainsPage.tsx`: o `fetch` usava caminho relativo (`/api/store/domains`), que cai no Next (404) e mostra "Não foi possível carregar". Agora prefixa `API_URL` de `@/lib/api`, como as outras telas.

## Produto do cardápio como adicional — APLICADO em 09/12/2026 (a pedido do dono)

- No modal de produto (`AdditionalsEditor`), ao lado de "+ adicional" há um seletor "ou use um produto do cardápio". Ele preenche a primeira linha vazia (ou cria uma) com o nome e o preço do produto, que continuam editáveis.
- É uma cópia: o banco não guarda o vínculo (`ProductAdditional` só tem nome e preço). Produtos que já são adicionais e o próprio produto em edição ficam fora da lista.
- `CatalogoPage` monta `menuProducts` e passa por `CategorySection` até `ProductForm`. Teste novo: `AdditionalsEditor.test.tsx`.

## Domínios e subdomínios não carregava — APLICADO em 09/12/2026 (a pedido do dono)

- `features/conta/dominios/DomainsPage.tsx`: o `fetch` usava caminho relativo (`/api/store/domains`), que cai no Next (404) e mostra "Não foi possível carregar". Agora prefixa `API_URL` de `@/lib/api`, como as outras telas.

## Produto do cardápio como adicional — APLICADO em 09/12/2026 (a pedido do dono)

- No modal de produto (`AdditionalsEditor`), ao lado de "+ adicional" há um seletor "ou use um produto do cardápio". Ele preenche a primeira linha vazia (ou cria uma) com o nome e o preço do produto, que continuam editáveis.
- É uma cópia: o banco não guarda o vínculo (`ProductAdditional` só tem nome e preço). Produtos que já são adicionais e o próprio produto em edição ficam fora da lista.
- `CatalogoPage` monta `menuProducts` e passa por `CategorySection` até `ProductForm`. Teste novo: `AdditionalsEditor.test.tsx`.

## Capa da loja no carrossel de destaques — APLICADO em 09/12/2026 (a pedido do dono)

- Desde 03/12, havendo pratos em destaque, `StoreHeader` troca a capa (`coverImageUrl`) pelo carrossel e a capa sumia.
- Agora `FeaturedDishHero` recebe `cover` (helper `storeCover(store)`): a capa vira o **primeiro slide**, com o nome da loja e o botão "Ver destaques". Os pratos vêm depois; a contagem, as miniaturas e o teclado incluem a capa.
- Usado em `LojaPage` e `StoreIdentityPreview`. `MesaCardapioPage` continua sem a capa. Sem capa cadastrada, nada muda.
- Arquivos: `features/loja/components/FeaturedDishHero.tsx` e `featured-dish.css` (classes `--cover`), além do teste `FeaturedDishHero.cover.test.tsx`.
- Ambiente local: `NEXT_PUBLIC_MENU_CAMPAIGN_ENABLED=1` em `infra/docker-compose.local*.yml`, para a campanha do cardápio aparecer.

## Bairros e taxas de entrega (Minha loja > Entrega) — APLICADO em 10/12/2026 (a pedido do dono)

- **Banco (só acrescenta colunas):** `DeliveryZone` ganhou `city`, `state`, `cityKey`, `region`, `minOrderCents`, `notes`, `pausedUntil` e `updatedAt`. A chave única virou loja + nome + cidade (migração `20261210090000_entrega_bairros`), então o mesmo bairro pode existir em duas cidades.
- **API:** `deliveryZoneStatus()` (shared-types) devolve ATIVO, PAUSADO ou INATIVO, e a pausa termina sozinha no horário. A rota pública só lista bairros abertos e não expõe `notes`. O pedido recusa bairro pausado com `NEIGHBORHOOD_UNAVAILABLE` e pedido abaixo do mínimo do bairro com `ZONE_MIN_ORDER` (código novo no catálogo de erros).
- **Tela `DeliveryZonesPage`, refeita:**
  - bloco "Como funciona";
  - filtros por situação com contagem, busca sem acento (nome, cidade ou região) e filtro de região;
  - lista agrupada por região, com prazo, mínimo, frete grátis e taxa em destaque;
  - menu "Mais": pausar por 1 hora ou até o fim do dia, retomar, desativar/reativar, duplicar e excluir (com confirmação).
- **`ZoneEditor`:** seções Onde, Taxa e prazo, Condições e Situação. "Entrega grátis neste bairro" grava taxa 0.
- **Regras puras:** `zonesView.ts`, com teste em `zonesView.test.ts`.
- **Correção:** as faixas de km de "Bairros ao redor" não esticam mais o campo da taxa. O estilo global de `.money-input` (Caixa) é anulado dentro de `.nearby` e `.zones`.
- **`CheckoutDrawer`:**
  - o bairro aparece com cidade/UF;
  - ao escolher o bairro, o cliente vê a taxa (ou "Entrega grátis"), o prazo e quanto falta para o frete grátis;
  - abaixo do pedido mínimo do bairro, aparece um aviso e o botão de finalizar fica bloqueado (o servidor confere de novo).
- **Fora do escopo:** horário/dia por bairro. Conflitaria com o horário da loja e precisa de decisão de produto.

## 1. Cores (SSOT D8) — APLICADO em 25/11/2026
Tudo da §1.1 à §1.4 abaixo foi aplicado como descrito: tokens fantasmas trocados (`--success/--warning/--accent` → `--ok/--warn/--color-primary`), 27 reservas mortas removidas, tokens novos `--warn-line`/`--danger-line` (claro = cor de antes; escuro = proposta), hex das regras trocados por token, SVG do onboarding via `style`. Hex no web: 149 → 96 (só paletas). Guarda: `shared/design/no-loose-colors.test.ts` (teto de hex por arquivo, todo `var(--x)` existe, todo token de cor claro tem versão escura). Mudança visual no tema claro só onde a tabela diz "cor muda". Texto original mantido abaixo como referência.

### 1.1 BUG: 3 tokens que NÃO existem (cor fixa, sem tema escuro) — recomendado corrigir
`--success`, `--warning` e `--accent` não estão em `shared/design/tokens.css` (nem em `panel-tokens.css`). Todo `var(--success, #067647)` cai **sempre** na reserva: a cor não segue o tema e, no **modo escuro**, fica o verde/laranja/vermelho do tema claro.

| Arquivo:linha | Hoje | Sugestão |
|---|---|---|
| `features/estoque/estoque.css:5`, `:40` | `var(--success, #067647)` | `var(--ok)` |
| `features/estoque/estoque.css:41` | `var(--warning, #b54708)` | `var(--warn)` |
| `features/operacao/operacao.css:66` | `var(--warning, #b54708)` | `var(--warn)` |
| `features/pedidos/pedidos-detalhe.css:341` | `var(--success, #067647)` | `var(--ok)` |
| `features/relatorios/relatorios.css:109` | `var(--success, #067647)` | `var(--ok)` |
| `features/relatorios/relatorios.css:117` | `var(--accent, #c2410c)` | `var(--color-primary)` |

Muda um pouco a cor no tema claro (`#067647`→`#1f704e`, `#b54708`→`#864607`, `#c2410c`→`#a13d27`), e passa a funcionar no escuro.

### 1.2 Reservas mortas `var(--token, #hex)` (sem efeito visual)
`tokens.css` é importado no `app/layout.tsx`, então `--ink`, `--line`, `--color-primary`, `--danger`, `--panel-canvas` etc. **sempre** existem e o `#hex` da reserva nunca é usado (só confunde e mantém cores antigas no código). 27 casos em: `estoque.css` (4, 42), `month-chart.css` (2), `inicio.css` (2–6, 14), `operacao.css` (5, 11, 18, 28, 32, 35, 42), `historico.css` (70), `manual-order.css` (2–6), `pedidos-detalhe.css` (342), `platform.css` (4), `relatorios.css` (110), `shell.css` (3). Trocar `var(--x, #hex)` por `var(--x)`.

### 1.3 Hex direto nas regras (não muda no modo escuro)
Proposta: 2 tokens semânticos novos em `tokens.css` (claro = a cor de hoje, sem mudança visual; escuro = proposta):

```css
:root                    { --warn-line: #b45309; --danger-line: #fca5a5; }
:root[data-theme="dark"] { --warn-line: #a8743a; --danger-line: #a3737c; }  /* #a3737c = o mesmo da --loja-danger-line escura */
```

| Arquivo:linha | Hoje | Sugestão |
|---|---|---|
| `features/auth/auth.css:141`, `features/pedidos/pedidos-acoes.css:24`, `:295` | `#b45309` | `var(--warn-line)` |
| `features/pedidos/pedidos-detalhe.css:182` | `#f59e0b` | `var(--warn-line)` (cor muda) |
| `features/pedidos/pedidos-acoes.css:194`, `pedidos.css:91`, `shared/ui/ui.css:299` | `#fca5a5` | `var(--danger-line)` |
| `features/pedidos/historico/historico.css:171`, `shared/ui/password-field.css:44` | `#94a3b8` (cinza-azulado) | `var(--line-strong)` (cinza do painel; cor muda) |
| `features/auth/auth.css:124` | `#cbd5e1` | `var(--line)` (cor muda) |
| `shared/ui/password-field.css:35` (foco) | `#1d4ed8` | `var(--info-ink)` (azul do painel; cor muda) |
| `features/shell/components/OnboardingWidget.tsx:16`, `:22` (SVG) | `stroke="#dddddd"`, `"#25a65b"` | `style={{ stroke: "var(--line)" }}`, `"var(--ok)"` (atributo SVG não lê `var()`; use `style`) |
| `features/loja/loja.css:385` | `#fecaca` | `var(--loja-danger-line)` (mesma cor) |
| `features/loja/loja.css:411` (`.loja__dot`) | `#157a3b` | `var(--loja-ok)` |
| `features/loja/cardapio.css:307`, `:340`, `:344` (banner) | `#fff` | `var(--loja-accent-on)` (é exatamente "texto sobre a cor da loja") |
| `features/loja/purchase.css:28` | `#fff` | `var(--loja-glass-solid)` |

**Hex que DEVEM ficar:** as paletas (`tokens.css`; bloco `--loja-*` no topo de `loja.css`), `features/loja/theme.ts` (cor da loja e contraste), as opções de cor em `AppearanceEditor.tsx` (são dado: o lojista escolhe), a cor demo em `CampaignPages.tsx` e o `color-mix(..., #24251e)` do banner.

### 1.4 Guarda (para não voltar)
Teste sugerido `shared/design/no-loose-colors.test.ts`: varre `.css/.ts/.tsx` (sem comentários e sem testes), conta hex por arquivo e falha se algum arquivo passar do teto (tetos = só os arquivos de paleta acima); segundo caso: todo `var(--x)` aponta para token que existe em `tokens.css`; terceiro: todo token de cor do tema claro tem versão no escuro. (Escrito e testado do lado de cá; pode pedir o arquivo pronto.)

---

## 2. Textos de erro pelo catálogo único (SSOT D6)

**Já existe (fora do web):** `@meucardapio/shared-types/errors` (subpath novo, sem zod: pode importar no navegador) exporta `errorMessages[code] = { message, surfaces, reviewed }`. A API garante (teste) que **todo** `code` que ela devolve tem entrada. Hoje os 254 textos são rascunho (`reviewed: false`). A revisão de conteúdo está em `docs/textos-de-erro-para-revisar.md`; aprovado = trocar `e(...)` por `ok(...)` no catálogo.

**Proposta para o web** (sem efeito até haver texto aprovado; testado do lado de cá e desfeito):

```ts
// shared/errors/catalogMessage.ts
import { errorMessages } from "@meucardapio/shared-types/errors";
const catalog: Record<string, { message: string; reviewed: boolean } | undefined> = errorMessages;
export function catalogMessage(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const entry = Object.prototype.hasOwnProperty.call(catalog, code) ? catalog[code] : undefined;
  return entry?.reviewed ? entry.message : undefined;
}
// core/http/FetchHttpClient.ts, em toResult():
//   error: catalogMessage(code) ?? extractErrorMessage(payload),
```

Casos de teste usados: revisado → texto do catálogo; rascunho → texto da API; código desconhecido/ausente → regra antiga; `"toString"` não conta como código. Telas que leem `result.code` para decidir algo (ex.: `cancelReasons.ts`, `useOrderFlow.ts`, `productOptions.ts`) não mudam: o `code` continua igual.

Depois do build: o subpath precisa do `dist` (`pnpm --filter @meucardapio/shared-types build`), como já acontece com `/constants` e `/quote`.

---

## 3. z-index e breakpoints (SSOT D8, APLICADO em 27/11/2026, autorizado)
Antes: um `z-index: 100000000` (causa do #35), camadas soltas (25–80) e **23 larguras diferentes** de `@media`.
- **Camadas:** tokens em `shared/design/tokens.css`, com os MESMOS valores de antes (ordem visual inalterada): `--z-sticky` 25, `--z-bar` 30, `--z-nav` 40, `--z-cart` 45, `--z-skip-link` 50, `--z-overlay` 60, `--z-fullscreen` 80, `--z-modal` 100 (o `ui-modal`, antes 100000000; continua acima de tudo). Trocados em `loja.css`, `purchase.css`, `reels*.css`, `pedidos-acoes.css`, `pratos3d.css`, `salao.css`, `ui.css`. Número solto só até 20 (empilhar dentro de um componente).
- **Larguras:** só **340** (celular muito estreito), **480/481** (celular), **800/801** (troca celular/desktop, a mesma do menu) e **1099/1100** (tela larga). Na dúvida, arredondei para o lado que mantém o layout estreito (ex.: Equipe e Campanha empilham até 1099; os painéis de Prato 3D e Reels só abrem 2 colunas a partir de 1100). Exceção registrada: os 3 ajustes de encaixe das abas do topo em `shell/shell.css` (950/1080/1120), que dependem do texto das abas.
- **Detalhe do produto no cardápio (481–800):** largura `min(36rem, 100%)` para não estourar em celular grande.
- **Guarda:** `shared/design/layers.test.ts` reprova z-index > 20 fora dos tokens, `var(--z-*)` inexistente e largura fora da lista. `features/loja/motion.test.ts` agora resolve os tokens ao comparar camadas.
- **Conferido no navegador:** todas as telas do painel no desktop e no celular, e larguras 520/860/1024 (Equipe, Catálogo, Novo pedido, Prato 3D, Reels, cardápio e detalhe): sem estouro horizontal e sem erro.

---

## 3b. APLICADO no web (25/11/2026, com autorização): máscaras e limites dos campos
Exceção à regra acima, pedida pelo dono do produto depois de um telefone de 20 dígitos passar no Novo pedido. **Já está no código**; revise se quiser outro visual.

- **Telefone (regra única, SSOT D9):** `@meucardapio/shared-types/phone` → `isValidBrPhone`, `maskPhoneInput`, `PHONE_INVALID_MESSAGE` (reexportados em `shared/format/phone.ts` com `PHONE_INPUT_PROPS`). Válido = DDD + 10/11 dígitos (celular com 9), DDI 55 opcional. A API usa a MESMA regra no `phoneSchema`.
  - Máscara `(11) 98765-4321` em: Novo pedido (`ManualOrderPage.tsx`), checkout da loja (`CheckoutDrawer.tsx`), entregador (`NewDelivererForm.tsx`).
  - WhatsApp da loja (`StoreSettingsCard.tsx`): só dígitos, até 15 (o servidor exige DDI, sem máscara).
- **Checkout da loja:** `checkoutForm.ts` → `CHECKOUT_LIMITS` (nome 80, endereço 280, cupom 50 = `createOrderSchema`). Antes o cliente aceitava nome até 150 e o servidor recusava acima de 80. Mensagens novas `NAME_TOO_LONG_MESSAGE` / `ADDRESS_TOO_LONG_MESSAGE`.
- **maxLength igual ao servidor:** produto (nome 80, descrição 300, link 500), adicional 60, categoria 50, dados da loja (nome 150, endereço 300, horário 200), e-mails 200, senhas 200 (`PasswordField`, `SingleFieldForm`, login), código na Privacidade 20 (era 21).
- `Field.tsx` (conta) ganhou as props `maxLength` e `inputMode`.
- `MoneyInput`: para de aceitar dígitos acima de 10 (R$ 99.999.999,99).
- Testes atualizados: `checkoutForm.test.ts` (regra nova do telefone e do nome) e `CheckoutDrawer.test.tsx` (máscara e maxLength).

**API (mesmo pacote):** textos do pedido do painel, da mesa, de grupos/opções, bairro, chave de impressora e insumo agora passam pelo `textField` (limpa controles invisíveis); cupom do pedido sem espaços nas pontas; `maxUses` ≤ 1.000.000; ids do item ≤ 100; motivo de cancelamento "OUTRO" limpo e com teto de 500 (antes sem limite).

**Achados da rodada de testes por tela — CORRIGIDOS (25/11/2026, autorizado):**
1. Planos mostrava códigos crus (`table_qr · tab_service …`). `planPresentation.ts`: `FEATURE_LABELS` com os 6 recursos; código sem nome vira "Outros recursos do plano" (nunca o código); `CurrentPlanCard`/`PlanOfferCard` sem itens repetidos. Teste: `planPresentation.test.ts`.
2. Pagamentos vista por FUNCIONÁRIO mostrava erro + "Consultar novamente". `StorePaymentsPage.tsx`: 403 vira o aviso "Acesso do dono da loja · Peça ao dono…", como Auditoria/Equipe.
3. Equipe mostrava "A senha precisa ter pelo menos 10 caracteres" depois de um cadastro com sucesso. `usePasswordRule` ganhou `reset()`; `InviteStaffCard` chama depois de limpar. Teste em `InviteStaffCard.test.tsx`.

**Desperdício (aplicado com autorização):**
1. Cancelar pedido aceito JÁ PREPARADO: `CancelOrderDialog` ganhou a caixa "O pedido já foi preparado" (só em cancelamento, não em recusa). `CancelDraft.stockWasted` → `buildCancelBody` manda `stockWasted: true`. API: a venda é estornada, mas os insumos saem como desperdício com motivo `PEDIDO_CANCELADO` (não voltam ao estoque). Sem a marca, nada muda.
2. Perda de PRATO PRONTO: componente NOVO `estoque/components/ProductLossForm.tsx`, aberto pelo botão "Perda de prato" no topo de Estoque (equipe e dono). Rota `POST /api/stock/products/:id/loss` `{ quantity 1–100, reason (WASTE_REASONS), weightGrams? }`; baixa pela ficha técnica; prato sem ficha = 409 `PRODUCT_NO_RECIPE`. `StockGateway.productLoss`.
3. `SYSTEM_WASTE_REASONS` (domain/stock.ts) entrou nos rótulos de motivo de Estoque e Lucro.
4. Desfazer perda: Estoque › Movimentações ganhou o filtro "Só perdas", as colunas "Quem" e o botão "Desfazer" (`POST /api/stock/movements/:id/undo`; a API devolve `canUndo` por linha: dono qualquer perda manual, equipe só a própria até 30 min; perda de prato desfaz o prato todo). Linha desfeita mostra "Desfeito".
5. Observação: campo em `MovementForm` e `ProductLossForm` (até 200), obrigatório no motivo "Outro" (a API recusa sem).
6. Perda alta: `LucroPage` mostra aviso quando `lossAlert.exceeded` (perdas > 5% do faturamento) e o painel "Perdas por quem lançou" (`lossesByUser`).
7. Validade: `MovementForm` (compra) tem "Validade do lote"; a lista de insumos traz `expiry` (EXPIRED/SOON/OK) e `nextExpiresOn` estimados por PEPS; Estoque mostra o selo "Vencido"/"Vence dd/mm" e o aviso de validade.

---

## 3c. Importação de produtos por planilha — tela FEITA (26/11/2026)
- **Novo:** `/dashboard/catalogo/importar` (`features/importacao/`): modelo CSV/JSON, texto para IA ler a foto do cardápio, enviar ou colar, prévia (OK / revisar / ignoradas, avisos por linha), opções de duplicados e "publicar só as prontas", resultado.
- **Tocado no existente:** `features/catalogo/CatalogoPage.tsx` (botão "Importar planilha" no cabeçalho, só para o dono).

### (referência) API
Só OWNER; escrita bloqueada em loja só-leitura/suspensa. Sem tela no web ainda. Rotas:
- `GET /api/catalog/import/template?format=csv|json` (modelo) e `GET /api/catalog/import/guide` (instruções)
- `POST /api/catalog/import/preview` (até 2 MB, até 500 linhas) → lote com linhas OK / REVISAR e avisos por linha
- `GET /api/catalog/import/:batchId`, `POST /:batchId/confirm` (publica as válidas), `POST /:batchId/discard`
- Códigos e frases no catálogo único (`@meucardapio/shared-types/errors`): `IMPORT_*`, `TOO_MANY_ROWS`, e os avisos `UNKNOWN_FIELD`, `FORMULA_AS_TEXT`, `HTML_AS_TEXT`, `ROW_IGNORED_NO_NAME`.
Sugestão: botão "Importar planilha" no Catálogo → enviar arquivo → prévia (linhas OK/revisar) → publicar.

---

## 3d. Prato 3D (26/11/2026, autorizado): tela NOVA + 2 toques no existente
- **Novo:** `/dashboard/pratos-3d` (`features/pratos3d/`), `shared/dish3d/Dish3dViewer.tsx` (usa `@google/model-viewer@4.0.0`, carregado só no navegador), `core/gateways/http/dish3d.ts`, `core/domain/dish3d.ts`.
- **Tocado no existente:** `core/navigation/panelNavigation.ts` (item "Pratos 3D") e `app/media/stores/[storeId]/[file]/route.ts` (proxy de DEV aceita também `3d-<uuid>.glb`).
- **Cardápio público (APLICADO 27/11, autorizado):** `features/loja/components/ProductDetailScreen.tsx` tocado: com `model3dUrl`, botão "Ver em 3D" sobre a foto troca a foto pelo `Dish3dViewer` (girar + "Ver na mesa"); estilos em `components/hero3d.css`; tipo `Product.model3dUrl` em `core/domain/storefront.ts`. Publicar/tirar/remover 3D e Reels agora revalidam o cardápio (`plugins/menuRevalidation.ts`).
- Fluxo: dono envia 1–4 fotos → gera em 2–5 min (créditos de IA da loja; devolve se falhar) → rascunho → "Publicar no cardápio".

## 3e. Salão 3D (26/11/2026, autorizado): tela NOVA + 3 toques no existente
- **Novo:** `/dashboard/salao` (`features/salao/`): mapa 3D das mesas (three + @react-three/fiber 8 + drei 9, só nesta tela, sem SSR), status por cor vindo da API (`status` em `GET /api/tables`), etiqueta sobre cada mesa, painel da mesa (pedidos, total parcial, "Atendido" para os avisos, "Fechar conta"), resumo por status e filtro por setor; modo "Organizar salão" (dono): arrastar mesas/elementos, girar, formato, lugares, setor, adicionar parede/balcão/planta/porta, salvar (`PUT /api/floor`).
- **Tocado no existente:** `core/navigation/panelNavigation.ts` (item "Salão 3D"); `features/operacao/MesasPage.tsx` (+5 linhas: abre já com a mesa de `?mesa=<id>`, usado pelo "Fechar conta" do salão); `shared/design/no-loose-colors.test.ts` (teto 8 para `features/salao/scene/palette.ts`, paleta dos materiais 3D).
- **API nova para você usar na tela de Mesas, se quiser:** `GET /api/tables` agora traz `status` (INACTIVE/ASK_BILL/CALL_WAITER/WAITING/OCCUPIED/FREE, rótulos em `TABLE_STATUS_LABEL` do shared-types), `openedAt`, `layout`, `callWaiterAt`, `askBillAt`; "chamou garçom"/"pediu a conta" ficam guardados até `POST /api/tables/:id/alerts/clear` ou o recebimento; evento de tempo real novo `table.updated`.

- **Visual caprichado (03/12/2026, autorizado):** a cena continua three.js (React Three Fiber), toda gerada no código (nada é baixado).
  - **Mesa:** toalha de linho com caimento e dobras na barra, pé de madeira aparecendo embaixo, mesa posta (prato, talheres, guardanapo, taça) e vasinho com flores.
  - **Cadeira:** de madeira, com encosto de ripas e almofada vinho.
  - **Salão:** piso de tábuas (textura desenhada no navegador, repete sem emenda), balcão de madeira com tampo de pedra, planta em vaso de barro, porta com moldura e maçaneta, parede com rodapé.
  - **Luz e fundo:** luz quente, sombra macia e reflexos de um "estúdio" montado no código (`Environment` com `Lightformer`). Fundo e névoa na cor do tema (`--surface-soft`): a borda do piso some no fundo.
  - **Grade e status:** a grade só aparece em "Organizar salão". O status ganhou um brilho no chão além do anel.
  - **Arquivos:** `scene/geometry.ts` (formas; peças do mesmo material FUNDIDAS = poucas chamadas de desenho por mesa, reaproveitadas entre mesas iguais), `scene/textures.ts` e `scene/SalaoCanvas.tsx`. Clique, arraste, etiquetas e enquadramento não mudaram.
  - **Teste:** `scene/geometry.test.ts`. Teto de `#hex` de `palette.ts`: 8 → 19 (materiais novos).
- **Mesa de 6 lugares (03/12/2026, corrigido):** as cadeiras da mesa quadrada com mais de 4 lugares e da retangular com número ímpar ficavam umas em cima das outras. Agora a mesa quadrada cresce com os lugares (`tableSize`) e a cadeira sobra vai para um lado inteiro (`chairSpots`). O teste "cadeiras não se encavalam" confere todo formato de 1 a 12 lugares (mínimo de 44 cm entre cadeiras).
- **Arraste mais firme (03/12/2026, corrigido):** em "Organizar salão" a mesa soltava sozinha quando o ponteiro passava por cima do painel da mesa ou saía do piso. Agora o arraste segue o ponteiro na janela inteira até soltar (`DragFollower` em `SalaoCanvas.tsx`, ponto no chão pelo raio da câmera) e fica dentro do limite da planta (±`FLOOR_LIMIT_METERS`).
- **Mesa reservada (16/12/2026, decisão do dono): quem libera é o gerente do salão.**
  - **Regra (fonte única `reservationHoldsTable` no shared-types):** reserva "Reservada" com mesa deixa a mesa `RESERVED` a partir de 30 min antes do horário e NÃO expira mais sozinha (antes sumia 15 min depois). Fica até marcarem "Chegou" (a mesa segue ocupada), "Não veio" ou "Cancelada" (volta a livre). Trava de segurança: reserva esquecida para de prender 6 h depois do horário (`RESERVATION_HOLD_MAX_LATE_MIN`); a gaveta de reservas lista a partir dessas mesmas 6 h.
  - **No 3D:** mesa reservada com toalha e almofadas cinza, anel cinza (`--ink-soft`) e uma plaquinha cinza com ícone de agenda escrito "Reservada" em cima; a etiqueta mostra hora, cliente e pessoas. O cinza vale também para o resumo, a bolinha da etiqueta e o selo (tom neutro). Teto de `#hex` de `palette.ts`: 26 → 27.
  - **Painel da mesa:** reserva que prende a mesa aparece com "Chegou" e "Não veio" (mesmo `PATCH /api/reservations/:id` da gaveta; quem pode é quem já podia: dono ou funcionário com a área Mesas). `GET /api/tables` traz `nextReservation.holdsTable`.

- **Juntar mesas (03/12/2026, a pedido do dono): dia a dia, conta única.**
  - **Na tela do salão:** no painel da mesa, "Juntar mesas" mostra as mesas livres para juntar, da mais perto para a mais longe. Antes de confirmar aparece o resultado, por exemplo "Ficam juntas: 02 + 03 · 6 lugares". Qualquer pessoa da equipe pode juntar.
  - **No 3D:** as mesas juntas viram UMA mesa comprida no lugar da principal, com uma toalha só, uma cadeira em cada ponta, as outras nos lados compridos, um vasinho por mesa e a etiqueta "02 + 03". Em "Organizar salão" cada mesa volta a aparecer sozinha, para arrastar.
  - **Lugares:** cada emenda perde as 2 cadeiras das pontas que se encostam: 2 mesas de 4 = 6 lugares, 3 mesas de 4 = 8 (`joinedSeats` no shared-types, fonte única).
  - **Conta:** a conta é uma só. Os pedidos de qualquer mesa do grupo somam, "Atendido" limpa o aviso de todas e receber (por qualquer mesa do grupo) cobra tudo. A nota fica na mesa principal e as mesas se separam sozinhas. "Separar mesas" desfaz antes disso, e cada pedido volta para a mesa onde foi feito.
  - **API:**
    - `POST /api/tables/:id/join` com `{ tableIds }` (até 8 mesas por grupo); responde `{ group: { leaderId, tableIds, label } }`.
    - `POST /api/tables/:id/separate`.
    - `GET /api/tables` traz `joinedToId` (a principal; `null` = sozinha ou é a principal) e o MESMO `status` em todas as mesas do grupo.
    - `GET /api/tables/:id/account` de qualquer mesa do grupo devolve a conta do grupo: `table.label` = "02 + 03" e `tables` lista cada mesa.
    - `POST /api/tables/:id/receive` cobra o grupo.
    - Erros novos no catálogo: `TABLE_ALREADY_JOINED` (409) e `TABLE_JOIN_INVALID`.
    - Auditoria: `table.join` e `table.separate`.
  - **Arquivos:**
    - `features/salao/groups.ts` (+ teste): agrupa, soma a conta e lista as mesas que dá para juntar;
    - `scene/geometry.ts`: `joinedTableGeometries`, `longTableSpots`, `joinedFootprint`;
    - `SalaoCanvas.tsx`; `SalaoPage.tsx` (`JoinTables`); `useSalao.ts` (`joinTables`, `separateTables`); `salao.css` (`.salao-join*`, só tokens).
  - **PROPOSTA para a sua tela de Mesas (`MesasPage.tsx`, NÃO alterada aqui):** a conta e o "Receber" já saem certos pela API. Abrir a 02 de um grupo mostra e recebe a conta do grupo. Mas a lista mostra cada mesa sozinha, por exemplo "02 Livre" e "03 R$ 77,80 em aberto". Sugestão: quando `joinedToId` vier preenchido, mostrar "junta com 02" e somar a conta na principal.

### 3e.1 Salão 3D — opcionais (26/11/2026)
- No painel da mesa: garçom responsável (dono escolhe; garçom assume/larga a própria), pessoas na mesa (mesa com pessoas e sem pedido = Ocupada; zera ao receber), próxima reserva e **Adicionar pedido** (lança na conta da mesa pela MESMA rota do pedido do painel: `POST /api/orders` com `type: "MESA"` e `tableId`; sem pagamento, que fica para o fechamento).
- Gaveta **Reservas** (`/api/reservations`): nova reserva, Chegou (põe as pessoas na mesa), Não veio, Cancelar; a mesa aparece **Reservada** (amarelo) de 30 min antes a 15 min depois do horário; horário sobreposto na mesma mesa = 409.
- Para a sua tela de Pedidos: `createManualOrderSchema.type` agora aceita `MESA` (com `tableId`). Nada mudou para DELIVERY/BALCAO.

## 3f. Reels — cardápio estilo Reels (26/11/2026, autorizado)
- **Novo no painel:** `/dashboard/reels` (`features/reels/`): um vídeo vertical ≤ 30 s por produto; enviar → preparando → conferir → **Publicar no cardápio** / Tirar / Remover. Limites: 10 vídeos e 300 MB por loja, upload ≤ 50 MB. Item "Reels" no menu (`panelNavigation.ts`).
- **Novo no cardápio:** `features/loja/reels/` — faixa "Veja em vídeo" (capas estilo stories) e o feed vertical em tela cheia (um vídeo toca por vez, mudo até tocar no som, botão **Pedir** abre o produto no MESMO cardápio: o carrinho não se perde). `?reels=1` no link da loja abre direto nos vídeos.
- **Tocado no existente:** `features/loja/LojaPage.tsx` (+13 linhas: hook `useReels`, a faixa abaixo do `MenuBanner` e o visualizador por cima); proxy de DEV `app/media/stores/[storeId]/reels/[file]` (repassa Range).
- **API:** `GET /stores/:slug/reels` (público, lista vazia se a loja não tem o recurso); `POST /api/reels/:id/publish|unpublish|remove` (só o dono). Liga com `REELS_ENABLED=true` + recurso `reels` (PRO).

## 3g. Melhorias (27/11/2026, autorizado)
- **Salão — Adicionar pedido:** agora aceita produto COM opções (usa `ProductOptionFields` e `productOptions.ts` da vitrine, sem regra nova); fonte = cardápio público da loja. Venda por peso continua pela tela de Pedidos.
- **Equipe:** coluna "Nome" com edição na linha (`features/equipe/components/MemberRow.tsx` e `EquipePage.tsx`, tocados); API `POST /api/users/:id/name` (dono). O salão mostra esse nome no garçom (`memberName` no shared-types).
- **Lucro:** campo "Avisar quando as perdas passarem de X%" (`LucroPage.tsx` tocado + `components/LossAlertSetting.tsx`); API `PUT /api/stock/settings`.
- **Estoque — Perda de prato:** pede o peso (g) quando o prato é vendido por peso (`ProductLossForm.tsx` tocado).
- **Importação:** aceita Excel .xlsx (lido no navegador com `read-excel-file@5.8.6` e enviado como CSV).
- **Prato 3D:** gera com o **Rodin Gen-2** por padrão (`DISH3D_MODEL=gen2`, malha `DISH3D_MESH=150K Triangle`; mesmo preço). O Gen-1 segue disponível (`DISH3D_MODEL=gen1`, `DISH3D_QUALITY`). `DISH3D_HIGHPACK` = texturas 4K (3x). Só servidor: nada muda na tela.

## 3h. Cardápio modelo Reels (27/11/2026, autorizado)
- **Novo:** `features/loja/reels/ReelsMenu.tsx` (+ `reels-menu.css`): com `store.menuLayout === "REELS"` a aba Cardápio vira feed vertical em tela cheia (um prato por tela; vídeo quando há Reel, foto com movimento suave quando não; abas de categoria; Detalhes/Adicionar usam o MESMO carrinho/detalhe; "Ver em lista" volta ao clássico na visita).
- **Tocado no existente:** `LojaPage.tsx` (troca a lista pelo `ReelsMenu` só na aba Cardápio quando o modelo é Reels; guarda o prato onde o cliente estava); `conta/aparencia/AppearancePage.tsx` (+ `MenuLayoutSetting.tsx`: escolha Clássico/Reels); `reels/ReelsFeed.tsx` (barra de progresso, próximo vídeo pré-carregado, "Toque para ouvir", dica de deslizar).
- **API:** `Store.menuLayout` (CLASSIC|REELS) em `POST /api/store/settings` e no cardápio público (`store.menuLayout`). Migração `20261127200000_cardapio_reels`.
- **REELS-PC (03/12/2026, autorizado), só CSS em `reels-menu.css`, celular igual:** no PC (container ≥ 801px) o tamanho do título e o respiro do painel vinham de `cqw` da JANELA, mas o cartão para em 1060px. Em tela larga o nome chegava a 4rem num painel de ~360px, quebrava em 2 linhas e a nota "(4.9)" ficava solta no meio, ao lado. Agora `.reels-menu__info` é container (`reel-info`) e o `h2` usa `clamp(1.75rem, 9cqi, 3rem)` do próprio painel; o padding ficou `clamp(24px, 3cqw, 44px)`. `.reels-menu__heading` ganhou `flex-wrap` (nota ao lado quando cabe, embaixo quando não cabe). O vídeo do Reel (vertical) usa `object-fit: contain` no PC (a coluna é quase quadrada e o `cover` cortava metade do vídeo); a foto continua `cover`. Conferido em 1920, 1280, 1024 e 390px.
- **Prévia da Aparência no modelo Reels (feito, autorizado):** `AppearancePage.tsx` guarda o modelo escolhido (mesmo antes de salvar) e passa `layout` para `AppearanceEditor.tsx` → `components/StoreIdentityPreview.tsx`, que no modelo Reels mostra o próprio `ReelsMenu` com os pratos ativos (fotos; vídeos só no cardápio). `MenuLayoutSetting.tsx` ganhou `onChange`; `appearance.css` ganhou `.appearance-preview__reels` (prende o feed, que é `position: fixed`, dentro da moldura). Teste: `StoreIdentityPreview.test.tsx`.

## 3i. Texturas do prato 3D bloqueadas pela CSP (28/11/2026, corrigido)
- **Defeito achado no teste com um modelo real:** o `.glb` traz as texturas embutidas e o model-viewer/three as lê com `fetch()` de um `blob:` da própria página. A CSP só liberava `blob:` em `img-src`, então o `connect-src` bloqueava e **o prato aparecia branco** (valeria também para os modelos da fal.ai).
- **Tocado:** `lib/securityHeaders.mjs` (`connect-src` ganha `blob:`) e `lib/securityHeaders.test.ts`. `blob:` só aponta para dados criados na mesma página: não abre conexão para fora.
- **Conferido no navegador (celular emulado):** textura carrega, girar com o dedo funciona, "Ver na mesa" (AR) ligado, nenhum erro de CSP no console.

## 3j. Prato 3D em TAMANHO REAL (28/11/2026, autorizado)
- **Objetivo:** o cliente toca em "Ver na mesa em tamanho real", a câmera abre e o prato aparece na mesa **do tamanho de verdade**; chegar o celular perto ou pôr a mão do lado não muda o tamanho.
- **Como:** o dono informa a largura real (cm) no painel; a API reescreve o `.glb` nessa medida, em metros, apoiado na superfície. Na câmera a escala é fixa (`ar-scale="fixed"` → Scene Viewer `resizable=false`, Quick Look sem escala). Sem medida, não publica e o cardápio não oferece câmera.
- **Tocado no existente:** `features/loja/components/ProductDetailScreen.tsx` (passa `realWidthMm` ao visualizador) e `components/hero3d.css` (botão da câmera acima do cartão, que sobe 30 px sobre a foto). `core/domain/storefront.ts` ganha `model3dWidthMm`.
- **Um toque abre a câmera:** botão "Ver na mesa em tamanho real" sobre a FOTO do detalhe. Android: link do Scene Viewer `mode=ar_only&resizable=false` no próprio toque (`shared/dish3d/ar.ts`); iPhone: carrega o 3D e abre o Quick Look ao carregar (`openArOnLoad`); computador: sem botão. Sem o app de AR, o Android volta com `#sem-camera` e o detalhe mostra o 3D girando com aviso.
- **Novo/meu:** `shared/dish3d/Dish3dViewer.tsx` (+ teste), `features/pratos3d/Pratos3dPage.tsx` (campo "Tamanho real do prato"; "Informar tamanho" no lugar de publicar).
- **API:** `POST /api/products/:id/3d/size` `{ widthCm }` (3 a 80, meio cm); `model3dWidthMm` no produto público; migração `20261128100000_prato_3d_tamanho_real`.

## 3k. Robô de WhatsApp (API-41) — proposta de tela (29/11/2026)
O backend entregou o robô de WhatsApp da loja (recurso PRO `whatsapp_auto`, entregue em 29/11): ao receber a primeira mensagem, ele responde com o link do cardápio da loja; e avisa os status do pedido (aceito, preparo, saiu para entrega com nome do entregador, concluído pedindo a avaliação). As mensagens são texto fixo do servidor (mesma convenção de `lib/cancelMessages.ts`), em pt-BR, sem emoji.
- Como funciona: o dono conecta o WhatsApp da loja numa instância própria de Evolution API; **uma instância por loja, batizada com o SLUG da loja**. O webhook da instância aponta para `POST <PUBLIC_API_URL>/api/whatsapp/webhook` com um token comum (`EVOLUTION_WEBHOOK_TOKEN`). Sem credencial configurada no servidor, tudo roda em modo fake (as mensagens só vão para o log).
- Pré-requisitos que a loja precisa ter: número de WhatsApp configurado no painel (campo existente em Dados da loja) e plano PRO.
- **Sugestão de tela (nova, seu padrão):** uma aba/seção "Robô de WhatsApp" com: status (ligado/desligado conforme configuração do servidor), instruções de pareamento (criar instância com nome = slug da loja, apontar o webhook com o token) e um botão "Testar envio" (`POST /api/store/whatsapp/bot/test`: já existe e a tela "Robô de WhatsApp" usa). Se preferir, a tela pode ser só informativa (instruções + status).
- Nada mudou nas telas existentes. O cartão do plano PRO passa a listar "WhatsApp automático" (o rótulo já existe no seu `FEATURE_LABELS`? Se não, o código é `whatsapp_auto` — ver `planPresentation.ts`).

## 3l. Domínios e subdomínios da loja (29/11/2026, autorizado) — tela NOVA criada + 1 item de navegação
O backend entrega o domínio da loja: cada loja já tem o **subdomínio padrão** `https://<slug>.<base>/loja/<slug>` (env `PLATFORM_SUBDOMAIN_BASE` na API — ex. `vitrynow.com.br`; vazio ⇒ sem subdomínio padrão; vem no campo `platform` da resposta, nunca no banco) e pode **conectar um ou vários domínios próprios** (ex. `cardapio.sualoja.com.br`). A verificação é por registro **TXT no DNS**: `_vitrynow.<host>` com o valor `vitrynow-verify-<token>` que a API gera e devolve. **Atualização (30/11): a fase 2 (roteamento por host + TLS) já está pronta no Caddy** — subdomínio da plataforma e domínio próprio VERIFIED ganham certificado on-demand automaticamente; **nada muda nas suas telas** (o roteamento continua sendo por `/loja/<slug>`; host sem verificar dá erro de conexão, não página). Detalhes em `docs/RUNBOOK-infra.md` §8b.
- **Tela nova JÁ CRIADA pelo lado backend (só arquivos novos, sem tocar nas suas):** `apps/web/features/conta/dominios/DomainsPage.tsx` (+ `domains.css`) e o wrapper fino `apps/web/app/dashboard/conta/dominios/page.tsx` ⇒ rota `/dashboard/conta/dominios`. Ela fala direto com a API (fetch local com cookie) e NÃO mexe em `useConta`/PanelServices. Usa só tokens de design (`--ok`, `--line-strong`, `--ink`, `--ink-soft`, `--surface`, `--ds-radius-sm`), só ícones já existentes (copy, check, eye, chevronLeft, store, alert, info) e só componentes de `@/shared/design/components` (Button, PageHeading, Panel, StateMessage, StatusBadge, Field).
- **O que falta (proposta):** se o `ContaPage` ou a Sidebar mantêm um submenu manual de "Conta", adicionar um link "Domínios" para `/dashboard/conta/dominios`. A entrada NO ÍNDICE de rotas (`panelNavigation.ts`, grupo "Minha loja") já foi adicionada — é obrigatória pelo teste que cobre cada página estática do painel.
- **API** (listar: qualquer papel autenticado; cadastrar/verificar/remover: só DONO; rate limit 20/min no cadastro e 15/min na verificação):
  - `GET /api/store/domains` → `{ domains: [{ id, host, status: "PENDING"|"VERIFIED", verifyName, verifyValue, verifiedAt }], platform: { host, url } | null }`
  - `POST /api/store/domains` `{ host }` → 201 `{ domain, created: true }`; reenviar o MESMO host da loja → 200 `{ domain, created: false }` (mesmo token); host de OUTRA loja → 409 `CUSTOM_DOMAIN_TAKEN`; host dentro da zona da plataforma → 400 `CUSTOM_DOMAIN_PLATFORM_ZONE`
  - `POST /api/store/domains/:id/verify` → `{ domain, verified: boolean }` (TXT ainda não no lugar ⇒ `verified: false`; erro de DNS do cliente NUNCA vira 5xx); re-verificar um VERIFIED não consulta DNS de novo
  - `DELETE /api/store/domains/:id` → `{ deleted: true }` (o host pode ser cadastrado de novo depois, com token novo)
- O campo antigo `customDomain` ("Domínio personalizado" em Dados da loja) continua existindo como estava (transição); a tabela nova `StoreDomain` (migração `20261129080000_store_domains`, host único global — mesma convenção SEC-14) é a fonte dos domínios daqui em diante.

## 3m. Modo rápido do ambiente local (03/12/2026, infra)
- `Abrir-VitryNow-Rapido.cmd` / `Abrir-VitryNow.cmd rapido` sobe o painel com o build de PRODUÇÃO (estágio final do `apps/web/Dockerfile`, agora com o nome `production`; o build sem target continua igual). O modo comum (`next dev`) não mudou.
- **Tocado no web (só config):** `next.config.mjs` + `lib/securityHeaders.mjs` ganharam `httpsOnly`. Com `VITRY_LOCAL_HTTP=1` (ARG de build, só no modo rápido), o build de produção não manda `upgrade-insecure-requests` nem HSTS, que quebrariam o `http://127.0.0.1`. Em produção nada muda (teste em `securityHeaders.test.ts`).
- **Também:** as rotas `app/media/stores/...` (proxy do S3Mock, só local) passam a abrir com `lib/localMediaProxy.ts`: `next dev` OU `VITRY_LOCAL_MEDIA_PROXY=1` (variável de execução que só o modo rápido define). Sem ela, no build de produção, fotos e vídeos davam 404. Em produção continuam fechadas (teste em `localMediaProxy.test.ts`).

## 3o. Cadastro da primeira entrada ("Começar", 03/12/2026): tela NOVA, mais 2 toques no existente, a pedido do dono
- **Por quê:** o dono pediu um cadastro guiado na primeira vez que entra, para coletar endereço, CPF ou CNPJ, o Pix que a loja vai usar e a personalização (logo, banner, cor).
- **Tela nova `/dashboard/comecar`** (`features/onboarding/comecar/`):
  - abre em tela cheia, por cima do painel;
  - tem 5 passos, e cada um tem "Fazer depois";
  - o botão "Sair e terminar depois" fica no topo.
- **Os passos:**
  - **Sua loja:** nome, CPF ou CNPJ e WhatsApp. O documento é conferido na hora, inclusive o CNPJ com letras da Receita.
  - **Endereço:** o dono digita o CEP e a rua, o bairro, a cidade e a UF se preenchem sozinhos (a busca é feita pela API); falta só o número. Se o CEP não for achado, dá para preencher à mão.
  - **Como receber:** "Minha chave Pix" (tipo, chave, nome e cidade de quem recebe) ou "Mercado Pago", que leva para Pagamentos.
  - **Aparência:** usa o `AppearanceEditor` que já existe, com a prévia.
  - **Horários e entrega:** dias, abre e fecha (fechar depois da meia-noite funciona), entrega e retirada, taxa e pedido mínimo.
  - **Tela final:** mostra o que falta, com "Fazer agora".
- **Quando abre:**
  - **Primeira vez:** abre sozinha na primeira entrada do DONO (`SetupWizardGate`). Funcionário não vê.
  - **Depois de passar por ela:** o aviso "Faltam dados da loja para começar a vender" (`STORE_PROFILE_INCOMPLETE`, na faixa do topo) fica até o essencial estar feito: documento, endereço e Pix (chave ou Mercado Pago).
  - **Lojas que já existiam:** a migração marca como "já viram", então a tela não abre sozinha para elas; só o aviso aparece.
- **Toques no existente:**
  - `features/shell/DashboardShell.tsx`: uma linha que monta o `<SetupWizardGate role={role} />`.
  - `core/navigation/panelNavigation.ts`: item "Cadastro da loja" (só para o dono) em Minha loja.
  - Também foi adicionado o texto da auditoria `store.profile_update` em `core/domain/auditLabels.ts`.
- **API nova** (regras em `packages/shared-types/src/storeProfile.ts`):
  - `GET` e `POST /api/store/profile` (documento, endereço, chave Pix; só o dono). O endereço salvo também atualiza o texto `Store.address` que o cardápio mostra.
  - `POST /api/store/profile/wizard-seen`.
  - `GET /api/cep/:cep`.
  - O endereço editado como texto livre em Minha loja não atualiza os campos separados; o assistente é quem grava os dois.

## 3p. Pix pela chave da loja no cardápio (03/12/2026): a pedido do dono, com 3 toques no existente
- **Por quê:** no cadastro ("Começar"), o dono escolhe entre conectar o Mercado Pago (confirma sozinho) e cadastrar a chave Pix. Com a chave, o cliente paga pelo QR ou pelo "copia e cola" e a equipe confirma no pedido.
- **Cliente (cardápio):**
  - O checkout não mudou: o Pix aparece quando `store.payment.pixAvailable` é verdadeiro, e agora isso também vale com a chave.
  - `store.payment.pixMode` diz qual é: `GATEWAY` (Mercado Pago) ou `KEY` (chave da loja).
  - Depois do pedido com a chave, o recibo mostra o componente novo `PixKeyPayBox` (`features/loja/components/`):
    - o valor e quem recebe;
    - o botão "Copiar código Pix", com o código para copiar;
    - o QR, desenhado no navegador;
    - o aviso de que a loja confere o pagamento.
  - Não há "aguardando pagamento" nem consulta automática: o pedido já foi para a loja e o acompanhamento segue normal.
  - **Toques no existente:**
    - `OrderResultScreen` ganhou a propriedade `pixKey`;
    - `useOrderFlow` separa a resposta `payment.kind = "PIX_KEY"` em `placed.pixKey`, deixando o fluxo do Mercado Pago como estava;
    - `LojaPage` repassa o valor;
    - os tipos ficam em `core/domain/storefront.ts`.
- **Painel (pedidos):**
  - **No quadro:** o pedido Pix pela chave aparece na hora. O selo diz "Pix a conferir" e, depois da confirmação, "Pix recebido ✓" (`OrderCard.paymentBadges`).
  - **No detalhe:** aparece o aviso "Confira o Pix no app do banco" com o botão **Pix recebido** (`detail/PixReceivedAction.tsx`, novo).
  - **Texto do pagamento:** "Pix recebido (chave da loja)" (`detailFormat.paymentView`).
- **API:**
  - O pedido Pix pela chave sai com `paymentMethod = PIX`, sem cobrança no provedor e sem esperar pagamento. A resposta traz `payment: { kind: "PIX_KEY", pixQrCode }`, que é o BR Code com o valor e o código do pedido.
  - `POST /api/orders/:id/pix-received` grava `paidAt`, que entra no caixa e nos relatórios.
  - A lista e o detalhe do pedido agora mandam `paidAt`.
  - Se o Mercado Pago estiver conectado, ele vence a chave.
- **Ponto para decidir depois:** o tíquete da cozinha mostra "A COBRAR" para esse Pix até haver confirmação automática, pela mesma regra de hoje: só um pagamento APROVADO vira PAGO.

## 3s. Verificação em duas etapas na entrada + e-mails pelo Resend (04/12/2026): telas NOVAS, mais 3 toques no existente, a pedido do dono
- **Por quê:** segurança das contas dos lojistas. Opcional: cada pessoa (dono ou equipe) liga a sua em Minha loja. O dono sem a verificação vê um convite no Início (`TWO_FACTOR_OFF`, aviso INFO).
- **Jeitos:** app autenticador (Google Authenticator, Authy...; QR + chave para digitar) ou código no e-mail. Quem usa o app pode pedir o código por e-mail na hora de entrar. Sempre há 10 códigos de recuperação, que aparecem uma vez só.
- **Telas novas:**
  - `features/conta/seguranca/TwoFactorCard.tsx` (+ `twoFactorApi.ts`, `two-factor.css`): ligar, trocar de jeito, gerar códigos novos e desligar. Tudo pede a senha de novo;
  - `features/auth/components/TwoFactorLoginStep.tsx`: a segunda etapa da entrada (código de 6 números, código de recuperação, "receber por e-mail");
  - `shared/ui/QrSvg.tsx`: o QR em SVG, mesmo desenho do `PixKeyPayBox` e do `TableQr`, que não foram mexidos.
- **Toques no existente:**
  - `LoginPage` + `useLogin`: com `twoFactorRequired` na resposta, mostra a segunda etapa em vez de ir ao painel. O formulário de senha não mudou;
  - `AuthGateway`/`HttpAuthGateway`: `login` passa a tipar a resposta (`LoginResult`) e ganha `loginSecondStep` e `loginEmailCode`;
  - `ContaPage`: 1 linha, o `<TwoFactorCard />` depois da troca de senha. `auditLabels.ts`: 4 ações novas.
- **API:**
  - `POST /auth/login` devolve `{ twoFactorRequired, ticket, method, maskedEmail, emailSent }` sem cookie quando a verificação está ligada;
  - `POST /auth/login/2fa` `{ kind: "code" | "recovery", ticket, code }` abre a sessão. Ticket de 10 min e 5 erros; 10 erros na conta em 15 min trancam;
  - `POST /auth/login/2fa/email`: manda o código, com 1 minuto entre pedidos;
  - `GET /api/account/2fa` e `POST /api/account/2fa/{app/start, app/confirm, email/start, email/confirm, disable, recovery-codes}`;
  - ligar derruba as sessões dos outros aparelhos; toda mudança avisa por e-mail.
- **E-mails (Resend):**
  - todos com a moldura e o nome Vitry (antes "MeuCardapio");
  - a confirmação do e-mail agora SAI pelo Resend (antes só existia o envio falso);
  - novos: boas-vindas ao criar a loja, código de entrada e avisos da verificação;
  - configuração em `docs/RUNBOOK-infra.md` §6b.

## 3r. Bairros ao redor por km (04/12/2026): telas NOVAS, mais 3 toques no existente, a pedido do dono
- **Por quê:** cadastrar os bairros em volta da loja era uma das maiores dificuldades dos clientes. Agora o dono diz quanto cobra por distância ("até 2 km R$ 5, até 4 km R$ 8") e o sistema lista os bairros em volta do endereço da loja, já com a taxa. Ele confere, desmarca o que não atende e adiciona de uma vez.
- **Mapa:** OpenStreetMap, gratuito e sem chave (Nominatim acha a loja; Overpass lista os bairros). A localização da loja fica guardada e é apagada quando o endereço muda.
- **Componente novo `NearbyZones`** (`features/conta/entrega/NearbyZones.tsx`, CSS `nearby.css`, cliente `nearbyApi.ts`):
  - editor de faixas (até 6, até 15 km), que já vem com uma sugestão;
  - lista com distância e taxa de cada bairro; "Já cadastrado" e "Fora das faixas" ficam desmarcados e travados;
  - mexer nas faixas depois da busca recalcula as taxas na hora (`feeForDistance`, em shared-types), sem buscar de novo;
  - aviso quando o mapa achou só a rua ou o bairro (distâncias aproximadas).
- **Toques no existente:**
  - `DeliveryZonesPage`: 1 linha, o painel recolhível `NearbyZonesPanel` acima da lista (aberto quando a loja não tem bairro);
  - assistente "Começar": passo novo **Bairros de entrega** depois do endereço (`STEP_TITLE`, `STEP_HELP` e o passo em `SetupWizardPage`). Sem endereço, o passo manda de volta para ele;
  - boas-vindas do assistente: "São N passos" agora sai da lista de passos (eram 5 fixos, agora são 6).
- **API:**
  - `POST /api/delivery-zones/nearby` `{ bands }`: só busca, não grava bairro. Erros: `GEO_ADDRESS_MISSING` (409), `GEO_NOT_FOUND` (404), `GEO_UNAVAILABLE` (503);
  - `POST /api/delivery-zones/bulk` `{ zones: [{ name, feeCents }] }`: grava os marcados, pula repetidos, respeita o limite;
  - `wizard.steps.AREA`: feito quando há bairro cadastrado ou a loja não entrega.
- **Produção:** coloque em `GEO_USER_AGENT` um contato da empresa (regra de uso do OpenStreetMap). `GEOCODE_URL` e `OVERPASS_URL` permitem usar um servidor próprio; `OVERPASS_URL` aceita uma lista separada por vírgula, e se um servidor estiver lotado a busca passa para o próximo.




## 3t. iFood (07/12/2026): tela NOVA, 1 toque no índice de páginas e PROPOSTAS para o existente
- **O que é:** a loja liga a conta do iFood e os pedidos de lá entram no Kanban como os outros. O app é **centralizado** (credenciais da Vitry no servidor, `IFOOD_CLIENT_ID`/`IFOOD_CLIENT_SECRET`); sem elas o recurso aparece como "indisponível".
- **Tela NOVA:** `/dashboard/conta/ifood` (`features/conta/ifood/IfoodPage.tsx`, CSS `ifood.css`). Mostra a situação, o passo a passo do Portal do Parceiro e o campo do ID da loja no iFood (merchantId); pausar, retomar e desligar ficam só com o dono.
- **Único toque no existente:** 1 entrada `ifood` em `core/navigation/panelNavigation.ts` (grupo Minha loja); o teste do índice de páginas exige toda página listada.
- **API:**
  - `GET /api/store/ifood` → `{ available, link: { merchantId, name, active, lastPollAt, lastError, linkedAt } | null, failedActions }`;
  - `PUT /api/store/ifood` `{ merchantId }` (dono): confere no iFood se o app tem acesso à loja. Erros: `IFOOD_UNAVAILABLE` (503), `IFOOD_MERCHANT_NOT_AUTHORIZED` (409), `IFOOD_MERCHANT_IN_USE` (409), `IFOOD_UPSTREAM_ERROR` (502);
  - `PATCH /api/store/ifood` `{ active }` (dono) e `DELETE /api/store/ifood` (dono). `IFOOD_NOT_LINKED` (404).
- **Pedido do iFood na API do painel:** `source: "IFOOD"` e `external: { provider: "IFOOD", displayId }`. No detalhe, `external.data` traz `payments` (método, ONLINE/OFFLINE, bandeira, troco), `benefits` (cupom e quem paga), `pickupCode`, `deliveredBy`, `localizer`, `isTest`. O CPF/CNPJ da nota vai em `internalNote` (nunca no tíquete).
- **Cancelar pedido do iFood:** `POST /api/orders/:id/cancel` responde **202** `{ order, ifoodCancelRequested: true }`. O pedido continua aberto até o iFood confirmar (o evento CANCELLED cancela aqui sozinho).
- **PROPOSTAS para as suas telas (critérios de homologação do iFood):**
  1. Card e detalhe do pedido: selo "iFood" e o número `external.displayId` quando `source === "IFOOD"`.
  2. Detalhe: mostrar `external.data.payments` (bandeira do cartão, "cobrar na entrega", troco) e `external.data.benefits` (valor do cupom e quem paga: iFood ou Loja). Hoje isso já vai em texto nas observações do pedido, que o tíquete imprime.
  3. Cancelar pedido do iFood: com 202 + `ifoodCancelRequested`, mostrar "Cancelamento pedido ao iFood" em vez de "Pedido cancelado".
  4. Minha loja (`ContaPage`): um link para `/dashboard/conta/ifood`, como o do WhatsApp.
  5. Aceitar em até 8 minutos: destaque de tempo nos pedidos `IFOOD` pendentes (o iFood cancela depois disso).
- **APLICADO em 10/12/2026 (a pedido do dono), as 5 propostas:**
  - `core/domain/orders.ts`: `source`, `external`, `IfoodOrderData`, `isIfoodOrder`, `IFOOD_ACCEPT_LIMIT_MIN`; `CancelResult.ifoodCancelRequested`.
  - `OrderCard`: selo "iFood #displayId" e faixa "Aceite em até N min ou o iFood cancela" no PENDENTE.
  - `OrderDetailView`: selo, "Pedido de teste" e a seção "Pagamento e cupons do iFood" (bandeira, cobrar na entrega, troco, cupom e quem paga, código de coleta, localizador).
  - `usePedidos.cancel`: com `ifoodCancelRequested` mostra "Cancelamento pedido ao iFood. O pedido fica aberto até o iFood confirmar."
  - `ContaPage`: atalho "iFood" (dono). CSS em `pedidos-acoes.css` (só tokens).


## 3u. Equipe com funções e áreas (10/12/2026) — APLICADO a pedido do dono
- **Tela Equipe** (`features/equipe`): cartões por pessoa; cadastro com nome, função e áreas; "Mudar acesso" por funcionário (`AccessPicker`).
- **Menu e shell:** `PanelRoute.area` em `core/navigation/panelNavigation.ts`, filtro `staffSeesRoute`; `DashboardShell` usa `useCurrentAccess` (papel + áreas de `/auth/me`) e envolve as páginas em `StaffAreaGuard` (aviso de "fora do seu acesso"; Início sem Relatórios vai para a primeira página liberada).
- **API:** `PUT /api/users/:id/access { staffFunction, areas }` (dono); `POST /api/users` aceita `displayName`, `staffFunction`, `areas`; `/auth/me` traz `areas` e `staffFunction`. Funcionário fora da área: 403 `STAFF_AREA_FORBIDDEN`.
- Funções e áreas: `STAFF_FUNCTIONS`, `STAFF_AREAS`, `STAFF_FUNCTION_PRESETS` em `@meucardapio/shared-types/constants`.

## 4. Mudanças do backend desde a última sincronização (para saber o que a API já oferece)
- **Tíquete v4** (`printableOrderSchema`): `round`, `requestedBy`, `customerRemoved` — impressos pelo print-client; nada a fazer no web.
- **Catálogo de erros** (§2) e `docs/textos-de-erro-para-revisar.md`.
- **Nome do produto: "Vitry"**; logo ainda não chegou.
- Telas criadas antes desta regra (estoque/lucro, mesas, pedidos agendados, relatórios avançados, ações extras do pedido etc.) estão listadas no histórico do projeto; se algo nelas não seguir o padrão do sócio, ajuste à vontade.

## Como conferir
- `cd apps/web && pnpm exec tsc --noEmit -p tsconfig.json && NODE_OPTIONS=--no-experimental-webstorage pnpm exec vitest run`
- Conhecido: `ResetPasswordPage › aceita a query legada` falha na máquina do backend (Node 26 vs. 24 do projeto); causa não confirmada.

## Atalhos do menu de cima (TOPO-ATALHOS, 03/12/2026) — JÁ APLICADO no web, a pedido do dono
- **O quê:** botão "+" depois das seções fixas do `Topbar`. Abre a lista das páginas que o usuário pode abrir (agrupadas como no menu) para virarem atalho na barra, por exemplo Estoque. Até 4 extras, cada um com "Tirar". As 6 seções fixas não mudaram.
- **Onde:**
  - `features/shell/components/TopbarShortcuts.tsx` (hook + painel) e `topbar-shortcuts.css` (só tokens, camada `--z-nav`);
  - `features/shell/topbarShortcuts.ts` (guarda a escolha).
  - No `Topbar.tsx`: 1 import e o `<ShortcutPicker />` depois do `<nav>`; a lista virou `[...PRIMARY_ROUTES, ...shortcuts.extras]`.
- **Lista por papel:** o `useSearch()` passou a expor `routes` (as páginas já filtradas pelo papel). O funcionário não vê páginas que são só do dono.
- **Guardado no navegador** (`localStorage vitry.topbar.atalhos`): cada computador da loja tem os seus atalhos e não há rota nova na API.
- A `.shell-tabs` ganhou rolagem horizontal escondida, para não quebrar a barra entre 801 e 1099 px. Abaixo de 800 px o "+" some, como as abas.
- Ícone novo `plus` em `shared/icons/Icon.tsx`.

## Guia de uso em trilhas (ONB-GUIA, 03/12/2026) — mudança JÁ APLICADA no web, com aval do dono
- **Por quê:** o cliente se perdia com tantas funções (ex.: criava produto antes dos insumos e o estoque não baixava).
- **Primeiros passos** (`features/onboarding/OnboardingPage.tsx`): virou 5 trilhas em ordem (Comece por aqui → Monte o cardápio → Receba pedidos → Divulgue → Equipe). Cada passo tem uma frase de "para que serve", o botão da tela certa, "opcional" quando cabe, "Melhor fazer antes: …" quando um passo anterior está pendente e "Disponível no plano PRO" para recurso fora do plano. O resumo "x de 8 etapas essenciais" e o selo "pronto para divulgar" continuam.
- **Catálogo** (`features/catalogo/CatalogoPage.tsx`): 1 linha nova, `<CatalogOrderHint />` (componente novo em `features/onboarding/`). Loja sem insumos e sem produtos ⇒ sugere cadastrar insumos primeiro ("Não controlo estoque" pula de vez). Com insumos ⇒ avisa quantos produtos estão sem ficha técnica. Nunca bloqueia.
- **Textos:** fonte única em `packages/shared-types/src/onboardingGuide.ts` (`ONBOARDING_GUIDE`). Para mudar um texto ou a ordem, edite lá; não copie no web.
- **API:** `GET /api/onboarding` ganhou `guide` (estado por trilha) e `catalogOrder`; o formato antigo (`steps`, `progress`) não mudou.
- **Pendente (sugestão):** o widget do topo (`features/shell/onboarding.ts`) ainda usa a lista antiga de 6 itens com "Criar o primeiro produto" primeiro; dá para passar a ler `next` da API.
- CSS novo só no fim de `features/onboarding/onboarding.css`, com tokens (sem #hex, sem breakpoint novo). Ajuste o visual como preferir.

## Avisos de dependência + tela "Por que não aparece?" (ONB-AVISOS, 03/12/2026) — JÁ APLICADO no web, com aval do dono
- **Por quê:** o público tem pouca familiaridade com sistemas; em vez de dar erro depois, avisamos antes o que falta para cada função funcionar.
- **Tela nova** `/dashboard/por-que-nao-aparece` (`features/onboarding/WhyNotShowingPage.tsx`) + item "Por que não aparece?" no grupo "Minha loja" do `panelNavigation.ts`. Mostra o que impede o cliente de ver/pedir (vermelho), o que funciona errado (amarelo), dicas, e a lista de produtos escondidos com o motivo.
- **Faixa de avisos** `<SetupHints screen="…" />` (1 linha + 1 import) logo abaixo do título de: Início, Catálogo, Grupos de opções, Estoque, Lucro, Pagamentos, Bairros de entrega, Mesas, Impressoras, Pratos 3D, Domínios, Caixa e Pedidos. Some sozinha quando está tudo certo ou se a consulta falhar.
  - **Correção (03/12/2026):** no Início a faixa estava DENTRO de `.inicio__layout`, grade de 2 colunas que posiciona os filhos pela ordem. Isso empurrava tudo uma casa: aviso à direita, "Novo pedido" embaixo, números espremidos na coluna estreita. Agora ela fica ANTES de `.inicio__layout` (logo após os `PlanStatusBanner`). Nas outras telas, conferi no navegador (1920px): a faixa não cai em grade de várias colunas.
- **Textos:** fonte única em `packages/shared-types/src/setupChecks.ts` (`SETUP_CHECKS`: título, explicação, botão, telas onde aparece). Linguagem simples: "receita" e "ingrediente" com a explicação do termo técnico.
- **API:** `GET /api/setup-check` (só leitura) devolve `issues` (id + quantidade), `hiddenProducts` e `visibleProducts`.
- CSS novo no fim de `features/onboarding/onboarding.css` (só tokens). Ajuste o visual como preferir.

## Tutoriais passo a passo + "Como resolver" nos erros (ONB-TUTORIAL, 03/12/2026) — JÁ APLICADO no web, com aval do dono
- **Por quê:** o público tem pouca escolaridade; as telas com várias etapas ou que dependem de outra tela precisam de um passo a passo, e nenhum bloqueio pode deixar o cliente sem saber o que fazer.
- **`<HowTo id="…" />`** (`features/onboarding/HowTo.tsx`, 1 linha + 1 import) logo abaixo do título de: Estoque, Grupos de opções, Impressoras, Controle de caixa, Mesas, Pagamentos, Domínios, Pratos 3D, Robô de WhatsApp, Planos e Equipe. É um `<details>` que abre sozinho só na 1ª visita (`localStorage vitry.howto.<id>.seen`) e depois fica recolhido. Telas simples não ganharam tutorial.
- **Textos:** fonte única em `packages/shared-types/src/tutorials.ts` (`TUTORIALS`). Os passos usam o nome exato dos botões da tela: **se renomear um botão, atualize o tutorial**.
- **"Como resolver":** `ErrorFixToast` montado uma vez no `DashboardShell`. O `FetchHttpClient.toResult` chama `announceErrorFix(code, error)`. Quando o código do erro está em `packages/shared-types/src/errorFixes.ts` (`ERROR_FIXES`: caixa fechado, sem receita, e-mail não confirmado, plano vencido/limite, Mercado Pago, impressora…), aparece um cartão com o botão que leva à tela que resolve. O erro da tela continua aparecendo como antes. DomainsPage e WhatsAppBotPage usam `fetch` próprio e não passam por aqui.
- **Faixa global:** `<SetupHints screen="global" />` abaixo da Topbar (plano vencido = só consulta). A faixa de avisos também entrou em Reels, Cupons, Pedidos agendados e Horários.
- **Avisos novos** (`setupChecks.ts` + `GET /api/setup-check`): PLAN_READ_ONLY, EMAIL_NOT_VERIFIED, PRODUCTS_FREE (produto a R$ 0 fora de grupo de preço base), STOCK_NEGATIVE, REELS_READY_UNPUBLISHED, SCHEDULED_NO_PREP_TIME.
- **Textos trocados (só rótulo, sem mudar lógica):**
  - Caixa: "Colocar dinheiro na gaveta (suprimento)" / "Tirar dinheiro da gaveta (sangria)".
  - Estoque: abas "Ingredientes" / "Receitas dos pratos" / "Histórico"; "Novo ingrediente"; colunas "Ingrediente" e "Tem agora".
  - Opções do produto: "Escolher grupo para este produto" e "Salvar opções do produto".
  - Tipo de pedido DELIVERY: "Entrega".
  - Impressoras: "print-client" virou "programa da impressora".
- **Teste-guarda** `features/onboarding/guidance.test.ts`: todo link de aviso, guia, tutorial e "como resolver" tem que abrir uma página que existe, e os textos não podem ter jargão (CMV, webhook, OAuth, slug, token…).

## Funcionário orientado + telas mais simples (ONB-EQUIPE, 03/12/2026) — JÁ APLICADO no web, com aval do dono
- **Aviso do funcionário:** `StaffLimitNote` (montado no `DashboardShell`, ao lado da faixa global) diz ao STAFF, antes de ele preencher algo, o que naquela tela é só com o dono. O dono não vê nada. Textos em `packages/shared-types/src/staffLimits.ts` (`STAFF_LIMITS`, por endereço da tela). O `guidance.test.ts` reprova endereço que não existe.
- **Menu:** "Pratos 3D" ganhou `ownerOnly` no `panelNavigation.ts`; a API não deixa o funcionário nem abrir a lista.
- **Pratos 3D:** a tela não fica mais em "Carregando…" para sempre quando a API recusa (ex.: fora do plano). Aparece o erro, e o "Como resolver" leva a Planos.
- **Auditoria:** `core/domain/auditLabels.ts` traduz todas as ações que a API grava. O teste `auditLabels.test.ts` lê `apps/api/src` e reprova ação nova sem frase. Ação desconhecida aparece como "outra ação (código)".
- **Domínios:**
  - passo novo do CNAME, apontando para o endereço da plataforma da loja (sem ele, o domínio é verificado mas o cardápio não abre);
  - textos sem "TXT no DNS" no topo; "Aguardando DNS" virou "Esperando confirmação".
- **WhatsApp:** "Evolution API", "instância" e "DDI" saíram dos textos principais. A configuração manual virou "Configuração técnica (só para quem cuida do servidor)".
- **Domínios e WhatsApp:** passam a avisar o `ErrorFixToast` (`announceErrorFix`), como o resto do painel.
- **Caixa:** o painel do limite virou "Quanto a equipe pode tirar da gaveta", com a explicação do R$ 0,00. O erro `CASH_WITHDRAWAL_NEEDS_OWNER` agora diz quem resolve, sem revelar o valor do limite ao funcionário.
- **Minha loja:** o campo de horário em texto livre explica que só aparece quando a grade de "Horários e preparo" não foi montada. O WhatsApp da loja ganhou exemplo simples.
- **Aparência:** os dois botões dizem o que salvam ("Salvar modelo do cardápio" e "Salvar cor e imagens"); "Código HEX" virou "Código da cor".
- **Importar produtos:** a ajuda do preço aceita "12,50" (o leitor já aceitava). Novo campo `panelHelp` em `IMPORT_COLUMNS`; o texto do guia da IA não mudou.

## Estoque opcional + cadastro e venda mais fáceis (FACIL, 03/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Estoque é opcional (decisão do dono):**
  - o catálogo não sugere mais "ingredientes antes do primeiro produto" (`CatalogOrderHint` só avisa de produto sem receita para quem JÁ usa o estoque);
  - no guia, INGREDIENTS e RECIPES foram para a trilha nova "Controle de estoque (opcional)" (`STOCK`);
  - a API tirou `catalogOrder.suggestIngredientsFirst`.
- **Estoque e Lucro:** textos da tela trocaram "insumo", "ficha técnica" e "CMV" por "ingrediente", "receita" e "custo (% do preço)". O botão "Salvar ficha" virou "Salvar receita"; o tutorial já usa o nome novo. Os ids das abas não mudaram.
- **Cadastro de produto (`ProductForm`):**
  - com algo digitado, fechar (toque fora, Esc ou Cancelar) pergunta "Sair sem salvar?";
  - os campos têm rótulo visível ("Nome do produto", "Preço");
  - preço abaixo de R$ 1,00 pede confirmação antes de salvar. R$ 0,00 continua possível para preço que vem das opções;
  - a foto aparece em prévia, com "Trocar a foto" e "Tirar a foto"; o link da foto fica recolhido em "Tenho o link da foto na internet";
  - "Ativo" virou "Aparece no cardápio".
  - CSS em `features/catalogo/components/product-form-help.css`.
- **Categoria:**
  - nome vazio avisa "Escreva o nome da categoria";
  - depois de criar, diz o próximo passo;
  - "+ novo produto" virou o botão "+ Adicionar produto";
  - salvar um produto mostra "salvo. Já aparece no cardápio".
- **Início (`shell/components/StoreHeader`):**
  - o link do cardápio aparece escrito, com "Copiar link" e "Enviar no WhatsApp", e avisa se não deu para copiar;
  - o botão vira "Recebendo pedidos / Pedidos parados";
  - desligar pede confirmação (`ConfirmDialog`), no lugar do `alert()`.
- **Pedidos:** quadro vazio mostra "Nenhum pedido aberto agora", com "Lançar pedido do balcão" e "Mandar o link do cardápio".
- **Minha loja:** WhatsApp "com DDD" no formato "(21) 99999-9999". O `toPayload` põe o 55 sozinho (`withBrazilCountryCode`), e a mensagem da API ficou simples.

## Redes sociais, horários e pedido do balcão mais fáceis (FACIL-2, 03/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Minha loja, redes sociais:**
  - aceitam "@sualoja", "instagram.com/sualoja" e "www.sualoja.com.br"; `socialUrl()` em `contaForm.ts` monta o https que a API exige;
  - o título virou "Redes sociais".
- **Horários (`HorariosPage`):**
  - a hora escrita como se fala ("9h", "18h30", "1130") vira "HH:MM" ao sair do campo (`timeInput.ts`);
  - cada dia preenchido tem "Copiar … para todos os dias";
  - o fuso aparece em palavras ("horário de Brasília");
  - o checkbox virou "Abrir e fechar o cardápio sozinho nos horários abaixo";
  - "Exceção" virou "Data especial".
- **Novo pedido do balcão:**
  - "Modalidade" virou "Como o cliente vai receber?" e "Canal de origem" virou "Por onde o cliente pediu?";
  - produto sem opções nem adicionais entra com **um toque**, e tocar de novo soma 1 (`addSimpleLine`);
  - o pagamento já vem aberto;
  - troco e gorjeta usam o `MoneyInput` (R$); o `decimalCents` saiu, entrou `digitsToCents`;
  - sem produtos, a tela mostra o link para cadastrar.

## Mesas reorganizada + divisão da conta calculada (03/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Por quê:** o dono achou a tela de Mesas "crua" e pediu algo mais organizado, com a divisão da conta calculada sozinha.
- **O que mudou na tela (`features/operacao/MesasPage.tsx`):**
  - **Resumo no topo:** mesas ocupadas, livres, total em aberto e pedidos para aceitar (com o link "Aceitar").
  - **Mesas em blocos:** cada mesa é um bloco com a cor do status (vem de `status` em `GET /api/tables`): Livre, Ocupada, Pediu a conta, Chamou o garçom etc. O bloco mostra o valor em aberto, "aberta há…" e os pedidos para aceitar. Há filtro Todas / Ocupadas / Livres. Mesa juntada no salão (PR "juntar mesas", campo `joinedToId`) aparece como "Junta com 02". Sem esse campo, a tela funciona igual.
  - **Conta da mesa:** os pedidos aparecem com os itens. O fechamento fica logo abaixo. "QR e ajustes da mesa" (QR, link, nome, desativar, trocar QR) foi para uma parte que abre e fecha.
  - **Ordem:** no computador, lista e ajustes ficam à esquerda e a conta à direita. No celular a ordem é lista, conta e ajustes, e tocar na mesa rola até a conta.
  - O aviso "Mesa X pediu a conta" ganhou o botão "Ver mesa". O resultado do recebimento ("Pagamento registrado… Troco de…") aparece junto da conta.
- **Fechar a conta (`features/operacao/TableCloseForm.tsx`, novo):** a pergunta é "Como vão pagar?", com 4 opções.
  - **Uma pessoa paga tudo:** igual ao de antes.
  - **Dividir igual:** escolhe quantas pessoas (2 a 10) e a tela mostra o valor de cada uma. Por exemplo, R$ 141,57 dividido por 3 dá R$ 47,19 para cada.
  - **Cada um paga um valor:** digita o valor de cada pessoa e a última paga "o resto". Valor demais trava o botão.
  - **Pelo que cada um comeu:** toca no número da pessoa ao lado de cada item, ou em "Todos" para dividir o item. A taxa de serviço e o desconto entram na proporção do que cada um consumiu. Item sem dono trava o botão ("Falta marcar…").
  - **Por pessoa:** cada pessoa escolhe a forma de pagamento e, se for dinheiro, o troco.
- **Cálculo (`features/operacao/splitBill.ts`, novo, com teste):**
  - `apportion` divide pelo método dos maiores restos e a soma fecha o total no centavo;
  - também exporta `splitEqual`, `lastPaysRest` e `splitByItems`.
  - O envio continua pelo `buildReceiveBody` de `tableClose.ts` (sem mudança). O servidor confere tudo como antes.
  - Se só uma pessoa tiver valor, vai como pagamento único, sem precisar do plano PRO.
- **Nada mudou na API.**
- **CSS (`operacao.css`):** só blocos novos (`.mesas-*`, `.conta-fechar*`), só tokens. As classes antigas ficaram.
- **Testes:** `splitBill.test.ts` e `TableCloseForm.test.tsx` (os 4 jeitos de pagar). O `tableClose.test.ts` continua passando.



## Salão 3D: mesa solta perto de outra junta sozinha (alteração no existente)
- **Problema:** no "Organizar salão" dava para soltar uma mesa em cima da outra (ficavam sobrepostas).
- **Agora:** ao soltar, `features/salao/dropTable.ts` (`resolveDrop`) olha se a mesa encostou (bordas a ≤ 30 cm) ou caiu por cima de outra:
  - pode juntar → gruda do lado e chama `POST /api/tables/:id/join` na hora (marca `joinedToId` localmente, sem recarregar, para não perder posições ainda não salvas);
  - não pode (inativa, já junta com outra, grupo com 8) → é afastada 60 cm e aparece o motivo.
- **Arquivos mexidos:** `SalaoCanvas.tsx` (nova prop opcional `onDropTable`, chamada ao soltar) e `SalaoPage.tsx` (`dropTable`). Testes em `dropTable.test.ts`.

## Prato 3D: tamanho real pedido junto das fotos (07/12/2026) — tela do backend, sem tocar no existente do sócio
- **Por quê:** o tamanho real só era pedido depois que o 3D ficava pronto, escondido no "Ver 3D"/"Informar tamanho"; o lojista não achava.
- **Agora:** o diálogo "Gerar 3D" (`features/pratos3d/Pratos3dPage.tsx`) tem o campo **Largura real do prato (cm)**, obrigatório (3 a 80, meio cm), já preenchido se o prato tinha medida. O 3D pronto já sai nessa medida e pode ser publicado direto.
- **API:** `POST /api/products/:id/3d` aceita o campo `widthCm` no multipart (antes das fotos; opcional para quem não manda). Medida inválida = 400 `VALIDATION_ERROR`, sem cobrar créditos. A medida fica na geração (`Dish3dJob.widthMm`, migração `20261207120000_prato_3d_tamanho_no_envio`).
- O "Informar tamanho" continua existindo para corrigir a medida depois.

## Salão 3D: recarga não desfaz o que está sendo organizado (07/12/2026, correção)
- **Problema:** no "Organizar salão", qualquer recarga das mesas (aviso em tempo real de pedido/chamado/mesa, a de 60 s e a que vem logo depois de juntar mesas) trazia as posições do servidor e desfazia o que ainda não tinha sido salvo. Ao juntar duas mesas arrastando, a mesa "voltava" para o lugar antigo.
- **Agora:** `useSalao` ganhou `setHoldLayout`; com o salão em edição, `mergeTables` mantém o `layout` da tela e traz o resto (status, conta, junção). Salvar e Cancelar desligam a trava antes de recarregar.
- **Arquivos:** `features/salao/useSalao.ts`, `SalaoPage.tsx` (2 linhas + liga a trava conforme `editing`). Testes em `useSalao.test.ts`.

## Carrinho: item que saiu do cardápio não fica mais "a R$ 0,00" sem explicação (07/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Problema:** ao finalizar, se um item tinha sido pausado/removido, o servidor recusava (`ITEM_UNAVAILABLE`/`PRODUCT_NOT_FOUND`), o cardápio era recarregado e o cliente voltava ao carrinho com "Item removido do cardápio", total R$ 0,00 e sem saber que o pedido **não** foi enviado.
- **Mudança em `features/loja/components/CartDrawer.tsx`:** a linha mostra "Não está mais disponível"; o aviso diz "Alguns itens deixaram de estar disponíveis e o pedido ainda não foi enviado. Remova-os para continuar."; novo botão **"Remover indisponíveis"** (remove de uma vez os itens que saíram do cardápio, esgotaram ou ficaram sem opções). Teste em `CartDrawer.test.tsx`.
- **Backend:** o 4º pedido pendente do mesmo telefone (30 min) agora volta `429 PENDING_ORDERS_LIMIT` com "Este telefone já tem pedidos aguardando a confirmação da loja…" em vez do genérico "Aguarde um minuto" (esperar não resolvia). O web já mostra o `error` da API; nada a fazer.

## Menu: o "+" de atalhos fica embaixo da última página (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Mudança em `features/shell/components/Topbar.tsx`:** o `ShortcutPicker` passou para dentro do `<nav class="shell-tabs">`, depois do último link (Relatórios ou o último atalho). Na barra lateral (tela larga) fica centrado embaixo de Relatórios; na barra de cima (801–1199 px) fica no fim das abas.
- **CSS (`topbar-shortcuts.css`):** como a lista rola, o painel do "+" abre em posição fixa (ao lado da barra lateral na tela larga; no canto de cima na média). Na barra de cima o "+" gruda no fim das abas (sticky), sempre à vista mesmo com as abas rolando. Celular continua sem o "+".
- **Texto (`TopbarShortcuts.tsx`):** a dica do painel passou de "para ficarem aqui em cima" para "para ficarem no menu" (na tela larga o menu é a barra lateral).

## Pedidos: etapas sempre visíveis e cards mais compactos (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Etapas (`PedidosPage.tsx`):** saiu o botão "Mostrar/Ocultar etapas vazias" e o modo compacto (`data-compact`/`data-single-lane`). As 6 etapas aparecem sempre; vazia mostra "Nenhum pedido aqui.". Teste atualizado em `PedidosPage.test.tsx`.
- **Cards (`pedidos.css`, `pedidos-acoes.css`, `pedidos-detalhe.css`):** número e tempo na MESMA linha (tempo sem quebra); botão principal e "⋯" lado a lado; número menor (1,125 rem); padding 10/12 px, espaços entre cards e colunas menores; linha do número com 32 px (o cartão inteiro continua sendo a área de toque). Botões de ação seguem com 44 px.

## Pedidos: quadro em 4 faixas, em tela cheia, card reorganizado (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Faixas (`kanban.ts`):** `KANBAN_LANES` = Novos (Pendente) · Em preparo (Confirmado + Em preparo) · Prontos e em entrega (Pronto + Saiu para entrega) · Concluídos. `laneOrders` junta e ordena (quem espera há mais tempo no topo; Concluídos, o mais recente). Teste: toda etapa cai em exatamente uma faixa. `groupOrders`/`KANBAN_COLUMNS` não mudaram. Abas do celular usam as faixas.
- **Tela cheia (`pedidos.css`):** título "Pedidos" menor; o quadro é uma moldura só com as faixas coladas, altura da tela (≥ 801 px) e cada faixa rola sozinha. Faixa vazia: ícone grande e claro + "Nenhum pedido aqui.".
- **Card (`OrderCard.tsx`):** nome do cliente em destaque + bolinhas de progresso da etapa (1 a 6); `#código` em etiqueta + tempo; tipo + etapa exata; itens; "Receber → <forma>" (só quando falta receber; usa `PAYMENT_LABELS` do caixa) com o total à direita. Testes atualizados.

## Pedidos: página na largura toda (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`pedidos.css`:** a partir de 801 px, `.panel-root--dashboard .shell-content > .pedidos.pedidos { max-width: none; padding-inline: 16px }`. Só Pedidos deixa de ter o limite `--ds-page-width` (1536 px) da regra geral em `shared/styles/panel-tokens.css`; as outras telas não mudam.

## Pedidos: celular e tablet (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`pedidos.css` (≤ 800 px):** as 4 abas viram grade de 4 (sem rolar de lado; rótulo quebra em 2 linhas); topo com o título e, embaixo, as consultas (rolam de lado se não couberem) com o "Novo pedido" na mesma linha; padding menor e espaço embaixo para a barra de navegação do celular; no celular o quadro perde a moldura.
- **≤ 480 px:** abas em 2 × 2, com o contador à direita.
- Computador (≥ 801 px) não muda. Conferido em 360, 390, 600, 768, 1024, 1280, 1520 e 1920 px: nenhuma rolagem lateral na página.

## Pedidos: "Em preparo" com faixa própria (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`kanban.ts`:** 5 faixas — Novos (Pendente) · Aceitos (Confirmado) · Em preparo · Prontos e em entrega (Pronto + Saiu para entrega) · Concluídos. Testes atualizados.
- **`pedidos.css`:** faixas com mínimo de 180 px (as 5 cabem a partir de ~1024 px); abas do celular em grade de 5 (≤ 800 px) e em 2 colunas com Concluídos na linha toda (≤ 480 px).

## Impressão: comprovante do cliente (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Novo `features/impressoras/components/CustomerReceiptPanel.tsx`** (tela Impressoras, abaixo de "Modo de impressão"): 3 opções em cartões — Não imprimir · Todos os pedidos · Só delivery. Salva no toque (`PUT /api/store/print-receipt {mode}`); erro volta à opção anterior. Com a impressão direta (LEGACY) e opção ligada, avisa que precisa da fila.
- **`pedidos/detail/OrderExtraActions.tsx`:** botão "Imprimir comprovante" ao lado de "Reimprimir tíquete" (`POST /api/orders/:id/customer-receipt`); os dois somem em pedido cancelado. CSS: `.pedido-extra__prints` em `pedidos-detalhe.css`.
- **Gateway:** `PrintQueueGateway.setCustomerReceipt`, `PrintConfiguration.customerReceipt`, tipo de job `ORDER_CUSTOMER_RECEIPT` ("Comprovante do cliente" na fila). Rótulos de auditoria novos em `auditLabels.ts`.
- **CSS:** `.print-receipt__*` em `impressoras.css` (uma coluna a partir de 800 px).

## Salão 3D: formato do salão — retangular, quadrado ou em U (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **API:** `Store.roomShape` (`RECT` padrão · `SQUARE` · `U`), migration `20261209150000_salao_formato`. `GET /api/floor` devolve `roomShape`; `PUT /api/floor` aceita `roomShape` opcional (sem o campo, mantém). Constantes em `shared-types/floor.ts`: `ROOM_SHAPES`, `ROOM_SHAPE_LABEL`.
- **Novo `features/salao/scene/roomPlan.ts`** (função pura, com teste): piso e paredes de cada formato. Quadrado estica o lado menor; o U tem um vão no meio da frente (34 % da largura × 45 % da profundidade), 8 paredes e 3 pisos.
- **`scene/Room.tsx`** desenha a partir do `RoomPlan` (antes, só a caixa); **`SalaoCanvas.tsx`** recebe `roomShape`; **`useSalao.ts`** lê e salva o formato.
- **`SalaoPage.tsx`:** em "Organizar salão", linha "Formato do salão" com 3 opções (Retangular · Quadrado · Em U), salva junto com "Salvar salão"; "Cancelar" volta ao formato salvo. CSS `.salao__shape*` em `salao.css`.
## Salão 3D: largura da página, tamanho do salão e andares (17/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Largura:** `.salao` ganhou `min-width: 0` e coluna `minmax(0, 1fr)`. Antes, o aviso de pratos prontos e a faixa do 3D alargavam a página além da área do painel (rolagem para o lado).
- **API:** `Store.roomWidth`/`roomDepth` (metros, nulos = automático) e `Store.floorCount` (1 padrão · 2); `Table.floor` e `FloorElement.floor` (1 = térreo · 2 = andar de cima). Migration `20261223120000_salao_tamanho_andares`.
  - `GET /api/floor` devolve também `roomSize: { width, depth } | null` e `floorCount`.
  - `PUT /api/floor` aceita `roomSize` (objeto, `null` = automático; sem o campo, mantém), `floorCount` e `floor` em cada mesa e elemento. Os lados vão de 4 a 100 m.
  - Algo no andar de cima com o salão em um andar só: 400 (`floorCount: 1` no mesmo corpo) ou 409 `FLOOR_UPSTAIRS_IN_USE`, e nada é salvo.
  - `GET /api/tables` devolve `layout.floor`.
  - Constantes em `shared-types/floor.ts`: `ROOM_SIZE_MIN_METERS`, `ROOM_SIZE_MAX_METERS`, `FLOOR_LEVELS`, `FLOOR_LEVEL_LABEL`, `FLOOR_UPSTAIRS_IN_USE_MESSAGE`, `roomSizeSchema`.
- **`scene/roomPlan.ts`** (funções puras, com teste):
  - `autoRoomBox`: a regra das paredes automáticas, que antes ficava dentro do `SalaoCanvas`.
  - `sizedRoomBox`: paredes fixas centradas na origem; o formato quadrado usa a largura nos dois lados.
  - `fitRoomSize`: ao passar de automático para metros, começa do tamanho atual e leva a planta para o centro.
  - `roomSide`: lê o campo em metros (aceita vírgula, arredonda ao meio metro).
- **Novo `features/salao/RoomSettings.tsx`:**
  - `RoomSettingsBar` aparece em "Organizar salão": Tamanho (Automático · Em metros, com Largura e Profundidade, ou só Lado no formato quadrado; mostra quantos itens ficaram fora das paredes) e Andares (1 andar · 2 andares; "1 andar" fica travado enquanto houver algo em cima).
  - `FloorSwitch` (Térreo · Andar de cima) aparece na faixa de resumo quando o salão tem 2 andares. O andar que não está na tela mostra quantas mesas dele chamaram o garçom ou pediram a conta.
- **`SalaoPage.tsx`:**
  - Mostra um andar por vez; o resumo e o HUD contam o andar mostrado.
  - O campo "Andar" aparece no painel da mesa e no painel do elemento.
  - Elemento novo nasce no andar mostrado.
  - Desfazer e refazer guardam também o tamanho e os andares.
  - As paredes automáticas são as mesmas nos dois andares.
- **CSS:** `.salao__group`, `.salao__size`, `.salao__editbar-sep` em `salao.css`. Até 800 px, "Andares" começa outra linha.
- **Escada:** elemento novo `STAIRS` (enum `FloorElementKind`, migration `20261223130000_salao_escada`). Nasce com 1,2 m de largura e 3,6 m de comprimento e sobe do pé (+z) para o topo (−z) antes de girar. Fica no andar de onde sobe, colide como balcão (mesa não fica em cima) e é obstáculo para as figuras. No painel do elemento, os campos viram "Largura" e "Comprimento".
## Catálogo: modo lista e "Opções de produtos" (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`catalogo/CatalogoPage.tsx` + `catalogo.css`:** botões Grade | Lista ao lado da busca; a escolha fica salva no navegador (`localStorage` "vitry-catalogo-vista"). Lista = uma linha por produto (foto 72 px, nome, descrição em 1 linha, etiquetas, preço, disponibilidade, editar, •••). Até 800 px a disponibilidade e as ações descem para uma linha própria.
- **Nome "Grupos de opções" → "Opções de produtos"** no menu, no botão do Catálogo, no título da página, na etiqueta do card ("1 opção de produto"), no título do formulário e na Auditoria. Textos internos da página ("Nome do grupo", "Novo grupo"…) ficaram como estavam.
- **`panelNavigation.ts` + `Topbar.tsx`:** campo opcional `shortLabel` para a barra lateral estreita ("Opções"); o nome inteiro segue como nome acessível e dica.
## Mesas: conta em duas colunas e divisão simplificada (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`operacao/MesasPage.tsx` + `operacao.css`:** página na largura toda; com uma mesa aberta, as mesas viram uma coluna estreita (180–230 px) e a conta ocupa o resto, em duas colunas a partir de 1100 px: "Pedidos da mesa" (com QR e ajustes) | "Fechar a conta" (fixa ao rolar). No celular segue uma coluna só.
- **`operacao/TableCloseForm.tsx`:** sai "Pelo que cada um comeu" (o garçom não sabe de quem é cada item). Ficam 3 opções em uma linha: Uma pessoa paga · Dividir igual · Valores diferentes, com explicação curta. `splitByItems` (splitBill.ts) ficou sem uso na tela.
## Pedidos: botões de impressão e aviso "Desfazer" (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`pedidos-detalhe.css`:** `.pedido-extra` com o mesmo recuo das outras seções (16px 20px); "Reimprimir tíquete" e "Imprimir comprovante" com a mesma largura, texto em uma linha, lado a lado quando cabem.
- **`components/UndoToast.tsx`:** botão "×" (aria-label "Fechar aviso") que dispensa o aviso na hora. CSS `.pedidos-toast__close` em `pedidos-acoes.css`. Teste novo em `UndoToast.test.tsx`.

## Caixa: tela reorganizada para quem tem pouca familiaridade (09/12/2026) — JÁ APLICADO no web, a pedido do dono
Só visual e organização em `features/controlecaixa` (página, `OpenCashCard`, `SessionSummaryCard`, `MovementsList`, `StaleWarning`, `controlecaixa.css` e o teste da página). **Regras, cálculos e chamadas à API não mudaram**: `useCashier`, `CashEditors` (formulários de movimentação/fechamento, usados também pelo widget) e `WithdrawalLimit` ficaram iguais.
- **Faixa de status** no topo da aba: "Caixa aberto" (verde, com a hora) ou "Caixa fechado". O selo do título saiu (repetia a mesma informação).
- **Caixa fechado:** cartão "Abrir caixa" em duas colunas no desktop (explicação + 3 passos | formulário), valor em destaque e a dica "só dinheiro em espécie".
- **Caixa aberto:** "Saldo esperado" em destaque com a origem do valor (abertura + vendas em dinheiro + entradas − saídas), **só exibindo** o `summary` que o servidor já manda (nada é calculado no web).
- **Três botões grandes** no lugar dos acordeões "Nova movimentação"/"Fechamento": **Colocar dinheiro** (suprimento), **Tirar dinheiro** (sangria) e **Fechar caixa**. Cada um abre um painel com uma frase do que a ação faz (a sangria mostra o limite da equipe). Os painéis ficam montados: trocar de ação não apaga o que foi digitado. O fechamento continua em 2 passos (conferir → confirmar).
- **Movimentações:** ícone e cor por tipo (verde entrada, vermelho saída), contador, estado vazio explicado.
- **Limite de sangria** foi para o fim da tela, mostrando o valor atual no próprio título ("Equipe: até R$ X por caixa" / "só o dono tira dinheiro").
- Celular: ações em 2 colunas (Fechar ocupa a linha), resumo em 2×2.

## Opções de produtos: tela completa (09/12/2026) — JÁ APLICADO no web, a pedido do dono
Tela do sócio (`features/catalogo/groups`), mexida a pedido do dono. Regras de negócio iguais; a API ganhou só a rota de vínculo em lote.
- **Vincular produtos pela tela do grupo** (novo): botão "Escolher produtos"/"Ver produtos" no cartão abre a lista de produtos por categoria, com busca e "marcar todos" da categoria. API nova `GET/POST /api/catalog/option-groups/:id/products`: cada produto que entra/sai passa pelo MESMO `setProductGroups` (regras, auditoria, erros); o grupo entra no fim da lista do produto; recusados voltam em `failures` com o motivo e os outros são salvos. Depois de criar um grupo, a janela abre sozinha.
- **Cartões em grade**: regra como o cliente entende ("Obrigatório · escolha 1"), preço "+ R$" / "Grátis", **liga/desliga de cada opção** sem abrir o formulário, aviso de grupo que não está em nenhum produto, **Duplicar**.
- **Busca** também pelo nome da opção e **filtro** Todos / Complementos / Variações de preço.
- **Formulário**: tipo em dois cartões explicados (no lugar do select "Como o preço é calculado"), dicas em mínimo/máximo/por opção, opções com ↑↓ para reordenar, **prévia "Como o cliente vê"** ao lado.
- **Correção de bug**: salvar um grupo pelo formulário apagava o vínculo das opções ligadas a um produto Adicional (`productId` não era reenviado e o servidor gravava nulo). Agora `productId`/`priceSource` voltam iguais (formulário e liga/desliga).
- Tutorial "Como criar opções" (shared-types): o passo de ligar ao produto agora aponta para o botão da própria tela.
- Celular: ações em 2 colunas (Fechar ocupa a linha), resumo em 2×2.

## Pratos 3D: tela guiada por etapas (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Sem mudança de API.** Mesmas chamadas (`dish3dApi.list/generate/publish/unpublish/setSize/remove`) e mesmas regras (tamanho obrigatório para publicar, créditos, rascunho antes do cardápio).
- **Novo `features/pratos3d/stages.ts`** (puro, com teste): etapa de cada prato (Sem 3D · Montando o 3D · Não deu certo · Pronto para conferir · Pronto para publicar · No cardápio), com etiqueta, cor e próximo passo; filtros com contagem; aviso de nomes repetidos; aviso quando um prato termina de montar.
- **`Pratos3dPage.tsx`:** "Como funciona" em 4 passos + cartão de créditos ("dá para criar N pratos" / "faltam N"); busca e filtros; cada prato com faixa de cor da etapa e UM botão principal, o resto em "Mais". Apagar usa janela própria explicando que os créditos não voltam (antes: `window.confirm`). A janela do 3D mostra "3D pronto · Tamanho informado · No cardápio" e publica dali.
- **Novo `features/pratos3d/GenerateWizard.tsx`:** criar 3D em 3 passos: Fotos (4 ângulos sugeridos, arrastar ou escolher, "Faça / Evite"), Tamanho (validação na hora), Confirmar (custo, saldo depois, créditos voltam se falhar). Depois do envio, tela explicando que dá para sair.
- **CSS:** `pratos3d.css` refeito (tokens; larguras 480/800/1099); no celular a janela vira folha de baixo.
- Testes: `stages.test.ts` e `Pratos3dPage.test.tsx` (9 testes).

## Estoque reformulado (feat/estoque-completo)
- Abas: Visão geral, Ingredientes, Receitas, Compras, Perdas, Movimentações (`features/estoque/tabs/*`).
- API nova: `POST /api/stock/purchases` (vários itens numa transação, `groupId`; devolve `priceChanges` só ao dono),
  `GET /api/stock/overview` (prato sem receita, ingrediente sem preço/sem uso, receita com ingrediente desativado, aumento ≥ `PRICE_INCREASE_ALERT_PERCENT`, resumo de 30 dias).
- `POST /api/stock/movements/:id/undo` agora também cancela COMPRA manual (o grupo inteiro): saldo e custo médio voltam. Mesma regra de permissão da perda.
- Migração `20261209160000_estoque_cancelar_compra`: só amplia o CHECK `StockMovement_reversal_loss_only` para aceitar PURCHASE.

## Estoque: modal da receita refeito (09/12/2026) — JÁ APLICADO no web, a pedido do dono
- **`estoque/components/RecipeEditor.tsx`** (mesmas props, mesma API, mesmo salvar): tabela com colunas Ingrediente · Quantidade · Custo, linhas numeradas e alinhadas (quantidade e unidade num campo só); custo de cada linha e selo "sem custo"; um ingrediente já usado não aparece de novo na escolha; Enter na última quantidade adiciona a próxima linha; receita vazia já abre com uma linha; quantidade inválida fica marcada na linha. Resumo em cartões (Custo · Preço · Lucro bruto) com barra do % do custo no preço (até 35% saudável, até 45% atenção, acima alto — só referência visual) e aviso nomeando os ingredientes sem compra. Saiu a linha "Consumo por unidade" (repetia a tabela). Quem não é dono vê tudo bloqueado.
- **Novo `estoque/recipeMath.ts`** (puro, testado): custo da linha e faixa do custo. CSS `.receita__*` em `estoque.css`.
- Testes: `recipeMath.test.ts` e `components/RecipeEditor.test.tsx`.

## Planos: Básico R$ 180 e Premium R$ 250 (10/12/2026) — JÁ APLICADO no web, a pedido do dono
- **Básico (BASICO, R$ 180/mês):** todos os recursos, menos o 3D; sem limite de usuários nem de impressoras.
- **Premium (código PRO, R$ 250/mês):** tudo do Básico, mais o Salão 3D (`floor_3d`) e o Prato 3D (`dish_3d`). Agora fica ativo e aparece na tela de planos.
- O teste grátis vale o que o Básico tem.
- Migração: `20261210220000_planos_basico_premium`.
- `/dashboard/planos`: o cartão do Premium mostra "Tudo do Básico, mais:" e lista só os extras.
- Textos que falavam "plano Pro" agora dizem "planos pagos" (robô do WhatsApp, onboarding, fechamento de mesa, Reels) ou "plano Premium" (salão 3D).

## Menu enxuto: páginas irmãs viram abas (11/12/2026) — JÁ APLICADO no web, a pedido do dono
- `PANEL_TAB_GROUPS` em `core/navigation/panelNavigation.ts`: cada grupo é UM item no menu lateral e ganha abas no topo da página (`features/shell/components/PageTabs.tsx`, renderizado no `DashboardShell`).
- Grupos: Pedidos (Pedidos, Novo pedido, Pedidos agendados), Impressão (Impressoras, Fila de impressão), Entregas (Entregadores, Áreas de entrega), Produtos (Produtos, Opções, Importar), Aparência do cardápio (Aparência, Campanha), Relatórios (Relatórios, Lucro e margens), Configurar a loja (Cadastro da loja, Primeiros passos, Por que não aparece?), Minha loja (Minha loja, Horários e preparo, Domínios), Segurança (Equipe, Auditoria, Privacidade).
- Os endereços não mudaram. Quem só enxerga uma página do grupo (ex.: funcionário com só PEDIDOS vê a Fila) vê o nome da própria página e nenhuma aba.
- Ao digitar na busca do menu, aparecem as páginas exatas (ex.: "reimprimir" → Fila de impressão).
- `isRouteActive` considera ativo o item do grupo em qualquer aba (vale também para o topo e a barra inferior).

## Comprovante do Pix pela chave fixa (12/12/2026) — JÁ APLICADO no web, a pedido do dono
- Loja **sem pagamento online** (Pix pela chave fixa): o pedido nasce "aguardando pagamento" (`awaitingPayment`), fora do quadro e sem tíquete. Só vai para a loja quando o cliente envia o comprovante.
- API: `POST /stores/:slug/orders/:orderId/payment-proof` (multipart, campo `file`; foto JPG/PNG/WEBP ou PDF até 5 MB; token do pedido em `x-order-token`). O 1º envio libera o pedido (tíquete, `order.created`, WhatsApp); os seguintes só trocam o arquivo. `paidAt` continua com a equipe ("Pix recebido").
- `GET /api/orders/:id/payment-proof` (painel, área PEDIDOS): devolve o arquivo. Ele fica em armazenamento PRIVADO (`private/payment-proofs/...`), fora da rota pública de mídia.
- Resposta da criação: `payment.proofRequired: true`. `payment-status`: `paymentProof: { sent }`. Pedido no painel: `paymentProof: { sentAt, mime } | null`.
- Loja: `PixKeyPayBox` abre o pop-up "Envie o comprovante do Pix" (`Sheet`), com `PaymentProofPicker`; fechado o pop-up, o envio continua no bloco do Pix. Enquanto falta o comprovante, o navegador pede confirmação antes de recarregar ou sair da página (o token só vive em memória, NG-16).
- Painel: selo "Comprovante" no cartão (`pedidos-card__proof`) e `PaymentProofView` no detalhe ("Ver comprovante": imagem na tela, PDF em nova aba).

## Prato 3D: integração com o fal.ai (18/12/2026, PR #321) — só backend; nada a mudar no web
Auditoria completa: `docs/AUDITORIA-FAL-3D.md` (no computador do dono). O que muda para o painel:
- **Sem rota nova e sem campo novo na resposta.** `GET /api/dish3d` e `GET /api/products/:id/3d` seguem iguais.
- **`credits.cost` pode valer 3x:** com `DISH3D_HIGHPACK=true` no servidor, o custo por prato passa a ser 3x `DISH3D_CREDITS` (900 no padrão). O cartão de créditos e o passo "Confirmar" já leem `credits.cost` da API: nada a fazer.
- **Código de falha novo `SUBMIT_UNCERTAIN`** ("O serviço de 3D não confirmou o envio…"), já em `DISH3D_FAILURE_LABELS` (shared-types). A `Pratos3dPage` já traduz por essa tabela: nada a fazer.
- **Falhas aparecem mais cedo:** "O serviço de 3D está sem saldo", "recusou o acesso" e "não conseguiu montar o prato" saem na hora, em vez de "Demorou demais" depois de 1 h. O polling da tela não muda.

**Propostas de tela — APLICADAS em 18/12/2026, a pedido do dono:**
1. **Até 5 fotos.** `DISH3D_MAX_PHOTOS` passou de 4 para 5 (shared-types; a API e a trava do banco `Dish3dJob_photos_check` acompanham). `GenerateWizard.tsx`: 5º ângulo sugerido "De lado, do outro lado" (desenho `sideBack`); os textos "de 1 a N", "Recomendado: N fotos" e "N fotos: ótimo!" leem a constante. `Pratos3dPage.tsx` ("Como funciona") também. `pratos3d.css`: a grade dos ângulos tem 5 colunas (2 no celular, como antes). "De cima" já era o 1º ângulo.
2. **"Evite" do passo Fotos:** "Mãos ou talheres na foto", "Toalha estampada ou outros pratos no fundo", "Bebida em copo transparente (o 3D costuma sair ruim)", "Foto escura ou tremida", "Pratos diferentes nas fotos".
3. **Falha da plataforma:** `stages.ts` ganhou `DISH3D_PLATFORM_ERRORS` e `failureNext(lastError)`. Com `PROVIDER_NO_BALANCE` ou `PROVIDER_AUTH`, o prato mostra "Os créditos voltaram. O problema é da Vitry, não das suas fotos: avise o suporte da Vitry antes de tentar de novo." O botão "Tentar de novo" continua.
- Testes: `stages.test.ts` (texto da falha) e `tests/dish3d.test.ts` da API (5 fotos aceitas; 6 recusadas com 413, sem cobrar).

## Robô de WhatsApp: revisão do fluxo inteiro (19/12/2026)

- **Tela alterada (do lado backend):** `features/conta/whatsapp/WhatsAppBotPage.tsx`. A consulta de status a cada 3 s, enquanto espera o QR Code, não apaga mais o que está sendo digitado em "Números de teste". Nenhuma outra tela mudou.
- **API, sem mudança de formato:**
  - `GET /api/store/whatsapp/bot`: `serverConfigured` e `provisionable` ficam `false` também quando falta `PRIVACY_HASH_SALT` no servidor.
  - `POST …/disconnect`: responde 502 quando a Evolution não responde (antes dizia "desconectado" com o número ainda conectado).
  - `POST …/connect`: responde 502 quando o webhook não é gravado (antes conectava um robô que não ouvia o cliente).
- **Quando a saudação NÃO sai:** reação ou voto em enquete; mensagem com mais de 30 min (reconexão do celular); cliente que recebeu aviso de pedido dentro do intervalo da saudação; equipe que respondeu à mão nas últimas 2 h.
- **O robô usa o número CONECTADO:** funciona mesmo sem WhatsApp cadastrado em Minha loja.
