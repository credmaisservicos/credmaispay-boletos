# Release `release-3dcfccc7d4a8`

- **Commit:** `3dcfccc7d4a8cb9bacd333a611d3a1ec5661337f` (`main`, PR #221).
- **Imagem:** `crediario-boletos:release-3dcfccc7d4a8`, digest `sha256:aa7e41cf575bbeaaf0d3a6f327f2fb53a997fc9b834c71179ff51e331be56f02`.
- **Base:** `crediario-boletos:release-de232cbc2a51`, digest `sha256:992e1480db883c332af7e86c5f9a6ff49899fcc124cc7df705bfcbd859dab3e7`.
- **Pacote:** SHA-256 `424f45badf9f24aaa66bcf80a774d599aa573086e5cd9db01b3114695fea7724`.
- **Migrations:** nenhuma.
- **Alteração:** QR de conexão do WhatsApp renderizado com `next/image` sem otimização, preservando a data URL, dimensões e texto alternativo.

## Validação

- Lint e typecheck passaram no sandbox Linux.
- Testes Node: 1940/1940 passaram.
- Build de produção: 334 rotas geradas; artefato criado no commit registrado.
- Verificação isolada: logins de operador e loja canônicos e aliases HTTP 200, site e portal HTTP 200, autorização do operador HTTP 307 e prévias isoladas de operador, loja e rua HTTP 200.
- Preflight: logins e assets HTTP 200, site, portal e OpenAPI HTTP 200; PostgREST anônimo HTTP 401 nos hosts canônicos e aliases.

## Produção

- Ativada em 25/12/2026 às 00:01:24 UTC (21:01:24, horário de Brasília, em 24/12/2026).
- Contêiner `app-x9b64rxmrc4pq6e6smuakwiv` saudável, imagem ativa com o digest aprovado e BUILD_ID `HtXrU6zaYCGy3VAGpLIxB5e92cb5d7cb2bdba092e5b21030612a723e84e3d26ccf339ca4945bd84a22d6a`.
- Backup conferido: `/opt/crediario/backups/pre-3dcfccc7d4a8-20261225T000025Z.sql.gz`, SHA-256 `a7b8b578d0cab7e1f57091390d28aae3d966973e70851526247fcf3c9b7e9b1a`.
- Rollback preservado em `crediario-boletos:rollback-pre-3dcfccc7d4a8`, imagem base digest `sha256:992e1480db883c332af7e86c5f9a6ff49899fcc124cc7df705bfcbd859dab3e7`.
- Checks pós-ativação: `/api/ready` `{"ready":true}`; site, logins, portal e OpenAPI HTTP 200; PostgREST anônimo HTTP 401.
