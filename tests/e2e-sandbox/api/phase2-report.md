# Fase 2 — sandbox `c76fe912`

Execução em `ssh credmais-sandbox-dev`, checkout `/opt/credmais-sandbox/app`, com `flock /opt/credmais-sandbox/check.lock`. Nenhum segredo, senha, token ou código MFA foi incluído neste relatório.

## SQL oficial

- `538 migrations applied`.
- `287/287 SQL test files passed · 517s`.
- Executor: `PG_BIN=/usr/lib/postgresql/16/bin PG_MODULES=/opt/credmais-sandbox/tools/node_modules node scripts/run-sql-tests-local.mjs`, o executor descartável documentado no README da VPS (PostgreSQL nativo isolado, rollback por fixture).

## HTTP

Resultado final: `39/39 checks ok` após configurar `private.store_api_runtime.environment='test'`. A chave de parceiro de teste foi criada pelo fluxo do sandbox e removida no `finally`.

### API de parceiros

Os 13 checks que anteriormente retornavam `503` passaram após a configuração do ambiente `test`, incluindo autenticação, validação, idempotência, códigos HTTP, formato, paginação e isolamento entre lojas. Durante o reteste, os checks foram alinhados aos contratos existentes: a listagem de produtos usa `/catalogo`, e a consulta individual de cliente valida o formato público sem CPF, conforme o OpenAPI.

### BLOCKED — saúde do cron com canais não configurados

- Módulo/role: `src/app/api/cron/saude`, token de cron do sandbox.
- Passos: POST com `Authorization: Bearer` válido e linha de backup `ok <timestamp>`.
- Esperado: token aceito e saúde operacional; atual: token aceito, `503`, corpo resumido `{"ok":false,"problems":4,"alerted":false}`.
- Classificação: `BLOCKED` pelos canais/integrações não configurados no sandbox; a autenticação do cron passou. Os cron jobs sem token retornaram `401` em todas as 13 rotas testadas.

### Portal do cliente

Passou: link criado via RPC, token inválido `400`, sem sessão `401`, link válido abre cookie, exportação do próprio CPF `200` e replay do link `401`. O `finally` fez logout e removeu os registros temporários.

### Webhooks

Passou: webhook Asaas sem configuração/assinatura foi `503` (aceitável para integração desligada) e webhook Auth SMS com assinatura inválida foi `401`.
