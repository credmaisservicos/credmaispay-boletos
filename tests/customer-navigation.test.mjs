import assert from "node:assert/strict";
import test from "node:test";
import { historyReturnHref, paymentListHref, paymentDetailHref, purchaseListQuery, supportHref } from "../src/app/cliente/(app)/navigation.mjs";
import { loadTs } from "./_ts-module.mjs";
import { z } from "zod";
import { boundedInteger } from "../src/lib/customer-field-modules.mjs";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

test("purchase navigation retains only the recognized filter and bounded search", () => {
  const query = purchaseListQuery({ q: "  Óculos & sol  ", status: "quitadas", next: "https://other.test" });
  assert.equal(query.toString(), "status=quitadas&q=%C3%93culos+%26+sol");
  assert.equal(purchaseListQuery({ status: ["quitadas"], q: "a".repeat(130) }).get("q").length, 120);
  assert.equal(purchaseListQuery({ status: "other", q: ["a"] }).toString(), "");
});

test("purchase month remains in the query when returning from a purchase", () => {
  assert.equal(purchaseListQuery({ q: "Óculos", status: "andamento", periodo: "2026-11" }).toString(), "status=andamento&q=%C3%93culos&periodo=2026-11");
  for (const periodo of ["2026-00", "2026-13", "2026", ["2026-11"]]) {
    assert.equal(purchaseListQuery({ periodo }).has("periodo"), false);
  }
});

test("the support API returns the protocol for the request created by the authenticated session", async () => {
  const { POST } = loadTs("src/app/api/cliente/pedido/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => "customer-session-qa",
      customerRpc: async () => "123e4567-e89b-12d3-a456-426614174000",
    },
    "@/lib/http/bounded-body": { readBoundedFormData: (request) => request.formData() },
  });
  const body = new FormData();
  body.set("kind", "duvida");
  body.set("message", "Quero acompanhar este pedido.");
  const response = await POST(new Request("https://example.test/api/cliente/pedido", { method: "POST", body, headers: { accept: "application/json" } }));
  const { location } = await response.json();
  const next = new URL(location, "https://example.test");
  assert.equal(next.pathname, "/cliente/atendimento");
  assert.equal(next.searchParams.get("pedido"), "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(next.hash, "#confirmacao");
  assert.ok(!next.searchParams.has("message"));
});

test("renegotiation shows the protocol returned by the server without resubmitting the quote", async () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  let calls = 0;
  const { sendRenegotiation } = loadTs("src/app/actions/customer-field-modules.ts", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect: (path) => { throw new Error(path); } },
    zod: { z },
    "@/lib/customer/session": {
      customerToken: async () => "customer-session-qa",
      customerRpc: async () => { calls++; return { request_id: id }; },
    },
    "@/lib/ui/money": { parseMoneyCents: () => 100 },
    "@/lib/customer-field-modules.mjs": { boundedInteger },
  });
  const body = new FormData();
  Object.entries({ sale_id: id, entry: "1,00", count: "2", total: "400", confirm: "yes" }).forEach(([name, value]) => body.set(name, value));
  await assert.rejects(sendRenegotiation(body), { message: `/cliente/atendimento?enviado=1&pedido=${id}#confirmacao` });
  assert.equal(calls, 1);
});

test("support links keep the selected purchase and payment without accepting URL fragments from their labels", () => {
  assert.equal(supportHref("comprovante", "sale-1", "Entrada do acordo #1"), "/cliente/atendimento?assunto=comprovante&compra=sale-1&item=Entrada+do+acordo+%231#novo");
  assert.equal(supportHref("comprovante"), "/cliente/atendimento?assunto=comprovante#novo");
});

test("history return uses the current filter, page and read state without accepting another destination", () => {
  assert.equal(historyReturnHref("pagina=4&tipo=renegociacao&novidades=1"), "/cliente/historico?pagina=4&tipo=renegociacao&novidades=1");
  assert.equal(historyReturnHref("pagina=4&tipo=invalid&voltar=https%3A%2F%2Fexample.test"), "/cliente/historico?pagina=4");
  assert.equal(historyReturnHref("https://other.test"), "/cliente/historico");
  assert.equal(historyReturnHref(undefined), null);
});

test("payment details preserve purchase and period when returning to the list", () => {
  const filters = { status: "atraso", period: "2026-11", purchase: "sale-1" };
  assert.equal(paymentListHref(filters), "/cliente/pagamentos?status=atraso&periodo=2026-11&compra=sale-1#lista");
  const view = new URL(paymentDetailHref(filters, "sale-1-Entrada #1"), "https://example.test");
  assert.equal(view.searchParams.get("compra"), "sale-1");
  assert.equal(view.searchParams.get("periodo"), "2026-11");
  assert.equal(view.searchParams.get("item"), "sale-1-Entrada #1");
  assert.equal(view.hash, "#detalhe");
});

test("the account records tabs keep all three destinations and describe the active view", () => {
  const { CustomerRecordsNav } = loadTs("src/app/cliente/(app)/customer-records-nav.tsx", { "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" } });
  const hrefs = { historico: "/cliente/historico", pagos: "/cliente/pagamentos?status=pagos", documentos: "/cliente/documentos" };
  const descriptions = { historico: /interesses de compra, pedidos e pós-venda/, pagos: /pagamentos confirmados e comprovantes/, documentos: /contratos, recibos e declarações/ };
  for (const current of Object.keys(hrefs)) {
    const html = renderToStaticMarkup(CustomerRecordsNav({ current }));
    assert.match(html, /aria-label="Registros da sua conta"/);
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), Object.values(hrefs));
    assert.deepEqual([...html.matchAll(/href="([^"]+)" aria-current="page"/g)].map(match => match[1]), [hrefs[current]]);
    assert.match(html, descriptions[current]);
  }
});

test("requesting Pix from a boleto never falls back to a new charge", async () => {
  const saleId = "123e4567-e89b-12d3-a456-426614174000";
  let token = null;
  let pix = null;
  let individualCalls = 0;
  const boletoCalls = [];
  const { POST } = loadTs("src/app/api/cliente/pix/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }) },
    "@/lib/bank/installment-charge": { issueInstallmentPix: async () => { individualCalls++; return { ok: false, reason: "not_found" }; } },
    "@/lib/bank/boleto-pix": { customerBoletoPix: async (...args) => { boletoCalls.push(args); return pix; } },
    "@/lib/customer/session": { customerToken: async () => token },
    "@/lib/http/bounded-body": loadTs("src/lib/http/bounded-body.ts"),
  });
  const send = (existing_boleto) => POST(new Request("https://example.invalid/api/cliente/pix", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, number: 3, agreement: true, existing_boleto }),
  }));
  assert.equal((await send(true)).status, 401);
  assert.equal(boletoCalls.length, 0);
  token = "session-synthetic";
  assert.equal((await send(true)).status, 409);
  assert.deepEqual(boletoCalls, [[token, saleId, 3, true, "sandbox"]]);
  pix = { copyPaste: "PIX-QA", expiresAt: "2099-10-10T12:00:00Z", amountCents: 100 };
  const response = await send(true);
  assert.deepEqual(await response.json(), pix);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(individualCalls, 0);
});

test("payment review honors both the server state and older open proof requests", () => {
  const { proofPendingSales } = loadTs("src/lib/customer/session.ts", { react: { cache: (fn) => fn } });
  const purchases = [
    { sale_id: "a", payment_review_pending: true },
    { sale_id: "b", payment_review_pending: false },
    { sale_id: "c" },
    { sale_id: "d", protocol: "stored-before-sale-id" },
  ];
  const requests = [
    { sale_id: "b", kind: "comprovante", status: "open" },
    { protocol: "stored-before-sale-id", kind: "comprovante", status: "open" },
    { sale_id: "c", kind: "comprovante", status: "closed" },
  ];
  assert.deepEqual([...proofPendingSales({ purchases, requests })].sort(), ["a", "b", "d"]);
});

test("the customer calendar uses the CredCompras name and keeps existing event identifiers", async () => {
  const { GET } = loadTs("src/app/api/cliente/calendario/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => null,
      loadCustomerOverview: async () => ({}),
      openItems: () => [{
        key: "sale-1-1",
        due_on: "2026-12-20",
        amount_cents: 15000,
        label: "Parcela 1/1",
        purchase: { product: "Produto QA" },
      }],
    },
  }, { STORE_HOST: "credcompras.com" });

  const response = await GET();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="vencimentos-credcompras.ics"');
  const lines = (await response.text()).split("\r\n");
  assert.ok(lines.includes("PRODID:-//CredCompras//Crediario//PT"));
  assert.ok(lines.includes("X-WR-CALNAME:CredCompras - vencimentos"));
  assert.ok(lines.includes("UID:sale-1-1@credmaispay"));
  assert.ok(lines.some(line => line.startsWith("SUMMARY:Vencimento CredCompras:")));
  assert.ok(lines.some(line => line.endsWith("https://credcompras.com/cliente")));
});

test("the customer calendar forwards its HttpOnly session to Go without caching", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/api/cliente/calendario/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => "A".repeat(43),
      loadCustomerOverview: async () => { throw new Error("Next fallback should not run after a valid Go response"); },
      openItems: () => [],
    },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR", { status: 200, headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'attachment; filename="vencimentos-credcompras.ics"',
        "cache-control": "no-store",
      } });
    },
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/api/cliente/calendario");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${"A".repeat(43)}`);
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "manual");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.signal.aborted, false);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="vencimentos-credcompras.ics"');
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("the customer calendar returns to Next when Go is unavailable", async () => {
  const { GET } = loadTs("src/app/api/cliente/calendario/route.ts", {
    "@/lib/customer/session": {
      customerToken: async () => "A".repeat(43),
      loadCustomerOverview: async () => ({}),
      openItems: () => [{ key: "sale-1-1", due_on: "2026-12-28", amount_cents: 15000, label: "Parcela 1/1", purchase: { product: "Produto QA" } }],
    },
    fetch: async () => new Response("Unavailable", { status: 503 }),
  }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
  const response = await GET();
  assert.equal(response.status, 200);
  assert.match(await response.text(), /UID:sale-1-1@credmaispay/);
});
