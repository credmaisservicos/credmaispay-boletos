import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as terms from "../src/lib/billing/payment-terms.ts";
import * as format from "../src/lib/format.ts";
import {
  brazilDayFromInstant, brl, formatBrazilShortDate, formatCalendarDate, formatCents,
  formatDateTime, formatDay, formatLocalDateTime, formatLongDay, formatMonth, formatShortDay, todayInBrazil,
} from "../src/lib/format.ts";
import * as labels from "../src/lib/ui/labels.ts";
import { loadTs } from "./_ts-module.mjs";

test("BRL keeps centavos, the sign and the distinct formatter for amounts already in reais", () => {
  assert.equal(formatCents(0), "R$\u00a00,00");
  assert.equal(formatCents(150001), "R$\u00a01.500,01");
  assert.equal(formatCents(-1), "-R$\u00a00,01");
  assert.equal(brl.format(1500.01), formatCents(150001));
});

test("calendar values retain each label style, while instants use the Brasília calendar", () => {
  const calendar = "2026-01-02";
  const utcInstant = "2026-01-02T00:15:00Z";
  assert.equal(formatCalendarDate(calendar), "02/01/2026");
  assert.equal(formatLongDay(calendar), "2 de janeiro de 2026");
  assert.equal(formatDay(calendar), "2 de jan. de 2026");
  assert.equal(formatShortDay(calendar), "02 de jan.");
  assert.equal(formatMonth(calendar), "janeiro de 2026");
  assert.equal(formatDateTime(utcInstant), "01/01/2026, 21:15");
  assert.equal(formatBrazilShortDate(utcInstant), "01/01/2026");
  assert.equal(brazilDayFromInstant(utcInstant), "2026-01-01");
  assert.equal(brazilDayFromInstant("2026-01-02T03:00:00Z"), "2026-01-02");
});

test("the labels module remains compatible and derives today's date at Brasília midnight", ({ mock }) => {
  assert.equal(labels.brl, brl);
  assert.equal(labels.formatCents, formatCents);
  assert.equal(labels.formatDay, formatDay);
  assert.equal(labels.formatShortDay, formatShortDay);
  assert.equal(labels.formatMonth, formatMonth);
  assert.equal(labels.formatDateTime, formatDateTime);
  assert.equal(labels.todayInBrazil, todayInBrazil);
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-01-01T02:59:59Z") });
  assert.equal(todayInBrazil(), "2025-12-31");
  assert.equal(todayInBrazil(1), "2026-01-01");
  mock.timers.tick(1000);
  assert.equal(todayInBrazil(), "2026-01-01");
});

test("the local draft timestamp retains the device's date and time format", () => {
  const instant = "2026-01-02T00:15:00Z";
  const expected = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(instant));
  assert.equal(formatLocalDateTime(instant), expected);
});

test("the carnê renders paid entry instants and settlement dates in their original formats", () => {
  const hide = () => null;
  const shared = { "react/jsx-runtime": jsxRuntime, "next/image": { default: hide }, "@/components/credcompras-identity": { CredComprasIdentity: hide },
    "lucide-react": { ArrowLeft: hide, ExternalLink: hide, Scissors: hide }, "@/lib/format": format };
  const stubs = loadTs("src/components/billing/carnet-stubs.tsx", shared);
  const { CarnetDocument } = loadTs("src/components/billing/carnet-document.tsx", {
    ...shared, "next/link": { default: "a" }, "@/lib/billing/payment-terms": terms,
    "@/components/billing/print-carnet-button": { PrintCarnetButton: hide }, "@/components/billing/carnet-stubs": stubs,
  });
  const html = renderToStaticMarkup(jsxRuntime.jsx(CarnetDocument, {
    sale: { sale_amount_cents: 150001, entry_cents: 25001, installment_count: 1,
      payment_frequency: "monthly", addon_rate_bps: 0, total_installments_cents: 125000,
      entry_status: "paid", entry_paid_at: "2026-01-02T00:15:00Z" },
    customer: { full_name: "Pessoa de teste", protocol: "QA" }, storeName: "Loja fictícia", backHref: "/teste",
    installments: [{ id: "p1", installment_number: 1, due_on: "2026-02-02", amount_cents: 125000, status: "paid" }],
  }));
  assert.match(html, /R\$\s1\.500,01/);
  assert.match(html, /Entrada \(paga em 01\/01\/2026\).*?R\$\s250,01/);
  assert.match(html, /<td>2 de fevereiro de 2026<\/td>/);
  assert.match(html, /<dt>Vencimento<\/dt><dd>02\/02\/2026<\/dd>/);
});

test("the agreement and cancellation previews preserve dates, centavos and rounding", () => {
  const hide = () => null;
  const shared = { "react/jsx-runtime": jsxRuntime, "@/lib/format": format,
    "@/components/modal-action": { ModalAction: ({ children }) => children }, "lucide-react": { Handshake: hide, XCircle: hide } };
  const { AgreementForm } = loadTs("src/components/billing/agreement-form.tsx", {
    ...shared, react: { useActionState: () => [{}, () => {}, false], useState: (initial) => [initial, () => {}] },
    "@/app/actions/agreements": {}, "@/lib/billing/late-charges": { lateChargesCents: () => 0 },
  });
  const agreement = renderToStaticMarkup(jsxRuntime.jsx(AgreementForm, {
    saleId: "s1", applicationId: "a1", today: "2026-02-02", maxFirstDue: "2026-03-04", policy: {},
    installments: [{ id: "p1", number: 2, dueOn: "2026-01-02", amountCents: 150001 }],
  }));
  assert.match(agreement, /Parcela 2 · 02\/01\/2026 · R\$\s1\.500,01/);
  assert.match(agreement, /3 × R\$\s500,00 \(\+ centavos nas primeiras\)/);
  const { SaleCancellationEffect } = loadTs("src/components/cancel-form.tsx", {
    ...shared, "@/components/pending-submit": { PendingSubmit: hide },
  });
  const cancellation = renderToStaticMarkup(jsxRuntime.jsx(SaleCancellationEffect, { preview: {
    open_installments: 2, open_cents: 150001, paid_installments: 0, scheduled_reminders: 1,
    pending_payouts: 1, pending_payouts_cents: 71101, entry_status: "paid", entry_cents: 5001,
  } }));
  assert.match(cancellation, /R\$\s1\.500,01/);
  assert.match(cancellation, /R\$\s711,01/);
  assert.match(cancellation, /Entrada de R\$\s50,01/);
});
