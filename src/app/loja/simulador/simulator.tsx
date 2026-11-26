"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, MessageCircle } from "lucide-react";
import { calculateInstallmentTerms, formatInstallmentBreakdown, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { parseMoneyCents } from "@/lib/ui/money";
import { StoreCommissionPreview, StoreSaleComparison } from "./store-sale-comparison";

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
  initial: { amount?: string; entry?: string; frequency?: string; count?: number; product?: string };
}) {
  const startFrequency = PAYMENT_FREQUENCIES.includes(initial.frequency as PaymentFrequency) ? initial.frequency as PaymentFrequency : "monthly";
  const [amount, setAmount] = useState(initial.amount || "1.000,00");
  const [entry, setEntry] = useState(initial.entry || "0");
  const [frequency, setFrequency] = useState<PaymentFrequency>(startFrequency);
  const [product, setProduct] = useState(() => products.find((item) => item.id === initial.product)?.id ?? "");
  const [pick, setPick] = useState<number | null>(initial.count ?? null);
  const [pairA, setPairA] = useState<number | null>(null);
  const [pairB, setPairB] = useState<number | null>(null);
  const saleCents = parseMoneyCents(amount), entryCents = entry.trim() ? parseMoneyCents(entry) : 0;
  const saleOk = Number.isSafeInteger(saleCents) && saleCents > 0;
  const entryError = !Number.isSafeInteger(entryCents) || entryCents < 0 ? "Informe uma entrada em reais ou deixe em branco."
    : saleOk && entryCents >= saleCents ? "A entrada precisa ser menor que o valor da venda." : null;
  const valid = saleOk && !entryError;
  const table = useMemo(() => valid ? COUNTS[frequency].filter((count) => count <= maxInstallments).map((count) => ({ count, ...calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents, count, rateBps: rates[frequency] }) })) : [],
    [valid, saleCents, entryCents, frequency, rates, maxInstallments]);
  const storeReceives = valid ? saleCents - Math.round(saleCents * commissionRateBps / 10000) : 0;
  const prefill = (count: number) => `/loja/solicitacoes/nova?valor=${(saleCents / 100).toFixed(2)}&entrada=${(entryCents / 100).toFixed(2)}&parcelas=${count}&frequencia=${frequency}${customerId ? `&cliente=${customerId}` : ""}${product ? `&produto=${product}` : ""}&origem=simulador`;
  const unit = frequency === "monthly" ? "por mês" : frequency === "weekly" ? "por semana" : "a cada 15 dias";
  // Sliders in whole reais (R$ 10 steps), synced with the typed fields; the entry stays below the sale.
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
  const describe = (option: { count: number; totalCents: number }) => formatInstallmentBreakdown(option.count, option.totalCents, cents => money.format(cents / 100));
  const whatsapp = valid && shown ? `Olá! Simulação do crediário na ${storeName}${product ? ` para ${products.find((item) => item.id === product)?.name}` : ""}:
Valor: ${money.format(saleCents / 100)}${entryCents ? ` (entrada de ${money.format(entryCents / 100)})` : ""}
Opção escolhida: ${describe(shown)} ${unit}, total a prazo ${money.format((shown.totalCents + entryCents) / 100)}.
É só uma simulação: as condições finais saem depois da análise de crédito.` : "";
  // Same count with the other entry choice: no entry when the customer gives one, otherwise a 20% entry as reference.
  const altEntryCents = entryCents > 0 ? 0 : Math.round(saleCents * 0.2);
  const alt = valid && shown && altEntryCents < saleCents ? calculateInstallmentTerms({ saleAmountCents: saleCents, entryCents: altEntryCents, count: shown.count, rateBps: rates[frequency] }) : null;
  const compare = shown && alt ? [
    { label: entryCents > 0 ? `Entrada de ${money.format(entryCents / 100)}` : "Sem entrada", installment: shown.installmentCents, breakdown: describe(shown), total: shown.totalCents + entryCents, current: true },
    { label: altEntryCents > 0 ? `Entrada de ${money.format(altEntryCents / 100)} (20%)` : "Sem entrada", installment: alt.installmentCents, breakdown: describe({ count: shown.count, ...alt }), total: alt.totalCents + altEntryCents, current: false },
  ] : [];
  // Two installment options side by side: the one on screen and the longest one, until the seller picks others.
  const optionA = table.find((row) => row.count === pairA) ?? shown;
  const optionB = table.find((row) => row.count === pairB) ?? table[table.length - 1];
  const pairColumn = (id: string, label: string, row: (typeof table)[number], choose: (count: number) => void) => <div className="lv-pair-col">
    <div className="form-field !m-0"><label htmlFor={id}>{label}</label><select id={id} value={row.count} onChange={(event) => choose(Number(event.target.value))}>{table.map((item) => <option key={item.count} value={item.count}>{describe(item)}</option>)}</select></div>
    <strong>{describe(row)}</strong>
    <small>{row.count}x {unit}</small>
    <small>Total a prazo {money.format((row.totalCents + entryCents) / 100)}</small>
  </div>;
  return <div className="lv-stack">
    <div className="lv-split">
    <section className="ob-card">
      <div className="ob-head"><h2>Condições da venda</h2></div>
      <div className="form-grid">
        {products.length > 0 && <div className="form-field"><label htmlFor="sim-product">Produto (opcional)</label><select id="sim-product" value={product} onChange={(event) => pickProduct(event.target.value)}><option value="">Digitar o valor</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name} · {money.format(Number(item.price_cents) / 100)}</option>)}</select></div>}
        <div className="form-field"><label htmlFor="sim-amount">Valor da venda (R$)</label><input id="sim-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-invalid={!saleOk} aria-describedby={saleOk ? undefined : "sim-amount-error"} />
          {!saleOk && <small id="sim-amount-error" className="form-error">Informe um valor acima de zero, como 1.500,00.</small>}
          <input className="lv-range" type="range" min={50} max={saleMax} step={10} value={Math.min(saleMax, Math.max(50, reais(saleCents)))} aria-label="Ajustar o valor da venda" aria-valuetext={saleOk ? money.format(saleCents / 100) : "Valor não informado"} onChange={(event) => setAmount(typed(Number(event.target.value) * 100))} />
          <span className="lv-range-scale" aria-hidden="true"><span>{money.format(50)}</span><span>{money.format(saleMax)}</span></span></div>
        <div className="form-field"><label htmlFor="sim-entry">Entrada (R$)</label><input id="sim-entry" inputMode="decimal" value={entry} onChange={(event) => setEntry(event.target.value)} aria-invalid={Boolean(entryError)} aria-describedby={entryError ? "sim-entry-error" : undefined} />
          {entryError && <small id="sim-entry-error" className="form-error">{entryError}</small>}
          <input className="lv-range" type="range" min={0} max={entryMax} step={10} value={Math.min(entryMax, Math.max(0, reais(entryCents)))} disabled={!saleOk || entryMax === 0} aria-label="Ajustar a entrada" aria-valuetext={Number.isSafeInteger(entryCents) ? money.format(entryCents / 100) : "Entrada inválida"} onChange={(event) => setEntry(typed(Number(event.target.value) * 100))} />
          <span className="lv-range-scale" aria-hidden="true"><span>Sem entrada</span><span>{money.format(entryMax)}</span></span></div>
        <div className="form-field"><label htmlFor="sim-frequency">Frequência</label><select id="sim-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}>{PAYMENT_FREQUENCIES.map((item) => <option key={item} value={item}>{PAYMENT_FREQUENCY_LABELS[item]}</option>)}</select></div>
      </div>
      {valid && <p className="status-explainer">Antecipação prevista à loja de {money.format(storeReceives / 100)} após o aceite e a confirmação da entrada, quando houver. A CredMaisPay envia o Pix em até 24 horas após aprovação do financeiro.</p>}
      <details className="mt-2"><summary className="table-link cursor-pointer disclosure-button">Como o valor é calculado</summary>
        <p className="status-explainer">Taxa {frequency === "monthly" ? "mensal" : frequency === "weekly" ? "semanal" : "quinzenal"} atual: {(rates[frequency] / 100).toFixed(2).replace(".", ",")}% por parcela sobre o valor da venda. Comissão da CredMaisPay: {(commissionRateBps / 100).toFixed(2).replace(".", ",")}% da venda.</p></details>
    </section>
    <section className="ob-card ob-dark" aria-labelledby="sim-result-title">
      <div className="ob-head"><div><h2 id="sim-result-title">Parcelas possíveis</h2><p>As condições finais dependem da análise de crédito.</p></div></div>
      <div aria-live="polite">
        {shown ? <div className="lv-result"><span className="ob-label">Parcelamento</span><strong className="lv-big">{describe(shown)}</strong><small className="ob-quiet">{unit} · total a prazo {money.format((shown.totalCents + entryCents) / 100)}</small><small className="ob-quiet">{entryCents ? `Entrada de ${money.format(entryCents / 100)}` : "Sem entrada"} · primeiro vencimento definido na solicitação.</small></div>
          : <p className="ob-quiet">Corrija o <a className="row-subtle-link" href={saleOk ? "#sim-entry" : "#sim-amount"}>{saleOk ? "valor da entrada" : "valor da venda"}</a> para ver as parcelas. Os campos preenchidos ficam nesta tela.</p>}
      </div>
      {shown ? <>
        <fieldset className="my-3 min-w-0">
          <legend className="mb-2 text-sm font-bold">Escolha o parcelamento</legend>
          <div className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))]">
            {table.map((row) => <label key={row.count} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] p-2 text-sm has-checked:border-[var(--ink)] has-checked:bg-[var(--surface)]">
              <input type="radio" className="shrink-0 accent-[var(--ink)]" name="sim-count" checked={shown.count === row.count} onChange={() => setPick(row.count)} />
              <span>{describe(row)}</span>
            </label>)}
          </div>
        </fieldset>
        <p className="ob-quiet">A solicitação leva o valor da venda, a entrada, a frequência e o número de parcelas escolhidos.</p>
        <div className="ob-acts mt-3">
          <Link className="ob-btn is-dark !whitespace-normal" href={prefill(shown.count)}><ArrowRight size={16} className="shrink-0" aria-hidden /> Nova solicitação em {shown.count}x</Link>
          <a className="ob-btn !whitespace-normal" href={`https://wa.me/${customerPhone && customerPhone.length >= 10 ? `55${customerPhone}` : ""}?text=${encodeURIComponent(whatsapp)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} className="shrink-0" aria-hidden /> Enviar ao cliente pelo WhatsApp</a>
        </div>
      </> : <Link className="ob-btn mt-3" href="/loja/solicitacoes/nova?origem=simulador">Nova solicitação</Link>}
    </section>
    </div>
    <StoreCommissionPreview saleCents={saleOk ? saleCents : null} commissionRateBps={commissionRateBps} />
    <StoreSaleComparison saleCents={saleOk ? saleCents : null} commissionRateBps={commissionRateBps} financedCustomerTotal={shown ? shown.totalCents + entryCents : null} />
    {compare.length > 0 && <details className="ob-card">
      <summary className="disclosure-button">Comparar condições</summary>
      <section className="mt-3" aria-live="polite">
      <div className="ob-head"><div><h2>Com entrada ou sem entrada</h2><p>Em {shown!.count}x, {unit}. A entrada baixa a parcela e o total.</p></div></div>
      <ul className="lv-compare">{compare.map((row) => <li key={row.label} className={row.current ? "is-on" : undefined}><span className="ob-label">{row.label}{row.current ? " · simulado" : ""}</span><strong>{row.breakdown}</strong><small>Total a prazo {money.format(row.total / 100)}</small><i className="lv-meter" aria-hidden="true"><i className="om-grow" style={{ width: `${Math.round(row.installment / Math.max(1, compare[0].installment, compare[1].installment) * 100)}%` }} /></i></li>)}</ul>
      </section>
      {table.length > 1 && optionA && optionB && <section className="mt-4" aria-labelledby="sim-pair-title">
      <div className="ob-head"><div><h2 id="sim-pair-title">Comparar duas opções</h2><p>Escolha dois parcelamentos e mostre ao cliente lado a lado.</p></div></div>
      <div className="lv-pair">{pairColumn("sim-pair-a", "Opção 1", optionA, setPairA)}{pairColumn("sim-pair-b", "Opção 2", optionB, setPairB)}</div>
      <p className="ob-quiet" aria-live="polite">{optionA.count === optionB.count ? "Escolha parcelamentos diferentes para comparar." : `A diferença é de ${money.format(Math.abs(optionA.installmentCents - optionB.installmentCents) / 100)} entre as maiores parcelas e de ${money.format(Math.abs(optionA.totalCents - optionB.totalCents) / 100)} no total a prazo.`}</p>
      </section>}
    </details>}
    <details className="ob-card">
      <summary className="disclosure-button">Como explicar ao cliente</summary>
      <ol className="lv-script">
        <li>{shown ? `“Fica em ${describe(shown)} ${unit}, pelo crediário da loja.”` : "“Me diga o valor e eu mostro as parcelas.”"}</li>
        <li>“Os boletos ficam no app do cliente, e dá para pagar adiantado.”</li>
        <li>“É uma simulação: com seus documentos, a análise de crédito confirma as condições finais.”</li>
      </ol>
      <div className="lv-next-row">
        <Link className="ob-chip" href="/loja/tutorial/simular-parcelas">Guia: simular parcelas</Link>
      </div>
    </details>
  </div>;
}
