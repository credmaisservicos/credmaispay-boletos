# Audit Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir os achados A-01–A-13 da auditoria Etapa A com regressões automatizadas, preservando RLS, decisão humana de crédito e o fluxo Asaas.

**Architecture:** Centralizar a autorização que hoje está somente em actions em policies/RPCs `SECURITY DEFINER`; corrigir os workers para diferenciar erro, pendência e revisão; reduzir o privilégio do CI. As mudanças SQL entram em uma migration única posterior às migrations atuais, e os fluxos TypeScript ganham testes de comportamento com doubles já usados pelo projeto.

**Tech Stack:** Next.js 16.4.3, TypeScript, Node test runner, Supabase/Postgres/RLS, GitHub Actions, pnpm.

**Spec:** `docs/auditoria/2026-11-15-271af39d9bf0b46455bfacdfb5aa9d91730c1a54/04_ACHADOS.md` e `07_PLANO_DE_CORRECAO.md`.

## Global Constraints

- Não usar produção, não fazer deploy/push e não aplicar migration em produção.
- Toda tabela/policy nova deve respeitar isolamento por unidade e `private.current_store_id()`.
- Toda action/rota deve revalidar papel/capacidade no servidor; não confiar no navegador.
- A decisão de crédito continua humana; IA não recusa nem bloqueia.
- Asaas continua sendo o único provedor financeiro.
- Valores continuam em centavos inteiros e taxas em basis points.
- Não adicionar dependência sem necessidade.

## Review Focus

- A política de Storage precisa distinguir arquivo temporário não registrado de documento registrado mesmo com outra unidade ativa; cobrir select/delete multiunidade na migration/teste SQL.
- Escrita direta via PostgREST não pode ampliar as capabilities da equipe; cobrir funcionário sem `clientes` e caixa sem `vender`.
- Um segundo recebimento não pode ser confundido com retry idempotente; cobrir evento novo após baixa existente.
- Limites dos workers devem ser aplicados depois do filtro de pendência e antes do custo externo; cobrir head-of-line e estados `submitted`/`in_review`.
- Falha de ambiente/serviço não pode virar sucesso financeiro; cobrir erro de RPC, emissão e heartbeat.

### Task 1: Regressions first

**Files:**
- Modify: `tests/asaas-webhook.test.mjs`
- Modify: `tests/asaas-boleto.test.mjs`
- Create: `tests/audit-remediations.test.mjs`
- Create: `tests/db/audit-remediations.sql`

**Interfaces:** Tests pin the desired webhook outcomes, boleto error counters, migration policies/functions, worker queue filtering, MFA-before-invite ordering, and CI permissions. No production code changes before these tests are observed failing.

- [ ] Add a webhook test proving `PAYMENT_CHARGEBACK_REQUESTED` calls review and returns `operator_review` for a tracked operation.
- [ ] Add a webhook test proving `already_paid` is sent to review rather than accepted as a successful settlement.
- [ ] Add a boleto worker test proving RPC selection errors increment `failed`.
- [ ] Add source/migration assertions for the new private Storage registration helper, capability-guarded customer policies, guarded `submit_application`, capacity snapshot inputs, queue RPCs, MFA gate, and `contents: read` workflows.
- [ ] Add isolated SQL cases for Storage, customers, resubmission visibility, duplicate payment review, capacity snapshot versioning, and worker queue state filtering.
- [ ] Run the selected tests and confirm each new test fails for the intended missing behavior.

### Task 2: SQL authorization and financial invariants

**Files:**
- Create: `supabase/migrations/202611150193_audit_remediations.sql`
- Modify: `src/app/api/webhooks/asaas/route.ts`

**Interfaces:** Migration preserves existing public function signatures and grants. The webhook continues returning JSON/503/409 using current route contracts.

- [ ] Add `private.application_document_registered(text)` as a locked-down `SECURITY DEFINER` helper and recreate Storage select/delete policies to consult it outside active-unit RLS.
- [ ] Recreate `customers` insert/update policies so operators or staff with the corresponding `vender`/`clientes` capability can write, while retaining current-unit and ownership checks.
- [ ] Move the existing `public.submit_application(uuid,jsonb)` implementation to `private`, create a public wrapper that checks active-unit visibility and `store_can('vender')`, and preserve the existing body/grants.
- [ ] Recreate `public.save_capacity_snapshot` comparison to include `surplus` and `result` without changing its signature.
- [ ] Make `record_provider_payment`/the webhook classify a new `already_paid` provider event as operator review while preserving internal manual-payment semantics.
- [ ] Run migration text tests and typecheck; run SQL tests only against an isolated database if available.

### Task 3: Boleto recovery and worker correctness

**Files:**
- Modify: `src/lib/bank/boleto-charge.ts`
- Modify: `supabase/migrations/202611150193_audit_remediations.sql`
- Modify: `tests/asaas-boleto.test.mjs`

**Interfaces:** `issueBoleto(client, kind, id, today?)` keeps the first three arguments compatible and uses Brazil date as default. `syncCarnetBoletos(today)` keeps its return shape.

- [ ] Propagate selection and persistence errors from all boleto RPCs into `failed` and do not return a false healthy count.
- [ ] Include open installments/agreements whose original due date is past, issue them with a safe current-or-original due date, and retain the contractual amount/late-charge policy.
- [ ] Add overdue and RPC-error tests, then run the focused boleto suite.

### Task 4: AI queue fairness and claims

**Files:**
- Modify: `src/app/api/cron/analise-ia/route.ts`
- Modify: `src/lib/ai/statement-extraction.ts`
- Modify: `supabase/migrations/202611150193_audit_remediations.sql`
- Modify: `tests/audit-remediations.test.mjs`

**Interfaces:** Add service-role-only SQL queue functions returning bounded rows. The route still returns `{ ok, reviewed, approved, failed, statements, usage }`; statement extraction still returns `{ read, failed }`.

- [ ] Add a service-role queue for AI opinions that filters absent reviews before the limit and includes the explicitly supported application states.
- [ ] Add a short-lived claim table/function for AI opinions so concurrent crons cannot pay twice; stale claims expire for retry.
- [ ] Use the queue RPC and claim result in the opinion cron.
- [ ] Add a statement extraction queue that filters pending/retryable documents before the limit; keep the existing document claim as the final concurrency guard.
- [ ] Verify no automatic rejection/blocking is introduced and run focused worker tests.

### Task 5: MFA gate and CI least privilege

**Files:**
- Modify: `src/app/actions/operator-team.ts`
- Modify: `src/app/actions/applications.ts`
- Modify: `.github/workflows/docker.yml`
- Modify: `.github/workflows/vision.yml`
- Modify: `tests/audit-remediations.test.mjs`

**Interfaces:** Invite actions retain current redirect/state messages. CI retains image build/push and artifact publication, but build jobs no longer have repository content write permission.

- [ ] Check `operator_mfa_required` through the authenticated session client before creating an admin client or sending an invite in both invite actions.
- [ ] Remove fallback draft-release steps that require `contents: write`; set workflow-level permission to `contents: read` and keep only the package permission needed for image push.
- [ ] Add source/workflow assertions and focused action tests.

### Task 6: Documentation and final verification

**Files:**
- Modify: `PRODUCT.md`
- Modify: `docs/operacao-visao.md`
- Modify: audit `STATUS.json`, `04_ACHADOS.json`, `05_TESTES_E_EVIDENCIAS.md`

- [ ] Reconcile queue and vision resource limits with current implementation/configuration.
- [ ] Run lint, typecheck, focused tests, full test command, and build.
- [ ] Review `git diff --check`, changed files, migration ordering, generated types, and absence of secrets.
- [ ] Update audit status only with results actually observed; leave SQL/browser blockers explicit if still unavailable.
