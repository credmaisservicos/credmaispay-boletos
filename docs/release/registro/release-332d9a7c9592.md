# Release 332d9a7c9592

- SHA `332d9a7c9592` (PR #119: uma linha de `contract.accessed` por pessoa e venda a cada 10 minutos e fim do recarregamento da solicitação após 30 minutos; altura única de 28 px nos botões da loja no desktop; faixa do cartão do início legível). Imagem `sha256:91c459e2090ed2050a8cd500458b3c4af2e6325ac0982cbcd63968ff321e10f0`, incremental sobre `release-257fba79274a`, BuildKit.
- Migration: `202612180547_contract_access_audit_dedupe.sql`, ensaiada com `BEGIN ... ROLLBACK` e aplicada após o backup `pre-332d9a7c9592-20261218T143539Z.sql.gz`. Portão: lint, tipos, testes (1868/1868), SQL de contrato e auditoria no sandbox (15/15), capturas a 390 e 1600 px.
- Contêiner isolado e `activate.sh --check` aprovados; produção 18/12/2026 14:37 UTC pelo agente.
- A ativação falhou na primeira tentativa porque as tags `crediario-boletos:latest` e `rollback-pre-257fba79274a` tinham sumido da VPS; `latest` foi recriada no digest que estava rodando (`e201078c…`) antes de repetir.
- Rollback: `crediario-boletos:rollback-pre-332d9a7c9592`.
