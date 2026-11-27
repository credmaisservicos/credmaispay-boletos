import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import * as keys from "../src/lib/store/api-keys.ts";
import { loadTs } from "./_ts-module.mjs";

const store = "22c67089-9769-418d-b605-727a92cfbb73";
const other = "36e3aad2-22c8-4c85-95c1-7c59bbc1a293";
const request = "05b114fd-27a6-447d-aa3d-9bdf2d43f9f7";
const credential = "cmp_test_" + "A".repeat(43);

function integrationActions() {
  const calls = [];
  const auth = { role: "store_admin", preview: false, blocked: false, fresh: true, response: { data: credential } };
  const actions = loadTs("src/app/loja/integracoes/actions.ts", {
    zod: { z }, "@/lib/store/api-keys": keys,
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/preview/client": { isPreviewMode: async () => auth.preview },
    "@/lib/store/context": { requireStore: async () => ({
      storeId: store, membership: { role: auth.role }, blocked: auth.blocked,
      client: { rpc: async (name, args) => { calls.push([name, args]); return auth.response; } },
    }) },
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, path) => {
      if (!auth.fresh) throw new Error(`reconfirm:${path}`);
    } },
    "@/lib/auth/step-up-target": { stepUpHref: path => `reconfirm:${path}` },
  });
  return { ...actions, auth, calls };
}

function issueForm() {
  const form = new FormData();
  form.set("unidade", store);
  form.set("pedido", request);
  form.set("nome", "  ERP QA  ");
  form.set("ambiente", "test");
  form.append("escopo", "produtos:ler");
  return form;
}

test("issuing a key rechecks role, environment, explicit scope and fresh MFA and never forwards existing credential state", async () => {
  const { issueStoreApiKey, auth, calls } = integrationActions();
  const previousState = { credential };
  const form = issueForm();
  auth.preview = true;
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  auth.preview = false;
  auth.role = "store_staff";
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  auth.role = "store_admin";
  auth.blocked = true;
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  auth.blocked = false;
  form.set("unidade", other);
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  form.set("unidade", store);
  form.set("ambiente", "other");
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  form.set("ambiente", "test");
  form.set("escopo", "*");
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  form.delete("escopo");
  assert.ok((await issueStoreApiKey(previousState, form)).error);
  form.set("escopo", "produtos:ler");
  auth.fresh = false;
  await assert.rejects(issueStoreApiKey(previousState, form), /reconfirm:\/loja\/integracoes/);
  assert.deepEqual(calls, []);

  auth.fresh = true;
  assert.deepEqual(await issueStoreApiKey(previousState, form), { credential });
  auth.response = { data: null };
  assert.match((await issueStoreApiKey(previousState, form)).error, /já foi criada/);
  assert.deepEqual(calls, Array.from({ length: 2 }, () => ["create_store_api_key", {
    p_store_id: store, p_request_id: request, p_name: "ERP QA", p_environment: "test", p_scopes: ["produtos:ler"],
  }]));
});

test("revocation requires the active admin's explicit confirmation and fresh MFA even when billing is blocked", async () => {
  const { revokeStoreApiKey, auth, calls } = integrationActions();
  const form = new FormData();
  form.set("unidade", store);
  form.set("chave", request);
  await assert.rejects(revokeStoreApiKey(form), /erro=confirmar/);
  form.set("confirmar", "on");
  auth.role = "store_staff";
  await assert.rejects(revokeStoreApiKey(form), /permissao=1/);
  auth.role = "store_admin";
  form.set("unidade", other);
  await assert.rejects(revokeStoreApiKey(form), /erro=unidade/);
  form.set("unidade", store);
  auth.fresh = false;
  await assert.rejects(revokeStoreApiKey(form), /reconfirm:\/loja\/integracoes/);
  assert.deepEqual(calls, []);
  auth.fresh = true;
  auth.blocked = true;
  auth.response = { data: true };
  await assert.rejects(revokeStoreApiKey(form), /chave=revogada/);
  assert.deepEqual(calls, [["revoke_store_api_key", { p_store_id: store, p_key_id: request }]]);
});
