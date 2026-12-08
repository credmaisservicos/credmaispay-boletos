import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const person = "12345678-0000-4000-8000-000000000002";
const unit = "12345678-0000-4000-8000-000000000001";

function team({ result = { data: "ok", error: null }, fresh = true, admin = true, sent = true } = {}) {
  const calls = [], mails = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return result; } };
  const handlers = loadTs("src/app/actions/network-team.ts", {
    zod: { z }, "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
    "@/app/unidades/equipe/grant-rules": loadTs("src/app/unidades/equipe/grant-rules.ts"),
    "@/lib/auth/access": { requireRole: async () => ({ client }) },
    "@/lib/auth/step-up": { requireFreshMfa: async () => { if (!fresh) throw new Error("/entrar/verificar"); } },
    "@/lib/auth/invite": { sendUserInvite: async () => ({ ok: true }), sendPasswordLink: async (_admin, email) => { mails.push(email); return { ok: sent }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin ? {} : null },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: (path) => { throw new Error(path); } },
  });
  return { calls, mails, run: (key, fields) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ user_id: person, ...fields })) form.append(name, value);
    return handlers[key](form);
  } };
}

test("every account action needs a recent second factor and a valid person before any call", async () => {
  for (const action of ["setNetworkStaffActive", "sendNetworkPasswordLink", "endNetworkSessions"]) {
    const stale = team({ fresh: false }), invalid = team();
    await assert.rejects(stale.run(action, {}), /verificar/);
    await assert.rejects(invalid.run(action, { user_id: "x" }), /erro=acesso/);
    assert.deepEqual([stale.calls, stale.mails, invalid.calls, invalid.mails], [[], [], [], []]);
  }
});

test("blocking and unblocking return to the unit that was open and explain each refusal", async () => {
  const flow = team();
  await assert.rejects(flow.run("setNetworkStaffActive", { active: "false", unidade: unit }), { message: `/unidades/equipe?unidade=${unit}&aba=funcionarios&salvo=inativado` });
  await assert.rejects(flow.run("setNetworkStaffActive", { active: "true", unidade: "//evil.example" }), { message: "/unidades/equipe?salvo=reativado" });
  assert.deepEqual(flow.calls.map(([name, args]) => [name, args.p_active]), [["set_network_staff_active", false], ["set_network_staff_active", true]]);
  for (const [data, reason] of [["outside", /erro=outra-rede/], ["unavailable", /erro=situacao/]]) {
    await assert.rejects(team({ result: { data, error: null } }).run("setNetworkStaffActive", { active: "true" }), reason);
  }
});

test("the password link goes only to the e-mail authorized by the database", async () => {
  const flow = team({ result: { data: "pessoa@exemplo.invalid", error: null } });
  await assert.rejects(flow.run("sendNetworkPasswordLink", { email: "outro@exemplo.invalid" }), /salvo=senha$/);
  assert.deepEqual(flow.mails, ["pessoa@exemplo.invalid"]);
  assert.deepEqual(flow.calls, [["claim_network_password_reset", { p_user_id: person }]]);
  for (const [options, reason] of [
    [{ result: { data: null, error: null } }, /erro=senha$/],
    [{ result: { data: null, error: { code: "42501" } } }, /erro=acesso$/],
  ]) {
    const refused = team(options);
    await assert.rejects(refused.run("sendNetworkPasswordLink", {}), reason);
    assert.deepEqual(refused.mails, []);
  }
  await assert.rejects(team({ result: { data: "pessoa@exemplo.invalid", error: null }, sent: false }).run("sendNetworkPasswordLink", {}), /erro=senha-envio/);
});

test("signing out reports people who also work outside the network", async () => {
  await assert.rejects(team().run("endNetworkSessions", {}), /salvo=sessoes/);
  await assert.rejects(team({ result: { data: "outside", error: null } }).run("endNetworkSessions", {}), /erro=outra-rede/);
});
