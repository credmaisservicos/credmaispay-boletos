# Release c00bae436348

- **Tag / commit:** `release-c00bae436348` / `c00bae43634840b3c00f0fd5fde68dd66f7f3ce4`.
- **Imagem:** `crediario-boletos:release-c00bae436348`, digest `sha256:6e7b37336932d3ee4e9e8112774329a54c37148d10e7da7e8866c8a8ddb70680`.
- **Base / rollback:** `aa257ed72d6691bb7b215af5f45adf65f9f892a2`; imagem anterior `sha256:d201d60d01c0564436f8aeaf669a12819d8c6e88b986959bb87716aca8678200`, arquivada e conferida.
- **Pacote:** SHA-256 `f250318e466217f61671afa106da9e4b021092760333070b24870fd9a95db34c`.
- **Migrations:** nenhuma.
- **Escopo:** escala tipográfica do operador alinhada à loja; texto auxiliar 14 px e campos 16 px.

## Validação

- Lint, typecheck e build de produção passaram.
- A suíte Node teve duas falhas conhecidas em `credit-payment-composition.test.mjs` (`DecisionForm` e `CreditDecision`), também reproduzidas na base limpa `b3670733`; não têm relação com esta alteração de CSS.
- A captura de `visual-snapshots.mjs` iniciou, mas não concluiu a navegação do operador no preview local. O servidor local apontou ícones ausentes nesse modo standalone.
- A candidata isolada passou: logins e CSS dos hosts novos e antigos, site público, portal do cliente, redirecionamento de autenticação do operador e prévias de operador, loja e rua.
- Os seletores `.operator-shell` e `.aw-ws` estão nos CSS da imagem; ambos os arquivos CSS do painel retornam HTTP 200.

## Produção

- **Backup completo:** `/opt/crediario/backups/snapshot-20261215_103840`; restauração em banco temporário e armazenamento conferidos (`restore=ok`, `storage=ok`). SHA-256 de `SHA256SUMS`: `3b6d935a7e387cd99fae20ecabfff0e042588ee88707caa56d6be158e5dd2fb8`.
- **Backup pré-release:** `/opt/crediario/backups/pre-c00bae436348-20261215T103955Z.sql.gz`; SHA-256 `eb9d2a656756624e29ca00ed6cd74177d7fd28c17348400eef99affcb4b31239`.
- Rotinas pausadas às 10:39:55 UTC, retomadas às 10:40:17 UTC.
- Ativação às 10:40:17 UTC. Container `healthy`, `/api/ready` verdadeiro; hosts de operador, loja, cliente e aliases antigos responderam HTTP 200. Site público respondeu 200, OpenAPI respondeu 200 e Supabase anônimo respondeu 401.
- **Observação:** 30 minutos, de 10:40:17 a 11:10:17 UTC; verificações contínuas passaram. Os cinco hosts permaneceram em HTTP 200, readiness permaneceu verdadeiro, as rotinas ficaram ativas e não houve erro novo nos logs consultados.
