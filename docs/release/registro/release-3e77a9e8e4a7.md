# Publicação de 27/11/2026

- Tag `release-3e77a9e8e4a7`, commit `3e77a9e8e4a7d08cf0d611ee3bc708c860fe5e39` em `main`. Execução e conferência pelo Codex.
- Imagem `sha256:8226dffbd869bb5ab12ab43740f2d3e0beae3bebbc0c4ca13f76d292b660dae9`, sobre `2400f8f71bbd`. SHA-256 do pacote `c91672cdc9ec7e86edcbedb098766754e1c0a0e7078cf9ac8e9538aaffbb4a98`.
- Migration `202611270478_provider_request_metrics.sql`, SHA-256 `26a19d77356269ed68f7872fde93422ff1940614d33d428812bb2def592d9677`. Aplicada nos dois ambientes com parada no primeiro erro e transação única. Em staging, a imagem anterior respondeu a `/api/ready` e ao login após a aplicação.
- Lint, tipos, build e 1.723 testes Node aprovados. O Postgres descartável aplicou 465 migrations e passou os dois arquivos SQL focados em métricas e filas. O contêiner isolado conferiu assets, login, acesso anônimo, prévias dos painéis e os dois PDFs de minutas.
- Staging ativado às 22h46 de Brasília. Uma consulta de saldo ao Asaas Sandbox registrou a latência depois da resposta. O painel exibiu a média e o histórico. Uma sessão autenticada de loja recebeu zero linhas. Os usuários e a unidade sintéticos usados no teste foram removidos.
- Produção ativada às 22h47 de Brasília. As duas imagens ficaram saudáveis e `/api/ready` retornou `{"ready":true}` nos dois ambientes. Os logins deram 200 por acesso interno e 503 por acesso público durante a manutenção. A API respondeu 401 à requisição anônima.
- Backup de staging `pre-3e77a9e8e4a7-20261128T014621Z.sql.gz`, SHA-256 `67086db3557cfc370218c72c04eebb6e27b5c8254a41c76d1a23eba2804c7d31`. Backup de produção `pre-3e77a9e8e4a7-20261128T014720Z.sql.gz`, SHA-256 `6a941fd5f625b230c12f443c7da898ab8d2189f48a686270b67189da2e1e1397`. Os dois checksums foram reconferidos após a ativação.
- Na primeira rodada observada após a publicação, o agregado de produção registrou uma resposta do Asaas e quatro da Evolution, sem falhas nessas chamadas.
- Rollback disponível na tag `crediario-boletos:rollback-pre-3e77a9e8e4a7`, que aponta para a imagem de `2400f8f71bbd`. O diretório `/opt/crediario-boletos/releases/3e77a9e8e4a7/` guarda manifesto, logs, hashes e os resultados da ativação.
