import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const { summarizeSettings } = loadTs("src/app/operador/configuracoes/settings-summary.ts", { "server-only": {}, react: { cache: (fn) => fn } });

test("settings menu shows the values in force", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const summary = summarizeSettings({
    default_addon_rate_bps: 1299, max_installments: 12, approval_valid_days: 7, auto_approve_enabled: false,
    commission_rate_bps: 500, monthly_fee_cents: 9990, late_fee_bps: 200, late_interest_monthly_bps: 100,
    reminder_days_before: 3, overdue_reminder_days: [1, 3, 7, 15, 30], agreement_max_discount_bps: 2500,
    payout_daily_batch: true, payout_batch_min_cents: 5000, beneficiary_legal_name: " ", notice_text: "Manutenção",
    notice_until: "2026-11-28T00:00:00Z", hours_start: 8, hours_end: 18, require_operator_mfa: true,
  }, now);
  assert.equal(summary.taxas, "12,99% mensal");
  assert.equal(summary.parcelamento, "até 12x");
  assert.equal(summary["aprovacao-automatica"], "Desligado");
  assert.match(summary.tarifas, /^5% · R\$\s99,90$/);
  assert.equal(summary.cobranca, "2% + 1%/mês · 2 antes, 5 depois");
  assert.match(summary.repasses, /^Diário · mín\. R\$\s50,00$/);
  assert.equal(summary.contato, "Incompleto");
  assert.equal(summary.avisos, "Nenhum aviso");
  assert.equal(summary.atendimento, "8h às 18h · 2 etapas");
  assert.equal(summary.ofertas, undefined);
  assert.deepEqual(summarizeSettings(null), {});
});
