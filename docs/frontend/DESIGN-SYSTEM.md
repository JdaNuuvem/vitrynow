# Vitry | design system

O painel da Vitry usa ameixa, marfim e goiaba. A barra ameixa identifica a plataforma nos dois temas. A assinatura horizontal usa a versão clara sobre ameixa e a versão principal sobre superfícies claras. No cardápio público, o logotipo, a fotografia e a cor de destaque vêm da configuração de cada restaurante.

## Fundações

| Decisão | Implementação |
| --- | --- |
| Fonte de verdade | `apps/web/shared/design/tokens.css` contém os tokens globais. `shared/styles/panel-tokens.css` liga os aliases de telas existentes a esses tokens. |
| Tipografia | Plus Jakarta Sans nos títulos do painel e Open Sans nos controles e textos. As fontes são locais. Os arquivos e as licenças ficam em `apps/web/features/loja/fonts` e `apps/web/public/fonts`. Números da operação usam espaçamento tabular. |
| Cores e superfícies | Use `--panel-canvas`, `--surface`, `--ink`, `--ink-soft`, `--line` e tokens semânticos. Reserve as cores de estado para status ou mensagens com texto. |
| Temas | Claro, escuro e sistema em `themePreference.ts` e `ThemeControls.tsx`. O tema inicial é claro e a seleção se aplica à navegação e às demais abas do mesmo navegador. |
| Cor de cada loja | `features/loja/theme.ts` valida a cor e calcula variantes de contraste para os fundos claro e escuro. O checkout e o componente de campanha usam os mesmos tokens locais. |
| Sobreposições | `shared/ui/Modal.tsx` concentra foco, Escape e devolução do foco. Para confirmações, preserve o motivo e a reautenticação que a operação exige. |

## Componentes

Abra `/dev/design-system` para visualizar os componentes nos temas disponíveis e experimentar os estados interativos.

| Componente | Aplicação |
| --- | --- |
| `PageHeading` e `Panel` | Título, contexto, ações e grupos de informação. |
| `Button` e `Field` | Ações principais, secundárias, discretas e destrutivas. Campo com rótulo e estados de erro, ajuda, carregamento e indisponibilidade. |
| `StateMessage` e `StatusBadge` | Carregamento, confirmação, erro, informação, bloqueio e status operacional. Exponha ação de recuperação quando existir. |
| `DataTable` e `Pagination` | Listas densas com rolagem horizontal interna quando necessário. Mantenha foco e ação de linha acessíveis pelo teclado. |
| `Tabs` | Alternância entre vistas com navegação por setas, Home e End. |
| Diretório de páginas | **Todas as páginas** no cabeçalho do desktop e **Menu completo** na barra inferior do celular abrem o mesmo índice. Ao criar uma página, registre o grupo, o nome, os termos de busca e as permissões em `apps/web/core/navigation/panelNavigation.ts`. O índice e a busca do painel usam esse cadastro. |
| `StoreHeader`, `MenuBanner` e seletor de opções | Usados no cardápio e nas prévias apropriadas. O banner fotográfico da loja e a campanha promocional têm controles próprios. |

## Critérios para novas telas

- Use o contexto do lado do usuário. Mostre período, unidade e estado da informação junto do valor. Ofereça ação apenas para os perfis e dados que a API permite.
- Preserve a hierarquia no celular. Controles críticos precisam de foco visível, área de toque adequada e comportamento verificável com teclado. Mantenha o conteúdo principal sem rolagem lateral da página.
- Confira claro e escuro, texto comprido, ausência de fotos, erro e listas vazias. Ao usar dinheiro, preços de pedidos e disponibilidade, valide a resposta oficial da API.
- Consulte os componentes existentes na aplicação antes de criar uma variante. Amplie a demonstração junto com a primitiva quando introduzir um novo estado compartilhado.
