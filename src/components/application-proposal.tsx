import { calculateCommissionChoice } from "@/app/loja/simulador/sale-comparison.mjs";
import { calculateInstallmentTerms, formatInstallmentBreakdown, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatCents } from "@/lib/format";
import { addDays } from "@/lib/ui/dates";

export type ApplicationProduct = {
  id: string;
  name: string;
  price_cents: number;
  entry_cents: number;
  installment_count: number;
  payment_frequency: PaymentFrequency;
  variants?: { id: string; label: string; price_cents: number | null }[];
  imei_tracked?: boolean;
};
export type PhoneUnitOption = { id: string; product_id: string; variant_id: string | null; imei_suffix: string; reserved_by_application: boolean };

type Props = {
  initialValues: { sale_description?: string; proposed_first_due_on?: string; customer_waiting?: string };
  today: string;
  storeSegment?: string | null;
  products: ApplicationProduct[];
  phoneUnits: PhoneUnitOption[];
  productId: string;
  productVariants: NonNullable<ApplicationProduct["variants"]>;
  variantId: string;
  phoneUnitId: string;
  saleAmount: string;
  priceLocked: boolean;
  hasEntry: boolean;
  entryAmount: string;
  entryTooHigh: boolean;
  installmentCount: string;
  maxInstallments: number;
  paymentFrequency: PaymentFrequency;
  canChooseCommission: boolean;
  includeCommission: boolean;
  quotedCommissionBps: number;
  estimate: {
    quote: ReturnType<typeof calculateInstallmentTerms> | null;
    commission: ReturnType<typeof calculateCommissionChoice>;
    commissionError: string | null;
    count: number;
    rateBps: number;
    saleAmountCents: number;
    entryAmountCents: number;
    cashPriceCents: number;
    entryForIncome: number | null;
  };
  onProductChange: (id: string) => void;
  onVariantChange: (id: string) => void;
  onPhoneUnitChange: (id: string) => void;
  onSaleAmountChange: (amount: string) => void;
  onEntryChoice: (hasEntry: boolean) => void;
  onEntryChange: (amount: string) => void;
  onInstallmentCountChange: (count: string) => void;
  onChooseInstallmentOption: (count: number) => void;
  onPaymentFrequencyChange: (frequency: PaymentFrequency) => void;
  onCommissionChange: (include: boolean) => void;
};

export function ApplicationProposal({
  initialValues, today, storeSegment, products, phoneUnits, productId, productVariants, variantId, phoneUnitId,
  saleAmount, priceLocked, hasEntry, entryAmount, entryTooHigh, installmentCount, maxInstallments,
  paymentFrequency, canChooseCommission, includeCommission, quotedCommissionBps, estimate,
  onProductChange, onVariantChange, onPhoneUnitChange, onSaleAmountChange, onEntryChoice, onEntryChange,
  onInstallmentCountChange, onChooseInstallmentOption, onPaymentFrequencyChange, onCommissionChange,
}: Props) {
  const { quote, commission, commissionError, count, rateBps, saleAmountCents, entryAmountCents, cashPriceCents, entryForIncome } = estimate;
  const v = (key: keyof Props["initialValues"], fallback = "") => initialValues[key] ?? fallback;
  const product = products.find((item) => item.id === productId);
  const availablePhoneUnits = phoneUnits.filter((unit) => unit.product_id === productId
    && unit.variant_id === (variantId || null));
  const saleExample = storeSegment === "otica" ? "Ex.: armação + lentes multifocais com antirreflexo"
    : storeSegment === "pneus" ? "Ex.: 4 pneus 205/55 R16 91V + montagem"
      : "Ex.: produto, quantidade e serviço incluído";
  return <section className="form-panel">
    <div className="form-panel-heading"><span className="form-step">03</span><div><h2>Proposta de venda</h2><p>O operador poderá aprovar condições diferentes das propostas.</p></div></div>
    <div className="proposal-layout">
      <div className="form-grid">
        {products.length > 0 && <div className="form-field form-field-wide"><label htmlFor="saved_product">Produto salvo (opcional)</label><select id="saved_product" name="product_id" value={productId} onChange={(event) => onProductChange(event.target.value)}><option value="">Escolha para preencher a proposta</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {formatCents(product.price_cents)}</option>)}</select></div>}
        {productVariants.length > 0 && <div className="form-field form-field-wide"><label htmlFor="saved_variant">Variação (tamanho, cor...)</label><select id="saved_variant" name="variant_id" value={variantId} onChange={(event) => onVariantChange(event.target.value)}><option value="">Sem variação</option>{productVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.label}{variant.price_cents ? ` · ${formatCents(variant.price_cents)}` : ""}</option>)}</select></div>}
        {product?.imei_tracked && <div className="form-field form-field-wide"><label htmlFor="phone_unit_id">Aparelho (IMEI)</label><select id="phone_unit_id" name="phone_unit_id" required value={phoneUnitId} onChange={(event) => onPhoneUnitChange(event.target.value)}><option value="">Selecione um aparelho disponível</option>{availablePhoneUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.imei_suffix ? `IMEI final ${unit.imei_suffix}` : "Aparelho"}{unit.reserved_by_application ? " · reservado para esta solicitação" : ""}</option>)}</select><small>{availablePhoneUnits.length ? "A unidade escolhida fica reservada quando a proposta é enviada." : "Não há aparelhos disponíveis para esta variação. Cadastre um IMEI ou libere uma reserva anterior."}</small></div>}
        {(!product?.imei_tracked) && <input type="hidden" name="phone_unit_id" value="" />}
        <div className="form-field"><label htmlFor="sale_description">Produto ou composição da venda</label><input id="sale_description" name="sale_description" defaultValue={v("sale_description")} maxLength={240} placeholder={saleExample}
          aria-describedby={storeSegment === "otica" || storeSegment === "pneus" ? "sale_description-hint" : undefined} />
          {storeSegment === "otica" && <small id="sale_description-hint">Descreva a armação, o tipo de lente e os tratamentos vendidos. Mantenha a receita, o grau e as medidas do cliente fora da proposta.</small>}
          {storeSegment === "pneus" && <small id="sale_description-hint">Informe quantidade, medida, índice de carga e velocidade e os serviços incluídos. A compra empresarial fica vinculada ao CNPJ da compradora.</small>}
        </div>
        <div className="form-field"><label htmlFor="proposed_sale_amount">Preço à vista do produto (R$)</label><input id="proposed_sale_amount" name="proposed_sale_amount" type="text" placeholder="1.500,00" value={saleAmount} onChange={(event) => onSaleAmountChange(event.target.value)} readOnly={priceLocked} required inputMode="decimal" /></div>
        <div className="form-field"><label htmlFor="entry-none">Entrada</label>
          <div className="chip-row !px-0" role="group" aria-label="Entrada">
            <button id="entry-none" type="button" className="filter-chip" aria-pressed={!hasEntry} onClick={() => onEntryChoice(false)}>Sem entrada</button>
            <button type="button" className="filter-chip" aria-pressed={hasEntry} onClick={() => onEntryChoice(true)}>Com entrada</button>
          </div>
          {hasEntry
            ? <><label htmlFor="proposed_entry" className="mt-2">Valor da entrada (R$)</label><input id="proposed_entry" name="proposed_entry" type="text" value={entryAmount} onChange={(event) => onEntryChange(event.target.value)} inputMode="decimal" required aria-invalid={entryTooHigh || undefined} /></>
            : <input type="hidden" name="proposed_entry" value="0" />}
          {entryTooHigh && <small className="field-error">A entrada precisa ser menor que o valor da venda.</small>}</div>
        <div className="form-field"><label htmlFor="proposed_installment_count">Quantidade de parcelas</label><select id="proposed_installment_count" name="proposed_installment_count" value={installmentCount} onChange={(event) => onInstallmentCountChange(event.target.value)} required>{Array.from({ length: maxInstallments }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}x</option>)}</select></div>
        <div className="form-field"><label htmlFor="proposed_payment_frequency">Frequência de pagamento</label><select id="proposed_payment_frequency" name="proposed_payment_frequency" value={paymentFrequency} onChange={(event) => onPaymentFrequencyChange(event.target.value as PaymentFrequency)} required>
          {PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}
        </select></div>
        <div className="form-field"><label htmlFor="proposed_first_due_on">Vencimento da primeira parcela</label><input id="proposed_first_due_on" name="proposed_first_due_on" type="date" defaultValue={v("proposed_first_due_on", addDays(today, 30))} min={today} required /></div>
        {canChooseCommission && <div className="form-field-wide"><label className="waiting-check"><input type="checkbox" name="include_commission" value="yes" checked={includeCommission} onChange={(event) => onCommissionChange(event.target.checked)} /><span><strong>Incluir a comissão ({(quotedCommissionBps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%) no preço ao cliente</strong><small>As parcelas e os juros passam a usar o preço com a comissão incluída.</small></span></label></div>}
        {priceLocked && <input type="hidden" name="include_commission" value="yes" />}
        {includeCommission && <input type="hidden" name="quoted_commission_bps" value={quotedCommissionBps} />}
      </div>
      <aside className="quote-card" aria-live="polite">
        <small>Estimativa da proposta</small>
        {quote ? <>
          <strong>{formatInstallmentBreakdown(count, quote.totalCents, formatCents)}</strong>
          {commission && commission.commissionCents > 0 && <dl>
            {includeCommission && <>
              <div><dt>Preço à vista</dt><dd>{formatCents(cashPriceCents)}</dd></div>
              <div><dt>Preço no crediário antes dos juros</dt><dd>{formatCents(saleAmountCents)}</dd></div>
            </>}
            <div><dt>Comissão {includeCommission ? "incluída no preço" : "descontada da loja"}</dt><dd>{formatCents(commission.commissionCents)}</dd></div>
            <div><dt>Antecipação estimada da loja</dt><dd>{formatCents(commission.storeAdvanceCents)}</dd></div>
          </dl>}
          <details><summary className="cursor-pointer disclosure-button">Ver cálculo</summary><dl>
            <div><dt>Saldo parcelado</dt><dd>{formatCents(saleAmountCents - entryAmountCents)}</dd></div>
            <div><dt>Acréscimo por parcela ({(rateBps / 100).toFixed(2).replace(".", ",")}%)</dt><dd>{formatCents(quote.surchargePerInstallmentCents)}</dd></div>
            <div><dt>Total parcelado</dt><dd>{formatCents(quote.totalCents)}</dd></div>
          </dl></details>
          <div className="quote-compare" aria-label="Comparar parcelamentos">{[...new Set([Math.max(1, count - 3), count, Math.min(maxInstallments, count + 3)])].map((option) => {
            try { const alt = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count: option, rateBps }); return <button key={option} type="button" className={option === count ? "is-active" : ""} aria-pressed={option === count} onClick={() => onChooseInstallmentOption(option)}>{formatInstallmentBreakdown(option, alt.totalCents, formatCents)}</button>; } catch { return null; }
          })}</div>
          {entryForIncome !== null && <p>{entryForIncome <= entryAmountCents
            ? "A parcela cabe em até 30% da renda informada."
            : entryForIncome < cashPriceCents
              ? `Entrada sugerida para a parcela caber em 30% da renda: ${formatCents(entryForIncome)} (só uma referência; a análise é do operador).`
              : "Mesmo com entrada, a parcela passa de 30% da renda informada: considere mais parcelas."}</p>}
          <p>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]}. Taxa padrão; o operador confirma os valores finais. Com a venda concluída, a loja recebe o valor menos a comissão de uma vez, por Pix, em até 24 horas; o cliente paga as parcelas à CredCompras.</p>
        </> : <p>{commissionError ?? "Preencha o valor da venda, a entrada e as parcelas para ver a estimativa."}</p>}
      </aside>
    </div>
    <label className="waiting-check"><input name="customer_waiting" type="checkbox" value="yes" defaultChecked={v("customer_waiting", "yes") === "yes"} /><span><strong>Cliente está aguardando na loja</strong><small>O operador verá esta informação para priorizar a análise.</small></span></label>
  </section>;
}
