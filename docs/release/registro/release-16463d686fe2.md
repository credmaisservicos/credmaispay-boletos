# Release `release-16463d686fe2`

- **Commit:** `16463d686fe20f80f87de81b42ca67fb9ac95a3f` (`main`, PRs #261 e #262).
- **Imagem:** `crediario-boletos:release-16463d686fe2`, digest `sha256:29507a9fe6ad49b180571bd94703d882c42a5b85c2bfb9205ceecc448dae3ae6`, BUILD_ID `qaOOb70oU_6CA6bRK8XHf`.
- **Base de runtime e produção:** revisão `ff4ac1494571f37667401dacd0990760c65f081d`, imagem `sha256:5c5aaaa86c4c78f657200b33070de0dcb5b6f08e947ab97aed989347b1586b3e`.
- **Pacote:** SHA-256 `7448a33da18446b22fcd2037e4fcc2118dadd3c13d878ad3bfb07aa0fed7aa26`.
- **Migrations:** nenhuma. O diff entre a imagem ativa e o commit não contém migrations.
- **Conteúdo:** atualização dos painéis de loja e operador; correção do rewrite de recesso atrás do proxy TLS.

## Validação

- Build de produção no commit exato; lint e typecheck passaram nas validações do PR. `tests/request-origin.test.mjs`: 10/10.
- Candidato isolado: logins e CSS dos hosts canônicos e aliases, site e portal cliente HTTP 200; autorização do operador HTTP 307; prévias `/operador/saude`, `/operador/painel`, `/loja` e `/rua` HTTP 200.
- Preflight de produção aprovado. OpenAPI HTTP 200 e acesso anônimo ao PostgREST HTTP 401.

## Produção

- Ativada em 28/12/2026 às 01:47:34 UTC (27/12 às 22:47:34, horário de Brasília).
- Contêiner `app-x9b64rxmrc4pq6e6smuakwiv` saudável; `/api/ready` HTTP 200 em `credcompras.com`, `loja.credcompras.com` e `admin.credcompras.com`.
- Backup `pg_dumpall` conferido: `/opt/crediario/backups/pre-16463d686fe2-20261228T014654Z.sql.gz`, SHA-256 `7013936384c7fcc83dc0a91e933c98daafdcf44158b23c0d3475da31c7313478`.
- Rollback preservado em `crediario-boletos:rollback-pre-16463d686fe2`, imagem `sha256:5c5aaaa86c4c78f657200b33070de0dcb5b6f08e947ab97aed989347b1586b3e`; arquivo conferido com SHA-256 `0f1da23aa5313af6cdfef0674141e909dfe388dcf1306c69f002f5f1cbbd7465`.
- Cron pausado às 01:46:53 UTC para drenar os jobs ativos e retomado às 01:47:35 UTC.

## Observação pós-ativação

- Concluída às 02:19:51 UTC. Foram registrados 29 checks saudáveis e nenhuma falha; o monitor conferiu container, digest, BUILD_ID, cron e `/api/ready` até o fim da janela de 30 minutos.
- A sessão SSH do primeiro monitor encerrou após o quinto check. Uma conferência independente confirmou container saudável e cron ativo; o monitor foi retomado às 01:58:26 UTC e acompanhou o restante da janela.
