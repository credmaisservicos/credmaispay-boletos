# Candidato de release a4a83ab98279

## Artefato

- Commit integrado à `main`: `a4a83ab982796e9ae7b883eb9153c2405b2642cd`.
- Imagem candidata: `crediario-boletos:release-a4a83ab98279` (`sha256:f288837cb6081834b9085a90419ea96c875e9f9eaeb59c22863eb2844834d249`).
- Baseline de aplicação e runtime: `03370f8cd7f1fe49647116613c14374999671475`.
- Candidato anterior no staging: `73d696dd9f50f4f74d53b6ec32379405c3d7f135`.
- `BUILD_ID`: `-3kfArv91iJ8-E_z_RIPH`.
- SHA-256 de `app.tar.gz`: `c595d51a9894c69bf0b7001a28a87ac99839ef2a7c0a0df960e02455c168a0ac`.
- Migrations `202612040535_store_company_contacts.sql` e `202612040536_remove_whatsapp_sender.sql` conferidas e já aplicadas no staging; a execução criou e conferiu o backup `/opt/crediario-staging/backups/pre-a4a83ab98279-20261205T205930Z.sql.gz`.

## Verificações

- `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` (1.816 aprovados) e `pnpm.cmd build`: aprovados.
- `verify-candidate.sh`: aprovado; os hosts de operador e loja, as prévias de operador/loja/rua e o CSS responderam HTTP 200.
- Ativado no staging em 2026-12-05 às 21:01 UTC. Imagem saudável, `/api/ready` retornou `{"ready":true}` e as rotinas foram retomadas.
- Smoke em staging: 39/39.
- Fluxos E2E em staging: todos os grupos executados passaram, exceto o limite de desempenho. O grupo 24 ficou em 11/12: `/loja` respondeu em 631 ms, acima do limite de 450 ms. Os dados de QA foram removidos.
- O teste do link de demonstração pulou dois casos por o staging usar um único host; o teste de bureau pulou sem chave sandbox; a visão de identidade pulou sem fixtures.
- Captura visual local em modo de demonstração: painel da loja conferido em desktop (1920 px) e celular (390 px).

## Estado e pendências

- **Homologação não aprovada**: não criar `staging-smoke-verified.txt` e não ativar este release em produção até passar o limite de velocidade.
- A produção permaneceu na imagem `sha256:14d1c76335c962846908548aab8d0ba9b8b2051a4de5c43c8d7de7aa5504123e`; `/api/ready` continuou retornando `{"ready":true}`.
- Repetir a medição de desempenho quando a carga do VPS estiver normal. Depois de aprovada a homologação, seguir o procedimento de backup, migrations e ativação de produção.
