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
  return <section className="capp-card capp-form">
    <h2 className="capp-form-title">Calculadora de orçamento</h2>
    <label htmlFor="budget-income">Quanto você recebe por mês (R$)</label>
    <input id="budget-income" className="sensitive-value" inputMode="decimal" value={income} onChange={(event) => setIncome(event.target.value)} placeholder="2.500,00" />
    <label htmlFor="budget-fixed">Gastos fixos: aluguel, contas, mercado (R$)</label>
    <input id="budget-fixed" className="sensitive-value" inputMode="decimal" value={fixed} onChange={(event) => setFixed(event.target.value)} placeholder="1.600,00" />
    <div className="capp-grid">
      <div><span>Parcelas deste mês</span><strong className="sensitive-value">{money(installmentsCents)}</strong></div>
      <div><span>Sobra no mês</span><strong className={left < 0 ? "capp-text-bad" : ""}>{incomeCents ? <span className="sensitive-value">{money(left)}</span> : "—"}</strong></div>
    </div>
    {incomeCents > 0 && <p className={share > 30 ? "capp-toast is-bad" : "capp-toast is-good"}>{share}% da sua renda vai para parcelas.{share > 30 ? " Está alto: evite novas compras parceladas por enquanto." : " Está dentro de um limite saudável (até 30%)."}</p>}
  </section>;
}
