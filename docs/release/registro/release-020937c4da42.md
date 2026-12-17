# Release 020937c4da42

- Tag e SHA: `crediario-boletos:release-020937c4da42`, `020937c4da42` (PR #105: pops animados de resultado e diálogos de confirmação animados; visual ERP no app do cliente).
- Imagem: `sha256:2ab1259dea51309eeacf6fd893a2d895e8a67ee098f646d7c2279508251e82cd`, pacote incremental sobre `release-a9fba84667b3`, montado com BuildKit.
- Migrations: nenhuma.
- Portão local: `pnpm lint`, `pnpm typecheck`, `pnpm test` (1863/1863). Conferência visual (pop de sucesso e de erro em Solicitações).
- Contêiner isolado e `activate.sh --check` aprovados; produção ativada em 17/12/2026 11:15 UTC pelo agente.
- Rollback: `crediario-boletos:rollback-pre-020937c4da42` (imagem `a9fba84667b3`).
