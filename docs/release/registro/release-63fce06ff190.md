# Release 63fce06ff190

- SHA `63fce06ff190` (PR #144: filtro por período em Financeiro › Recebimentos). Imagem `sha256:76efcfcefc86db6f0cd20ec4831f2be08c32e7dcc32e39280b1511326dbdb6c7`, incremental sobre `release-1166d6e53a34`, BuildKit, com rótulo `coolify.managed=true`.
- Migration: `202612200551_receivables_period.sql`, ensaiada com `BEGIN … ROLLBACK` em sessão de operador e aplicada após o backup `pre-63fce06ff190-20261220T154732Z.sql.gz`.
- Portão: lint, tipos, testes (1872/1872), suíte SQL completa no sandbox (286/286); contêiner isolado e `activate.sh --check` aprovados; produção 20/12/2026 15:48 UTC pelo agente.
- Rollback: `crediario-boletos:rollback-pre-63fce06ff190`.
