# Release 73a833008b8f

- **Commit:** `73a833008b8faa80eefc739bdfef8050e6c4d821` (merge do PR #47).
- **Imagem:** `crediario-boletos:release-73a833008b8f`, digest `sha256:27ef3ea06d3760a17a735e458781c30815103ca9af9f8c405a16d3808a3270bd`.
- **Base/runtime:** `1ed9de836b55c54e515573f6de44db1878e55f53`.
- **Build:** `1VS9LTJDB4NO_Q_g4jLAN`; SHA-256 do pacote `7bef41d3676ed7ece76236ff4a6ba3967aea9071dbfec09bb39850645870cd17`.
- **Migration:** `202612100544_cellular_imei_reservations.sql`, SHA-256 `8261137b05f878b089cafec3a5ac27e46af6c09b50b33bc89b79b7f765bfd61f`.

## Validação e ativação

- Build Next.js concluído; TypeScript passou e 327 páginas foram geradas.
- O candidato isolado respondeu HTTP 200 para login e CSS dos painéis de operador e loja. As prévias de operador, loja e rua também responderam HTTP 200.
- PostgreSQL 16 descartável aplicou as 529 migrations; o teste `cellular-imei-reservations.sql` passou.
- A primeira aplicação em produção foi revertida pela transação por uma diferença de proprietário da função `save_store_product`. A migration corrigida restaura o papel de sessão `supabase_admin` somente para substituir essa função. O ajuste foi revisado no PR #47; a tentativa anterior não deixou alterações no schema nem registro de migration.
- A migration corrigida foi aplicada após backup e pausa do dispatcher de cron do Crediário. O checksum foi conferido no ledger `ops.applied_migrations` e a tabela `public.store_phone_units` está presente.
- Ativado em produção em 10/12/2026 às 18:41 UTC. O container está saudável. `adminboletos.sejacredmais.com/entrar` e `crediario.sejacredmais.com/entrar` responderam HTTP 200; `api.sejacredmais.com/rest/v1/` respondeu HTTP 401 sem chave.
- Backup pré-release: `/opt/crediario/backups/pre-73a833008b8f-20261210T184100Z.sql.gz`, SHA-256 `f45ab2046457272447bcee7f826dec0e2b59100404f97beb3f275b1eadc87467`; checksum conferido.
- Imagem anterior guardada para rollback: `sha256:e294513c1e5f9cb2e3ad36cfdffce993bfda5e9607c197c75b797c494bfedecf`, tag `crediario-boletos:rollback-pre-73a833008b8f`.
- Dispatcher de cron retomado após a ativação.

## Escopo

Inclui o nicho de celulares, rastreamento/reserva de aparelhos por IMEI, além das mudanças acumuladas em `main` desde a imagem de base. Não altera os domínios de produção.
