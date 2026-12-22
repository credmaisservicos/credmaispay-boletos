import test from "node:test";
import assert from "node:assert/strict";
import { auditContracts, extractContracts } from "../scripts/check-db-contract.mjs";

test("extracts RPC, table fields, embeds and buckets", () => {
  const calls = extractContracts(`
    const result = client.rpc("load_sale", { p_id: id, p_page: 1 });
    const rows = client.from("sales").select("id, applications(customer_id)").eq("status", "active");
    const bucket = admin.storage.from("private-documents");
  `, "src/example.ts");
  assert.deepEqual(calls.map((call) => call.kind), ["rpc", "table", "bucket"]);
  assert.deepEqual(calls[0].args, ["p_id", "p_page"]);
  assert.ok(calls[1].fields.includes("status"));
  assert.deepEqual(calls[1].embeds, ["applications"]);
  assert.equal(calls[2].name, "private-documents");
});

test("reports missing function, argument, table and column", () => {
  const calls = extractContracts(`
    client.rpc("missing_rpc", { p_id: id });
    client.rpc("known_rpc", { p_missing: id });
    client.from("missing_table").select("id");
    client.from("sales").select("missing_column");
    client.storage.from("missing-bucket");
  `, "src/example.ts");
  const findings = auditContracts(calls, {
    tables: [{ schema: "public", name: "sales", columns: [{ name: "id" }], foreign_keys: [] }],
    functions: [{ schema: "public", name: "known_rpc", arguments: ["p_id"], identity_arguments: "p_id uuid", authenticated_execute: true }],
  });
  assert.equal(findings.length, 5);
  assert.ok(findings.some((item) => item.actual === "função inexistente"));
  assert.ok(findings.some((item) => item.actual === "coluna inexistente"));
  assert.ok(findings.some((item) => item.actual === "bucket inexistente"));
});
