# Release 502b620d851d

- SHA `502b620d851d` (PR #140: clientes por loja no operador e correção do "Exportar CSV", tela Financeiro › Recebimentos, quadro "Vencem nos próximos 7 dias" na Cobrança de hoje). Imagem `sha256:64367c2b17e0ea54a2c940eb84c4ffc5ab84507d9bfd0795b545e9b2ddcca07b`, incremental sobre `release-d1cfff49ce89`, BuildKit, com rótulo `coolify.managed=true`.
- Migrations: `202612200549_operator_customers_by_store.sql` e `202612200550_billing_upcoming_filter.sql`, ensaiadas com `BEGIN … ROLLBACK` em sessão de operador e aplicadas após o backup `pre-502b620d851d-20261220T140631Z.sql.gz`.
- Portão: lint, tipos, testes (1868/1868), SQL de cliente e cobrança no sandbox (34/34); contêiner isolado e `activate.sh --check` aprovados; produção 20/12/2026 14:07 UTC pelo agente.
- Rollback: `crediario-boletos:rollback-pre-502b620d851d`.
