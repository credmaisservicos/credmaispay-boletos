# Release 693da2e782a2

- Tag e SHA: `crediario-boletos:release-693da2e782a2`, `693da2e782a2b321d8e2488d6f0b0bee2532548a` (PR #97, estrutura ERP do operador; inclui #93–#96).
- Imagem: `sha256:f35ff55550dda59c23eba41e79378972c04b3ee2eff762139d9769a1c1d42ebd`, montada por cópia `FROM crediario-boletos:release-8eec5891298e`. Pacote `app.tar.gz` SHA-256 `cb1bea6b4772c4f02e8850433e2f9ec9963cbc385f6cfdee33391ff63a33976d`, BUILD_ID `jJv-FJCiBO_gfHTZMzCvp`.
- Migrations: nenhuma.
- Portão local: `pnpm lint`, `pnpm typecheck`, `pnpm test` (1862/1862). Conferência visual no navegador em modo demonstração.
- Contêiner isolado: `verify-candidate.sh` aprovado (logins e CSS dos hosts novos e aliases, site, portal do cliente, prévias `/operador/saude`, `/operador/painel`, `/loja`, `/rua`).
- Produção: 17/12/2026 10:16 UTC, pelo agente (autorização contínua de 2026-11-06). `activate.sh --check` e ativação aprovados; hosts `admin`, `loja`, `cliente`, site e API conferidos; Supabase anônimo responde 401.
- Rollback: `crediario-boletos:rollback-pre-693da2e782a2` (imagem `8eec5891298e`).
- Pendências: as próximas ondas levam o formato ERP à loja, às unidades, à rua e ao cliente.
