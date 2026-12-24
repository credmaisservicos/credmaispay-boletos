# Publicação 16f79beb33a0

- **Commit:** `16f79beb33a076286a36e55f97f99ac44a4053d9`.
- **Imagem candidata:** `crediario-boletos:release-16f79beb33a0`.
- **Imagem base:** `crediario-boletos:release-f6b751c2d297`.
- **Pacote:** SHA-256 `4dc43683a25841b22a7017b4222df9c95ee0c19bc128bddd769e9a2ba45def4e`.
- **Digest aprovado:** `sha256:4539fd1712d9bc3651385161668ad8cb218b9785612fe16be6e620459b7d9ab0`.
- **Migration:** `202612240572_finance_notification_retry_guard.sql`; aplicada em produção às 19:24 UTC, após plano mostrar somente essa migration pendente. Hash conferido pelo release.
- **Compatibilidade:** a migration restringe a RPC de reagendamento ao perfil financeiro; a imagem anterior continua compatível e passa a receber a mesma restrição no banco.
- **Validações de código:** `pnpm lint` sem erros (um aviso preexistente de `<img>` em `src/app/operador/whatsapp/page.tsx`); `pnpm typecheck` sem erros; `pnpm build` concluído, com 333 páginas geradas.
- **Candidato isolado:** login e CSS dos hosts e aliases retornaram HTTP 200; site e portal do cliente retornaram HTTP 200; prévias de operador, loja e rua retornaram HTTP 200; rota privada de operador redirecionou para login; endpoints Supabase anônimos retornaram HTTP 401.
- **Produção:** ativada em 24/12/2026 às 19:25 UTC. Preflight e pós-ativação passaram; contêiner `app-x9b64rxmrc4pq6e6smuakwiv` ficou `healthy`; migration consta como aplicada; cron retomado às 19:25 UTC.
- **Backup:** `/opt/crediario/backups/pre-16f79beb33a0-20261224T192417Z.sql.gz`, integridade verificada pelo aplicador.
- **Rollback:** imagem `crediario-boletos:rollback-pre-16f79beb33a0`; arquivo de rollback verificado antes da ativação.
- **Responsável:** Codex, sob autorização contínua do usuário. Sem intervenções posteriores à ativação no momento do registro.
