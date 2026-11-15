# Testes e evidências

## Execuções

| Comando | Resultado | Interpretação |
|---|---|---|
| `pnpm.cmd lint` | passou | ESLint sem erro reportado |
| `pnpm.cmd typecheck` | passou | tipos e route types gerados |
| `pnpm.cmd test` | bloqueado: 75/75 bootstrap com `spawn EPERM` | nenhum teste da suíte completa chegou à asserção |
| `node --test --experimental-test-isolation=none` em 6 arquivos selecionados | 63 passou, 0 falhou | lógica local/mocks passou, sem banco real |
| `pnpm.cmd build` | bloqueado ao buscar Manrope em `fonts.googleapis.com` | limitação de rede/ambiente; não houve erro TS/lint |
| `pnpm.cmd dev` | bloqueado com `spawn EPERM` | navegador não pôde ser aberto contra preview local |
| `scripts/run-sql-tests.sh` | não executado | exige banco Supabase isolado; Docker/WSL proibidos nesta máquina |

## Seleção executada sem isolamento de processos

Arquivos: `tests/capacity.test.mjs`, `tests/multiple-units.test.mjs`, `tests/preview.test.mjs`, `tests/vision-identity.test.mjs`, `tests/vision-ocr.test.mjs`, `tests/asaas-webhook.test.mjs`.

Resultado direto: `tests 63`, `pass 63`, `fail 0`, `skipped 0`.

Isso valida regras puras, mocks e contratos locais. Não prova RLS instalado, migrations aplicadas, Storage, Asaas, ecredpro, visão real ou navegador.

## Graphify

Comando: `graphify update . --no-cluster`.

Resultado: 1.264/1.264 arquivos de código extraídos, 6.178 nós, 20.458 arestas. O AST SQL não foi produzido para 211 arquivos por ausência de `tree_sitter_sql`; o SQL crítico foi revisado manualmente. A execução foi determinística, sem LLM.

## Evidências sanitizadas

- `evidencias/00-baseline.txt`
- `evidencias/01-validacoes.txt`
- `evidencias/02-achados-estaticos.txt`
- `evidencias/03-testes-selecionados.txt`

Não foram copiados tokens, cookies, URLs assinadas, IDs reais de cliente ou respostas de produção.
