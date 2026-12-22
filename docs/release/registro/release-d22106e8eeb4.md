# Release d22106e8eeb4 — versão final

- **Commit e conteúdo:** SHA `d22106e8eeb4`, PR #169.
  - Correções dos testes de ponta a ponta do sandbox, usabilidade do Operador, da Loja e do Cliente, revisão de código e limpeza de lint.
  - Verificador `scripts/check-db-contract.mjs`.
- **Migration:** `202612220555_agreement_payment_method.sql`, que permite o estorno de parcela de acordo. Aplicada com backup `/opt/crediario/backups/pre-d22106e8eeb4-20261222T124307Z.sql.gz`.
- **Pacote:** montado na VPS de testes, Linux, no modo completo. O modo incremental foi recusado porque os aliases do Pino diferem dos pacotes montados no Windows.
  - O pacote completo fica em `/opt/credmais-sandbox/artifacts/candidate-d22106e8` para os próximos incrementais.
  - O `.dockerignore` do modo completo libera `Dockerfile` e `app/`.
- **Imagem:** `sha256:3e818391e4926303f8b99c7a5fab2df80a3e87ff93977f02f6d16506d72eb5f0`, por cópia sobre `release-1bceee92483e`, com BuildKit, sem compilar em produção.
- **Validação:** ver "Versão final — 22/12/2026" em `docs/SAUDE-PLATAFORMA.md`.
  - Contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 12:44 UTC, pelo agente.
  - Contêiner saudável.
  - Admin, site e cliente respondem 200.
  - A API anônima é recusada com 401.
- **Rollback:** `crediario-boletos:rollback-pre-d22106e8eeb4`. Banco pelo backup acima.
