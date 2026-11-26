import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const saleId = "a0000000-0000-4000-8000-000000000001";
const sha256 = "a".repeat(64);
const token = "A".repeat(43);
const requestBody = { token, sale_id: saleId, sha256, full_name: "Cliente Aceite QA", accepted: true };

for (const [channel, readRpc, acceptRpc] of [
  ["contratos", "portal_contract", "portal_accept_contract_with_evidence"],
  ["cliente", "customer_contract", "customer_accept_contract_with_evidence"],
]) {
  test(`${channel} informs the signer when identity is required, without charging or leaving an unused PDF`, async () => {
    let uploadedPath;
    let reconciledPath;
    let removedPath;
    const admin = {
      rpc: async (name) => {
        if (name === readRpc) return { data: { sale_id: saleId, body: "Contrato QA", sha256, version: 1, status: "pending" }, error: null };
        assert.equal(name, acceptRpc);
        return { error: { code: "P0I01", message: "contract identity required" } };
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, "sale-contracts");
          return {
            async upload(path) { uploadedPath = path; return { error: null }; },
            async remove([path]) { removedPath = path; return { error: null }; },
          };
        },
      },
    };
    const { POST } = loadTs(`src/app/api/${channel}/aceite/route.ts`, {
      "next/server": { NextResponse: Response },
      "@/lib/customer/session": { customerToken: async () => token },
      "@/lib/http/bounded-body": { readBoundedJson: request => request.json() },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
      "@/lib/contracts/pdf": {
        reserveContractPdf: async () => ({ status: "ready", release: async () => {} }),
        contractPdfResponse: () => new Response("PDF fixture"),
        async reconcileContractPdfAcceptance(client, id, path, remove) {
          assert.equal(client, admin);
          assert.equal(id, saleId);
          reconciledPath = path;
          await remove();
          return false;
        },
      },
      "@/lib/bank/entry-charge": { issueEntryCharge: () => assert.fail("created a charge for a refused contract") },
    });

    const response = await POST(new Request("https://example.invalid/aceite", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(requestBody),
    }));

    assert.match(uploadedPath, new RegExp(`^${saleId}/.+\\.pdf$`));
    assert.equal(reconciledPath, uploadedPath);
    assert.equal(removedPath, uploadedPath);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { result: "identity_required" });
  });
}
