# Release CredCompras — aceite facial do contrato

- **Tag e SHA:** `release-ce3dfff2c976` — `ce3dfff2c97605ce3b4599ccecc9a99946a9fac8`.
- **Imagem:** `crediario-boletos:release-ce3dfff2c976`, baseada em `637c3019775d0baedf9e2f0498811f2f8a87f88d`; digest aprovado `sha256:ef60da779d92002c324c79cf78f75a717fcb3a379dbeb53cf5e7afcf08156d54`.
- **Pacote:** SHA-256 `3d57ebefbc3f3f69485b18398f1439c10d5be422318be0bdf2c7277488974541`; `BUILD_ID` `b5AZfWqEpdX2Fh7oiLShy`.
- **Migration:** `202612110545_customer_contract_face_capture.sql`, SHA-256 `76ec0674640d4bc4ade8566fc5ffdddd5fcb58f8a608a6680395d3249d80de9f`. Plano confirmou uma migration pendente; aplicação transacional registrada em `ops.applied_migrations`.
- **Portão local:** lint e typecheck aprovados; testes Node `1859/1859`; testes SQL `286/286`; build de produção aprovado com 328 rotas; revisão independente concluída. A captura visual geral foi interrompida após 17 telas porque o navegador headless parou de responder; ela não inclui a tela de aceite do cliente.
- **Candidata isolada:** checksum verificado; validação de login, CSS, site, portal, redirecionamentos e prévias aprovada.
- **Produção:** ativada em `2026-12-11 18:16:59 UTC`. Aplicação saudável; `/api/ready` retornou `{"ready":true}`. Domínios `credcompras.com` e aliases `sejacredmais.com` responderam nos checks da ativação; API/OpenAPI retornou 200 e acesso Supabase anônimo retornou 401. Rotinas retomadas às `18:17:03 UTC`.
- **Backup completo:** `/opt/crediario/backups/snapshot-20261211_181545` (`130197310` bytes), restauração isolada e armazenamento verificados; checksums conferidos. O backup lógico da migration foi `/opt/crediario/backups/pre-ce3dfff2c976-20261211T181637Z.sql.gz`.
- **Rollback:** imagem anterior preservada como `crediario-boletos:rollback-pre-ce3dfff2c976`, com arquivo de rollback verificado.
- **Observação:** verificações imediatas passaram. A configuração informou `offsite=not_configured`; não houve cópia externa do backup neste release.
