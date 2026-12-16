# Release 8512a264efad

- **Tag / commit:** `release-8512a264efad` / `8512a264efadbe25b66c444c35ac84c27e4ede04` (merge do PR #83).
- **Imagem:** `crediario-boletos:release-8512a264efad`, digest `sha256:d52ff629d46c39c175e6a6550436571f3fe491480a9756ae0ab054f4a80c7b28`.
- **Base / runtime:** `2f8044ff94ad35dcf6645b52fbac886c9c026bf7`.
- **Pacote:** SHA-256 `65674b18b9898d1ec09ab8e634961fab4bdc5fa343d996e84898576aeddaf439`; BUILD_ID `vKbHwNY13yEW9Qt812LGb`.
- **Migrations:** nenhuma.
- **Escopo:** redesenha a análise individual e a fila de crédito do operador, com leitura mais clara da solicitação, documentos e decisão humana.

## Validação

- ESLint focado, typecheck, teste de regressões UX (19/19), suíte completa (1.861/1.861) e build passaram.
- A imagem candidata validou isoladamente os logins/CSS dos hosts novos e antigos, o site público, o portal do cliente, os painéis e o redirecionamento de autorização.
- O pré-check de produção passou: logins novos e antigos HTTP 200; portal, site e OpenAPI HTTP 200; endpoints Supabase sem autenticação HTTP 401.

## Produção

- Backup pré-release: `/opt/crediario/backups/pre-8512a264efad-20261216T230056Z.sql.gz`, checksum verificado pelo ativador.
- Imagem anterior arquivada e conferida em `rollback-image-01931ed1e468bfbdf8319c5f2fdc06a5347185a0d55226d9ab2a3a71d897c746.tar.gz`; tag `crediario-boletos:rollback-pre-8512a264efad`.
- Ativação concluída em `2026-12-16 23:01:23 UTC`. O contêiner ficou `healthy` e `/api/ready` respondeu `{"ready":true}`.
- Após a ativação, os hosts novos e antigos, portal, site, OpenAPI e respostas 401 anônimas passaram novamente. Nenhuma migration ou escrita de dados de negócio.
