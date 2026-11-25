import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const token = "Q".repeat(43);
const portalUrl = `https://crediario.example/c/${token}`;
const templatesModule = loadTs("src/lib/messages/templates.ts");

function loadSendSaleLinks(sendCustomerMessageDelivery) {
  return loadTs("src/lib/messages/welcome.ts", {
    "server-only": {},
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/messages/templates": templatesModule,
    "@/lib/messages/delivery": { sendCustomerMessageDelivery },
  }).sendSaleLinks;
}

const rows = {
    sales: { application_id: "application", store_id: "store" },
    applications: { customer_id: "customer", protocol: "CMP-QA" },
    customers: { full_name: "Cliente QA", phone: "5511999999999", email: "qa@example.invalid" },
    stores: { name: "Loja QA" },
};

function welcomeClient(templates) {
  return {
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

test("manual contract delivery sends only to the selected registered channel", async () => {
  const sent = [];
  const sendSaleLinks = loadSendSaleLinks(async message => {
    sent.push(message);
    return { whatsapp: message.phone ? "accepted" : "skipped", email: message.email ? "accepted" : "skipped" };
  });
  const client = welcomeClient([]);
  for (const channel of ["email", "whatsapp"]) {
    assert.equal(await sendSaleLinks(client, "sale", portalUrl, "https://crediario.example", channel), "accepted");
    const message = sent.at(-1);
    assert.equal(message.phone ?? null, channel === "whatsapp" ? rows.customers.phone : null);
    assert.equal(message.email ?? null, channel === "email" ? rows.customers.email : null);
  }
});

test("welcome messages contain the contract link exactly once with or without the template placeholder", async () => {
  for (const body of ["Ola, {{nome}}. Sua compra foi aprovada.", "Ola, {{nome}}. Link: {{link_cliente}}"]){
    const sent = [];
    const templates = [
      { key: "email_welcome", subject: "Sua compra", body },
      { key: "whatsapp_welcome", subject: null, body },
    ];
    const client = welcomeClient(templates);
    const sendSaleLinks = loadSendSaleLinks(async message => { sent.push(message); return { whatsapp: "accepted", email: "skipped" }; });

    const result = await sendSaleLinks(client, "sale", portalUrl, "https://crediario.example", "whatsapp");

    assert.equal(result, "accepted");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].whatsappText.split(portalUrl).length - 1, 1);
    assert.equal(sent[0].emailText.split(portalUrl).length - 1, 1);
  }
});

test("an ambiguous provider error does not try the other contact", async () => {
  let attempts = 0;
  const sendSaleLinks = loadSendSaleLinks(async () => { attempts++; throw new Error("temporary failure"); });
  assert.equal(await sendSaleLinks(welcomeClient([]), "sale", portalUrl, "https://crediario.example", "email"), "unknown");
  assert.equal(attempts, 1);
});
