# Release `release-e1be6c0dcb22`

- **Commit:** `e1be6c0dcb220f4bd7f292c9e39982671c7531f7` (`main`, PR #264).
- **Imagem:** `crediario-boletos:release-e1be6c0dcb22`, digest `sha256:e7d0e248e6f3307cdfb7485a266352d3db53afa023366f2045441d5115aaa261`, BUILD_ID `iEQev_sJ87zSF7oJe5yKa`.
- **Base de runtime e produção:** revisão `16463d686fe20f80f87de81b42ca67fb9ac95a3f`, imagem `sha256:29507a9fe6ad49b180571bd94703d882c42a5b85c2bfb9205ceecc448dae3ae6`.
- **Pacote:** SHA-256 `c107a8bfb560ea8a61e4e4467f27ef47536284fcd4b7d86a4944909ebe893e53`.
- **Migration:** `202612280580_payment_overpayment_review.sql`, SHA-256 `2d0e86aedfab552026e24b8be7b0be30ad87fb891a16dfa7813505514ba646a4`; aplicada depois do backup e confirmada pelo plano de migrations.
- **Conteúdo:** excedentes de entrada, mensalidade e recarga seguem para conciliação sem baixa automática; leituras financeiras e de loja usam fallback Next quando o Go falha; escritas ambíguas não são repetidas.

## Validação

- No sandbox: sincronização das funções SQL, lint e typecheck passaram; testes Node 2.017/2.017 e SQL 307/307 passaram.
- Build de produção no commit exato concluído, com 334/334 rotas. O checksum do pacote foi conferido.
- Candidato isolado: logins/CSS dos hosts canônicos e aliases, site e portal de cliente HTTP 200; rota protegida do operador HTTP 307; prévias `/operador/saude`, `/operador/painel`, `/loja` e `/rua` HTTP 200. OpenAPI HTTP 200 e PostgREST anônimo HTTP 401.
- Preflight de produção aprovado. A migration pendente era a única do release.

## Produção

- Ativada em 28/12/2026 às 04:02:46 UTC (01:02:46, horário de Brasília).
- Contêiner `app-x9b64rxmrc4pq6e6smuakwiv` saudável na imagem indicada; `/api/ready` retornou `{"ready":true}` em `credcompras.com`, `loja.credcompras.com` e `admin.credcompras.com`.
- Backup `pg_dumpall` conferido: `/opt/crediario/backups/pre-e1be6c0dcb22-20261228T040054Z.sql.gz`, SHA-256 `d919fbab20474d5f7465eac83d54a5f31b3cdc9384dc82a32e22e85cb87d1075`.
- Rollback preservado em `crediario-boletos:rollback-pre-e1be6c0dcb22`, imagem `sha256:29507a9fe6ad49b180571bd94703d882c42a5b85c2bfb9205ceecc448dae3ae6`; arquivo conferido com SHA-256 `d374a29171137bc9204822054ec8f38e2233d47a4bd1ac116bd55530e7409f50`.
- Cron pausado para drenar os jobs durante a migration e retomado em 28/12/2026 às 04:02:56 UTC.

## Observação pós-ativação

- Observação de 30 minutos concluída entre 04:02:46 e 04:32:46 UTC. As 22 amostras regulares do monitor corrigido, entre 04:10:28 e 04:32:22, passaram 11/11; a confirmação final às 04:33:55 também passou 11/11, com container saudável, cron ativo e prontidão 3/3.
- A primeira rodada do monitor marcou os dois hosts do portal do cliente como falha porque exigia `class="auth-page"` isolada. Ambos responderam HTTP 200 com `class="auth-page capp-login"`, conforme o contrato já verificado pelo ativador. A regra foi corrigida no PR #265; os 6 testes focados passaram no sandbox. Não houve falha real do portal.
- Na checagem final, migration, backup e arquivo de rollback passaram novamente a verificação SHA-256.
