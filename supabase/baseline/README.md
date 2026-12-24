# Base consolidada do banco

`schema.sql` é o resultado de todas as migrations até a indicada na primeira linha (`-- baseline-through:`), escrito pelo `pg_dump`. Cada função, tabela e política aparece uma vez, na versão atual. A definição vigente de cada função também fica em `supabase/sql-functions/<schema>/<nome>.sql`. Para alterar uma função, edite esse arquivo e gere a migration com `node scripts/sql-function-files.mjs migration <nome> <schema.função>`; o teste `tests/sql-function-files.test.mjs` recusa função escrita à mão em migration nova e arquivo fora de sincronia.

- **Uso:** bancos descartáveis. `scripts/run-sql-tests-local.mjs` aplica a base e depois só as migrations mais novas que ela (`REPLAY=1` refaz o histórico inteiro).
- **Produção e VPS de testes:** continuam aplicando `supabase/migrations/` uma a uma. Não edite nem mova migrations já publicadas: `deploy/release/prepare.py` recusa e `ops.applied_migrations` registra cada versão.
- **Não edite à mão.** Para atualizar (na VPS de testes):

```bash
PG_BIN=/usr/lib/postgresql/16/bin PG_MODULES=/opt/credmais-sandbox/tools/node_modules node scripts/migration-baseline.mjs generate
PG_BIN=/usr/lib/postgresql/16/bin PG_MODULES=/opt/credmais-sandbox/tools/node_modules node scripts/migration-baseline.mjs check
node scripts/sql-function-files.mjs extract   # reescreve supabase/sql-functions a partir da base
node scripts/sql-function-index.mjs   # atualiza docs/arquitetura/funcoes-sql.md
```

`check` monta um banco pelo histórico e outro pela base e compara o esquema inteiro e a contagem de linhas de cada tabela. Os valores gerados nas migrations (chaves aleatórias, horários) ficam fixos na base: ela é de teste, nunca de produção.
