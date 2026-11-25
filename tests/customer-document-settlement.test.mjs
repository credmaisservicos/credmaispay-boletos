import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const saleId = "11111111-1111-4111-8111-111111111111";
const purchase = {
  sale_id: saleId,
  protocol: "EXEMPLO-1",
  product: "Compra de exemplo",
  store: "Loja de exemplo",
  created_at: "2026-11-01T12:00:00Z",
  status: "active",
  installment_count: 1,
  contract_payment_allowed: true,
  entry_cents: 0,
  entry_status: "not_required",
  installments: [{ number: 1, amount_cents: 15000, due_on: "2026-11-20", status: "paid" }],
  agreement: null,
};

function documents(purchases) {
  const pdfs = [];
  const session = loadTs("src/lib/customer/session.ts", { react: { cache: (fn) => fn } });
  const { GET } = loadTs("src/app/api/cliente/documento/route.ts", {
    "@/lib/customer/session": {
      ...session,
      loadCustomerOverview: async () => ({ cpf: "00000000000", name: "Cliente de exemplo", today: "2026-11-25", purchases }),
    },
    "@/lib/pdf": { textPdf: (document) => { pdfs.push(document); return new Uint8Array([1]); } },
  });
  return {
    pdfs,
    request: (kind) => GET(new Request(`https://example.test/api/cliente/documento?tipo=${kind}&compra=${saleId}`)),
  };
}

for (const [name, changes] of [
  ["uma parcela em aberto bloqueada pelo contrato", {
    contract_payment_allowed: false,
    installments: [{ ...purchase.installments[0], status: "scheduled" }],
  }],
  ["uma entrada do cliente pendente, com a parcela paga", {
    entry_cents: 4000,
    entry_status: "pending",
    entry_charge_method: "customer_pix",
  }],
  ["um saldo em aberto no acordo, com a parcela original substituída", {
    installments: [{ ...purchase.installments[0], status: "cancelled", renegotiated: true }],
    agreement: { status: "active", installments: [{ number: 1, amount_cents: 15000, due_on: "2026-12-05", status: "open" }] },
  }],
]) {
  test(`declarações ficam indisponíveis com ${name}`, async () => {
    const { pdfs, request } = documents([{ ...purchase, ...changes }]);
    assert.equal((await request("quitacao")).status, 409);
    assert.equal((await request("nada-consta")).status, 409);
    assert.equal(pdfs.length, 0);
  });
}

for (const [name, changes] of [
  ["o saldo contratual zerado", {}],
  ["as parcelas originais substituídas e o acordo pago", {
    installments: [{ ...purchase.installments[0], status: "cancelled", renegotiated: true }],
    agreement: { status: "completed", installments: [{ number: 1, amount_cents: 15000, due_on: "2026-12-05", status: "paid" }] },
  }],
  ["apenas o repasse da entrada recebida pela loja pendente", {
    entry_cents: 4000,
    entry_status: "pending",
    entry_charge_method: "store_pix",
  }],
]) {
  test(`declarações ficam disponíveis com ${name}`, async () => {
    const { pdfs, request } = documents([{ ...purchase, ...changes }]);
    for (const kind of ["quitacao", "nada-consta"]) {
      const response = await request(kind);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "application/pdf");
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    assert.deepEqual(pdfs.map(({ title }) => title), ["Declaração de quitação", "Declaração de nada consta"]);
  });
}

test("lote sem compras elegíveis continua sem declaração", async () => {
  const { pdfs, request } = documents([{ ...purchase, status: "cancelled" }]);
  assert.equal((await request("quitacao")).status, 409);
  assert.equal((await request("nada-consta")).status, 409);
  assert.equal(pdfs.length, 0);
});
