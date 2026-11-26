import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { DEFAULT_MESSAGES, MESSAGE_KEYS, renderMessage, sampleValues } = loadTs("src/lib/messages/templates.ts");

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
    assert.match(DEFAULT_MESSAGES[key].body, /Atendimento no app da CredMaisPay/);
    assert.doesNotMatch(DEFAULT_MESSAGES[key].body, /responda/i);
  }
});
