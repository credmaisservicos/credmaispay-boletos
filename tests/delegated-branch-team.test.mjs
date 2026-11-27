import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/store/permissions.ts");
const capabilities = loadTs("src/lib/store/branch-team-permissions.ts", { "@/lib/store/permissions": permissions });
const store = "12345678-0000-4000-8000-000000000001";
const person = "12345678-0000-4000-8000-000000000002";
const caller = "12345678-0000-4000-8000-000000000003";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function actions({ role = "store_admin", preview = false, error = null } = {}) {
  const calls = [], checks = [], refreshed = [];
  const context = { membership: { role }, user: { id: caller }, client: { rpc: async (name, args) => { calls.push({ name, args }); return { error }; } } };
  const handlers = loadTs("src/app/actions/branch-team.ts", {
    zod: { z }, "@/lib/store/branch-team-permissions": capabilities,
    "@/lib/auth/access": { requireRole: async roles => { checks.push(roles); return context; } },
    "@/lib/store/context": { requireStore: async () => { checks.push("active-store"); return context; } },
    "@/lib/preview/client": { isPreviewMode: () => preview },
    "next/cache": { revalidatePath: path => refreshed.push(path) },
    "next/navigation": { redirect: path => { throw new Error(path); } },
  });
  return { calls, checks, refreshed, run: (key, fields) => {
    const form = new FormData();
    for (const [name, values] of Object.entries(fields)) for (const value of [values].flat()) form.append(name, value);
    return handlers[key](form);
  } };
}

test("network administration grants and revokes one explicit branch delegation", async () => {
  const scope = actions();
  await assert.rejects(scope.run("changeBranchTeamDelegation", { store_id: store, user_id: person, enabled: "yes" }), /gestao=autorizada/);
  await assert.rejects(scope.run("changeBranchTeamDelegation", { store_id: store, user_id: person, enabled: "no" }), /gestao=retirada/);
  assert.deepEqual(scope.checks[0], ["store_admin", "store_staff"]);
  assert.deepEqual(scope.calls.map(call => call.args), [true, false].map(enabled => ({ p_store_id: store, p_user_id: person, p_enabled: enabled })));
  assert.ok(scope.calls.every(call => call.name === "set_network_branch_team_delegation"));
  const lostGrant = actions({ error: { code: "42501" } });
  await assert.rejects(lostGrant.run("changeBranchTeamDelegation", { store_id: store, user_id: person, enabled: "yes" }), /gestao=erro/);
  assert.deepEqual(lostGrant.refreshed, []);
});

test("the delegated editor accepts only the same operational fields as the SQL guard", async () => {
  const flow = actions();
  await assert.rejects(flow.run("saveBranchStaffPermissions", { user_id: person, capability: ["agenda_ler", "suporte_editar"] }), /atualizado=1/);
  assert.deepEqual(flow.checks, ["active-store"]);
  assert.equal(flow.calls[0].name, "save_delegated_branch_staff_permissions");
  const args = flow.calls[0].args;
  const keys = capabilities.BRANCH_TEAM_CAPABILITY_KEYS;
  assert.equal(args.p_user_id, person);
  assert.deepEqual(args.p_permissions, Object.fromEntries(keys.map(key => [key, ["agenda_ler", "suporte_editar"].includes(key)])));
  const sql = read("supabase/migrations/202611260415_delegate_branch_team.sql");
  const sqlKeys = sql.match(/select array\[([^\n]+)\];/)[1].match(/[a-z_]+/g);
  assert.deepEqual(sqlKeys, keys);
  assert.equal(Object.hasOwn(args, "p_store_id"), false);
});

test("a forged financial capability, another role, the actor's own account and preview are denied before RPC", async () => {
  const normal = actions();
  for (const input of [{ user_id: person, capability: "financeiro_ler" }, { user_id: caller, capability: "agenda_ler" }]) {
    await assert.rejects(normal.run("saveBranchStaffPermissions", input), /erro=gestao-local/);
  }
  assert.deepEqual(normal.calls, []);
  for (const options of [{ role: "store_staff" }, { preview: true }]) {
    const restricted = actions(options);
    await assert.rejects(restricted.run("saveBranchStaffPermissions", { user_id: person, capability: "agenda_ler" }), /erro=gestao-local/);
    assert.deepEqual(restricted.calls, []);
  }
});

test("branch delegation leaves the legacy account, profile and invitation controls under their original guard", () => {
  const page = read("src/app/loja/equipe/page.tsx");
  assert.match(page, /canEditOperational && member\.role === "store_staff" && member\.active && !self/);
  assert.match(page, /form action=\{saveBranchStaffPermissions\}/);
  assert.match(page, /canManageTeam = !managementUnavailable && Boolean\(directAdmin\) && centralized\.data !== true/);
  assert.match(page, /canManageTeam && pending && member\.active/);
  assert.match(read("src/app/unidades/equipe/page.tsx"), /action=\{changeBranchTeamDelegation\}/);
});
