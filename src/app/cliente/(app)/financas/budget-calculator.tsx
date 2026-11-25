"use client";

import { useState } from "react";
import { parseMoneyCents } from "@/lib/ui/money";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const toCents = (value: string) => { const cents = parseMoneyCents(value); return Number.isFinite(cents) ? cents : 0; };

/** Budget: income minus fixed costs and the installments of this month (calculated on the device). */
export function BudgetCalculator({ installmentsCents }: { installmentsCents: number }) {
  const [income, setIncome] = useState("");
  const [fixed, setFixed] = useState("");
  const incomeCents = toCents(income), fixedCents = toCents(fixed);
  const left = incomeCents - fixedCents - installmentsCents;
  const share = incomeCents ? Math.round(installmentsCents / incomeCents * 100) : 0;
  return <section className="capp-card capp-form" aria-labelledby="budget-calculator-title">
    <h2 className="capp-form-title" id="budget-calculator-title">Quanto sobra no mês?</h2>
    <p className="capp-muted">O cálculo acontece neste aparelho. Os valores digitados ficam só nesta tela.</p>
    <label htmlFor="budget-income">Quanto você recebe por mês (R$)</label>
    <input id="budget-income" className="sensitive-value" inputMode="decimal" value={income} onChange={(event) => setIncome(event.target.value)} placeholder="2.500,00" />
    <label htmlFor="budget-fixed">Gastos fixos: aluguel, contas, mercado (R$)</label>
    <input id="budget-fixed" className="sensitive-value" inputMode="decimal" value={fixed} onChange={(event) => setFixed(event.target.value)} placeholder="1.600,00" />
    <div className="capp-grid" aria-live="polite">
      <div><span>Parcelas deste mês</span><strong className="sensitive-value">{money(installmentsCents)}</strong></div>
      <div><span>Saldo estimado do mês</span><strong className={incomeCents > 0 && left < 0 ? "capp-text-bad" : ""}>{incomeCents > 0 ? <span className="sensitive-value">{money(left)}</span> : "Informe sua renda"}</strong></div>
    </div>
    {incomeCents > 0 && <p className="capp-pay-note"><span className="sensitive-value">{share}%</span> da renda informada vai para pagamentos do crediário que vencem neste mês.</p>}
  </section>;
}
