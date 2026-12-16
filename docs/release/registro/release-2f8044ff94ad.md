# Release 2f8044ff94ad

- **Tag / commit:** `release-2f8044ff94ad` / `2f8044ff94ad35dcf6645b52fbac886c9c026bf7` (merge do PR #77).
- **Imagem:** `crediario-boletos:release-2f8044ff94ad`, digest `sha256:01931ed1e468bfbdf8319c5f2fdc06a5347185a0d55226d9ab2a3a71d897c746`.
- **Base / runtime:** `d8ed7b469d21c03c0c8a01891be94ff3fa65c6b4`.
- **Pacote:** SHA-256 `35dfb3012f9795e27457ba62a72170512933e9af90b880f9368d887e985be244`; BUILD_ID `hTgkCy48nCwiLoT_dk5GE`.
- **Migrations:** nenhuma.
- **Escopo:** reduz a densidade da análise do operador, agrupando classificações financeiras em linhas compactas com evidências expansíveis; recolhe detalhes secundários do parecer, bureau e histórico facial.

## Validação

- Lint, TypeScript e build passaram no candidato; o build gerou 329 rotas.
- A imagem candidata passou isolada pelos logins e CSS dos hosts novos e antigos, site público, portal do cliente e prévias de operador, loja e rua.
- O pré-check de produção passou: logins novos e antigos HTTP 200; portal do cliente, site e OpenAPI HTTP 200; Supabase anônimo HTTP 401.

## Produção

- Backup pré-release: `/opt/crediario/backups/pre-2f8044ff94ad-20261216T043639Z.sql.gz`, checksum verificado pelo ativador.
- Imagem anterior arquivada e conferida em `rollback-image-4834183bc6ac9d9d262bde9c945725b78ebc5690efdf7f4998cf3df26705e2ee.tar.gz`; tag `crediario-boletos:rollback-pre-2f8044ff94ad`.
- Ativação concluída em `2026-12-16 04:36:56 UTC`. O contêiner ficou `healthy` e `/api/ready` respondeu `{"ready":true}`.
- Após a ativação, os hosts públicos novos e antigos, portal do cliente, site, OpenAPI e respostas 401 anônimas foram conferidos novamente. Sem migration ou escrita de dados de negócio.
