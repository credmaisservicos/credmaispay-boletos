"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { adjustStockFromForm, type StockFormState } from "@/app/actions/products";
import { PendingSubmit } from "@/components/pending-submit";
import { BarcodeScanButton } from "@/components/store/barcode-scan";

export type StockOption = { value: string; label: string; codes: string[] };
export type StockOptionGroup = { label: string | null; options: StockOption[] };

const formValues = (data: FormData) => {
  const text = (key: string) => { const value = data.get(key); return typeof value === "string" ? value : ""; };
  return { item: text("item"), reason: text("reason"), quantity: text("quantity"), note: text("note").slice(0, 280) };
};

/** Movement form. A failed movement keeps what was typed, in memory only; the key (unit and product filter) starts a clean form elsewhere. */
export function StockMovementForm({ groups, preselected, hint, filters, errors }: {
  groups: StockOptionGroup[]; preselected: string; hint: string;
  filters: { produto: string; motivo: string }; errors: Record<string, string>;
}) {
  const [state, action] = useActionState<StockFormState, FormData>(async (previous, data) => {
    try { return await adjustStockFromForm(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { error: "conexao", values: formValues(data) };
    }
  }, {});
  const values = state.values;
  const message = state.error === "conexao" ? "A conexão falhou. Confira o histórico antes de tentar de novo." : state.error ? errors[state.error] ?? "Não foi possível movimentar o estoque. Tente de novo." : null;
  return <form action={action} key={JSON.stringify(values ?? {})}>
    <input type="hidden" name="filtro_produto" value={filters.produto} /><input type="hidden" name="filtro_motivo" value={filters.motivo} />
    {message && <p className="form-error" role="alert">{message} Os dados digitados foram mantidos.</p>}
    <fieldset className="form-grid"><legend className="screen-reader-only">Dados da movimentação</legend>
      <div className="form-field form-field-wide"><label htmlFor="s-item">Produto</label><select id="s-item" name="item" required defaultValue={values?.item ?? preselected} aria-describedby="stock-selection-hint">
        <option value="" disabled>Escolha</option>
        {groups.map((group, index) => group.label
          ? <optgroup key={`${group.label}-${index}`} label={group.label}>{group.options.map((option) => <option key={option.value} value={option.value} data-codes={JSON.stringify(option.codes)}>{option.label}</option>)}</optgroup>
          : group.options.map((option) => <option key={option.value} value={option.value} data-codes={JSON.stringify(option.codes)}>{option.label}</option>))}
      </select><BarcodeScanButton target="s-item" className="ob-btn sk-scan" /><small id="stock-selection-hint">{hint}</small></div>
      <div className="form-field"><label htmlFor="s-reason">Motivo</label><select id="s-reason" name="reason" defaultValue={values?.reason || "entrada"}>
        <option value="entrada">Entrada (compra / reposição)</option><option value="devolucao">Devolução do cliente</option>
        <option value="ajuste_mais">Ajuste: somar (contagem)</option><option value="ajuste_menos">Ajuste: tirar (contagem)</option><option value="perda">Perda / avaria / furto</option>
      </select></div>
      <div className="form-field"><label htmlFor="s-qty">Quantidade</label><input id="s-qty" name="quantity" type="number" step={1} min={1} max={100000} required inputMode="numeric" defaultValue={values?.quantity || "1"} /></div>
      <div className="form-field form-field-wide"><label htmlFor="s-note">Observação (opcional)</label><input id="s-note" name="note" maxLength={280} placeholder="Ex.: nota fiscal 1234 do fornecedor" defaultValue={values?.note ?? ""} /></div>
      <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar movimentação</PendingSubmit></div>
    </fieldset>
  </form>;
}
