# Release 899d719f5df8

- **Commit e conteúdo:** SHA `899d719f5df8`.
  - PR #152 (auditoria de segurança): migration `202612210552_harden_default_privileges.sql`, já aplicada em 21/12 com o mesmo sha256, que o aplicador reconheceu como aplicada.
  - PR #153 (financeiro em linguagem clara): cabeçalhos com título à esquerda, Visão geral do dinheiro no Operador e nomes iguais nas telas da Loja.
- **Imagem:** `sha256:2bd52ff307c6537b4242a36927e31d7af21a039117b319ff96b382705195cae3`, incremental sobre `release-f6dea6115aac`, montada com BuildKit e com o rótulo `coolify.managed=true`.
- **Validação:**
  - lint, tipos e testes (1873/1873);
  - suíte SQL 287/287;
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 21/12/2026 às 18:38 UTC, pelo agente. Os hosts públicos responderam HTTP 200.
- **Rollback:** `crediario-boletos:rollback-pre-899d719f5df8`.
