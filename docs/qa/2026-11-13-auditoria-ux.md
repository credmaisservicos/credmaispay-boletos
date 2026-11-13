# Auditoria de interface e experiência (13/11/2026): 11 achados

Base: `579f937`. Migration nova: `202611130188_unit_linked_access.sql` (função só de leitura). Visual preservado: só cores semânticas por tema, a grade do cadastro e textos/avisos pontuais.

| # | Achado | Correção | Prova |
|---|--------|----------|-------|
| 01 P1 | `UnitGuard` soltava a tela após 5 s | Diálogo modal bloqueia até a unidade renderizada ser a da aba. Atraso ou falha só trocam a mensagem por "Tentar novamente" / "Escolher unidade"; nunca adota a unidade da outra aba. | `tests/ux-audit-regressions.test.mjs`. Duas abas reais com refresh lento/falho **não** foram exercitadas (exige contas reais). |
| 02 P2 | Erros de unidades, pedidos e configuração viravam vazio/prazo inventado | Erro tratado por seção com "Tentar de novo". `UnitFees` só mostra preço e prazo com a configuração carregada; sem ela, o formulário de nova unidade não abre. | Teste Node (sem `trial_days ?? 0`). |
| 03 P2 | Equipe de unidade extra ignorava `store_branch_access` | `public.unit_linked_access(p_store_id)` (administrador da unidade da requisição ou operador). Pessoas por vínculo aparecem nos totais e na lista, sem controles; texto de e-mail único corrigido. | `tests/db/unit-linked-access.sql` (roda no CI) e teste Node. |
| 04 P2 | "Adicionar unidade" aparecia sem autorização no destino | Botão só para responsável **da unidade atual**; sem unidade escolhida ou como funcionário nela, orientação. Destino redireciona a `/unidades` com mensagem. Servidor e banco inalterados. | Teste Node. |
| 05 P2 | Troca de unidade contornava a proteção da ficha | `submit` em captura confirma e cancela antes de gravar `sessionStorage` e antes da Server Action. | Teste Node. Troca real entre abas não exercitada. |
| 06 P2 | `CopyButton` falhava em silêncio sem `fallback` | Sempre mostra aviso (`role="alert"`) e campo selecionável com o mesmo valor; prop `fallback` removida. | Teste Node. Sem instância na demonstração para o navegador. |
| 07 P2 | Silêncio de 1 h não cobria o som da fila | `QueueLive` consulta `cmp-mute-until`; `queue-sound` permanente intacto; rótulo do botão passa a citar o som da fila. | Teste Node. |
| 08 P2 | Atalho `f` global | Alt+Shift+F; ignora campos e diálogos abertos; ajuda atualizada. `/` só foca a busca. | `tests/e2e/38-auditoria-ux.mjs` (Edge): `f` sozinho não navega, ignorado com diálogo, Alt+Shift+F abre a fila. |
| 09 P2 | Cadastro mudava de etapa sem foco | Foco em "Passo N de M" a cada troca (Tab segue para o primeiro campo); erro continua focando o primeiro campo errado. | e2e 38 (teclado: Continuar, Tab, Voltar, erro). |
| 10 P2 | Contraste no escuro (avisos, selos, skip-link) | `--warn/--good/--bad` e `-soft` do tema escuro em avisos e selos; skip-link usa `--surface` sobre `--ink`. | Teste Node (pares ≥ 4,5:1) e e2e 38 (auditoria de contraste em `/operador/analise` e `/operador/fila`, claro e escuro; skip-link focado ≥ 4,5:1). |
| 11 P3 | Inputs desalinhados por rótulos de duas linhas | Linhas da grade com `grid-template-rows: 1fr auto` e rótulo alinhado ao fim; sem altura fixa. | e2e 38: 8 combinações tema × 320/390/768/1440 sem rolagem horizontal nem rótulo cortado; 1440 alinhado. |

## Verificações

- `pnpm lint`, `tsc --noEmit` e `pnpm test` (481 testes Node) aprovados localmente; build, SQL e testes do CI no commit publicado.
- `tests/e2e/38-auditoria-ux.mjs`: 28 verificações, 0 falhas, na demonstração (Edge headless, servidor de desenvolvimento encerrado depois).

## Limites

- Não exercitado: duas abas reais, troca de unidade, equipe com contas reais (itens 01, 03, 05 dependem de conta e do SQL no CI), clipboard bloqueado em navegador, som da fila, leitor de tela, outros navegadores e celular real.
- Outros atalhos de uma letra (`a`, `j`, `r`, `n`, `d` na análise) estão fora dos 11 achados e seguem como estavam.

## Publicação

Commit `e45cce232f4c33f7f53ebde7f61a94df934a80a7` (CI `43446387957`: SQL, lint, tipos, testes e build aprovados). Artefato do mesmo commit (release rascunho, SHA-256 `1c40dc21…3260`, igual ao digest do GitHub e conferido na VPS). Backup `pg_dumpall` prévio validado (`before-unitlink188-20261113150052.sql.gz`), migration `202611130188` aplicada com `psql -v ON_ERROR_STOP=1 --single-transaction` (função `SECURITY DEFINER`, anônimo sem execução). Rollback de imagem: `crediario-boletos:rollback-uxaudit-6e70158`. Aplicação `healthy`, 0 reinícios, imagem em execução igual à do artefato (`sha256:caab1703…`); `crediario` e `adminboletos` respondem 200. Sem acesso a contas reais, nada de unidades/equipe foi exercitado em produção.
