import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const customer = "12345678-0000-4000-8000-000000000001";
const transfer = "12345678-0000-4000-8000-000000000002";
const destination = "12345678-0000-4000-8000-000000000003";
const submit = fields => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
};
const redirect = path => { throw new Error(path); };
const schema = loadTs("src/lib/store/customer-network-transfer.ts", { zod: { z } });

function storeFlow(result, preview = false) {
  const calls = [], capabilities = [], paths = [];
  const { changeStoreCustomerTransfer } = loadTs("src/app/actions/customer-network-transfer.ts", {
    zod: { z }, "next/navigation": { redirect }, "next/cache": { revalidatePath: path => paths.push(path) },
    "@/lib/preview/client": { isPreviewMode: () => preview },
    "@/lib/store/context": { requireStoreCan: async capability => {
      capabilities.push(capability);
      return { client: { rpc: async (name, args) => { calls.push({ name, args }); return result; } } };
    } },
  });
  return { run: fields => changeStoreCustomerTransfer(submit(fields)), calls, capabilities, paths };
}

function portalFlow(result, token = "authenticated-customer-session") {
  const calls = [];
  const { respondToCustomerTransfer } = loadTs("src/app/cliente/(app)/seguranca/actions.ts", {
    zod: { z }, "next/navigation": { redirect }, "next/cache": { revalidatePath() {} },
    "@/lib/store/customer-network-transfer": schema,
    "@/lib/customer/session": { customerToken: async () => token, customerRpc: async (name, args) => { calls.push({ name, args }); return result; } },
  });
  return { run: fields => respondToCustomerTransfer(submit(fields)), calls };
}

test("the store requests consent with the exact destination and completes only its original request", async () => {
  const request = storeFlow({ data: "requested" });
  await assert.rejects(request.run({ customer, action: "request", destination }), /transferencia=requested#transferencia/);
  assert.deepEqual(request.capabilities, [["clientes_ler", "clientes_editar"]]);
  assert.deepEqual(request.calls, [{ name: "request_store_customer_transfer", args: { p_customer_id: customer, p_destination_store_id: destination } }]);
  const complete = storeFlow({ data: "completed" });
  await assert.rejects(complete.run({ customer, action: "complete", transfer }), /transferencia=completed#transferencia/);
  assert.deepEqual(complete.calls, [{ name: "finish_store_customer_transfer", args: { p_customer_id: customer, p_transfer_id: transfer, p_action: "complete" } }]);
  assert.deepEqual(complete.paths, [`/loja/clientes/${customer}`, "/loja/clientes"]);
});

test("duplicate destinations, unavailable consent and lost unit permissions stay visible without claiming success", async () => {
  for (const [result, expected] of [[{ data: "duplicate" }, "duplicate"], [{ data: "requires_consent" }, "requires_consent"],
    [{ error: { code: "42501" } }, "denied"], [{ data: null }, "error"]]) {
    const flow = storeFlow(result);
    await assert.rejects(flow.run({ customer, action: "complete", transfer }), new RegExp(`transferencia=${expected}#transferencia`));
    assert.deepEqual(flow.paths, [`/loja/clientes/${customer}`]);
  }
  const flow = storeFlow({}, true);
  await assert.rejects(flow.run({ customer, action: "request", destination }), /\/loja\/clientes$/);
  assert.deepEqual(flow.calls, []);
});

test("only a versioned checkbox in an authenticated client session authorizes one transfer case", async () => {
  const fields = { transfer, decision: "accept", version: "1", agree: "yes" };
  const flow = portalFlow("consented");
  for (const invalid of [{ agree: "" }, { version: "2" }, { transfer: "no" }, { decision: "unknown" }]) {
    await assert.rejects(flow.run({ ...fields, ...invalid }), /transferencia=invalid/);
  }
  assert.deepEqual(flow.calls, []);
  await assert.rejects(flow.run(fields), /transferencia=consented/);
  assert.deepEqual(flow.calls, [{ name: "respond_customer_network_transfer", args: {
    p_token: "authenticated-customer-session", p_transfer_id: transfer, p_accept: true, p_version: 1,
  } }]);
  const anonymous = portalFlow("consented", null);
  await assert.rejects(anonymous.run(fields), /\/cliente$/);
  assert.deepEqual(anonymous.calls, []);
  const withdraw = portalFlow("declined");
  await assert.rejects(withdraw.run({ transfer, decision: "decline", version: "1" }), /transferencia=declined/);
  assert.equal(withdraw.calls[0].args.p_accept, false);
});

test("the customer consent explains the shared fields and original contract scope", () => {
  const source = readFileSync(new URL("../src/app/cliente/(app)/seguranca/transfer-consents.tsx", import.meta.url), "utf8");
  assert.match(source, /Autorizo \{transfer\.source_name\} a compartilhar meu nome, CPF, telefone e e-mail com \{transfer\.destination_name\}/);
  assert.match(source, /Compras, contratos e cobranças continuam na unidade onde foram feitos/);
  assert.match(source, /Retirar autorização/);
});
