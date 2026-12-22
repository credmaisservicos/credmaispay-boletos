# Release fc25aa1213ce

- **Commit e conteúdo:** SHA `fc25aa1213ce`, PR #163, segunda auditoria do painel do Operador.
  - Contadores iguais às listas.
  - Cobrança sem atraso inexistente.
  - Números do Dinheiro e do Painel pelas mesmas fontes das telas de detalhe.
  - Lojas e Materiais com período e páginas certos.
- **Imagem:** `sha256:43d38e7a2530582e9114d8f48d537e3cf0d056b01911f6f4c4c35b94ead311ac`, incremental sobre `release-cffca7988702`, montada com BuildKit. Sem migrations.
- **Validação:**
  - lint sem erros, tipos e testes (1870/1870);
  - 105 rotas do Operador com HTTP 200;
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 08:05 UTC, pelo agente. Contêiner saudável e hosts públicos respondendo.
- **Rollback:** `crediario-boletos:rollback-pre-fc25aa1213ce`.
