import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as modules from "../src/lib/operator-modules.ts";
import * as commercial from "../src/lib/commercial-reporting.ts";

const require = createRequire(import.meta.url);
const id = "00000000-0000-4000-8000-000000000001";
const current = { id, name: "Loja X", contact: "Ana 11 98765-4321", owner_id: id, stage: "new", next_contact_on: "2026-11-20", notes: "Nota" };

function load({ allowed = true, preview = false, found = true, rpcError = null } = {}) {
  const calls = [];
  const client = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: found ? current : null, error: null }) }) }) }),
    rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: rpcError }; },
  };
  const imports = {
    "next/navigation": { redirect: path => { throw Error(path); } }, "next/cache": { revalidatePath() {} },
    "@/lib/operator/context": { requireOperatorPermission: async () => { if (!allowed) throw Error("/acesso-negado"); return { client }; } },
    "@/lib/preview/client": { isPreviewMode: async () => preview }, "@/lib/ui/money": {}, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-12" },
    "@/lib/operator-modules": modules, "@/lib/commercial-reporting": commercial,
  };
  const js = ts.transpileModule(readFileSync(new URL("../src/app/actions/operator-modules.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => imports[name] ?? require(name), module, module.exports);
  return { calls, move: module.exports.moveOperatorProspect };
}
const form = values => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };
const redirectOf = async promise => { try { await promise; } catch (error) { return error.message; } return null; };

test("moving the stage keeps contact, owner, date and notes", async () => {
  const { calls, move } = load();
  assert.match(await redirectOf(move(form({ id, stage: "contacted", filtro: "encerrados" }))), /salvo=1/);
  assert.equal(calls[0][0], "save_operator_prospect");
  assert.deepEqual(calls[0][1], { p_id: id, p_name: "Loja X", p_contact: current.contact, p_owner: id, p_stage: "contacted", p_next: "2026-11-20", p_notes: "Nota" });
});
test("postponing moves only the return date, from today, by an allowed number of days", async () => {
  const { calls, move } = load();
  await redirectOf(move(form({ id, snooze_days: "3" })));
  assert.equal(calls[0][1].p_next, "2026-11-15");
  assert.equal(calls[0][1].p_stage, "new");
});
test("invalid input, unknown stage, missing record and storage failure never write silently", async () => {
  for (const values of [{ id: "x", stage: "new" }, { id, stage: "banana" }, { id, snooze_days: "2" }, { id }]) {
    const { calls, move } = load();
    assert.match(await redirectOf(move(form(values))), /erro=dados/);
    assert.equal(calls.length, 0);
  }
  assert.match(await redirectOf(load({ found: false }).move(form({ id, stage: "lost" }))), /erro=salvar/);
  assert.match(await redirectOf(load({ rpcError: { code: "42501" } }).move(form({ id, stage: "lost" }))), /erro=salvar/);
  const preview = load({ preview: true });
  assert.match(await redirectOf(preview.move(form({ id, stage: "lost" }))), /erro=preview/);
  assert.equal(preview.calls.length, 0);
});
test("callers without the admin permission are rejected before any write", async () => {
  const { calls, move } = load({ allowed: false });
  assert.equal(await redirectOf(move(form({ id, stage: "lost" }))), "/acesso-negado");
  assert.equal(calls.length, 0);
});
