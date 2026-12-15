# Release d8ed7b469d21

- **Tag / commit:** `release-d8ed7b469d21` / `d8ed7b469d21c03c0c8a01891be94ff3fa65c6b4` (`main`, PR #75).
- **Imagem:** `crediario-boletos:release-d8ed7b469d21`, digest `sha256:4834183bc6ac9d9d262bde9c945725b78ebc5690efdf7f4998cf3df26705e2ee`.
- **Base / rollback:** `c00bae43634840b3c00f0fd5fde68dd66f7f3ce4`; tag de rollback `crediario-boletos:rollback-pre-d8ed7b469d21`.
- **Pacote:** SHA-256 `cb3393c3b9340dc7c54dee2704df13d45e328f17ebde727e9eff75f021a256f3`; BUILD_ID `GyuqHvJ8NfHG62M5IOgMK`.
- **Migrations:** nenhuma.
- **Escopo:** adiciona Crédito > Fichas online no painel do operador. Fichas públicas novas e em atendimento ficam visíveis para operadores com permissão de crédito; a loja continua enviando a solicitação formal com as condições da venda.

## Validação

- `pnpm lint`, `pnpm typecheck` e `pnpm build` passaram; o build gerou 329 rotas, incluindo `/operador/fichas`.
- A candidata isolada passou nos logins e CSS dos hosts novos e legados, site público, portal do cliente e páginas de operador, loja e rua.
- O pré-check de produção passou: hosts de operador e loja novos e antigos HTTP 200; portal do cliente e site HTTP 200; OpenAPI HTTP 200; Supabase anônimo HTTP 401. `/operador/fichas` redireciona para autenticação sem sessão (HTTP 307).
- Sem migration e sem escrita de dados de negócio.

## Produção

- **Backup pré-release:** `/opt/crediario/backups/pre-d8ed7b469d21-20261215T140118Z.sql.gz`, checksum verificado pelo ativador.
- A imagem anterior foi arquivada e conferida em `rollback-image-6e7b37336932d3ee4e9e8112774329a54c37148d10e7da7e8866c8a8ddb70680.tar.gz`.
- Ativação às 14:01:43 UTC de 15/12/2026. O contêiner ficou `healthy`; `/api/ready` respondeu `{"ready":true}` e as rotas públicas foram verificadas novamente.
- Observação imediata aprovada. A janela contínua de 30 minutos não foi executada nesta rodada.