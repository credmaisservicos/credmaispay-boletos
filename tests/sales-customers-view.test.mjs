import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, imports = {}) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => Object.hasOwn(imports, name) ? imports[name] : require(name), module, module.exports);
  return module.exports;
}
const view = load("../src/lib/operator/sales-customers-view.ts");

test("phone links accept only dialable Brazilian numbers", () => {
  assert.equal(view.telHref("(11) 98888-7777"), "tel:+5511988887777");
  assert.equal(view.whatsappHref("+55 11 98888-7777"), "https://wa.me/5511988887777");
  assert.equal(view.whatsappHref("1188887777"), "https://wa.me/551188887777");
  assert.equal(view.telHref("98888-7777"), null);
  assert.equal(view.whatsappHref(""), null);
  assert.equal(view.whatsappHref(null), null);
});

test("waiting lanes split at 2 and 7 days", () => {
  const now = Date.parse("2026-11-12T12:00:00Z");
  const ago = (hours) => new Date(now - hours * 3_600_000).toISOString();
  assert.equal(view.waitLane(ago(47), now), "recente");
  assert.equal(view.waitLane(ago(48), now), "semana");
  assert.equal(view.waitLane(ago(167), now), "semana");
  assert.equal(view.waitLane(ago(168), now), "antigo");
  assert.equal(view.waitText(ago(5), now), "há 5 h");
  assert.equal(view.waitText(ago(50), now), "há 2 dia(s)");
});

test("cancellation effect cancels open installments and leaves paid ones", () => {
  const effect = view.cancelEffect([
    { status: "paid", amount_cents: 10000 }, { status: "pending", amount_cents: 10050 },
    { status: "overdue", amount_cents: 10000 }, { status: "cancelled", amount_cents: 999 },
  ]);
  assert.deepEqual(effect, { openCount: 2, openCents: 20050, paidCount: 1, paidCents: 10000 });
  assert.deepEqual(view.cancelEffect([]), { openCount: 0, openCents: 0, paidCount: 0, paidCents: 0 });
});

test("initials use the first two words", () => {
  assert.equal(view.initials("maria da silva"), "MD");
  assert.equal(view.initials(""), "?");
});

function actions({ role = "admin", fail = null } = {}) {
  const calls = [];
  const client = {
    rpc: async (name, args) => { calls.push(["rpc", name, args]); return { error: fail }; },
    from: () => ({ insert: async (row) => { calls.push(["insert", row]); return { error: fail }; } }),
  };
  const imports = {
    "next/cache": { revalidatePath() {} }, "next/navigation": { redirect: path => { throw Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: role }, client, user: { id: "u1" } }) },
    "@/lib/operator/permissions": load("../src/lib/operator/permissions.ts"),
    "@/lib/operator/sales-customers-view": view,
    "@/lib/operator/customer-similarity": load("../src/lib/operator/customer-similarity.ts"),
  };
  return { calls, ...load("../src/app/actions/sales-customers.ts", imports) };
}
const form = values => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };
const cpfA = "11111111111", cpfB = "22222222222";

test("dismissing a similar group needs the credit permission and a known reason", async () => {
  const denied = actions({ role: "finance" });
  await assert.rejects(denied.dismissSimilarCustomers(form({ reason: "telefone", match_key: "11999990000" })), /erro=permissao/);
  assert.deepEqual(denied.calls, []);
  const bad = actions();
  await assert.rejects(bad.dismissSimilarCustomers(form({ reason: "outro", match_key: "x" })), /erro=separar/);
  const ok = actions();
  await assert.rejects(ok.dismissSimilarCustomers(form({ reason: "nome", match_key: "ana · 2000-01-01", undo: "1" })), /devolvido=1/);
  assert.deepEqual(ok.calls[0], ["rpc", "dismiss_similar_customers", { p_reason: "nome", p_match_key: "ana · 2000-01-01", p_undo: true }]);
});

test("linking a similar group stores the pair in order with a fixed reason", async () => {
  const a = actions();
  await assert.rejects(a.linkSimilarCustomers(form({ cpf: cpfB, other_cpf: cpfA, reason: "telefone" })), /vinculado=1/);
  assert.equal(a.calls[0][1].cpf_a, cpfA);
  assert.equal(a.calls[0][1].cpf_b, cpfB);
  assert.match(a.calls[0][1].reason, /mesmo telefone/);
  const same = actions();
  await assert.rejects(same.linkSimilarCustomers(form({ cpf: cpfA, other_cpf: cpfA, reason: "telefone" })), /erro=vincular/);
  const duplicate = actions({ fail: { code: "23505" } });
  await assert.rejects(duplicate.linkSimilarCustomers(form({ cpf: cpfA, other_cpf: cpfB, reason: "nome" })), /vinculo-duplicado/);
  const missing = actions({ fail: { code: "42P01" } });
  await assert.rejects(missing.dismissSimilarCustomers(form({ reason: "nome", match_key: "k" })), /erro=separar/);
});
