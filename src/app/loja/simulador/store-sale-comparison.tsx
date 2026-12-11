"use client";

import { useState } from "react";
import { parseMoneyCents } from "@/lib/ui/money";
import { calculateCommissionChoice, calculateSaleOutcome, estimateSettlementDate, parseComparisonRate } from "./sale-comparison.mjs";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const displayMoney = (cents: number) => money.format(cents / 100);
const localDay = (day: string) => day.split("-").reverse().join("/");

type ProviderTerms = { rate: string; fixed: string; days: string };
const emptyTerms: ProviderTerms = { rate: "", fixed: "", days: "" };
const readMoney = (value: string) => {
  const cents = parseMoneyCents(value);
  return Number.isSafeInteger(cents) ? cents : null;
};
const readDays = (value: string) => {
  const days = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isSafeInteger(days) ? days : null;
};

function ComparisonField({ id, label, value, setValue, inputMode, error }: {
  id: string; label: string; value: string; setValue: (value: string) => void;
  inputMode: "decimal" | "numeric"; error?: string;
}) {
  return <div className="store-filter-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} value={value} inputMode={inputMode} maxLength={20} autoComplete="off" onChange={event => setValue(event.target.value)}
      aria-invalid={Boolean(error) || undefined} aria-describedby={error ? `${id}-error` : undefined} />
    {error && <small id={`${id}-error`} className="form-error">{error}</small>}
  </div>;
}

function ProviderFields({ method, terms, setTerms }: { method: string; terms: ProviderTerms; setTerms: (value: ProviderTerms) => void }) {
  const prefix = `sim-compare-${method.toLowerCase()}`;
  return <fieldset className="grid min-w-0 gap-3 rounded-xl border border-line p-3">
    <legend className="px-1 font-semibold">{method}</legend>
    <ComparisonField id={`${prefix}-rate`} label="Taxa total (%)" value={terms.rate} setValue={rate => setTerms({ ...terms, rate })} inputMode="decimal"
      error={terms.rate.trim() && parseComparisonRate(terms.rate) === null ? "Informe de 0 a 100%, com até duas casas decimais." : undefined} />
    <ComparisonField id={`${prefix}-fixed`} label="Tarifa fixa por venda (R$)" value={terms.fixed} setValue={fixed => setTerms({ ...terms, fixed })} inputMode="decimal"
      error={terms.fixed.trim() && readMoney(terms.fixed) === null ? "Informe a tarifa em reais, com até duas casas decimais." : undefined} />
    <ComparisonField id={`${prefix}-days`} label="Dias corridos até receber o total" value={terms.days} setValue={days => setTerms({ ...terms, days })} inputMode="numeric"
      error={terms.days.trim() && readDays(terms.days) === null ? "Informe um número inteiro de dias, a partir de 0." : undefined} />
  </fieldset>;
}

function settlementText(date: string, value: string) {
  const days = readDays(value);
  if (days === null) return "Prazo a informar";
  const estimate = estimateSettlementDate(date, days);
  const duration = days === 0 ? "No dia da venda" : `${days} ${days === 1 ? "dia corrido" : "dias corridos"} após a venda`;
  return estimate ? `Estimativa em ${localDay(estimate)} · ${duration}` : duration;
}

type Outcome = ReturnType<typeof calculateSaleOutcome>;
type ComparisonRow = { method: string; customerTotal: number | null; outcome: Outcome; settlement: string };

export function StoreCommissionPreview({ saleCents, commissionRateBps }: { saleCents: number | null; commissionRateBps: number }) {
  const [passToCustomer, setPassToCustomer] = useState(false);
  const result = calculateCommissionChoice(saleCents, commissionRateBps, passToCustomer);
  return <section className="chronicle-widget">
    <fieldset className="min-w-0" aria-describedby="sim-commission-note">
      <legend className="font-semibold">Quem assume a comissão?</legend>
      <div className="my-2 grid gap-2 sm:grid-cols-2">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3">
          <input type="radio" name="sim-commission" checked={!passToCustomer} onChange={() => setPassToCustomer(false)} />A loja assume
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3">
          <input type="radio" name="sim-commission" checked={passToCustomer} onChange={() => setPassToCustomer(true)} />Incluir no preço ao cliente
        </label>
      </div>
    </fieldset>
    <div aria-live="polite">{result ? <dl className="sim-financial-summary">
      <div><dt className="sim-muted">Comissão da credora</dt><dd><strong>{displayMoney(result.commissionCents)}</strong></dd></div>
      <div><dt className="sim-muted">Preço ao cliente antes dos juros</dt><dd><strong>{displayMoney(result.customerPriceCents)}</strong></dd></div>
      <div><dt className="sim-muted">Antecipação estimada à loja</dt><dd><strong>{displayMoney(result.storeAdvanceCents)}</strong></dd></div>
    </dl> : <p className="sim-muted">Informe um preço do produto dentro do limite para comparar a comissão.</p>}</div>
    <p id="sim-commission-note" className="sim-muted">Simulação interna. Esta escolha fica na tela. As parcelas e o envio da solicitação usam as condições atuais.</p>
  </section>;
}

export function StoreSaleComparison({ saleCents, commissionRateBps, financedCustomerTotal }: {
  saleCents: number | null; commissionRateBps: number; financedCustomerTotal: number | null;
}) {
  const [cost, setCost] = useState("");
  const [date, setDate] = useState("");
  const [pix, setPix] = useState<ProviderTerms>(emptyTerms);
  const [card, setCard] = useState<ProviderTerms>(emptyTerms);
  const costCents = readMoney(cost);
  const providerRow = (method: string, terms: ProviderTerms): ComparisonRow => ({
    method,
    customerTotal: saleCents,
    outcome: calculateSaleOutcome({ saleCents, feeBps: parseComparisonRate(terms.rate), fixedFeeCents: readMoney(terms.fixed), costCents }),
    settlement: settlementText(date, terms.days),
  });
  const rows: ComparisonRow[] = [
    {
      method: "Crediário",
      customerTotal: financedCustomerTotal,
      outcome: calculateSaleOutcome({ saleCents, feeBps: commissionRateBps, fixedFeeCents: 0, costCents }),
      settlement: "Até 24 h após aprovação do financeiro. O contrato precisa estar aceito e a entrada, quando houver, paga.",
    },
    providerRow("Pix", pix),
    providerRow("Cartão", card),
  ];

  return <details className="chronicle-widget" id="comparar-recebimentos">
    <summary className="sim-disclosure">Comparar margem e recebimento</summary>
    <div className="mt-3 grid gap-4">
      <p className="sim-muted">Use o mesmo valor de venda para comparar crediário, Pix e cartão. A comparação fica nesta tela.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <ComparisonField id="sim-compare-cost" label="Custo desta venda (R$)" value={cost} setValue={setCost} inputMode="decimal"
          error={cost.trim() && costCents === null ? "Informe o custo em reais, com até duas casas decimais." : undefined} />
        <label className="store-filter-field" htmlFor="sim-compare-date">Data da venda para estimar Pix e cartão
          <input id="sim-compare-date" type="date" value={date} onChange={event => setDate(event.target.value)} />
        </label>
      </div>
      <p className="sim-muted">Informe as condições cobradas pelo seu banco ou operadora. Digite 0 quando não houver taxa, tarifa ou espera. Se o cartão cair em partes, use o prazo até receber a última.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <ProviderFields method="Pix" terms={pix} setTerms={setPix} />
        <ProviderFields method="Cartão" terms={card} setTerms={setCard} />
      </div>
      {saleCents === null ? <p className="sim-muted" role="status">Informe um valor de venda válido acima para comparar.</p> : <>
        <p className="sim-muted">Informe o custo para ver a sobra e a margem. A sobra desconta as tarifas e o custo. A margem divide a sobra pelo valor da venda.</p>
        <div className="overflow-x-auto sim-table" role="region" aria-label="Estimativas por meio de pagamento" tabIndex={0}>
          <table className="data-table store-cards" role="table">
            <caption className="screen-reader-only">Valores estimados para a loja por meio de pagamento</caption>
            <thead className="store-card-table-head" role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Meio</th><th scope="col" role="columnheader">Total do cliente</th><th scope="col" role="columnheader">Taxas e tarifas</th><th scope="col" role="columnheader">Líquido da loja</th>
              <th scope="col" role="columnheader">Sobra após custo</th><th scope="col" role="columnheader">Margem</th><th scope="col" role="columnheader">Quando recebe</th>
            </tr></thead>
            <tbody role="rowgroup">{rows.map(({ method, customerTotal, outcome, settlement }) => <tr key={method} role="row">
              <th scope="row" role="rowheader">{method}</th>
              <td role="cell" data-label="Total do cliente">{customerTotal === null ? "—" : displayMoney(customerTotal)}</td>
              <td role="cell" data-label="Taxas e tarifas">{outcome ? displayMoney(outcome.feeCents) : "A informar"}</td>
              <td role="cell" data-label="Líquido da loja"><strong>{outcome ? displayMoney(outcome.netCents) : "—"}</strong></td>
              <td role="cell" data-label="Sobra após custo">{outcome?.contributionCents == null ? "—" : displayMoney(outcome.contributionCents)}</td>
              <td role="cell" data-label="Margem">{outcome?.marginBps == null ? "—" : percentage.format(outcome.marginBps / 10_000)}</td>
              <td role="cell" data-label="Quando recebe">{settlement}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="screen-reader-only" role="status">{rows.map(({ method, outcome }) => outcome ? `${method} · líquido de ${displayMoney(outcome.netCents)}${outcome.contributionCents === null ? "" : ` · sobra de ${displayMoney(outcome.contributionCents)}`}` : `${method} · taxas a informar`).join(". ")}</p>
      </>}
    </div>
  </details>;
}
