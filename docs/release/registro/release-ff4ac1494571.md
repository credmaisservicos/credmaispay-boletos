# Release `release-ff4ac1494571`

- **Commit:** `ff4ac1494571f37667401dacd0990760c65f081d` (`main`, PR #259).
- **Imagem:** `crediario-boletos:release-ff4ac1494571`, digest `sha256:5c5aaaa86c4c78f657200b33070de0dcb5b6f08e947ab97aed989347b1586b3e`.
- **Base:** imagem ativa `sha256:aa7e41cf575bbeaaf0d3a6f327f2fb53a997fc9b834c71179ff51e331be56f02`, revisão `3dcfccc7d4a8cb9bacd333a611d3a1ec5661337f`.
- **Pacote:** SHA-256 `2d2a505db39e9c22956604f8caca4af73ec9b7f25a3ea6a231534d5536bd3cd7`.
- **Migrations:** `202612260574` e `202612260575`–`202612270579`, aplicadas nessa ordem em uma única transação por migration, com ledger conferido.
- **Alteração:** remoção do backend Go embutido do monorepo; o código canônico passou ao repositório privado `credmais-backend`. O Next continua com o fallback ativo; a URL interna do Go não foi configurada em produção.

## Validação

- Lint, typecheck e build passaram no checkout validado; build com 334 rotas geradas.
- Suite Linux no sandbox: 2.008 testes passaram, 0 falharam e 0 foram ignorados.
- Backend Go independente: testes, vet e imagem Docker passaram no sandbox.
- Fallback comprovado com o serviço Go parado e novamente com ele ativo; `/api/ready` permaneceu saudável.
- Verificação isolada em produção: logins e CSS dos hosts, site, portal do cliente e OpenAPI HTTP 200; autorização do operador HTTP 307; PostgREST anônimo HTTP 401; prévias isoladas dos painéis HTTP 200.

## Produção

- Ativada em 27/12/2026 às 16:50:49 UTC (13:50:49, horário de Brasília).
- Contêiner `app-x9b64rxmrc4pq6e6smuakwiv` saudável, BUILD_ID `RdP9UmlApLMhicnQiHGkT` e digest aprovado ativo.
- Backup conferido: `/opt/crediario/backups/pre-ff4ac1494571-20261227T164952Z.sql.gz`, SHA-256 `b55ed075feae04a69ea9b329e0401883b09a1e28646f00332a05dfb7e2df2ee0`.
- Rollback preservado em `crediario-boletos:rollback-pre-ff4ac1494571`; arquivo SHA-256 `2fab1ce711400987f172a2791e0569f2214dfdc93d8b5b99c313cc126a79ec2d`.
- Cron de produção foi pausado durante migrations/ativação e reativado ao final. Checks pós-ativação passaram nos hosts canônicos e aliases; `/api/ready` permaneceu saudável.
