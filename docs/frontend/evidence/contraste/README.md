# Contraste da dashboard e do cardápio em vídeo

O botão **Novo pedido** da tela inicial usa as mesmas cores da ação principal em Pedidos. A busca, as opções selecionadas e os textos de produtos inativos também receberam ajustes. Nos stories, o coração mantém a cor goiaba quando curtido. Uma base escura atrás dos ícones preserva sua leitura quando o vídeo passa por um quadro branco.

## Como conferir

- [Dashboard local](http://127.0.0.1:3481/demo/dashboard)
- [Story do Tonkotsu ramen](http://127.0.0.1:3480/loja/ramenku?reel=tonkotsu)
- [Como iniciar a demonstração e repetir os testes](../../../../scripts/qa/reels-demo/README.md)

## Dashboard e campanha

| Componente | Tema claro | Tema escuro |
| --- | ---: | ---: |
| Texto do botão Novo pedido | 7,35:1 | 7,93:1 |
| Texto de Novo pedido com o ponteiro sobre ele | 5,54:1 | 6,48:1 |
| Texto de exemplo no campo de busca | 6,45:1 | 8,43:1 |
| Indicação de item ignorado na importação | 5,71:1 | 7,36:1 |

Na prévia da campanha a 390 px, o título, a descrição e a chamada do banner atingiram **6,94:1** com a cor amarela `#ffd54a` e **7,57:1** com a cor da loja de demonstração. A verificação incluiu os dois temas, o clique no banner e a troca entre as prévias de celular e desktop.

## Cardápio em vídeo

| Controle | Quadro branco | Quadro preto |
| --- | ---: | ---: |
| Coração preenchido no feed | 5,35:1 | 7,24:1 |
| Coração preenchido no story aberto | 6,95:1 | 7,24:1 |
| Compartilhar no feed | 15,52:1 | 21:1 |
| Compartilhar no story aberto | 20,38:1 | 21:1 |
| Som e reprodução | 15,52:1 | 21:1 |

O Chromium executou **288 medições** a 390 e 1440 px nos temas claro e escuro. Todas atingiram o mínimo definido. No visualizador, o axe sinalizou sete textos por cenário para inspeção complementar por causa da mídia de fundo. A medição do contraste no navegador cobriu todos eles, inclusive a nota, o preço e o botão Pedir. Em sete rotas adicionais do painel, o axe aprovou **426 verificações** nos dois temas.

O [teste dos fluxos](interacoes.json) também confirmou que Novo pedido abre o cadastro, o coração alterna entre preenchido e vazio e Pedir abre a ficha correta depois de avançar ao próximo prato.

## Critérios

Os testes exigem pelo menos **4,5:1** para texto comum, **3:1** para texto grande e **3:1** para ícones e indicadores de foco testados. As medições de mídia usam quadros totalmente brancos e totalmente pretos para testar os extremos. As capturas mostram a filmagem da demonstração. [WCAG 2.2 para texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG 2.2 para controles](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

O [relatório da dashboard e dos stories](resultados.json) registra as medições por tema, largura de tela, estado do controle e fundo. A [varredura das páginas do painel](painel-rotas.json) registra os elementos avaliados pelo axe e identifica os que dependem de inspeção complementar.
