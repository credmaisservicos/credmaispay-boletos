# Arquitetura do frontend

Objetivo: telas organizadas e previsíveis, com o mesmo rigor do banco (regra num lugar só, contrato e teste). O alvo principal é a tela de computador (1280 a 1920 px); o celular é a adaptação.

## Medição estática em 28/12/2026

- 180 arquivos CSS, 525 ocorrências de `html:root` e 113 ocorrências de `!important`; não há `@layer` nos arquivos CSS de `src/`.
- Camadas visuais que se sobrepõem por ordem de importação: `globals.css` → `tokens.css` → `mono.css` (skin monocromático, carregado depois para vencer as páginas) → `skin.css` → CSS de área (`loja-wave`, `loja-mobile`, `store-lists`, `operador-wave`) → CSS de página.
- Consequência: cada ajuste de tela precisa vencer o skin com seletores mais fortes, e um ajuste global muda telas sem aviso.

Esses números são uma contagem estática dos arquivos em `src/`, não uma lista de defeitos visuais. A migração para camadas continua como dívida de manutenção e precisa ser feita por blocos com comparação visual; a tentativa anterior de mover `mono.css` e `skin.css` inteiros mudou entre 5% e 22% dos pixels em 46 telas.

## Redesign Chronicle (10/12/2026)

O Chronicle v3.0.0 passa a ser a base visual integral do painel da loja. A decisão substitui o plano anterior de misturar referências e adaptar telas isoladas. O shell, componentes, tokens e padrões de tela do template serão copiados e adaptados ao CredMais, e o skin antigo da loja será removido conforme as rotas migrarem. A cópia integral está em `/opt/credmais-sandbox/references/chronicle-v3`; a origem, commit, licença, limites e critérios estão em [`chronicle-adoption.md`](chronicle-adoption.md).

O painel usa apenas módulos, dados, ações e permissões do CredMais. As páginas e fixtures de demonstração do Chronicle não entram na experiência CredMais. Autenticação, RLS, isolamento entre lojas, unidade ativa, integrações e separação entre loja e operador permanecem como estão. A validação inicial e a prévia da migração ocorrem no sandbox. A promoção para produção segue o processo de release documentado.

### Linguagem visual compartilhada (27/12/2026)

A referência OrbynAdmin orienta a moldura dos painéis de loja e operador: navegação leve, superfícies claras, bordas discretas, espaçamento consistente e azul CredMais. Na loja, Chronicle continua fornecendo os componentes e fluxos das páginas; no operador, permanecem os componentes e papéis atuais. A adaptação visual está em [`orbyn-panels-adoption.md`](orbyn-panels-adoption.md) e `src/styles/orbyn-panels.css`.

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

Na comparação de 30/11/2026, colocar `mono.css` e `skin.css` inteiros numa camada mudou as 46 telas capturadas (5% a 22% dos pixels), porque o skin depende de carregar por último. A migração do skin precisa ser por bloco de regras, não pelo arquivo inteiro.

Sequência: (1) `list-toolbar`, `record-actions`, `action-controls` → `components`; (2) `mono.css` e `skin.css` → `skin`; (3) CSS de área → `areas`; (4) CSS de página → `pages`. As telas da loja vêm antes das do operador.

## Reconstrução Orbyn no sandbox — 28/12/2026

O usuário escolheu usar os templates OrbynAdmin diretamente. A branch de revisão substitui a moldura dos três painéis e as páginas iniciais com componentes adaptados do template MIT, mantendo os contratos do produto. Referência, cobertura e limites: [Orbyn no sandbox](../design/orbyn/README.md). Esta etapa não autoriza promoção para produção.
