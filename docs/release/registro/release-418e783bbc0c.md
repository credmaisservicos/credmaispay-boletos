# Release 418e783bbc0c

- **Commit e conteúdo:** SHA `418e783bbc0c`, PRs #187 e #188. Refatoração sem mudança de comportamento.
  - Base consolidada do banco (`supabase/baseline/schema.sql`) para bancos descartáveis; produção segue aplicando as migrations.
  - `operador/painel` (sem o ramo morto `if (false)`), `operador/atendimentos` e `components/op/collection-proto` divididos em carregador e seções.
  - `percentToBps` único em `src/lib/ui/money.ts` no lugar de seis cópias.
  - 44 testes passam a ler o código com espaços normalizados (`readSource`).
- **Migration:** nenhuma.
- **Imagem:** `sha256:ee71740a61e9a90395a298d2baccd52e036c6a1c78245df537ee72ccbe96736e`, incremental sobre `release-673e8aada9a0`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** lint, tipos e 1885/1885 testes na VPS de testes; base do banco conferida contra o replay e suíte SQL 291/291 a partir dela. `verify-candidate.sh` aprovado. Sem captura de tela antes/depois nesta rodada.
- **Publicação:** produção em 23/12/2026 às 19:11 UTC, pelo agente. Admin, loja e site respondem HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-418e783bbc0c`.
