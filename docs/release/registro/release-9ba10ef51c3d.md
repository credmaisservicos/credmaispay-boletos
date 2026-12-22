# Release 9ba10ef51c3d

- **Commit e conteúdo:** SHA `9ba10ef51c3d`, PR #173.
  - A ficha online completa vira solicitação de crédito na fila da CredCompras, sem a loja repassar.
  - A tela Identidade sai do menu lateral; as revisões aparecem em Precisa de você.
- **Migration:** `202612220558_online_form_application_conversion.sql`.
  - Ensaiada com ROLLBACK e aplicada com backup `/opt/crediario/backups/pre-9ba10ef51c3d-20261222T142057Z.sql.gz`.
  - Converteu 15 das 25 fichas pendentes, com 90 documentos, em solicitações `submitted` de origem `online_form`.
  - As 10 fichas incompletas aguardam o cliente.
- **Imagem:** `sha256:ae68fbde5ef3d9aa062e9628fcc1a9c82d99063eaa3568becdb9dcd0cd281f34`, incremental sobre `release-327552594d7a`. Pacote montado na VPS de testes.
- **Validação na VPS de testes:**
  - tipos e lint sem erros;
  - 1877/1877 testes Node;
  - 291/291 arquivos SQL;
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 14:23 UTC, pelo agente. Contêiner saudável e hosts respondendo 200.
- **Rollback:** `crediario-boletos:rollback-pre-9ba10ef51c3d`. Banco pelo backup acima.
