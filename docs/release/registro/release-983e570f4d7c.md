# Release 983e570f4d7c

- **Commit e conteúdo:** SHA `983e570f4d7c`, PR #204. Análise em sequência no formato escolhido pelo administrador (opção C): ficha à esquerda, documento à direita e decisão numa barra fixa no rodapé; checklist e histórico do CPF na coluna da ficha; avisos do formulário de decisão ficam no formulário (`data-no-pop`).
- **Migrations:** nenhuma.
- **Imagem:** `sha256:1619320dd95cd374c459c2930304a39e2c720c78cf749b8635b93d61f3a7df60`, incremental sobre `release-ecad76ea3b2c`.
- **Validação:** lint sem erros, tipos e 1936/1936 testes na VPS de testes; capturas 1366 e 1920 nos estados aprovar, pedir info e recusar. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 24/12/2026 às 16:22 UTC, pelo agente. Admin, loja e site HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-983e570f4d7c`.
- **Também em 24/12 (configuração, sem release):** a pedido do administrador, `platform_settings.contract_identity_required` foi desligado e os 2 contratos pendentes deixaram de exigir identidade, com eventos em `audit_events` (`settings.contract_identity_required_changed`, `contract.identity_requirement_removed`). Evidências de identidade já enviadas foram mantidas.
