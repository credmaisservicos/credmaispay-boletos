# Release 482f34a2871f

- Tag e SHA: `crediario-boletos:release-482f34a2871f`, `482f34a2871fd2dfcf7e61519cfb8fbadc6d9c1f` (PR #101: Crédito e Cobrança em formato ERP, com faixa de ações e coluna de filtros).
- Imagem: `sha256:c8b07ef62a65cee2782f827cb200005ceb69107491ba8476d905d6d05b889623`, pacote incremental sobre `release-41564e9125e7` (`sha256:52073ac8…`), montado com BuildKit.
- Migrations: nenhuma.
- Portão local: `pnpm lint`, `pnpm typecheck`, `pnpm test` (1862/1862). Conferência visual no navegador (Solicitações, Fila de análise, Parcelas e boletos, Parcelas vencidas, Cobrança de hoje, ficha da proposta).
- Contêiner isolado: `verify-candidate.sh` aprovado.
- Produção: 17/12/2026 10:55 UTC, pelo agente (autorização contínua). `activate.sh --check` e ativação aprovados.
- Rollback: `crediario-boletos:rollback-pre-482f34a2871f` (imagem `41564e9125e7`).
- Observação: a base do pacote incremental (`--base`) precisa ser a revisão ativa; a ativação recusa outra base.
