import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const reference = "cmp_qa_transfer";
const pixKey = "00000000191";
const remote = { id: "transfer_found", status: "DONE", value: 50, externalReference: reference,
  bankAccount: { pixAddressKey: pixKey } };
const op = { amount_cents: 5000, external_reference: reference, created_at: "2026-11-26T01:02:03Z", remote_id: null,
  result: { destinationType: "CPF", destinationHash: createHash("sha256").update(pixKey).digest("hex") } };

function setup(pages) {
  const queries = [];
  const { findTransfer } = loadTs("src/lib/bank/asaas.ts", {
    "./asaas-api": {
      BankError: Error,
      amountToCents: value => Math.round(value * 100),
      getTransfer: async () => remote,
      asaasRequest: async (_config, path) => {
        const query = new URL(path, "https://asaas.test").searchParams;
        queries.push(query);
        return pages[queries.length - 1];
      },
    },
  });
  return { queries, run: () => findTransfer({ environment: "sandbox" }, op) };
}

test("transfer lookup searches through the third page and uses the São Paulo creation day", async () => {
  const { run, queries } = setup([
    { data: [{ id: "one" }], hasMore: true },
    { data: [{ id: "two" }], hasMore: true },
    { data: [remote], hasMore: false },
  ]);
  assert.deepEqual(await run(), remote);
  assert.deepEqual(queries.map(query => query.get("offset")), ["0", "1", "2"]);
  assert.ok(queries.every(query => query.get("dateCreated[ge]") === "2026-11-25"));
});

test("only an exhausted complete list proves absence; bad or repeated pages fail closed", async () => {
  assert.equal(await setup([{ data: [], hasMore: false, totalCount: 0 }]).run(), null);
  await assert.rejects(setup([{ data: [], hasMore: true }]).run(), /asaas_invalid_transfer_list/);
  await assert.rejects(setup([{ data: [] }]).run(), /asaas_invalid_transfer_list/);
  const page = { data: [{ id: "same" }], hasMore: true };
  await assert.rejects(setup([page, page]).run(), /asaas_invalid_transfer_list/);
});
