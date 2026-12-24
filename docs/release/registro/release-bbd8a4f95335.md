# Release bbd8a4f95335

- **Commit e conteúdo:** SHA `bbd8a4f95335`, PRs #195 e #196.
  - Um arquivo por função SQL em `supabase/sql-functions/`, com gerador de migration e teste de sincronia (`scripts/sql-function-files.mjs`).
  - Painéis, barras e tabelas do protótipo do operador convertidos para `AdminPanel`, `AdminBar` e `AdminTable`; regras mortas removidas do `op-proto.css`.
- **Migration:** `202612240560_drop_unused_functions.sql` remove 9 funções sem nenhuma referência (conferido na produção via `pg_depend`/`pg_proc` antes). Backup `pre-bbd8a4f95335-20261224T110053Z.sql.gz` em `/opt/crediario/backups`.
- **Imagem:** `sha256:9984844e3925f853f0a1038f539ae8919b942d0ebede1e37b8caa8f5101c28d5`, incremental sobre `release-4bb6e90fb3f4`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** testes SQL 291/291, `migration-baseline.mjs check` igual ao replay, lint, tipos e 1887/1887 (SQL) e 1885/1885 (painéis) testes na VPS de testes. 64 telas do operador capturadas antes e depois; telas com espaçamento diferente corrigidas e recapturadas. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 24/12/2026 às 11:01 UTC, pelo agente. Admin, loja e site respondem HTTP 200; contêiner saudável; as 9 funções não existem mais.
- **Rollback:** `crediario-boletos:rollback-pre-bbd8a4f95335` (a migration só remove funções sem uso; para voltar a imagem não é preciso recriá-las).
- **Também em 24/12:** a pedido do administrador, os 57 materiais de divulgação (e seus arquivos) foram apagados da produção, com registro em `admin_management_history`.
