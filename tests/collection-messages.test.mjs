import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { DEFAULT_MESSAGES, MESSAGE_KEYS, reminderTemplateKey, renderMessage, renderCustomerMessageBody, sampleValues } = loadTs("src/lib/messages/templates.ts");

test("the recurring late reminder describes the situation without claiming to be the last", () => {
  for (const key of ["email_overdue_3", "whatsapp_overdue_3"]) {
    const template = DEFAULT_MESSAGES[key];
    const stage = MESSAGE_KEYS.find(entry => entry.key === key);
    const message = renderMessage(`${template.subject ?? ""}\n${template.body}`, sampleValues());
    assert.doesNotMatch(`${stage.label}\n${message}`, /último|antes da cobrança|regularize/i);
    assert.match(message, /em atraso desde/);
    assert.ok(message.includes(sampleValues().valor_atualizado));
    assert.ok(message.includes(sampleValues().protocolo));
  }
});

test("late reminder templates direct requests to customer support", () => {
  for (const key of ["email_overdue_2", "whatsapp_overdue_2", "email_overdue_3", "whatsapp_overdue_3"]) {
    assert.match(DEFAULT_MESSAGES[key].body, /Atendimento no app da CredCompras/);
    assert.doesNotMatch(DEFAULT_MESSAGES[key].body, /responda/i);
  }
});

test("all payment messages retain payment context when administrators omit template fields", () => {
  const sample = sampleValues();
  for (const [key, amount] of [
    ["email_reminder", sample.valor], ["whatsapp_reminder", sample.valor],
    ["email_overdue", sample.valor_atualizado], ["whatsapp_overdue_3", sample.valor_atualizado],
    ["email_paid", sample.valor], ["whatsapp_paid", sample.valor],
  ]) {
    const body = renderCustomerMessageBody(key, "Olá, {{nome}}.", sample);
    assert.ok(body.includes(amount));
    assert.ok(body.includes(sample.protocolo));
    if (key.endsWith("_paid")) {
      assert.ok(body.includes(sample.parcela));
      // The only link in a "payment received" message is the receipt; never a payment link.
      assert.ok(body.includes(sample.link_comprovante));
      assert.ok(!body.includes(sample.link) && !body.includes(sample.link_pix));
    } else {
      assert.ok(body.includes(sample.link));
      assert.ok(body.includes(sample.link_pix));
    }
  }
});

test("completed templates and Pix-only messages include each available field only once", () => {
  const sample = sampleValues();
  const complete = "{{valor_atualizado}} · {{protocolo}} · {{link}} · {{link_pix}}";
  assert.equal(renderCustomerMessageBody("whatsapp_overdue_3", complete, sample), `${renderMessage(complete, sample)}\n\nO link de pagamento vale por 7 dias.`);
  const pixOnly = { ...sample, link: sample.link_pix };
  const reminder = renderCustomerMessageBody("whatsapp_reminder", "Sua parcela vence hoje", pixOnly);
  assert.equal(reminder.split(pixOnly.link).length - 1, 1);
  const welcome = renderCustomerMessageBody("email_welcome", "Olá, {{nome}}", sample);
  assert.ok(welcome.includes(sample.link_cliente));
  assert.ok(welcome.includes(sample.protocolo));
  assert.ok(!welcome.includes(sample.valor));
});

test("e-mail and WhatsApp both include the same validity only when a Pix link is present", () => {
  const sample = sampleValues();
  for (const key of ["email_reminder", "whatsapp_reminder"]) {
    assert.match(renderCustomerMessageBody(key, "Olá, {{nome}}.", sample), /O link de pagamento vale por 7 dias\./);
    assert.doesNotMatch(renderCustomerMessageBody(key, "Olá, {{nome}}.", { ...sample, link_pix: "" }), /7 dias/);
  }
});

test("an overdue reminder uses the stage saved on the job in either channel", () => {
  assert.equal(reminderTemplateKey("email", "2026-11-20", "2026-11-25", 2), "email_overdue_2");
  assert.equal(reminderTemplateKey("whatsapp", "2026-11-20", "2026-11-25", 3), "whatsapp_overdue_3");
  assert.equal(reminderTemplateKey("whatsapp", "2026-11-25", "2026-11-25", null), "whatsapp_reminder");
});
