import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { ACTIVE_UNIT_HEADER, parseUnitId, requestedUnit, unitState, withUnitHeader } from "../src/lib/store/active-unit.mjs";
import * as unitScope from "../src/lib/store/active-unit.mjs";
import { switcherUnits, unitPlace, unitStatus } from "../src/lib/store/units.mjs";
import { readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("só um uuid vira unidade pedida; o cabeçalho da aba vence o cookie", () => {
  assert.equal(parseUnitId(A.toUpperCase()), A);
  for (const bad of [null, undefined, "", "abc", `${A}x`, "1; drop table stores", `${A}\n`]) assert.equal(parseUnitId(bad), bad === `${A}\n` ? A : null);
  assert.equal(requestedUnit({ header: B, cookie: A }), B);
  assert.equal(requestedUnit({ header: "lixo", cookie: A }), "invalid");
  assert.equal(requestedUnit({ header: null, cookie: null }), null);
});

test("duas abas: trocar em uma não muda a unidade da outra", () => {
  // The cookie is shared by the browser; each tab names its own unit in every request.
  let cookie = A;
  const tabA = { rendered: A }, tabB = { rendered: A };
  const serverUnit = (tab) => requestedUnit({ header: tab.rendered, cookie });
  assert.equal(serverUnit(tabA), A);
  // Tab B switches to unit B (cookie and its own page move).
  cookie = B; tabB.rendered = B;
  // A form submitted from tab A (still showing unit A) must still act on A.
  assert.equal(serverUnit(tabA), A);
  assert.equal(serverUnit(tabB), B);
  // A fresh load without the header (typed address, download link) follows the cookie, which the focused tab keeps.
  assert.equal(requestedUnit({ header: null, cookie }), B);
});

test("várias unidades sem escolha vão para a tela de escolha; conta de uma unidade não", () => {
  assert.deepEqual(unitState({ requested: null, row: { store_id: A, units: 3 } }), { selected: false, multi: true, needsChoice: true });
  assert.deepEqual(unitState({ requested: B, row: { store_id: B, units: 3 } }), { selected: true, multi: true, needsChoice: false });
  // The unit named by the cookie or tab is no longer usable: the database returns no unit and the user must choose.
  assert.deepEqual(unitState({ requested: B, row: { store_id: null, units: 2 } }), { selected: false, multi: true, needsChoice: true });
  assert.deepEqual(unitState({ requested: null, row: { store_id: A, units: 1 } }), { selected: false, multi: false, needsChoice: false });
  assert.deepEqual(unitState({ requested: B, row: { store_id: null, units: 1 } }), { selected: false, multi: false, needsChoice: true });
});

test("o cabeçalho da unidade não sobrescreve um já definido", () => {
  assert.equal(withUnitHeader({ accept: "x" }, A).get(ACTIVE_UNIT_HEADER), A);
  assert.equal(withUnitHeader({ [ACTIVE_UNIT_HEADER]: B }, A).get(ACTIVE_UNIT_HEADER), B);
  assert.equal(withUnitHeader(undefined, null).has(ACTIVE_UNIT_HEADER), false);
});

test("downloads resolvem a unidade explícita sem depender do cookie compartilhado", () => {
  const csv = new URL(`https://example.test/loja/repasses/ofx?unidade=${A}`);
  assert.equal(unitScope.storeDownloadHeaders(csv, {}).get(ACTIVE_UNIT_HEADER), A);
  assert.equal(unitScope.storeDownloadHeaders(csv, { [ACTIVE_UNIT_HEADER]: B }).get(ACTIVE_UNIT_HEADER), B);
  csv.searchParams.append("unidade", B);
  assert.equal(unitScope.storeDownloadHeaders(csv, {}).get(ACTIVE_UNIT_HEADER), "invalid");
  const pdf = new URL(`https://example.test/api/consultas/${A}/pdf`);
  const unscoped = unitScope.storeDownloadHeaders(pdf, {});
  assert.equal(unscoped.get(unitScope.STORE_DOWNLOAD_HEADER), "1");
  const storeTermsPdf = new URL(`https://example.test/api/contratos-loja/${A}?unidade=${B}`);
  const termsHeaders = unitScope.storeDownloadHeaders(storeTermsPdf, {});
  assert.equal(termsHeaders.get(unitScope.STORE_DOWNLOAD_HEADER), "1");
  assert.equal(termsHeaders.get(ACTIVE_UNIT_HEADER), B);
  const quote = new URL(`https://example.test/loja/orcamentos/${A}/pdf?unidade=${B}`);
  const quoteHeaders = unitScope.storeDownloadHeaders(quote, {});
  assert.equal(quoteHeaders.get(unitScope.STORE_DOWNLOAD_HEADER), "1");
  assert.equal(quoteHeaders.get(ACTIVE_UNIT_HEADER), B);
  const importErrors = new URL(`https://example.test/loja/importacoes/${A}/erros?unidade=${B}`);
  assert.equal(unitScope.storeDownloadHeaders(importErrors, {}).get(unitScope.STORE_DOWNLOAD_HEADER), "1");
  assert.equal(unitScope.storeDownloadHeaders(importErrors, {}).get(ACTIVE_UNIT_HEADER), B);
  assert.equal(unitScope.requireDownloadUnit(false, 2), true);
  assert.equal(unitScope.requireDownloadUnit(false, Number.NaN), true);
  assert.equal(unitScope.requireDownloadUnit(false, 1), false);
  assert.equal(unitScope.requireDownloadUnit(true, 2), false);
  assert.equal(unitScope.storeDownloadHeaders(new URL(`https://example.test/operador/repasses/exportar?unidade=${A}`), {}), null);
});

test("situação da unidade: cobrança é só da própria unidade", () => {
  assert.equal(unitStatus({ active: false }).tone, "bad");
  assert.equal(unitStatus({ active: true, billing: null }).label, "Ativa");
  assert.match(unitStatus({ active: true, billing: "blocked" }).label, /Bloqueada/);
  assert.equal(unitStatus({ active: true, billing: "overdue" }).tone, "warn");
  assert.match(unitStatus({ active: true, billing: "trial", billing_start: "2026-12-20" }).label, /20\/12\/2026/);
  assert.equal(unitStatus({ active: true, billing: "ok" }).label, "Cobrança em dia");
  assert.equal(unitPlace({ city: "Recife", state: "PE" }), "Recife/PE");
  assert.equal(unitPlace({}), "Local não informado");
  assert.deepEqual(switcherUnits([{ store_id: A, name: "Centro", city: "Recife", state: "PE", active: true }]), [{ id: A, name: "Centro", place: "Recife/PE", active: true }]);
});

const migration = readFileSync(new URL("../supabase/migrations/202611130186_multiple_units.sql", import.meta.url), "utf8");

test("store approval serializes duplicate legal identifiers while allowing an owner's own branches", () => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const names = readdirSync(dir).filter(name => name.endsWith(".sql")).sort();
  const latest = names.reverse().find(name => readSource(new URL(name, dir)).includes("create or replace function private.apply_store_registration("));
  assert.ok(latest, "a forward migration must preserve the current registration function");
  const source = readSource(new URL(latest, dir));
  const registration = source.match(/create or replace function private\.apply_store_registration\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(registration, /pg_advisory_xact_lock\(hashtextextended\(/i);
  const lock = registration.indexOf("pg_advisory_xact_lock");
  const duplicateCheck = registration.search(/if\s+v_type\s*=\s*'pj'\s+and\s+exists/i);
  assert.ok(lock >= 0 && duplicateCheck > lock, "the normalized document lock must be held before duplicate checks");
  assert.match(registration, /v_type\s*\|\|\s*':'\s*\|\|\s*case\s+when\s+v_type\s*=\s*'pj'\s+then\s+v_cnpj\s+else\s+v_owner/i);
  assert.match(registration, /private\.same_owner\(p_store_id,\s*s\.id,\s*p_owner\)/i);
});

test("a migration não migra dados nem mexe na cobrança de lojas existentes", () => {
  const code = migration.replace(/^\s*--.*$/gm, "");
  assert.doesNotMatch(code, /generate_monthly_fees|insert into public\.store_fees|update public\.user_memberships|delete from/i);
  // The one update of a store is the registration of the store just approved (where id = p_store_id).
  assert.equal(code.match(/update public\.stores/g)?.length, 1);
  assert.match(code, /state = upper\(trim\(p ->> 'state'\)\)\s+where id = p_store_id;/);
  // The only link written by the migration is the one approval creates for a NEW store.
  assert.equal(code.match(/insert into public\.store_branch_access/g)?.length, 1);
  assert.match(migration, /alter table public\.store_signup_requests add column owner_user_id/);
});

test("a unidade ativa é conferida no banco contra o acesso do usuário", () => {
  const unit = migration.slice(migration.indexOf("create function private.active_unit"), migration.indexOf("create function private.unit_role"));
  assert.match(unit, /private\.mfa_satisfied/);
  assert.match(unit, /m\.active/);
  assert.match(unit, /store_branch_access/);
  assert.match(unit, /s\.active/);
  assert.match(migration, /create or replace function private\.current_store_id\(\)[\s\S]*private\.active_unit\(\)/);
  assert.match(migration, /create or replace function private\.is_store_admin\(\)[\s\S]*private\.active_unit\(\)/);
  assert.match(migration, /create or replace function private\.store_can\(p_capability text\)[\s\S]*private\.active_unit\(\)/);
  // A header naming a unit the user cannot use returns no row; there is no fallback to another unit.
  assert.match(unit, /r\.id is null or r\.id = m\.store_id/);
});

test("storage segue a unidade do caminho, não o cabeçalho", () => {
  const storage = migration.slice(migration.indexOf("drop policy application_documents_storage_read"), migration.indexOf("-- 4. Every link change"));
  assert.doesNotMatch(storage, /current_store_id/);
  for (const policy of ["application_documents_storage_read", "application_documents_storage_insert", "application_documents_storage_delete", "store_logos_insert", "counter_signatures_read", "product_photos_update"]) assert.match(storage, new RegExp(`create policy ${policy}`));
  // Documents check the application inside the unit of the folder, without the request's RLS; logos and photos check the role there.
  assert.match(storage, /unit_application_open\(split_part\(name, '\/', 1\), split_part\(name, '\/', 2\)\)/);
  assert.match(storage, /unit_role\(\(storage\.foldername\(name\)\)\[1\]\)\) = 'store_admin'/);
  assert.match(migration, /create policy upload_sessions_store_read[^;]*unit_role\(store_id::text\)/);
});

test("funções novas têm acesso fechado e o dono não cria login novo", () => {
  for (const fn of ["private.requested_store_id()", "private.active_unit()", "private.unit_role(text)", "public.submit_unit_signup(jsonb)", "public.my_units()", "public.my_unit_requests()", "public.current_unit()"]) {
    assert.match(migration, new RegExp(`revoke all on function ${fn.replace(/[().]/g, "\\$&")} from public, anon`), fn);
  }
  const submit = migration.slice(migration.indexOf("create function public.submit_unit_signup"), migration.indexOf("-- Approval: same as before"));
  assert.match(submit, /private\.is_store_admin\(\)/);
  assert.match(submit, /'responsible_email', v_email/);
  assert.match(submit, /'cnpj_card_object_path', ''/);
  assert.match(submit, /already submitted/);
  // Approval creates no membership (no login): only the link of the owner.
  const approve = migration.slice(migration.indexOf("create or replace function public.approve_store_signup"), migration.indexOf("-- 6. What the owner sees"));
  assert.doesNotMatch(approve, /user_memberships \(|insert into public\.user_memberships/);
  assert.match(approve, /private\.is_unit_owner\(v_request\.owner_user_id\)/);
  assert.match(migration, /drop function public\.switch_store\(uuid\)/);
});

test("o servidor manda a unidade em toda requisição e confere com o banco", () => {
  const server = read("src/lib/supabase/server.ts");
  assert.match(server, /ACTIVE_UNIT_HEADER\]: unit/);
  const access = read("src/lib/auth/access.ts");
  assert.match(access, /rpc\("current_unit"\)/);
  // A stale unit never falls back silently: the retry client carries no unit and the page asks for a choice.
  // Several units: the client keeps the header and the unit is dropped (no second call that falls back to the first unit).
  assert.match(access, /Number\(rows\[0\]\.units\) <= 1/);
  assert.match(access, /effective = \{ \.\.\.effective, store_id: null \}/);
  assert.match(read("src/lib/store/context.ts"), /needsChoice \|\| !context\.membership\.store_id\) redirect\("\/unidades"\)/);
  assert.match(read("src/app/inicio/page.tsx"), /needsChoice \? "\/unidades" : "\/loja"/);
  const action = read("src/app/actions/units.ts");
  assert.match(action, /rpc\("current_unit"\)/);
  assert.match(action, /store_id !== id\) return denied/);
  assert.match(read("src/app/actions/auth.ts"), /ACTIVE_UNIT_COOKIE/);
});

test("nenhum código usa a troca persistente de loja", () => {
  const stack = [];
  const walk = (dir) => { for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) { const path = `${dir}/${entry.name}`; if (entry.isDirectory()) walk(path); else if (/\.(ts|tsx|mjs)$/.test(entry.name) && !path.endsWith("database.types.ts")) stack.push(path); } };
  walk("src");
  for (const file of stack) assert.doesNotMatch(read(file), /switch_store|my_branches|switchStore/, file);
});

test("a guarda da aba só marca requisições da mesma origem", () => {
  const guard = read("src/components/store/unit-guard.tsx");
  assert.match(guard, /url\.origin !== window\.location\.origin\) return original/);
  assert.match(guard, /withUnitHeader/);
  assert.match(guard, /addEventListener\("pageshow"/);
});
