# Changelog do print-client

A versão do app vem de `Properties\AssemblyInfo.cs` (fonte única); `build.ps1` falha se `installer.iss` anunciar outra.
O hash do EXE de cada release sai em `tools\build-installer.ps1` e entra no manifesto de atualização (`tools\sign-update.ps1`).

## 1.2.0 (19/12/2026)
- Conectar a loja sem digitar nada: "Entrar com a Vitry" abre o navegador, o dono clica em Autorizar e o programa já fica conectado.
- Quem preferir cola a chave gerada no painel. O endereço do servidor não é mais pedido em lugar nenhum.
- "Configurar chave" virou "Conectar loja". A loja nova vale na hora, inclusive o aviso em tempo real, sem fechar e abrir o programa.
- Tíquete de ALTERAÇÃO do pedido (schema 5): item cancelado ou acrescentado depois que a cozinha recebeu o pedido sai com "SAIU (NÃO PREPARAR)", "ENTROU" e o pedido como ficou.
- Tíquete MESA ALTERADA (schema 6): o pedido mudou de mesa com o prato ainda na cozinha; sai "SAIU DA MESA 01", "AGORA: MESA 05" e o pedido, para o prato não ir para a mesa antiga.
- Tíquete REFAZER (schema 6): prato de mesa que faltou, foi para a mesa errada ou voltou; sai "REFAZER", o motivo, só os pratos a refazer e o pedido completo para conferir (sem cobrar de novo).
- Versões anteriores imprimem o resumo delas no OBS do tíquete.

## 1.1.0 (12/12/2026)
- Duplo clique no ícone da bandeja abre a janela (também o clique no balão de aviso); o item do menu virou "Abrir".
- Abrir o atalho com o app já aberto traz a janela da cópia que está rodando, em vez de só avisar "já está aberto".
- O ícone da bandeja aparece sempre, inclusive quando o app inicia junto com o Windows.
- O X só esconde a janela (o app segue imprimindo); "Sair", no menu do ícone, encerra de verdade.

## Impressora virtual com nomes claros
- Os arquivos levam o número do pedido e o tipo (`0020-pedido.txt`, `0020-2a-via.txt`, `0020-cancelamento.txt`) e nunca são sobrescritos, nem depois de reabrir o programa.

## Cancelamento com alerta e mensagens claras
- Pedido cancelado mostra um alerta vermelho na tela ("Pedido #X CANCELADO: não preparar, não entregar") com som.
- As mensagens dizem o tipo de tíquete (pedido novo, aviso de cancelamento, 2ª via, comprovante, teste) e onde ele saiu (cozinha, balcão ou os dois).

## 1.0.0 (em desenvolvimento, ainda sem release)

- Marca **Vitry**: o app aparece como "Vitry Impressão" (janela, bandeja, avisos); EXE `Vitry Impressao.exe`, instalador `Vitry-Impressao-Setup.exe`.
  Atualização a partir do nome antigo mantém pasta, chave de impressora e histórico (AppId, mutex, pasta de dados e entropia DPAPI inalterados).
- Assinatura de código Authenticode automática no build do instalador quando há certificado (`tools\sign-code.ps1`).
- Tíquete v4: rodada e quem pediu nos pedidos de mesa; "Dados do cliente removidos" (LGPD).
- **Visual Vitry**: janela, configuração e balão de pedido novo nas cores do painel (ameixa, goiaba, marfim); ícone e logo = favicon do site
  (`UI\VitryMark.cs`, desenhado do mesmo SVG; `generate-icon.ps1` gera o `.ico` dele). Etiqueta de conexão (Conectado / Conectando / Sem conexão /
  Chave recusada) e botão "Testar alerta". O balão não corta mais o texto e aparece por cima das outras janelas sem roubar o foco.
- **Cozinha e balcão**: duas impressoras. Cozinha = pedido novo, 2ª via e aviso de cancelamento; balcão = comprovante do cliente e, se ligado,
  uma via de cada pedido novo. Sem balcão escolhido, tudo sai na cozinha. Falha só no balcão não segura o pedido (a cozinha recebeu) e avisa na tela.
- Tela de configuração diz o motivo da recusa (chave, endereço, muitas tentativas, servidor fora) em vez de sempre "Não autorizado".

- Impressão sem duplicidade (polling + WebSocket no mesmo portão, ack gravado no disco antes de avisar a API, recuo em falha, watchdog).
- **Uma instância por computador** (o instalador também respeita: pede para fechar o app antes de atualizar).
- Chave de impressora protegida pelo Windows (DPAPI); chave recusada pausa a impressão e volta sozinha quando a API aceitar.
- Faixa "N pedidos sem imprimir" fixa na janela; balão de novo pedido não some mais na hora (R12).
- Tíquete próprio (58 e 80 mm), com sanitização do texto do cliente, bloco de pagamento e impressora virtual para teste sem papel.
- Pedido de total zero (cupom de 100%) imprime "SEM COBRANÇA: NADA A COBRAR" em vez de "COBRAR R$ 0,00" ou "PIX - CONFERIR NA HORA", também na 2ª via.
- O tíquete usa o campo `nothingToCharge` do servidor (API-66) quando presente: `false` cobra, `true` só vale com total presente e 0 (senão cobra e registra aviso); sem o campo (API antiga) segue a aritmética. Valor presente que não é booleano (corrompido) cobra e registra aviso: só campo ausente/`null` deixa a aritmética decidir.
- Tíquete com total ausente (versão desencontrada) não imprime mais "TOTAL R$ 0,00" nem "COBRAR R$ 0,00": avisa "TOTAL NÃO INFORMADO - CONFERIR NO PAINEL" e mostra o valor CALCULADO quando os itens permitem. Limite conhecido: com total E desconto ausentes o CALCULADO usa desconto 0, então pode ficar MAIOR que o devido se houver cupom; o erro vai no sentido de cobrar a mais (nunca de deixar de cobrar), e o papel marca "CALCULADO" e "CONFERIR NO PAINEL".
- Atualização automática segura (HTTPS, manifesto assinado com duas chaves, validade, hash conferido antes de executar). Desligada até a chave de release existir.
- A atualização nunca instala sozinha: pede confirmação do lojista; chave de release protegida por senha (formato v2; chave em texto puro é recusada na assinatura).
- Modo PrintJob (claim/ack do ADR-0004) pronto no cliente, desligado por padrão (`UsePrintJobs`); conferido contra a API-12 local (pedido, falha, 2ª via, teste, cancelamento e duas impressoras na mesma fila).

- O modo de impressão (legado ou fila) vem do servidor, por loja; o app segue o servidor a cada ciclo e nunca mistura os dois na virada (nada em impressão é reclamado pelo outro modo; pedido já impresso no legado não reimprime pelo job).
- O cliente que começa no legado descobre a fila lendo a configuração do dispositivo a cada ciclo (em fila a lista legada vem vazia, sem erro): sem isso uma loja virada para a fila ficaria sem tíquete.
- A configuração do dispositivo com 404 só suprime a pergunta por 10 min (não para sempre); falha seguida da configuração avisa "Não consigo confirmar o modo de impressão da loja" sem trocar o modo; o modo no corpo da lista legada troca para a fila no próprio ciclo.
- Os avisos do cliente (nothingToCharge incoerente, tíquete sem itens e total zero, modo da loja não confirmado) também vão ao painel do dono: `POST /api/device/alerts` com código de lista fechada, sem texto livre e sem dado do cliente; melhor esforço, nunca atrasa a impressão.
- Alertas de modo (`MODE_UNCONFIRMED`/`MODE_RECOVERED`) que se perdem no caminho são reenviados (intervalo mínimo de 60 s) até chegarem ao painel do dono.
- Resposta 400/422 ao alerta central é descarte definitivo: o cliente não repete o mesmo corpo a cada 60 s para sempre.
- Sons de alerta gerados pelo app.
- Build reprodutível sem dependência do `reconstruction/`; instalador Inno Setup sem identidade do terceiro (`tools\scan-identity.ps1`).

Pendências de distribuição: comprar o certificado de assinatura de código (ver README, Assinatura), servidor de downloads e chaves de release (Claudio).
