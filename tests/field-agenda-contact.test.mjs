import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

test("the field agenda opens WhatsApp for the authorized Brazilian contact and leaves unavailable phones alone", async () => {
  const contact = { id: "retorno-a", full_name: "Contato fictício A", phone: "(11) 90000-0001", return_on: "2026-11-28", stage: "new" };
  const invalid = { ...contact, id: "retorno-b", full_name: "Contato fictício B", phone: "ramal 42" };
  const loads = [];
  const { default: Agenda } = loadTs("src/app/rua/agenda/page.tsx", {
    "react/jsx-runtime": jsx,
    "next/link": { default: "a" },
    "lucide-react": { Phone: () => null, MessageCircle: () => null },
    "@/components/modal-action": { ModalAction: () => null },
    "@/lib/commercial-alerts.mjs": { fieldHref: path => path },
    "@/components/commercial-alerts": { FieldAlertSummary: () => null },
    "@/components/commercial-alerts-field": { FieldListFilters: () => null, FieldListPagination: () => null, FieldContactHistory: () => null },
    "../field-forms": { FieldContactForm: () => null },
    "../oportunidades/customer-field-modules-ui": { FieldModuleFeedback: () => null },
    "@/lib/store/health": loadTs("src/lib/store/health.ts"),
    "@/lib/customer-field-modules-data": { FIELD_STAGES: { new: "Novo contato" }, loadFieldModules: async (...args) => {
      loads.push(args);
      return { panel: { today: "2026-11-28", opportunities: [contact, invalid] }, filters: {} };
    } },
  });
  const html = renderToStaticMarkup(await Agenda({ searchParams: Promise.resolve({}) }));
  assert.deepEqual(loads, [[undefined, {}, true]]);
  assert.match(html, /href="https:\/\/wa\.me\/5511900000001"[^>]+aria-label="Abrir WhatsApp com Contato fictício A"/);
  assert.match(html, /href="tel:\+5511900000001"/);
  assert.doesNotMatch(html, /(?:Ligar para|Abrir WhatsApp com) Contato fictício B|ramal/);
});
