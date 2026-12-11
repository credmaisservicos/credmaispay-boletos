"use client";

import { useState } from "react";
import { applyBulkProductPrices } from "@/app/actions/bulk-product-prices";
import { PendingSubmit } from "@/components/pending-submit";
import { DataTable } from "@/components/ui/data-table";
import { adjustedProductPrice, MAX_PRODUCT_CENTS, parsePriceAdjustment, type PriceAdjustmentProduct } from "@/lib/store/product-price-adjustment";
import { formatCents } from "@/lib/ui/labels";

export function BulkPriceAdjustmentForm({ products, preview }: { products: PriceAdjustmentProduct[]; preview: boolean }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [percent, setPercent] = useState("");
  const bps = parsePriceAdjustment(percent);
  const chosen = products.filter(product => selected.includes(product.id));
  const changes = chosen.map(product => ({ id: product.id, expected_cents: product.price_cents }));
  const projected = new Map(bps === null ? [] : chosen.map(product => [product.id, adjustedProductPrice(product.price_cents, bps)]));
  const outsideLimits = chosen.some(product => {
    const next = projected.get(product.id);
    return next !== undefined && (next <= product.entry_cents || next > MAX_PRODUCT_CENTS);
  });
  const anyChange = chosen.some(product => projected.has(product.id) && projected.get(product.id) !== product.price_cents);
  const ready = bps !== null && changes.length > 0 && !outsideLimits && anyChange && !preview;
  return <form action={applyBulkProductPrices} className="chronicle-widget grid gap-3">
    <input type="hidden" name="adjustment_bps" value={bps ?? ""} />
    <input type="hidden" name="selection" value={JSON.stringify(changes)} />
    <div className="form-field">
      <label htmlFor="bulk-price-percent">Ajuste percentual</label>
      <input id="bulk-price-percent" value={percent} onChange={event => setPercent(event.target.value)}
        inputMode="text" maxLength={12} placeholder="Ex.: 10 ou -5,50" aria-describedby="bulk-price-percent-help" aria-invalid={percent !== "" && bps === null || undefined} />
      <small id="bulk-price-percent-help">Use um valor positivo para aumentar o preço ou um valor negativo para reduzir. O novo preço precisa superar a entrada.</small>
      {percent !== "" && bps === null && <p role="alert">Informe um percentual diferente de zero e maior que -100%, com até duas casas decimais.</p>}
    </div>
    <DataTable caption="Comparação de preços" className="data-table min-w-[420px]">
      <thead><tr><th scope="col">Produto</th><th scope="col">Entrada</th><th scope="col">Preço atual</th><th scope="col">Novo preço</th></tr></thead>
        <tbody>{products.map(product => {
          const next = projected.get(product.id);
          const invalid = next !== undefined && (next <= product.entry_cents || next > MAX_PRODUCT_CENTS);
          return <tr key={product.id}>
            <th scope="row"><label className="flex items-center gap-2"><input type="checkbox" disabled={product.locked}
              checked={selected.includes(product.id)} onChange={event => {
                const checked = event.target.checked;
                setSelected(current => checked ? [...current, product.id] : current.filter(id => id !== product.id));
              }} />{product.name}</label>{product.locked && <small>Preço definido pela Matriz</small>}</th>
            <td>{formatCents(product.entry_cents)}</td><td>{formatCents(product.price_cents)}</td>
            <td>{invalid ? <strong>Fora dos limites</strong> : next !== undefined ? formatCents(next) : "—"}</td>
          </tr>;
        })}</tbody>
    </DataTable>
    <p className="ob-quiet" role="status">{chosen.length} {chosen.length === 1 ? "produto selecionado" : "produtos selecionados"}.</p>
    {outsideLimits && <p className="ob-quiet" role="alert">Ajuste o percentual ou retire os produtos marcados como fora dos limites.</p>}
    {bps !== null && chosen.length > 0 && !outsideLimits && !anyChange && <p className="ob-quiet">O percentual não muda os preços após arredondar para centavos.</p>}
    {preview ? <p>A prévia permite conferir os valores em uma seleção.</p> : <PendingSubmit className="button-primary" disabled={!ready} pendingLabel="Aplicando…">Aplicar ajuste</PendingSubmit>}
  </form>;
}
