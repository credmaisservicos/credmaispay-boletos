# Arquitetura do frontend

Objetivo: telas organizadas e previsíveis, com o mesmo rigor do banco (regra num lugar só, contrato e teste). O alvo principal é a tela de computador (1280 a 1920 px); o celular é a adaptação.

## Situação em 30/11/2026

- 140 arquivos CSS (11,6 mil linhas), 635 seletores `html:root` e 130 `!important`, sem `@layer`.
- Camadas visuais que se sobrepõem por ordem de importação: `globals.css` → `tokens.css` → `mono.css` (skin monocromático, carregado depois para vencer as páginas) → `skin.css` → CSS de área (`loja-wave`, `loja-mobile`, `store-lists`, `operador-wave`) → CSS de página.
- Consequência: cada ajuste de tela precisa vencer o skin com seletores mais fortes, e um ajuste global muda telas sem aviso.

## Visual shadcn (06/12/2026)

`src/styles/shadcn.css` aplica o visual dos templates square-ui (dashboard-1) e shadcn-dashboard-landing-template: fundo branco, paleta neutra, menu lateral fixo com borda, cabeçalho com borda inferior, cartões `rounded-xl` com borda de 1 px e sombra leve, controles `rounded-md` e abas no estilo Tabs. É importado por último no layout raiz e nos layouts de área (`loja`, `operador`, `unidades`, `rua`, `cliente`), mapeia os tokens existentes e não adiciona dependência (o release por cópia exige o mesmo lockfile). Ajuste visual geral entra nesse arquivo; no celular os alvos de toque continuam com 44 px.

## Redesign por etapas (10/12/2026)

O redesign substitui progressivamente a apresentação e a organização dos módulos atuais pelos padrões dos dois templates indicados pelo usuário, mantendo consultas, dados, regras de negócio, permissões, destinos e integrações do CredMaisPay. O Square UI serve como referência visual e estrutural; não copiar nem redistribuir seu código ou template. O Shadcn Dashboard Landing Template (Chronicle, MIT) pode fornecer padrões ou código selecionado adaptado; ao copiar código, preservar o aviso de licença MIT nos arquivos ou em `licenses/`.

A etapa atual começa pelo módulo **Início da loja**. Sua composição adapta os widgets `kit/widgets/widget.tsx` do Chronicle em `src/components/store/dashboard-widgets.tsx` e `src/app/loja/page.tsx`, conectados aos dados existentes. A tela prioriza tarefas do dia, indicadores essenciais e solicitações recentes; gráficos e atalhos redundantes foram removidos. A licença MIT está preservada em `licenses/SHADCNSTORE-CHRONICLE-MIT.txt`; nenhum dado ou integração fictícia do template é usado. A regra de responsabilidade e navegação entre módulos está em [`modulos-loja.md`](modulos-loja.md).

O catálogo de módulos e a lista de clientes também receberam uma primeira atualização visual, mas ainda não foram portados de módulos do template. Depois da revisão do Início no sandbox, a sequência é ajustar o shell e portar os módulos da rotina da loja por grupos; o painel do operador vem em seguida. Cada etapa deve ser conferida no sandbox antes de avançar.

## Regras para código novo

1. **Tokens** (`src/styles/tokens.css`): cores, espaços, raios, tipografia e larguras. Página não define cor nem tamanho fixo; usa `var(--...)`.
2. **Componentes** (`src/components/ui/*`): cabeçalho de página, cartão, indicador, barra de lista (`ListToolbar`), ações de linha (`record-actions`), estado vazio, acordeão. Tela nova monta com eles antes de criar classe própria.
3. **CSS de página** fica no diretório da rota e com prefixo próprio (ex.: `.hc-*` na Central de ajuda, `.pk-*` em Produtos). Nunca usar `html:root` nem `!important` em CSS de página.
4. **Larguras**: projetar primeiro para 1440–1920 px. Listas usam linhas compactas com ações lado a lado; cartões não esticam para preencher altura; grades usam `auto-fit/minmax`. Testar também em 390 px.
5. **Lógica fora da tela**: regras de negócio em `src/lib/<área>` como funções puras e testadas; a página só busca dados e monta componentes. Componente acima de ~300 linhas é dividido por seção.

## Migração para camadas (`@layer`)

Ordem alvo: `reset, tokens, base, components, skin, areas, pages, utilities`. Camada posterior vence sem aumentar especificidade, e o skin deixa de precisar de `html:root`.

Cada passo move um arquivo para a camada dele, remove os `html:root`/`!important` que deixaram de ser necessários e só é publicado com a comparação visual sem diferença inesperada:

```bash
ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm build
ENABLE_PRODUCTION_DEMO_PREVIEW=true npx next start -p 3918
node scripts/visual-snapshots.mjs capture .visual/antes
# alterar, gerar o build de novo e reiniciar
node scripts/visual-snapshots.mjs capture .visual/depois
node scripts/visual-snapshots.mjs compare .visual/antes .visual/depois   # lista as telas que mudaram e grava *.diff.png
```

Medição de 30/11/2026: colocar `mono.css` e `skin.css` inteiros numa camada mudou as 46 telas capturadas (5% a 22% dos pixels), porque o skin depende de carregar por último. A migração do skin precisa ser por bloco de regras, não pelo arquivo inteiro.

Sequência: (1) `list-toolbar`, `record-actions`, `action-controls` → `components`; (2) `mono.css` e `skin.css` → `skin`; (3) CSS de área → `areas`; (4) CSS de página → `pages`. As telas da loja vêm antes das do operador.
