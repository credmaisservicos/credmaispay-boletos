import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const id = "123e4567-e89b-12d3-a456-426614174000";
const other = "123e4567-e89b-12d3-a456-426614174001";
const notice = (event_type, rest = {}) => ({ event_type, href: null, application_id: null, details: null, ...rest });

test("notifications locate the actual request and preserve the panel boundary", () => {
  const { notificationHref } = loadTs("src/lib/ui/notifications.ts");
  assert.equal(notificationHref(notice("customer.request", { href: "/operador/atendimentos", details: { request_id: id } }), "operator"), `/operador/atendimentos?pedido=${id}#detalhe`);
  assert.equal(notificationHref(notice("document.flagged", { application_id: id, href: "/loja/../operador/documentos" }), "store"), `/loja/solicitacoes/${id}#documentos`);
  assert.equal(notificationHref(notice("support.message", { application_id: other, href: `/loja/suporte/${id}` }), "store"), `/loja/suporte/${id}`);
  assert.equal(notificationHref(notice("credit.low_balance"), "store"), "/loja/consultas/recarga");
  assert.equal(notificationHref(notice("lgpd.due"), "operator"), "/operador/lgpd");
  assert.equal(notificationHref(notice("store.onboarding_idle", { href: `/operador/lojas/${id}?aba=config` }), "operator"),
    `/operador/lojas/${id}?aba=config#credenciamento`);
});

test("the identity flow opens only the specific contract the active customer session can read", async () => {
  const attempts = [];
  let session = null;
  let contractStatus = "pending";
  const { identityContractHref } = loadTs("src/lib/identity/continuation.ts", {
    "@/lib/customer/session": {
      customerToken: async () => session,
      customerRpc: async (name, args) => {
        attempts.push([name, args]);
        return contractStatus && { status: contractStatus };
      },
    },
  });
  const client = { from(name) {
    assert.equal(name, "sales");
    return { select() { return this; }, eq(column, value) { assert.deepEqual([column, value], ["application_id", id]); return this; }, async maybeSingle() { return { data: { id: other, status: "active" }, error: null }; } };
  } };
  assert.equal(await identityContractHref(client, id), null);
  assert.deepEqual(attempts, []);
  session = "approved-session";
  contractStatus = null;
  assert.equal(await identityContractHref(client, id), null);
  contractStatus = "pending";
  assert.equal(await identityContractHref(client, id), `/cliente/compras/${other}#contrato`);
  assert.deepEqual(attempts.at(-1), ["customer_contract", { p_token: session, p_sale_id: other }]);
});
