"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { MessageCircle } from "lucide-react";
import { calculateInstallmentTerms, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { parseMoneyCents } from "@/lib/ui/money";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const typed = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
// Installment counts that make sense for each frequency.
const COUNTS: Record<PaymentFrequency, number[]> = {
  monthly: [1, 2, 3, 4, 5, 6, 8, 10, 12],
  fortnightly: [1, 2, 4, 6, 8, 10, 12, 16, 20, 24],
  weekly: [1, 4, 6, 8, 10, 12, 16, 20, 24],
};

export type SimProduct = { id: string; name: string; price_cents: number; entry_cents: number; payment_frequency: string };

/** Quick simulation with the current default rates (the analyst may approve different terms). */
export function Simulator({ rates, commissionRateBps, storeName, products, initial, maxInstallments = 12, customerId, customerPhone }: {
  rates: Record<PaymentFrequency, number>; commissionRateBps: number; storeName: string; products: SimProduct[]; maxInstallments?: number; customerId?: string; customerPhone?: string;
  initial: { amount?: string; entry?: string; frequency?: string };
}) {
  const startFrequency = PAYMENT_FREQUENCIES.includes(initial.frequency as PaymentFrequency) ? initial.frequency as PaymentFrequency : "monthly";
  const [amount, setAmount] = useState(initial.amount || "1.000,00");
  const [entry, setEntry] = useState(initial.entry || "0");
  const [frequency, setFrequency] = useState<PaymentFrequency>(startFrequency);
  const [product, setProduct] = useState("");
  const [pick, setPick] = useState<number | null>(null);
  const saleCents = parseMoneyCents(amount), entryCents = entry.trim() ? parseMoneyCents(entry) : 0;
  const valid = Number.isSafeInteger(saleCents) && saleCents > 0 && Number.isSafeInteger(entryCents) && entryCents >= 0 && entryCents < saleCents;
  const table = useMemo(() => valid ? COUNTS[frequency].filter((count) => count <= maxInstallments).map((count) => ({ count, ...calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count, rateBps: rates[frequency] }) })) : [],
    [valid, saleCents, entryCents, frequency, rates, maxInstallments]);
  const storeReceives = valid ? saleCents - Math.round(saleCents * commissionRateBps / 10000) : 0;
  const prefill = (count: number) => `/loja/solicitacoes/nova?valor=${(saleCents / 100).toFixed(2)}&entrada=${(entryCents / 100).toFixed(2)}&parcelas=${count}&frequencia=${frequency}${customerId ? `&cliente=${customerId}` : ""}${product ? `&produto=${product}` : ""}`;
  const unit = frequency === "monthly" ? "por mês" : frequency === "weekly" ? "por semana" : "a cada 15 dias";
  const whatsapp = valid ? `Olá! Simulação do crediário na ${storeName}${product ? ` para ${products.find((item) => item.id === product)?.name}` : ""}:\nValor: ${money.format(saleCents / 100)}${entryCents ? ` (entrada de ${money.format(entryCents / 100)})` : ""}\n${table.map((row) => `${row.count}x de ${money.format(row.installmentCents / 100)} ${unit}`).join("\n")}\nÉ só uma simulação: as condições finais saem depois da análise de crédito.` : "";

  function pickProduct(id: string) {
    setProduct(id);
    const item = products.find((row) => row.id === id);
    if (!item) return;
    setAmount(typed(Number(item.price_cents)));
    setEntry(typed(Number(item.entry_cents)));
    if (PAYMENT_FREQUENCIES.includes(item.payment_frequency as PaymentFrequency)) setFrequency(item.payment_frequency as PaymentFrequency);
  }

  const shown = table.find((row) => row.count === pick) ?? table[Math.min(table.length - 1, 2)];
  return <div className="lv-split">
    <section className="ob-card">
      <div className="ob-head"><div><h2>Condições</h2><p>Sem CPF e sem documentos. Mostre ao cliente e, se ele gostar, abra a solicitação já preenchida.</p></div></div>
      <div className="form-grid">
        {products.length > 0 && <div className="form-field"><label htmlFor="sim-product">Produto (opcional)</label><select id="sim-product" value={product} onChange={(event) => pickProduct(event.target.value)}><option value="">Digitar o valor</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name} · {money.format(Number(item.price_cents) / 100)}</option>)}</select></div>}
        <div className="form-field"><label htmlFor="sim-amount">Valor da venda (R$)</label><input id="sim-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
        <div className="form-field"><label htmlFor="sim-entry">Entrada (R$)</label><input id="sim-entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} /></div>
        <div className="form-field"><label htmlFor="sim-frequency">Frequência</label><select id="sim-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}>{PAYMENT_FREQUENCIES.map((item) => <option key={item} value={item}>{PAYMENT_FREQUENCY_LABELS[item]}</option>)}</select></div>
      </div>
      {!valid && <p className="form-error" role="alert">Informe o valor da venda (ex.: 1.500,00) e uma entrada menor que ela.</p>}
      {valid && <p className="status-explainer">A loja recebe {money.format(storeReceives / 100)} de uma vez, por Pix, em até 24 horas após a venda concluída.</p>}
      <details className="mt-2"><summary className="table-link cursor-pointer disclosure-button">Como o valor é calculado</summary>
        <p className="status-explainer">Taxa {frequency === "monthly" ? "mensal" : frequency === "weekly" ? "semanal" : "quinzenal"} atual: {(rates[frequency] / 100).toFixed(2).replace(".", ",")}% por parcela sobre o valor da venda. Comissão da CredMaisPay: {(commissionRateBps / 100).toFixed(2).replace(".", ",")}% da venda.</p></details>
    </section>
    <section className="ob-card ob-dark lv-sticky" aria-live="polite">
      <div className="ob-head"><div><h2>Parcelas possíveis</h2><p>Estimativa. A CredMaisPay pode aprovar condições diferentes.</p></div></div>
      {shown ? <div className="lv-result"><span className="ob-label">{shown.count}x de</span><strong className="lv-big om-rise" key={`${shown.count}-${shown.installmentCents}`}>{money.format(shown.installmentCents / 100)}</strong><small className="ob-quiet">{unit} · total a prazo {money.format((shown.totalCents + entryCents) / 100)}</small></div>
        : <p className="ob-quiet">Informe o valor da venda para ver as parcelas.</p>}
      {valid && <ul className="lv-options om-stagger" key={frequency} aria-label="Opções de parcelamento">{table.map((row) => <li key={row.count} className={shown?.count === row.count ? "is-on" : undefined}><b>{row.count}x</b><span>{money.format(row.installmentCents / 100)}<small>{unit}</small><i className="lv-opt-bar om-grow" aria-hidden="true" style={{ width: `${Math.round(row.installmentCents / Math.max(1, table[0].installmentCents) * 100)}%` }} /></span>
        <button type="button" className="ob-chip" aria-pressed={shown?.count === row.count} onClick={() => setPick(row.count)}>{shown?.count === row.count ? "Mostrando" : "Ver"}</button>
        <Link href={prefill(row.count)} aria-label={`Abrir solicitação em ${row.count} parcelas`}>Usar</Link></li>)}</ul>}
      {valid && <a className="ob-white-btn" href={`https://wa.me/${customerPhone && customerPhone.length >= 10 ? `55${customerPhone}` : ""}?text=${encodeURIComponent(whatsapp)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Mandar ao cliente</a>}
    </section>
  </div>;
}
