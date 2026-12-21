# Release b9abba1ab381

- **Commit e conteúdo:** SHA `b9abba1ab381`.
  - PR #155 (rodada geral do ERP) e PR #156 (casca com barra lateral), que estavam na `main` sem publicação.
  - PR #157: painel do Operador refeito pelo protótipo v2. Todas as telas seguem a marcação do protótipo, com as mesmas ações, permissões, máscara de CPF e estados indisponíveis de antes.
- **Imagem:** `sha256:668ddb2d1e605986ea5afa7b1c0655c72602fd459f44a54f10b591b6c2cd734a`, incremental sobre `release-899d719f5df8`, montada com BuildKit. Sem migrations.
- **Validação:**
  - lint sem erros, tipos e testes (1870/1870);
  - 105 rotas do Operador com HTTP 200 na demonstração;
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 21/12/2026 às 23:51 UTC, pelo agente. Os hosts públicos responderam HTTP 200 e o contêiner ficou saudável.
- **Rollback:** `crediario-boletos:rollback-pre-b9abba1ab381`.
