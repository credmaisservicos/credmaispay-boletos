# Release c76fe912c507

- **Commit e conteúdo:** SHA `c76fe912c507`, PR #165, robustez da API e dos dados.
  - Identidade do aceite: revisão expirada pede nova captura, o portal para de recarregar, o operador recebe notificação com o prazo e tem contador no menu.
  - Webhooks e rotinas respondem 503 quando a consulta falha e registram a falha sem dados pessoais.
  - Carregadores e ações falham fechados em vez de mostrar lista vazia ou sucesso falso.
- **Migration:** `202612220553_contract_identity_status_visibility.sql`.
  - Ensaiada com ROLLBACK e aplicada com backup `/opt/crediario/backups/pre-c76fe912c507-20261222T083054Z.sql.gz`.
  - Registrada em `ops.applied_migrations`.
- **Imagem:** `sha256:87682382d80af368ea1de003dce45e66604cf4fcb86412b4c414cfbbb186bc9a`, incremental sobre `release-fc25aa1213ce`, montada com BuildKit.
- **Validação:**
  - lint sem erros, tipos e testes (1873/1873);
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 08:31 UTC, pelo agente. Contêiner saudável, hosts públicos respondendo e API anônima recusada com 401.
- **Rollback:** `crediario-boletos:rollback-pre-c76fe912c507`. As funções da migration podem ser restauradas pelo backup.
