"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FilePlus2 } from "lucide-react";
import { calculateInstallmentTerms, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const toCents = (value: string) => { const number = Number(value.replace(/\./g, "").replace(",", ".")); return Number.isFinite(number) ? Math.round(number * 100) : NaN; };

/** Quick simulation with the current default rates (the analyst may approve different terms). */
export function Simulator({ rates, commissionRateBps }: { rates: Record<PaymentFrequency, number>; commissionRateBps: number }) {
  const [amount, setAmount] = useState("1000,00");
  const [entry, setEntry] = useState("0");
  const [frequency, setFrequency] = useState<PaymentFrequency>("monthly");
  const options = [2, 3, 4, 5, 6, 8, 10, 12];
  const saleCents = toCents(amount), entryCents = toCents(entry || "0");
  const valid = Number.isSafeInteger(saleCents) && saleCents > 0 && Number.isSafeInteger(entryCents) && entryCents >= 0 && entryCents < saleCents;
  const table = useMemo(() => valid ? options.map((count) => ({ count, ...calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count, rateBps: rates[frequency] }) })) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- options is a constant list.
    [valid, saleCents, entryCents, frequency, rates]);
  const storeReceives = valid ? saleCents - Math.round(saleCents * commissionRateBps / 10000) : 0;
  const prefill = (count: number) => `/loja/solicitacoes/nova?valor=${(saleCents / 100).toFixed(2)}&entrada=${(entryCents / 100).toFixed(2)}&parcelas=${count}&frequencia=${frequency}`;

  return <div className="detail-main">
    <section className="detail-card">
      <h2>Condições</h2><p>Taxa {frequency === "monthly" ? "mensal" : frequency === "weekly" ? "semanal" : "quinzenal"} atual: {(rates[frequency] / 100).toFixed(2).replace(".", ",")}% por parcela sobre o valor da venda.</p>
      <div className="form-grid">
        <div className="form-field"><label htmlFor="sim-amount">Valor da venda (R$)</label><input id="sim-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
        <div className="form-field"><label htmlFor="sim-entry">Entrada (R$)</label><input id="sim-entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} /></div>
        <div className="form-field"><label htmlFor="sim-frequency">Frequência</label><select id="sim-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}>{PAYMENT_FREQUENCIES.map((item) => <option key={item} value={item}>{PAYMENT_FREQUENCY_LABELS[item]}</option>)}</select></div>
      </div>
      {!valid && <p className="form-error" role="alert">Informe o valor da venda e uma entrada menor que ela.</p>}
      {valid && <p className="status-explainer">A loja recebe {money.format(storeReceives / 100)} (venda menos a comissão de {(commissionRateBps / 100).toFixed(2).replace(".", ",")}%), conforme o cliente paga.</p>}
    </section>
    <section className="panel">
      <div className="panel-header"><div><h2>Parcelas possíveis</h2><p>Estimativa. A CredMaisPay pode aprovar condições diferentes.</p></div></div>
      {valid && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[420px]" aria-live="polite">
        <thead><tr><th>Parcelas</th><th>Valor da parcela</th><th>Total a prazo</th><th><span className="screen-reader-only">Ação</span></th></tr></thead>
        <tbody>{table.map((row) => <tr key={row.count}><td>{row.count}x</td><td className="font-bold">{money.format(row.installmentCents / 100)}</td><td>{money.format((row.totalCents + entryCents) / 100)}</td>
          <td className="text-right"><Link className="table-link" href={prefill(row.count)}><FilePlus2 size={12} className="mr-1 inline" />Usar na solicitação</Link></td></tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
