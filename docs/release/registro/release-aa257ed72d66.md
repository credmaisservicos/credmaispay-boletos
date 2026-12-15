# Release aa257ed72d66

- **Tag / commit:** `release-aa257ed72d6691bb7b215af5f45adf65f9f892a2` / `aa257ed72d6691bb7b215af5f45adf65f9f892a2`.
- **Imagem:** `crediario-boletos:release-aa257ed72d66`, digest `sha256:d201d60d01c0564436f8aeaf669a12819d8c6e88b986959bb87716aca8678200`.
- **Base e rollback:** `10635424e984106656a8648be975bef28fb5fa16`; imagem anterior guardada em `rollback-pre-aa257ed72d66` e arquivada com SHA-256 verificado.
- **Pacote:** SHA-256 `82d75d5843fbf86dd9ae879a702f997e4baa442e10e98f98324ae2adda007e2a`.
- **Migrations:** nenhuma.

## Validação

- Lint, geração de tipos e build de produção passaram.
- A suíte Node completa apresentou duas falhas em `credit-payment-composition.test.mjs`. As mesmas falhas foram reproduzidas no checkout limpo `b3670733`, anterior a este release: `DecisionForm` e `CreditDecision` não exibem o preço à vista esperado pelo teste. A mudança deste release limita-se ao layout do relatório de consultas.
- Verificação isolada da imagem passou para operadores, lojas, aliases antigos, portal do cliente, site, OpenAPI e rotas dos painéis.
- Hosts públicos responderam HTTP 200; acesso Supabase anônimo respondeu 401.

## Produção

- Backup restaurado em banco temporário e conferido: `/opt/crediario/backups/snapshot-20261215_001351`.
- SHA-256 do manifesto do backup: `7619c8884a50b5b6bac03c368cd583eb492913f07a0e36cf5e8657e746cd6c09` (`SHA256SUMS`).
- Rotinas pausadas para a ativação e retomadas em seguida.
- App ficou `healthy`; `/api/ready` respondeu `{"ready":true}` dentro do contêiner e HTTP 200 no host público.
- Observação pós-release: 30/30 verificações passaram entre 00:15:53 e 00:45:02 UTC. Em todas, o app ficou `healthy`, readiness público respondeu HTTP 200 e não houve linha nova classificada como erro. Os heartbeats periódicos de saúde foram atualizados às 00:20, 00:30 e 00:40 UTC.
