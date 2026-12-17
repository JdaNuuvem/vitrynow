# Modalidades por estabelecimento: diagnóstico e proposta

Data: 17/12/2026. As seções 1 a 4 descrevem o sistema **antes** da mudança, por leitura do código.

**Situação: fase 1 (backend) implementada.** Resolve M1, M2, M13 e a parte da API de M3. As telas (fase 2) estão propostas em `docs/PARA-O-FRONTEND.md`.

## 1. Conclusão

A base serve e não precisa ser refeita. Já existe uma plataforma só, uma tabela de pedidos, um cardápio e uma função única de criação de pedido.

O modelo pedido ainda **não** está completo, por quatro motivos:

1. **Mesa não é uma modalidade configurável.** Entrega e Retirada têm chave por loja; Mesa só tem a chave do pedido pelo QR.
2. **A API não valida a modalidade em todas as entradas.** O pedido lançado no painel ignora as chaves da loja.
3. **O painel presume que toda loja tem tudo.** Menu, novo pedido, filtros e guia inicial não olham a configuração.
4. **Uma loja só de mesa é tratada como loja com defeito.** O assistente a impede de avançar e o diagnóstico a marca como bloqueada.

Recomendação: uma configuração central por loja, resolvida pela API, exigida na criação do pedido e lida pelas telas.

## 2. O que já está certo

| Princípio | Situação | Onde |
|---|---|---|
| Plataforma única | Atende | um monorepo, uma API, um banco |
| Módulos compartilhados | Atende | um `Order` com `type`; cardápio, cupom, caixa, relatórios e impressão comuns |
| Criação do pedido sem duplicar | Atende | `modules/orders/orders.create.ts`: vitrine, mesa, painel e iFood passam por ela |
| Cálculo do total | Atende | `lib/quoteOrder` |
| Etapas por modalidade | Atende | `lib/orderStateMachine.ts`: só entrega passa por "Saiu para entrega" |
| Isolamento entre lojas | Atende no que foi lido | consultas por `storeId` e chaves compostas no banco |
| Configuração por loja | Parcial | `deliveryEnabled`, `pickupEnabled`; falta Mesa |
| Validação na API | Parcial | só no cardápio online e no QR |
| Plano limitando por regra | Parcial | `lib/features.ts` e `requireFeature`; nada liga plano a modalidade |
| Nova modalidade sem reconstruir | Parcial | a regra está espalhada em comparações de texto |

## 3. Pontos acoplados

### Alta

**M1. Mesa sem chave própria.** `Store` tem `qrOrderingEnabled` (o cliente pede pelo QR), que é outra coisa: a loja pode atender mesas só com garçom. Hoje não há como dizer "esta loja não trabalha com mesas".

**M2. Pedido do painel ignora a modalidade.** `routes/manualOrders.ts` busca da loja só a taxa e o limite de desconto. Uma loja com entrega desligada consegue lançar pedido de entrega, e qualquer loja com mesa cadastrada lança pedido de mesa. No cardápio online a mesma situação é recusada (`routes/storefront.ts:161-174`).

Não era descuido: a regra RN-B2-04 dizia, com teste, que no painel "a loja decide". A fase 1 muda essa regra; só a venda no balcão continua livre da chave.

**M3. Loja só de mesa vira erro.**
- `routes/setupCheck.ts:88`: sem entrega e sem retirada gera `NO_ORDER_TYPE`, com gravidade de bloqueio, sem olhar se há mesas.
- `features/onboarding/comecar/steps.tsx`: o assistente não deixa salvar sem entrega ou retirada.
- O próprio `storefront.ts:155` diz que "loja só de salão é válida". As regras se contradizem.

**M4. Cardápio online de loja só de mesa engana o cliente.** `LojaPage` só confere se a loja está aberta. O cliente monta o carrinho e só no fechamento lê "Entrega e retirada indisponíveis."

### Média

**M5. Menu igual para todas as lojas.** `core/navigation/panelNavigation.ts` filtra por papel e área do funcionário, nunca por modalidade. Loja só de entrega vê Mesas e QR, Salão 3D e Modo garçom; loja só de mesa vê Entregadores e Áreas de entrega.

**M6. Novo pedido oferece sempre retirada e entrega** (`features/pedidos/novo/ManualOrderPage.tsx:45`).

**M7. `BALCAO` significa duas coisas.** É "retirada" (o cliente pede antes e busca) e também "venda no balcão" (o cliente está na loja). Se a chave de Retirada valer para tudo, uma loja só de mesa deixa de vender no balcão. Precisa de regra explícita (seção 5).

**M8. Pedido mínimo é um só.** `minOrderCents` vale também no QR da mesa (`routes/tables.ts:690`). Um mínimo pensado para entrega impede o cliente sentado de pedir um café.

**M9. Entrega lançada no painel usa só a taxa fixa.** O cardápio online calcula por bairro, com mínimo e frete grátis; o painel usa `deliveryFeeCents` e ignora os bairros. A mesma modalidade tem duas regras.

**M10. Guia inicial presume entrega.** `ONBOARDING_STEPS` tem o passo `DELIVERY` para toda loja e nenhum de mesa; "Mesas com QR" aparece como opcional.

### Baixa

**M11. Lista de tipos repetida à mão** em `shared-types/src/index.ts` (linhas 19, 124, 1449 e 1469) e no web (`core/domain/orders.ts`, `cashier.ts`, `manualOrder.ts`, `orderHistory.ts`, `HistoryFilters.tsx`).

**M12. Tempo de preparo com dois casos.** `lib/scheduling.ts:39` e o SQL de `jobs/scheduleRelease.ts` (linhas 30 e 61) repetem "entrega ou o resto".

**M13. `table_qr` nunca é conferido.** O recurso existe no plano, mas nenhuma rota o exige. Hoje não muda nada (os dois planos o têm), mas o limite não funcionaria se fosse usado.

**M14. iFood.** Consumo no local entra como `BALCAO` (`ifood.mapping.ts:169`), e a criação não olha a modalidade. A integração está desligada no produto.

**M15. Duas telas de cardápio.** `MesaCardapioPage` (413 linhas) e `LojaPage` (586) repetem a estrutura, mas já usam os mesmos componentes, carrinho e preços. **Não vale unificar agora**: o fluxo da mesa é diferente de verdade.

## 4. As sete combinações hoje

| Loja | Cliente | Painel |
|---|---|---|
| Só entrega | Funciona | Sobram telas de mesa; aceita lançar retirada e mesa |
| Só retirada | Funciona | Sobram entrega e mesa; aceita lançar entrega |
| **Só mesa** | **QR funciona; cardápio online engana (M4)** | **Assistente trava e o diagnóstico acusa bloqueio (M3)** |
| Entrega + retirada | Funciona | Sobram telas de mesa |
| Entrega + mesa | Funciona | Aceita lançar retirada |
| Retirada + mesa | Funciona | Aceita lançar entrega; sobram telas de entrega |
| As três | Funciona | Funciona |

## 5. Proposta

### Uma configuração, um lugar que decide

1. **Banco:** nova coluna `Store.tableEnabled`. As colunas de entrega e retirada continuam. Não criar tabela nova agora: três chaves não a justificam.
2. **Contrato em `shared-types`:** um registro único, de onde saem tipos, nomes e filtros.

```ts
export const SERVICE_MODES = {
  DELIVERY: { orderType: "DELIVERY", label: "Entrega" },
  PICKUP:   { orderType: "BALCAO",   label: "Retirada" },
  TABLE:    { orderType: "MESA",     label: "Mesa" },
} as const;
```

3. **API, `lib/serviceModes.ts`:** decide se a loja aceita pedido novo da modalidade e recusa com `DELIVERY_DISABLED`, `PICKUP_DISABLED` ou `TABLE_DISABLED`. O plano limita hoje só o pedido pelo QR (`table_qr`). Se um plano passar a limitar uma modalidade inteira, a regra entra neste arquivo.
4. **Trava obrigatória em `createOrder`:** é o ponto por onde todo pedido passa. Uma rota nova que esqueça de conferir é recusada do mesmo jeito. As rotas seguem conferindo antes, para dar a mensagem certa.
5. **Telas leem `serviceModes`** em `/api/store/settings` e no cardápio público, e nunca recalculam a regra.

### Regras que precisam ficar escritas

| Regra | Recomendação |
|---|---|
| Venda no balcão com Retirada desligada | Continua permitida no painel (canal Balcão). Retirada controla só o pedido feito antes: online, telefone e WhatsApp |
| Desligar com pedido em andamento | Bloqueia só pedido novo; o que está aberto termina, e conta de mesa aberta pode receber e fechar |
| Mesa ligada e QR desligado | Válido: atendimento só com garçom |
| Mesa desligada | QR abre o cardápio sem pedir; só chama o garçom quem ainda tem pedido em aberto; reserva online desliga; mesas cadastradas ficam guardadas |
| Nenhuma forma de atender | Sem entrega, sem retirada e sem mesa ativa: só isto gera o alerta de bloqueio |
| Histórico, caixa e relatórios | Nunca filtrados pela chave: pedido antigo continua aparecendo |
| iFood | Pedido já aceito no iFood não é recusado pela chave |
| Plano sem `table_qr` | O QR responde como desligado, sem citar plano; o garçom continua lançando |

### O que não fazer

- Três sistemas, três versões ou módulos copiados.
- Um campo "tipo da loja" (`SO_ENTREGA`, `MESA_E_RETIRADA`...): são sete combinações hoje e quinze com mais uma modalidade.
- Esconder só na tela, sem a trava na API.
- Renomear `BALCAO` ou `MESA` no banco: mexe em todo o histórico sem ganho.

## 6. Plano em fases

| Fase | Entrega | Quem | Risco |
|---|---|---|---|
| 1 (feita) | Contrato, coluna, resolvedor, trava na criação, painel e QR conferindo, diagnóstico corrigido (M1, M2, M3 na API, M13) | Backend | Baixo |
| 2 | Chaves das três modalidades em Minha loja, menu, Novo pedido, assistente, guia e cardápio online (M3 na tela, M4, M5, M6, M10) | Proposta ao sócio | Médio |
| 3 | Mínimo por modalidade; taxa por bairro no painel (M8, M9) | Backend + sócio | Médio: muda valor cobrado |
| 4 | Tipos e nomes saindo do registro, com teste-guarda no padrão do SSOT (M11, M12) | Ambos | Baixo |

**Migração:** `tableEnabled = true` para todas as lojas. A ideia inicial era ligar só em quem já tem mesa, mas a chave ainda não existe na tela: uma loja que cadastrasse a primeira mesa teria o QR recusado sem ter como ligar. Nenhuma loja perde o que usa hoje.

**Ordem:** a trava da fase 1 pode recusar no painel algo que hoje passa (entrega em loja com entrega desligada). Antes de publicar, contar quantos pedidos assim existem nos últimos 30 dias.

**Testes (`apps/api/tests/service-modes.test.ts`):** as combinações × as entradas (cardápio online, QR e painel), a trava direta na criação (inclui iFood), desligar com conta aberta e plano sem o recurso.

### Uma quarta modalidade depois da proposta

Exemplo, drive-thru: uma linha no registro, uma coluna, o tipo no banco, as etapas se forem diferentes e os campos próprios. Cardápio, carrinho, pagamento, caixa e relatórios não mudam. Se cada modalidade passar a ter horário, mínimo e tempo próprios, aí sim vale uma tabela `StoreServiceMode` no lugar das colunas.

## 7. O que não foi verificado

- Nada foi reproduzido em produção: M4 e M8 vêm da leitura do código; M2 foi confirmado por teste automático.
- Quantas lojas usam hoje cada combinação.
- O aplicativo de impressão e os textos do robô de WhatsApp só foram vistos por busca.
