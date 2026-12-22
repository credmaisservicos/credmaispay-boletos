# Release 1bceee92483e

- **Commit e conteúdo:** SHA `1bceee92483e`, PR #167, correção urgente achada nos testes de ponta a ponta.
  - A selfie do aceite e o Pix no app do cliente falhavam com 25006: funções STABLE chamavam `private.customer_session_cpf`, que grava.
  - O aceite sem identidade não trava com a captura desligada.
  - Cancelamentos rotula a coluna como Loja.
- **Migration:** `202612220554_customer_session_functions_volatile.sql`, ensaiada com ROLLBACK e aplicada com backup `/opt/crediario/backups/pre-1bceee92483e-20261222T085313Z.sql.gz`.
  - Nenhuma função STABLE chama mais a sessão do cliente.
  - A consulta de captura responde normalmente.
- **Imagem:** `sha256:aa312a2232f8fc9af37290db283aef96341a55176c95c2c8eb4c496aea364919`, incremental sobre `release-c76fe912c507`.
- **Validação:**
  - lint, tipos e testes (1873/1873);
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 08:54 UTC, pelo agente. Contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-1bceee92483e`.
