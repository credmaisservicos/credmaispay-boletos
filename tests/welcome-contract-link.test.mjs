import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const token = "Q".repeat(43);
const portalUrl = `https://crediario.example/c/${token}`;
const templatesModule = loadTs("src/lib/messages/templates.ts");

function loadWelcome(sendCustomerMessageDelivery) {
  return loadTs("src/lib/messages/welcome.ts", {
    "server-only": {},
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/messages/templates": templatesModule,
    "@/lib/messages/delivery": { sendCustomerMessageDelivery },
  }).sendWelcome;
}

const rows = {
    sales: { application_id: "application", store_id: "store" },
    applications: { customer_id: "customer", protocol: "CMP-QA" },
    customers: { full_name: "Cliente QA", phone: "5511999999999", email: "qa@example.invalid" },
    stores: { name: "Loja QA" },
};

function welcomeClient(templates) {
  return {
    rpc: async () => ({ data: token, error: null }),
    from(table) {
      const query = {
        select() { return this; },
        eq() { return this; },
        in() { return this; },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        then(resolve, reject) { return Promise.resolve({ data: templates, error: null }).then(resolve, reject); },
      };
      return query;
    },
  };
}

test("welcome messages contain the contract link exactly once with or without the template placeholder", async () => {
  for (const body of ["Ola, {{nome}}. Sua compra foi aprovada.", "Ola, {{nome}}. Link: {{link_cliente}}"]){
    const sent = [];
    const templates = [
      { key: "email_welcome", subject: "Sua compra", body },
      { key: "whatsapp_welcome", subject: null, body },
    ];
    const client = welcomeClient(templates);
    const sendWelcome = loadWelcome(async message => { sent.push(message); return { whatsapp: "accepted", email: "accepted" }; });

    const result = await sendWelcome(client, "sale", "https://crediario.example");

    assert.equal(result.portalToken, token);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].whatsappText.split(portalUrl).length - 1, 1);
    assert.equal(sent[0].emailText.split(portalUrl).length - 1, 1);
  }
});

test("welcome keeps the generated portal token available when message preparation throws", async () => {
  const sendWelcome = loadWelcome(async () => ({ whatsapp: "accepted", email: "accepted" }));
  const client = { rpc: async () => ({ data: token, error: null }), from() { throw new Error("temporary read failure"); } };

  const result = await sendWelcome(client, "sale", "https://crediario.example");

  assert.equal(result.portalToken, token);
  assert.equal(result.whatsapp, "unknown");
  assert.equal(result.email, "unknown");
});

test("welcome reports portal-link creation failure separately and does not send a broken link", async () => {
  const sent = [];
  const client = welcomeClient([]);
  client.rpc = async () => ({ data: null, error: { message: "template unavailable" } });
  const sendWelcome = loadWelcome(async message => { sent.push(message); return { whatsapp: "accepted", email: "accepted" }; });

  const result = await sendWelcome(client, "sale", "https://crediario.example");

  assert.equal(result.portalLink, "failed");
  assert.equal(result.whatsapp, "skipped");
  assert.equal(result.email, "skipped");
  assert.equal(sent.length, 0);
});
