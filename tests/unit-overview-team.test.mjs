import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SUMMARY_DEFINITIONS, parseDay, quickPeriods, readSummaryFilters, saoPauloDay, summaryHref, summaryTotals } from "../src/lib/store/units-summary.mjs";
import { INSTALLMENTS_NOTE, advanceProgress, advanceSteps } from "../src/lib/store/advance-progress.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const UNIT = "11111111-1111-4111-8111-111111111111";

test("o dia do resumo é o de Brasília, mesmo quando em UTC já virou o dia", () => {
  assert.equal(saoPauloDay(new Date("2026-11-14T02:30:00Z")), "2026-11-13");
  assert.equal(saoPauloDay(new Date("2026-11-14T03:00:00Z")), "2026-11-14");
});

test("período padrão é o mês até hoje; atalhos cobrem virada de ano", () => {
  const now = new Date("2026-11-13T15:00:00Z");
  assert.deepEqual(readSummaryFilters({}, now), { unit: null, from: "2026-11-01", to: "2026-11-13", today: "2026-11-13", invalid: null });
  const january = quickPeriods("2027-01-10");
  assert.deepEqual(january.map((item) => [item.key, item.from, item.to]), [["mes", "2027-01-01", "2027-01-10"], ["anterior", "2026-12-01", "2026-12-31"], ["30d", "2026-12-12", "2027-01-10"]]);
  assert.equal(quickPeriods("2026-03-05")[1].to, "2026-02-28");
});

test("filtros da URL: dias reais, ordem, limite de cinco anos e unidade só como uuid; erro avisa em vez de sumir", () => {
  const now = new Date("2026-11-13T15:00:00Z");
  assert.equal(parseDay("2026-02-30"), null);
  assert.equal(parseDay("2026-02-28"), "2026-02-28");
  assert.equal(parseDay("2026-1-5"), null);
  const ok = readSummaryFilters({ de: "2026-10-01", ate: "2026-10-31", unidade: UNIT.toUpperCase() }, now);
  assert.deepEqual([ok.from, ok.to, ok.unit, ok.invalid], ["2026-10-01", "2026-10-31", UNIT, null]);
  for (const bad of [{ de: "2026-02-30", ate: "2026-03-01" }, { de: "x" }, { de: "2026-11-10", ate: "2026-11-01" }, { de: "2010-01-01", ate: "2026-11-01" }]) {
    const result = readSummaryFilters(bad, now);
    assert.ok(result.invalid, JSON.stringify(bad));
    assert.deepEqual([result.from, result.to], ["2026-11-01", "2026-11-13"]);
  }
  assert.equal(readSummaryFilters({ unidade: "1; drop table stores" }, now).unit, null);
  assert.equal(readSummaryFilters({ de: "2026-11-01" }, now).to, "2026-11-13");
  assert.deepEqual(readSummaryFilters({ ate: "2026-11-30" }, now).from, "2026-11-01");
});

test("os links mantêm unidade e período", () => {
  const filters = readSummaryFilters({ unidade: UNIT, de: "2026-10-01", ate: "2026-10-31" });
  assert.equal(summaryHref(filters), `/unidades/resumo?unidade=${UNIT}&de=2026-10-01&ate=2026-10-31`);
  assert.equal(summaryHref(filters, { unit: null, from: "2026-09-01" }), "/unidades/resumo?de=2026-09-01&ate=2026-10-31");
});

test("a soma das unidades em centavos é exata, com vendas acima de mil por unidade", () => {
  const rows = [
    { sales_count: 1206, sales_cents: 1206 * 10_001, applications_waiting: 3, advances_open_count: 3, advances_open_cents: 2850, advances_completed_count: 2, advances_completed_cents: 1900 },
    { sales_count: 2, sales_cents: 19_999, applications_waiting: 1, advances_open_count: 1, advances_open_cents: 1900 },
  ];
  const totals = summaryTotals(rows);
  assert.equal(totals.sales_count, 1208);
  assert.equal(totals.sales_cents, 1206 * 10_001 + 19_999);
  assert.equal(totals.advances_open_cents, 4750);
  assert.equal(totals.advances_review_count, 0);
  assert.ok(Object.values(SUMMARY_DEFINITIONS).every((text) => text.length > 30));
});

test("antecipação: cada situação vem dos registros e nunca de parcelas pagas", () => {
  const sale = { status: "active", entry_cents: 5000, entry_status: "pending" };
  const keyOf = (input) => advanceProgress(input).key;
  assert.equal(keyOf({ sale: null }), "no-sale");
  assert.equal(keyOf({ sale: { ...sale, status: "cancelled" } }), "sale-cancelled");
  assert.equal(keyOf({ sale, contract: null }), "no-contract");
  assert.equal(keyOf({ sale, contract: { status: "cancelled" } }), "no-contract");
  assert.equal(keyOf({ sale, contract: { status: "pending" } }), "awaiting-accept");
  assert.equal(keyOf({ sale, contract: { status: "accepted" } }), "entry-pending");
  const storeRemittance = advanceProgress({ sale: { ...sale, entry_charge_method: "store_pix" }, contract: { status: "accepted" } });
  assert.equal(storeRemittance.situation, "Aguardando o envio da entrada");
  assert.equal(storeRemittance.next, "Envie a entrada à CredCompras por Pix.");
  assert.equal(keyOf({ sale: { ...sale, entry_cents: 0, entry_status: "not_required" }, contract: { status: "accepted" } }), "ready");
  assert.equal(keyOf({ sale: { ...sale, entry_status: "paid" }, contract: { status: "accepted" } }), "ready");
  assert.equal(keyOf({ payout: { status: "awaiting_approval" } }), "approval");
  assert.equal(keyOf({ payout: { status: "awaiting_approval" }, hasPayoutAccount: false }), "approval-no-account");
  assert.equal(keyOf({ payout: { status: "pending" } }), "released");
  assert.equal(keyOf({ payout: { status: "processing" } }), "processing");
  assert.equal(keyOf({ payout: { status: "completed" } }), "completed");
  assert.equal(keyOf({ payout: { status: "failed" } }), "review");
  assert.equal(keyOf({ payout: { status: "cancelled" } }), "cancelled");
  // A sale with an accepted contract and no entry never waits for installments: the only missing piece is the advance itself.
  const all = ["no-sale", "sale-cancelled", "no-contract", "awaiting-accept", "entry-pending", "ready", "approval", "approval-no-account", "released", "processing", "completed", "review", "cancelled"];
  for (const key of all) assert.ok(!/parcela/i.test(JSON.stringify(advanceProgress({ sale: { ...sale, entry_cents: 0, entry_status: "not_required" }, contract: { status: "accepted" }, payout: key === "ready" ? null : { status: "awaiting_approval" } }))), key);
  assert.match(INSTALLMENTS_NOTE, /não atrasam/);
});

test("linha do tempo da venda: só mostra entrada quando existe e não promete saldo", () => {
  const withEntry = advanceSteps({ sale: { status: "active", entry_cents: 100, entry_status: "paid" }, contract: { status: "accepted" }, payout: { status: "pending", approved_at: "2026-11-01T00:00:00Z" } });
  assert.deepEqual(withEntry.map((step) => [step.key, step.done]), [["contract", true], ["entry", true], ["approval", true], ["transfer", false]]);
  const storeEntry = advanceSteps({ sale: { status: "active", entry_cents: 100, entry_status: "pending", entry_charge_method: "store_pix" }, contract: { status: "accepted" }, payout: null });
  assert.equal(storeEntry.find((step) => step.key === "entry").label, "Envio da entrada à CredCompras");
  const noEntry = advanceSteps({ sale: { status: "active", entry_cents: 0, entry_status: "not_required" }, contract: { status: "pending" }, payout: null });
  assert.deepEqual(noEntry.map((step) => step.key), ["contract", "approval", "transfer"]);
  assert.equal(advanceSteps({ sale: { status: "cancelled", entry_cents: 0 }, contract: null, payout: { status: "cancelled" } }).at(-1).label, "Cancelada");
});

test("envio da entrada da loja não vira cobrança ou lembrete para o cliente", () => {
  const detail = read("src/app/loja/solicitacoes/[id]/page.tsx");
  assert.match(detail, /sale\.entry_charge_method !== "store_pix"/);
  assert.match(detail, /storeSaleStep\(/);
  assert.match(read("src/lib/workflow/store-sale.ts"), /Envio da entrada pendente/);
  assert.match(detail, /Este código é da loja para a CredCompras; não o envie ao cliente/);
  const tutorial = read("src/lib/store/tutorial.ts");
  assert.match(tutorial, /já pagou em dinheiro à loja, acompanhe o envio da entrada à CredCompras/);
});

test("migration: funções novas com search_path vazio, anônimo sem execução, autorização explícita e sem tocar user_memberships.active", () => {
  const sql = read("supabase/migrations/202611130189_unit_overview_team.sql");
  const functions = [...sql.matchAll(/create function ((?:public|private)\.\w+)\(/g)].map((match) => match[1]);
  assert.deepEqual(functions.sort(), ["private.administered_units", "private.assert_unit_admin", "private.unit_staff_role", "public.grant_unit_staff_access", "public.owner_units_summary", "public.revoke_unit_staff_access", "public.set_unit_staff_profile", "public.unit_staff_scope", "public.unit_team_candidates"]);
  for (const name of functions) {
    assert.match(sql, new RegExp(`revoke all on function ${name.replace(".", "\\.")}\\([^)]*\\) from public, anon`), `${name} sem revoke`);
  }
  assert.equal((sql.match(/security definer set search_path = ''/g) ?? []).length, functions.length);
  assert.ok(!/set active|\.active\s*=\s*(false|true)/.test(sql.replace(/--.*$/gm, "")), "não pode ligar/desligar a conta global");
  assert.ok(!/create policy|alter policy|grant select on/.test(sql), "nenhuma política ampliada");
  // The mutating team functions authorize the actor, the unit of the request, and never accept admin/operator roles.
  for (const name of ["grant_unit_staff_access", "set_unit_staff_profile", "revoke_unit_staff_access"]) assert.match(sql.slice(sql.indexOf(`function public.${name}`)), /perform private\.assert_unit_admin\(p_store_id\)/);
  assert.match(sql, /values \(p_user_id, p_store_id, 'store_staff'/);
  assert.match(sql, /for update/);
  assert.match(sql, /America\/Sao_Paulo/);
});

test("somente o administrador direto pode alterar a equipe de uma unidade vinculada", () => {
  const migration = read("supabase/migrations/202611210226_primary_store_team_admin.sql");
  assert.match(migration, /create function private\.assert_primary_unit_admin\(\)/i);
  const mutators = ["assign_store_staff", "set_store_staff_active", "set_store_staff_profile", "set_store_staff_permissions", "set_member_display_name", "grant_unit_staff_access", "set_unit_staff_profile", "revoke_unit_staff_access"];
  for (const name of mutators) {
    const fn = migration.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`, "i"))?.[0] ?? "";
    assert.match(fn, /assert_primary_unit_admin\(/i, `${name} deve exigir vínculo primário direto`);
  }
  const endSessions = migration.match(/create or replace function public\.end_user_sessions\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(endSessions, /assert_primary_unit_admin\(/i);
  assert.match(migration, /exists\s*\([\s\S]*?from public\.user_memberships m[\s\S]*?m\.store_id\s*=\s*\(select private\.current_store_id\(\)\)[\s\S]*?m\.role\s*=\s*'store_admin'/i);
  const visibility = migration.match(/create or replace function public\.set_staff_visibility\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(visibility, /assert_primary_unit_admin\(/i);
});

test("atribuição concorrente a outra loja não registra uma associação que não foi criada", () => {
  const migration = read("supabase/migrations/202611210226_primary_store_team_admin.sql");
  const assign = migration.match(/create or replace function public\.assign_store_staff\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(assign, /on conflict\s*\(user_id\)\s*do update set active\s*=\s*true\s*where user_memberships\.store_id\s*=\s*excluded\.store_id\s*and user_memberships\.role\s*=\s*'store_staff'/i);
  assert.match(assign, /if not found then raise exception 'user belongs to another store or role'/i);
  assert.ok(assign.indexOf("if not found then raise exception") < assign.indexOf("'store.member_assigned'"), "não auditar uma atribuição rejeitada");
});

test("ações da equipe usam a unidade do vínculo do servidor, nunca uma enviada pelo navegador", () => {
  const actions = read("src/app/actions/team.ts");
  assert.match(actions, /async function requireStoreAdmin\(\)[\s\S]*?from\("user_memberships"\)[\s\S]*?eq\("store_id", context\.membership\.store_id\)/);
  const block = actions.slice(actions.indexOf("export async function grantUnitStaff"), actions.indexOf("/** Store admin signs a member"));
  assert.ok(!/formData\.get\("store/.test(block) && !/field\(formData, "store/.test(block));
  assert.equal((block.match(/p_store_id: context\.membership!\.store_id!/g) ?? []).length, 3);
  assert.equal((block.match(/await requireStoreAdmin\(\)/g) ?? []).length, 3);
  assert.match(block, /userId\.data === context\.user\.id/);
});

test("tela da equipe: sem busca global, remover não promete o que revoga e Desativar avisa quando é conta inteira", () => {
  const page = read("src/app/loja/equipe/page.tsx");
  assert.match(page, /unit_team_candidates/);
  assert.match(page, /unit_staff_scope/);
  assert.match(page, /Remover desta unidade/);
  assert.match(page, /Bloqueia a conta inteira na hora/);
  assert.ok(!/auth\.admin\.listUsers|listUsers/.test(page));
  // Remover only for staff, never for administrators that arrive through a link.
  assert.match(page, /isLinked && member\.role === "store_staff"/);
});

test("resumo: o banco decide as unidades, o navegador só manda período e filtro", () => {
  const page = read("src/app/unidades/resumo/page.tsx");
  assert.match(page, /owner_units_summary/);
  assert.match(page, /administered\.some\(\(item\) => item\.store_id === filters\.unit\)/);
  assert.match(page, /Os números não foram zerados/);
  assert.match(page, /acesso restrito|Acesso restrito/i);
  assert.ok(!/\.from\("(sales|store_payouts|applications)"\)/.test(page), "agregação não pode somar lista limitada no servidor");
  assert.match(read("src/app/unidades/page.tsx"), /\/unidades\/resumo/);
});

test("nova unidade: só nome e CPF do responsável são sugeridos; rascunho e digitado vencem; falha avisa", () => {
  const page = read("src/app/unidades/nova/page.tsx");
  assert.match(page, /select\("name, responsible_name, responsible_cpf"\)/);
  assert.ok(!/address|cnpj|phone|payout|terms/.test(page.slice(page.indexOf("const prefill"), page.indexOf("return <main"))), "nada além do responsável");
  const form = read("src/components/store-registration-form.tsx");
  assert.match(form, /const values = \{ \.\.\.prefill, \.\.\.initial, \.\.\.\(state\.values \?\? \{\}\) \}/);
  assert.match(form, /if \(!value && prefill\[key as keyof RegistrationValues\]\) continue;/);
  assert.match(form, /prefillFailed/);
  assert.match(form, /os termos só valem depois do seu aceite/);
  assert.ok(!/name="terms"[^>]*checked|defaultChecked/.test(form.slice(form.indexOf('name="terms"') - 40, form.indexOf('name="terms"') + 200)));
});

test("financeiro: antecipação separada da cobrança do cliente, com valor previsto e sem saldo inventado", () => {
  const payouts = read("src/app/loja/repasses/page.tsx");
  assert.match(payouts, /PayoutNext/);
  assert.match(payouts, /Considere disponível o valor confirmado na conta/);
  assert.ok(!/todas as parcelas pagas/i.test(payouts));
  const card = read("src/components/store/advance-card.tsx");
  assert.match(card, /Valor previsto/);
  assert.match(card, /Não depende de o cliente pagar todas as parcelas/);
  const detail = read("src/app/loja/solicitacoes/[id]/page.tsx");
  assert.match(detail, /<AdvanceCard/);
  assert.match(detail, /storeCan\(membership, "repasses_ler"\)/);
});
