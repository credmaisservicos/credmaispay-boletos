# Adoção visual dos painéis Orbyn

Em 27/12/2026, o repositório público [masondevx/orbynadmin](https://github.com/masondevx/orbynadmin) foi usado como referência MIT para refazer a camada visual dos painéis de loja e operador.

## O que foi adotado

- Sidebar agrupada, navegação ativa, workspace e conta.
- Topbar com busca, breadcrumb e ações; na loja, os temas claro, escuro e alto contraste existentes continuam disponíveis.
- Cards, tabelas, campos e botões com borda, espaçamento e foco consistentes.
- Layout responsivo para desktop e mobile.

## Limites

O CredMais não copia dados de demonstração, rotas ou autenticação do template. As telas continuam usando os dados reais do CredMais, `requireRole()`, RLS, unidade ativa, contratos, Server Actions e a separação entre loja e operador.

A adaptação está em `src/styles/orbyn-panels.css` e é aplicada somente aos elementos `.orbyn-panel`. O backend, as rotas públicas e o fallback do Next não mudam.

Na loja, Chronicle continua fornecendo os componentes e fluxos das páginas. Orbyn define a linguagem visual compartilhada do shell e das superfícies; o azul CredMais substitui o violeta da referência. No operador, navegação, papéis e telas mantêm o comportamento atual.
