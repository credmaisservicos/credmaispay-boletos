import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/store/permissions.ts");
const store = "12345678-0000-4000-8000-000000000001";
const person = "12345678-0000-4000-8000-000000000002";
const caller = "12345678-0000-4000-8000-000000000003";
const ALL = ["vender", "financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"];
const explicit = (on) => Object.fromEntries(ALL.map((key) => [key, on.includes(key)]));

function team({ member = { role: "store_staff", staff_profile: "vendedor", staff_permissions: {}, display_name: "Ana" }, direct = true, failAt = "" } = {}) {
  const calls = [], invites = [];
  const client = {
    rpc: async (name, args) => {
      if (name === "store_team_is_centralized") return { data: false, error: null };
      if (name === "store_member_access") return { data: [{ email: "Ana@exemplo.invalid" }], error: null };
      calls.push([name, args.p_permissions ?? args.p_active ?? args.p_profile ?? args.p_name ?? args.p_user_id]);
      return { data: null, error: name === failAt ? { code: "42501" } : null };
    },
    from: () => ({ select: (columns) => {
      const query = { eq: () => query, maybeSingle: async () => ({ data: columns === "user_id" ? (direct ? { user_id: caller } : null) : member }) };
      return query;
    } }),
  };
  const context = { client, user: { id: caller, email: "dona@exemplo.invalid" }, membership: { role: "store_admin", active: true, store_id: store } };
  const handlers = loadTs("src/app/actions/team.ts", {
    zod: { z }, "@/lib/store/permissions": permissions,
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/auth/invite": { findOrInviteUser: async (_admin, email) => { invites.push(email); return { ok: true, userId: person }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: (path) => { throw new Error(path); } },
  });
  return { calls, invites, run: (key, fields) => {
    const form = new FormData();
    for (const [name, values] of Object.entries(fields)) for (const value of [values].flat()) form.append(name, value);
    return handlers[key](form);
  } };
}

const seller = ["vender", "vendas_sensiveis", "consultas", "clientes", "produtos"];

test("saving only the name never rewrites the access, so detailed permissions survive", async () => {
  const flow = team({ member: { role: "store_staff", staff_profile: "vendedor", staff_permissions: { propostas_criar: false }, display_name: "Ana" } });
  await assert.rejects(flow.run("saveStaffAccess", { user_id: person, name: "Ana Maria", profile: "vendedor", capability: seller }), /atualizado=1/);
  assert.deepEqual(flow.calls, [["set_member_display_name", "Ana Maria"]]);
});

test("one permission changed on the same profile saves only the difference", async () => {
  const flow = team();
  await assert.rejects(flow.run("saveStaffAccess", { user_id: person, name: "Ana", profile: "vendedor", capability: seller.filter((key) => key !== "clientes") }), /atualizado=1/);
  assert.deepEqual(flow.calls, [["set_store_staff_permissions", { clientes: false }]]);
});

test("a profile change writes the chosen access first, then the profile, then the difference", async () => {
  const cashier = ["financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"];
  const flow = team({ member: { role: "store_staff", staff_profile: "vendedor", staff_permissions: { financeiro: true }, display_name: "Ana" } });
  await assert.rejects(flow.run("saveStaffAccess", { user_id: person, name: "Ana", profile: "caixa", capability: cashier }), /atualizado=1/);
  assert.deepEqual(flow.calls, [["set_store_staff_permissions", explicit(cashier)], ["set_store_staff_profile", "caixa"], ["set_store_staff_permissions", {}]]);

  const failed = team({ failAt: "set_store_staff_profile" });
  await assert.rejects(failed.run("saveStaffAccess", { user_id: person, profile: "caixa", capability: cashier }), /erro=permissoes/);
  assert.equal(failed.calls.length, 2);
});

test("the actor, an administrator, an unknown profile and a linked administrator are refused before any write", async () => {
  const valid = { user_id: person, profile: "vendedor", capability: [] };
  for (const [options, fields, reason] of [
    [{}, { ...valid, user_id: caller }, /erro=usuario/],
    [{}, { ...valid, profile: "dono" }, /erro=funcao/],
    [{}, { ...valid, name: "A" }, /erro=nome/],
    [{ member: { role: "store_admin" } }, valid, /erro=usuario/],
    [{ member: null }, valid, /erro=usuario/],
    [{ direct: false }, valid, /acesso-negado/],
  ]) {
    const flow = team(options);
    await assert.rejects(flow.run("saveStaffAccess", fields), reason);
    assert.deepEqual(flow.calls, []);
  }
});

test("an invite needs a valid profile before any e-mail and carries the customized access", async () => {
  const invalid = team();
  await assert.rejects(invalid.run("inviteStaffMember", { email: "nova@exemplo.invalid", profile: "" }), /erro=funcao/);
  assert.deepEqual([invalid.invites, invalid.calls], [[], []]);

  const flow = team();
  await assert.rejects(flow.run("inviteStaffMember", { email: "nova@exemplo.invalid", name: "Nova", profile: "vendedor", capability: ["vender"] }), /convite=1$/);
  assert.deepEqual(flow.calls, [
    ["assign_store_staff", person],
    ["set_store_staff_permissions", explicit(["vender"])],
    ["set_store_staff_profile", "vendedor"],
    ["set_store_staff_permissions", { vendas_sensiveis: false, consultas: false, clientes: false, produtos: false }],
    ["set_member_display_name", "Nova"],
  ]);
});

test("inviting someone already on the team changes nothing and sends no e-mail", async () => {
  const flow = team();
  await assert.rejects(flow.run("inviteStaffMember", { email: "ana@exemplo.invalid", profile: "gerente", capability: ALL }), /erro=ja-equipe/);
  assert.deepEqual([flow.invites, flow.calls], [[], []]);
});

test("an invite whose access cannot be saved leaves the account blocked", async () => {
  const flow = team({ failAt: "set_store_staff_permissions" });
  await assert.rejects(flow.run("inviteStaffMember", { email: "nova@exemplo.invalid", profile: "caixa", capability: ["financeiro"] }), /erro=bloqueado/);
  assert.deepEqual(flow.calls.at(-1), ["set_store_staff_active", false]);
});

test("back to the default clears permissions set in another screen", async () => {
  const flow = team({ member: { role: "store_staff", staff_profile: "vendedor", staff_permissions: { propostas_criar: false }, display_name: "Ana" } });
  await assert.rejects(flow.run("saveStaffAccess", { user_id: person, name: "Ana", profile: "vendedor", capability: seller, reset: "1" }), /atualizado=1/);
  assert.deepEqual(flow.calls, [["set_store_staff_permissions", {}]]);
});

test("the summary only promises what a screen offers", () => {
  const cancel = permissions.STAFF_ABILITIES.find(({ key }) => key === "vendas_cancelar");
  assert.equal(permissions.staffAble({ role: "store_staff", staff_profile: "caixa" }, cancel), false);
  assert.equal(permissions.staffAble({ role: "store_staff", staff_profile: "vendedor" }, cancel), true);
});
