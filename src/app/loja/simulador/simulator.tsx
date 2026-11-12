"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, MessageCircle } from "lucide-react";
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
  const [pairA, setPairA] = useState<number | null>(null);
  const [pairB, setPairB] = useState<number | null>(null);
  const saleCents = parseMoneyCents(amount), entryCents = entry.trim() ? parseMoneyCents(entry) : 0;
  const valid = Number.isSafeInteger(saleCents) && saleCents > 0 && Number.isSafeInteger(entryCents) && entryCents >= 0 && entryCents < saleCents;
  const table = useMemo(() => valid ? COUNTS[frequency].filter((count) => count <= maxInstallments).map((count) => ({ count, ...calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count, rateBps: rates[frequency] }) })) : [],
    [valid, saleCents, entryCents, frequency, rates, maxInstallments]);
  const storeReceives = valid ? saleCents - Math.round(saleCents * commissionRateBps / 10000) : 0;
  const prefill = (count: number) => `/loja/solicitacoes/nova?valor=${(saleCents / 100).toFixed(2)}&entrada=${(entryCents / 100).toFixed(2)}&parcelas=${count}&frequencia=${frequency}${customerId ? `&cliente=${customerId}` : ""}${product ? `&produto=${product}` : ""}`;
  const unit = frequency === "monthly" ? "por mês" : frequency === "weekly" ? "por semana" : "a cada 15 dias";
  // Sliders in whole reais (R$ 10 steps), synced with the typed fields; the entry stays below the sale.
  const saleOk = Number.isSafeInteger(saleCents) && saleCents > 0;
  const saleMax = Math.max(20_000, Math.ceil((saleOk ? saleCents / 100 : 0) / 1000) * 1000);
  const entryMax = saleOk ? Math.max(0, Math.floor((saleCents / 100 - 1) / 10) * 10) : 0;
  const reais = (cents: number) => Number.isSafeInteger(cents) ? Math.round(cents / 100) : 0;

  function pickProduct(id: string) {
    setProduct(id);
    const item = products.find((row) => row.id === id);
    if (!item) return;
    setAmount(typed(Number(item.price_cents)));
    setEntry(typed(Number(item.entry_cents)));
    if (PAYMENT_FREQUENCIES.includes(item.payment_frequency as PaymentFrequency)) setFrequency(item.payment_frequency as PaymentFrequency);
  }

  const shown = table.find((row) => row.count === pick) ?? table[Math.min(table.length - 1, 2)];
  // WhatsApp summary of the option on screen (wa.me without a number lets the store pick the contact).
  const whatsapp = valid && shown ? `Olá! Simulação do crediário na ${storeName}${product ? ` para ${products.find((item) => item.id === product)?.name}` : ""}:
Valor: ${money.format(saleCents / 100)}${entryCents ? ` (entrada de ${money.format(entryCents / 100)})` : ""}
Opção escolhida: ${shown.count}x de ${money.format(shown.installmentCents / 100)} ${unit}, total a prazo ${money.format((shown.totalCents + entryCents) / 100)}.
É só uma simulação: as condições finais saem depois da análise de crédito.` : "";
  // Same count with the other entry choice: no entry when the customer gives one, otherwise a 20% entry as reference.
  const altEntryCents = entryCents > 0 ? 0 : Math.round(saleCents * 0.2);
  const alt = valid && shown && altEntryCents < saleCents ? calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents: altEntryCents, count: shown.count, rateBps: rates[frequency] }) : null;
  const compare = shown && alt ? [
    { label: entryCents > 0 ? `Entrada de ${money.format(entryCents / 100)}` : "Sem entrada", installment: shown.installmentCents, total: shown.totalCents + entryCents, current: true },
    { label: altEntryCents > 0 ? `Entrada de ${money.format(altEntryCents / 100)} (20%)` : "Sem entrada", installment: alt.installmentCents, total: alt.totalCents + altEntryCents, current: false },
  ] : [];
  // Two installment options side by side: the one on screen and the longest one, until the seller picks others.
  const optionA = table.find((row) => row.count === pairA) ?? shown;
  const optionB = table.find((row) => row.count === pairB) ?? table[table.length - 1];
  const pairColumn = (id: string, label: string, row: (typeof table)[number], choose: (count: number) => void) => <div className="lv-pair-col">
    <div className="form-field !m-0"><label htmlFor={id}>{label}</label><select id={id} value={row.count} onChange={(event) => choose(Number(event.target.value))}>{table.map((item) => <option key={item.count} value={item.count}>{item.count}x de {money.format(item.installmentCents / 100)}</option>)}</select></div>
    <strong>{money.format(row.installmentCents / 100)}</strong>
    <small>{row.count}x {unit}</small>
    <small>Total a prazo {money.format((row.totalCents + entryCents) / 100)}</small>
  </div>;
  return <div className="lv-split">
    <div className="lv-stack">
    <section className="ob-card">
      <div className="ob-head"><div><h2>Condições</h2><p>Sem CPF e sem documentos. Mostre ao cliente e, se ele gostar, abra a solicitação já preenchida.</p></div></div>
      <div className="form-grid">
        {products.length > 0 && <div className="form-field"><label htmlFor="sim-product">Produto (opcional)</label><select id="sim-product" value={product} onChange={(event) => pickProduct(event.target.value)}><option value="">Digitar o valor</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name} · {money.format(Number(item.price_cents) / 100)}</option>)}</select></div>}
        <div className="form-field"><label htmlFor="sim-amount">Valor da venda (R$)</label><input id="sim-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <input className="lv-range" type="range" min={50} max={saleMax} step={10} value={Math.min(saleMax, Math.max(50, reais(saleCents)))} aria-label="Ajustar o valor da venda" aria-valuetext={saleOk ? money.format(saleCents / 100) : "Valor não informado"} onChange={(event) => setAmount(typed(Number(event.target.value) * 100))} />
          <span className="lv-range-scale" aria-hidden="true"><span>{money.format(50)}</span><span>{money.format(saleMax)}</span></span></div>
        <div className="form-field"><label htmlFor="sim-entry">Entrada (R$)</label><input id="sim-entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} />
          <input className="lv-range" type="range" min={0} max={entryMax} step={10} value={Math.min(entryMax, Math.max(0, reais(entryCents)))} disabled={!saleOk || entryMax === 0} aria-label="Ajustar a entrada" aria-valuetext={Number.isSafeInteger(entryCents) ? money.format(entryCents / 100) : "Entrada inválida"} onChange={(event) => setEntry(typed(Number(event.target.value) * 100))} />
          <span className="lv-range-scale" aria-hidden="true"><span>Sem entrada</span><span>{money.format(entryMax)}</span></span></div>
        <div className="form-field"><label htmlFor="sim-frequency">Frequência</label><select id="sim-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}>{PAYMENT_FREQUENCIES.map((item) => <option key={item} value={item}>{PAYMENT_FREQUENCY_LABELS[item]}</option>)}</select></div>
      </div>
      {!valid && <p className="form-error" role="alert">Informe o valor da venda (ex.: 1.500,00) e uma entrada menor que ela.</p>}
      {valid && <p className="status-explainer">A loja recebe {money.format(storeReceives / 100)} de uma vez, por Pix, em até 24 horas após a venda concluída.</p>}
      <details className="mt-2"><summary className="table-link cursor-pointer disclosure-button">Como o valor é calculado</summary>
        <p className="status-explainer">Taxa {frequency === "monthly" ? "mensal" : frequency === "weekly" ? "semanal" : "quinzenal"} atual: {(rates[frequency] / 100).toFixed(2).replace(".", ",")}% por parcela sobre o valor da venda. Comissão da CredMaisPay: {(commissionRateBps / 100).toFixed(2).replace(".", ",")}% da venda.</p></details>
    </section>
    {compare.length > 0 && <section className="ob-card" aria-live="polite">
      <div className="ob-head"><div><h2>Com entrada ou sem entrada</h2><p>Em {shown!.count}x, {unit}. A entrada baixa a parcela e o total.</p></div></div>
      <ul className="lv-compare">{compare.map((row) => <li key={row.label} className={row.current ? "is-on" : undefined}><span className="ob-label">{row.label}{row.current ? " · simulado" : ""}</span><strong>{money.format(row.installment / 100)}</strong><small>Total a prazo {money.format(row.total / 100)}</small><i className="lv-meter" aria-hidden="true"><i className="om-grow" style={{ width: `${Math.round(row.installment / Math.max(compare[0].installment, compare[1].installment) * 100)}%` }} /></i></li>)}</ul>
    </section>}
    {valid && table.length > 1 && optionA && optionB && <section className="ob-card" aria-labelledby="sim-pair-title">
      <div className="ob-head"><div><h2 id="sim-pair-title">Comparar duas opções</h2><p>Escolha dois parcelamentos e mostre ao cliente lado a lado.</p></div></div>
      <div className="lv-pair">{pairColumn("sim-pair-a", "Opção 1", optionA, setPairA)}{pairColumn("sim-pair-b", "Opção 2", optionB, setPairB)}</div>
      <p className="ob-quiet" aria-live="polite">{optionA.count === optionB.count ? "Escolha parcelamentos diferentes para comparar." : `A diferença é de ${money.format(Math.abs(optionA.installmentCents - optionB.installmentCents) / 100)} por parcela e de ${money.format(Math.abs(optionA.totalCents - optionB.totalCents) / 100)} no total a prazo.`}</p>
    </section>}
    <section className="ob-card">
      <h2>Como explicar ao cliente</h2>
      <ol className="lv-script">
        <li>{shown ? `“Fica em ${shown.count}x de ${money.format(shown.installmentCents / 100)} ${unit}, pelo crediário da loja.”` : "“Me diga o valor e eu mostro as parcelas.”"}</li>
        <li>“Os boletos ficam no app do cliente, e dá para pagar adiantado.”</li>
        <li>“É uma simulação: com seus documentos, a análise de crédito confirma as condições finais.”</li>
      </ol>
      <div className="lv-next-row">
        <span className="ob-quiet">Gostou? Abra a solicitação já preenchida com estes valores.</span>
        {shown ? <Link className="ob-btn is-dark" href={prefill(shown.count)}><span className="ob-btn-icon"><ArrowRight size={16} aria-hidden /></span> Nova solicitação em {shown.count}x</Link> : <Link className="ob-btn" href="/loja/solicitacoes/nova">Nova solicitação</Link>}
        <Link className="ob-chip" href="/loja/tutorial/simular-parcelas">Guia: simular parcelas</Link>
      </div>
    </section>
    </div>
    <section className="ob-card ob-dark lv-sticky" aria-live="polite">
      <div className="ob-head"><div><h2>Parcelas possíveis</h2><p>Estimativa. A CredMaisPay pode aprovar condições diferentes.</p></div></div>
      {shown ? <div className="lv-result"><span className="ob-label">{shown.count}x de</span><strong className="lv-big om-rise" key={`${shown.count}-${shown.installmentCents}`}>{money.format(shown.installmentCents / 100)}</strong><small className="ob-quiet">{unit} · total a prazo {money.format((shown.totalCents + entryCents) / 100)}</small></div>
        : <p className="ob-quiet">Informe o valor da venda para ver as parcelas.</p>}
      {valid && <ul className="lv-options om-stagger" key={frequency} aria-label="Opções de parcelamento">{table.map((row) => <li key={row.count} className={shown?.count === row.count ? "is-on" : undefined}><b>{row.count}x</b><span>{money.format(row.installmentCents / 100)}<small>{unit}</small><i className="lv-opt-bar om-grow" aria-hidden="true" style={{ width: `${Math.round(row.installmentCents / Math.max(1, table[0].installmentCents) * 100)}%` }} /></span>
        <button type="button" className="ob-chip" aria-pressed={shown?.count === row.count} onClick={() => setPick(row.count)}>{shown?.count === row.count ? "Mostrando" : "Ver"}</button>
        <Link href={prefill(row.count)} aria-label={`Abrir solicitação em ${row.count} parcelas`}>Usar</Link></li>)}</ul>}
      {valid && shown && <a className="ob-white-btn" href={`https://wa.me/${customerPhone && customerPhone.length >= 10 ? `55${customerPhone}` : ""}?text=${encodeURIComponent(whatsapp)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar ao cliente pelo WhatsApp</a>}
    </section>
  </div>;
}
