# Checks HTTP da API e dos workers

Estes checks são da fase 2 e devem ser executados somente depois de o coordenador anunciar `SANDBOX READY <sha>`. Eles não usam produção, não gravam credenciais e removem a chave de parceiro, o link de cliente e os registros QA criados durante a execução.

Execute dentro da VPS, nunca no Windows:

```bash
cd /opt/credmais-sandbox/current
set -a
. /opt/credmais-sandbox/private/app.env
. /opt/credmais-sandbox/private/supabase.env
set +a
export SANDBOX_BASE_URL=http://127.0.0.1:3100
export SANDBOX_API_URL=http://127.0.0.1:54321
export SANDBOX_ANON_KEY="$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
export SANDBOX_SERVICE_KEY="$SUPABASE_SECRET_KEY"
node tests/e2e-sandbox/api/http-checks.mjs
```

O script lê `/opt/credmais-sandbox/private/accounts.json` em runtime para autenticar o responsável da loja e confirma o MFA pelo `sandbox_ops.sms_outbox`; nenhum valor sensível é impresso. `SANDBOX_STORE_ID` é opcional: sem ele, usa a primeira unidade ativa do responsável. A prova de isolamento requer que exista uma segunda loja no banco de sandbox.

Critérios cobertos: autenticação e `application/problem+json` da API de parceiros; valores em centavos; validação de query, corpo, base legal e escopo; idempotência e conflito; paginação e consultas por SKU/CPF; isolamento entre lojas; criação e revogação de chave; sessão, exportação e uso único do link do cliente; rejeição de cron e webhooks sem token/assinatura.

## SQL oficial

Depois do mesmo anúncio `SANDBOX READY`, a suíte oficial deve rodar no banco descartável da VPS, conforme `deploy/sandbox/README.md`:

```bash
cd /opt/credmais-sandbox/app
bash scripts/run-sql-tests.sh
```

Não aponte `DATABASE_URL` para o banco persistente nem para produção. O `check.sh` do sandbox já configura o PostgreSQL descartável; se for executar diretamente, use somente a URL descartável fornecida pelo ambiente do sandbox.
