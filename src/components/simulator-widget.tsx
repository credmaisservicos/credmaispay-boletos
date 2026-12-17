"use client";

import { useState } from "react";
import Link from "next/link";
import { calculateInstallmentTerms, formatInstallmentBreakdown, installmentCounts, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";

export type SimulationRates = { monthly_bps: number; weekly_bps: number; fortnightly_bps: number; max_installments: number };
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toCents = (value: string) => { const number = Number(value.replace(/\./g, "").replace(",", ".")); return Number.isFinite(number) ? Math.round(number * 100) : 0; };

/** Installment simulation with the current CredCompras rates (estimate; the analysis defines the final terms). */
export function SimulatorWidget({ rates, maxInstallments = rates.max_installments, variant = "panel" }: { rates: SimulationRates; maxInstallments?: number; variant?: "panel" | "app" }) {
  const [amount, setAmount] = useState("1.000,00");
  const [entry, setEntry] = useState("0");
  const [frequency, setFrequency] = useState<PaymentFrequency>("monthly");
  const rateBps = frequency === "weekly" ? rates.weekly_bps : frequency === "fortnightly" ? rates.fortnightly_bps : rates.monthly_bps;
  const sale = toCents(amount), entryCents = toCents(entry);
  const options = installmentCounts(maxInstallments).map((count) => {
    try { return { count, ...calculateInstallmentTerms({ saleAmountCents: sale, entryCents, count, rateBps }) }; } catch { return null; }
  }).filter(Boolean) as { count: number; totalCents: number }[];
  const app = variant === "app";
  return <div className={app ? "capp-card capp-form" : "detail-card decision-form"}>
    <div className={app ? "capp-form-row" : "form-grid"}>
      <div className={app ? "" : "form-field"}><label htmlFor="sim-amount">Valor da compra (R$)</label><input id="sim-amount" className="sensitive-value" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
      <div className={app ? "" : "form-field"}><label htmlFor="sim-entry">Entrada (R$)</label><input id="sim-entry" className="sensitive-value" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} /></div>
    </div>
    <div className={app ? "" : "form-field"}><label htmlFor="sim-frequency">Pagamento</label><select id="sim-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}>{(["monthly", "fortnightly", "weekly"] as const).map((item) => <option key={item} value={item}>{PAYMENT_FREQUENCY_LABELS[item]}</option>)}</select></div>
    <p className={app ? "capp-muted" : "status-explainer"}>Acréscimo de {percent.format(rateBps / 10_000)} sobre o valor da compra em cada parcela.</p>
    {options.length === 0 ? <p className={app ? "capp-muted" : "status-explainer"}>Informe um valor maior que a entrada.</p> : <ul className="sim-options">{options.map((option) => <li key={option.count}>
      <strong><span className="sensitive-value">{formatInstallmentBreakdown(option.count, option.totalCents, money)}</span></strong><small>total <span className="sensitive-value">{money(option.totalCents + entryCents)}</span></small>
      {app && <Link className="capp-button is-secondary" href={`/cliente/oportunidades?${new URLSearchParams({ valor: (sale / 100).toFixed(2), entrada: (entryCents / 100).toFixed(2), parcelas: String(option.count), frequencia: frequency })}`}>Tenho interesse em {option.count} parcelas</Link>}
    </li>)}</ul>}
    <small className={app ? "capp-muted" : "text-muted"}>Simulação com as taxas atuais. As condições finais dependem da análise de crédito da CredCompras.</small>
  </div>;
}
