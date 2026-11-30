# Demonstração local do cardápio em vídeo

A loja fictícia Ramenku oferece cinco produtos em três categorias. Dois pratos têm vídeos reproduzíveis, dois têm somente foto e um terceiro prato com foto está esgotado. A prévia usa o frontend do projeto e um servidor HTTP com dados de demonstração. O carrinho funciona dentro do navegador. A API de demonstração aceita consultas e permite visualizar a gestão de vídeos com um perfil fictício de proprietário.

## Abrir a demonstração

Com as dependências do monorepo instaladas, abra dois terminais na raiz do projeto. No primeiro, inicie o servidor de dados e mídia.

```powershell
node scripts/qa/reels-demo.mjs
```

No segundo, inicie o frontend.

```powershell
$env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:3481'
$env:API_INTERNAL_URL = $env:NEXT_PUBLIC_API_URL
$env:NEXT_PUBLIC_LOCAL_RAMENKU = '1'
pnpm --filter @meucardapio/shared-types build
pnpm --filter @meucardapio/web dev --hostname 127.0.0.1 --port 3482
```

Para conferir o build de produção, use as mesmas variáveis durante o build e durante a execução. Encerre o servidor de desenvolvimento antes de usar essa porta.

```powershell
pnpm --filter @meucardapio/web build
pnpm --filter @meucardapio/web start --hostname 127.0.0.1 --port 3482
```

- [Abrir o cardápio](http://127.0.0.1:3480/loja/ramenku)
- [Abrir a dashboard da demonstração](http://127.0.0.1:3481/demo/dashboard)
- [Abrir o painel de vídeos da demonstração](http://127.0.0.1:3481/demo/painel)

O servidor em 3480 entrega a mídia na mesma origem em `/media/stores/local-ramenku/reels/` e atende requisições HTTP Range. As outras rotas seguem para o Next.js em 3482. A porta 3481 atende as consultas de catálogo e Reels. Todos os processos escutam apenas o endereço de loopback.

O teste usa o Chromium e grava seus resultados em `docs/frontend/evidence/reels-mobile/`. No Windows, detecta Chrome ou Edge. A variável opcional `VITRY_QA_BROWSER` aceita o caminho absoluto para outro executável Chromium.

```powershell
node scripts/qa/reels-demo/browser.mjs
```

Com a demonstração em execução, estes testes verificam o contraste nos temas claro e escuro. O primeiro percorre a dashboard e o cardápio em vídeo no celular e no desktop. O segundo verifica as páginas de pedidos, histórico, catálogo, caixa, mesas e gestão de vídeos. Os resultados ficam em `docs/frontend/evidence/contraste/`.

```powershell
node scripts/qa/reels-demo/contraste.mjs
node scripts/qa/reels-demo/contraste-painel.mjs
node scripts/qa/reels-demo/interacoes-contraste.mjs
```

O terceiro teste abre um novo pedido pela dashboard, curte e descurte o primeiro prato e abre a ficha do segundo pelo botão Pedir. A fixture serve para testar apresentação, leitura do catálogo, controles de reprodução, navegação e carrinho. Ações de escrita no servidor recebem HTTP 405. A operação real de envio de arquivos, conversão, publicação, pedidos e pagamentos depende da API do sistema e de seu respectivo ambiente.

## Créditos das filmagens

- **Tonkotsu ramen.** Filmagem de Ali Alcántara. A demonstração utiliza um trecho de 6,8 segundos em enquadramento vertical. [Enjoying Authentic Japanese Ramen Indoors, Pexels](https://www.pexels.com/video/enjoying-authentic-japanese-ramen-indoors-31387396/)
- **Miso ramen.** Filmagem de alleksana. A demonstração utiliza um trecho de 10 segundos em enquadramento vertical. [Eating A Noodle Soup Dish With Chopsticks, Pexels](https://www.pexels.com/video/ramen-4224220/)

Os MP4 têm 720 × 1280 pixels e codificação H.264. As capas WebP foram extraídas das respectivas filmagens. A demonstração inclui locuções curtas em português, sintetizadas localmente com a voz Microsoft Maria, para experimentar o controle de som. Os preços e a associação dos produtos às imagens são ilustrativos. [Licença da Pexels](https://www.pexels.com/license/)
