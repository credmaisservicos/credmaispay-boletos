# Release `release-de232cbc2a51`

- **Commit:** `de232cbc2a513bec374fde785fbf0063be017452` (`main`, PR #219).
- **Imagem:** `crediario-boletos:release-de232cbc2a51`, digest `sha256:992e1480db883c332af7e86c5f9a6ff49899fcc124cc7df705bfcbd859dab3e7`.
- **Base:** `crediario-boletos:release-7fca7d62c0ca`, digest `sha256:f86d9102ed05bf5fe61330150f2e6202c62361ea5e5e0e2a2c6fda64e03dd226`.
- **Pacote:** SHA-256 `35501f861cc9df646510ebf9f741911c152c534c95aa9a2dc50899489d1b8fba`.
- **Migration:** `202612240573_finance_notification_retry_source_sync.sql`, SHA-256 `82471e2e81b8e571b13dbe13c131b9d3739b551ecb240795aa7d7c7cf09bfad6`. Compatível com a imagem anterior; mantém a autorização `finance` já ativa.

## Validação

- Node: 1940/1940; SQL em PostgreSQL descartável: 300/300.
- Lint: zero erros e um aviso existente de `<img>` em `src/app/operador/whatsapp/page.tsx`.
- Typecheck e build Next.js 16.4.6: aprovados.
- Candidata isolada: logins e CSS dos hosts canônicos e aliases HTTP 200, site e portal do cliente HTTP 200, acesso anônimo ao painel redirecionado HTTP 307 e prévias isoladas de operador/loja/rua HTTP 200.
- Preflight antes da ativação: login/CSS, site, portal, OpenAPI HTTP 200 e Supabase anônimo HTTP 401 nos hosts canônico e alias.

## Produção

- Ativada em 24/12/2026 às 23:16:56 UTC (20:16:56, horário de Brasília). Contêiner saudável e imagem ativa com o digest aprovado.
- Migration aplicada após o backup e registrada em `ops.applied_migrations`.
- Backup conferido: `/opt/crediario/backups/pre-de232cbc2a51-20261224T231554Z.sql.gz`, SHA-256 `a7b8b578d0cab7e1f57091390d28aae3d966973e70851526247fcf3c9b7e9b1a`.
- Rollback preservado em `crediario-boletos:rollback-pre-de232cbc2a51`, digest `sha256:f86d9102ed05bf5fe61330150f2e6202c62361ea5e5e0e2a2c6fda64e03dd226`.
- Rotinas retomadas às 23:17:06 UTC. OpenAPI HTTP 200 e PostgREST anônimo HTTP 401 após a ativação.
