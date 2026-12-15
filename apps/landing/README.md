# Vitry • Do pedido ao caixa

Página principal de vitryfood.com.br. O site da campanha fica separado do aplicativo em app.vitryfood.com.br.

## Abrir no computador

Com Node.js instalado, abra esta pasta no terminal e rode `node server.mjs`. Entre em [http://127.0.0.1:4186/](http://127.0.0.1:4186/). Use Ctrl+C no terminal para encerrar. Não é preciso instalar pacotes ou iniciar o Docker. Abrir o HTML diretamente como arquivo impede o carregamento dos módulos.

## Roteiro para revisão

1. Troque o tipo de estabelecimento na abertura. Role devagar para acompanhar o pedido impresso. A observação varia junto com a foto. A página respeita a configuração de redução de movimento do dispositivo.
2. Use **Ver a demo** e explore o cardápio da Jaloul, os Reels, o painel e o vídeo ilustrativo da Brasa. As telas de produto em `site/demo` são versões locais com vendas simuladas e não enviam pedidos.
3. Em **Clientes**, alterne entre cartazes, banners e telas de celular, amplie as campanhas da Jaloul de Nova Iguaçu e explore os 18 produtos. As condições das campanhas são exemplos. Confira o descarte, os planos e o simulador de parceiros.
4. Clique em **Pedir cotação** ou **Quero ser parceiro**. As telas demonstram os fluxos. Fechar a janela apaga os campos. A comunicação comercial da Vitry direciona interessados para uma proposta.
5. No rodapé, **Conheça a Vitry** abre a galeria com 13 posts e dois banners. Use as setas para navegar.

Os links de entrada do lojista e de acesso de parceiros levam ao aplicativo real.

## Para João

- O conteúdo está em `site/index.html`. Os estilos ficam em `site/vitry.css`, as interações em `site/vitry.js` e o recibo em `site/recibo.js`. Os arquivos em `site/assets` e `site/fonts` são locais. O servidor de prévia serve apenas a pasta `site`.
- O formulário `#lead` em `#invite` simula a validação e o retorno na tela. O método `showRequest` diferencia pedidos de cotação e participação no programa de parceiros. Os botões com `data-quote` selecionam o plano de interesse. Para ativar a captação, integrar os dois fluxos ao backend, tratar os erros e substituir o aviso e o retorno da simulação pela confirmação real.
- O simulador considera quatro semanas, com implantação e primeira mensalidade recebidas nesse intervalo. No cenário Premium, 16 × R$ 800 × 30% = R$ 3.840 e 16 × R$ 250 × 5% = R$ 200. No Básico, usa R$ 500 e R$ 180. As implantações são referências comerciais. O resultado depende de pagamentos e eventuais estornos. Os valores ficam em `scenarios` e nas descrições iniciais do HTML.
- A capa para compartilhamento está em `site/assets/capa-social.jpg`.

## Publicação

O Caddy da Vitry já recebe o tráfego das portas 80 e 443. A configuração opcional em `infra/Caddyfile` importa os sites habilitados dentro de `/config/vitry-landing/sites/`. Esse diretório reside no volume persistente de configuração. Só ative o arquivo `apps/landing/Caddyfile` no servidor que atende o domínio público.

Cada versão contém apenas o conteúdo de `site/`, em `/config/vitry-landing/releases/<commit>`. O link simbólico relativo `/config/vitry-landing/current` seleciona a versão publicada. Preserve o destino anterior para reversão. Para atualizar os arquivos estáticos basta trocar o link atomicamente. Alterações de rotas exigem validar a configuração e recarregar o Caddy. Confira a raiz, o redirecionamento de www, os módulos, as demonstrações e o login do aplicativo após cada troca.

O script `server.mjs` serve apenas para revisão local.
