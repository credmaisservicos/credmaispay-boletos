import assert from "node:assert/strict";
import test from "node:test";
import { extractText } from "unpdf";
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

function documents(purchases, { realPdf = false } = {}) {
  const pdfs = [];
  const session = loadTs("src/lib/customer/session.ts", { react: { cache: (fn) => fn } });
  const { GET } = loadTs("src/app/api/cliente/documento/route.ts", {
    "@/lib/customer/session": {
      ...session,
      customerToken: async () => null,
      loadCustomerOverview: async () => ({ cpf: "00000000000", name: "Cliente de exemplo", today: "2026-11-25", purchases }),
    },
    "@/lib/pdf": realPdf ? loadTs("src/lib/pdf.ts") : { textPdf: (document) => { pdfs.push(document); return new Uint8Array([1]); } },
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

test("comprovante de compra mostra as condições aceitas e identifica a entrada ainda pendente", async () => {
  const { pdfs, request } = documents([{ ...purchase, sale_amount_cents: 18000, entry_cents: 4000, entry_status: "pending",
    total_installments_cents: 15000, frequency: "monthly", contract: { status: "accepted", accepted_at: "2026-11-01T14:00:00Z" } }]);
  const response = await request("compra");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(pdfs[0].body, /Entrada prevista: R\$\s40,00/);
  assert.match(pdfs[0].body, /Total da compra com parcelamento: R\$\s190,00/);
  assert.doesNotMatch(pdfs[0].body, /quitou|CPF|Recebemos/);
});

test("comprovante de compra exige vínculo ativo e contrato aceito", async () => {
  const accepted = { ...purchase, sale_amount_cents: 18000, total_installments_cents: 18000,
    contract: { status: "accepted", accepted_at: "2026-11-01T14:00:00Z" } };
  assert.equal((await documents([]).request("compra")).status, 404);
  for (const row of [{ ...accepted, status: "cancelled" }, { ...accepted, contract: { status: "pending" } }]) {
    const { pdfs, request } = documents([row]);
    assert.equal((await request("compra")).status, 409);
    assert.deepEqual(pdfs, []);
  }
});

test("comprovante de compra privado gera um PDF legível com o protocolo e o total registrado", async () => {
  const { request } = documents([{ ...purchase, sale_amount_cents: 15000, total_installments_cents: 15000,
    contract: { status: "accepted", accepted_at: "2026-11-01T14:00:00Z" } }], { realPdf: true });
  const response = await request("compra");
  assert.equal(response.status, 200);
  const pdf = await extractText(new Uint8Array(await response.arrayBuffer()), { mergePages: false });
  assert.equal(pdf.totalPages, 1);
  const content = pdf.text.join(" ");
  assert.match(content, /Comprovante de compra/);
  assert.match(content, /EXEMPLO-1/);
  assert.match(content, /Total da compra com parcelamento: R\$\s*150,00/);
});

test("documentos encaminham a consulta e a sessão ao Go quando a resposta é um PDF válido", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/api/cliente/documento/route.ts", {
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43), loadCustomerOverview: async () => { throw new Error("fallback inesperado"); }, purchaseOutstandingCents: () => 0, purchaseReceiptDate: () => "2026-11-01" },
    "@/lib/pdf": { textPdf: () => new Uint8Array([1]) },
    fetch: async (url, init) => { calls.push({ url: String(url), init }); return new Response("%PDF-1.4\n%%EOF", { headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="nada-consta.pdf"', "cache-control": "no-store" } }); },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET(new Request("https://example.test/api/cliente/documento?tipo=nada-consta&origem=app"));
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/api/cliente/documento");
  assert.equal(new URL(calls[0].url).search, "?tipo=nada-consta&origem=app");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"A".repeat(43)}`);
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="nada-consta.pdf"');
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("documentos preservam o fallback Next quando Go não retorna PDF", async () => {
  const { GET } = loadTs("src/app/api/cliente/documento/route.ts", {
    "@/lib/customer/session": { customerToken: async () => "A".repeat(43), loadCustomerOverview: async () => ({ cpf: "00000000000", name: "Cliente de exemplo", today: "2026-11-25", purchases: [{ ...purchase, status: "cancelled" }] }), purchaseOutstandingCents: () => 0, purchaseReceiptDate: () => null },
    "@/lib/pdf": { textPdf: () => new Uint8Array([1, 2, 3]) },
    fetch: async () => new Response("Unavailable", { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET(new Request(`https://example.test/api/cliente/documento?tipo=quitacao&compra=${saleId}`));
  assert.equal(response.status, 409);
});
