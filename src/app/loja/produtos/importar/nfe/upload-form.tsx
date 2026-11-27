"use client";

import { useState, type ChangeEvent } from "react";
import { PendingSubmit } from "@/components/pending-submit";
import { formatNfeMarginInput, NFE_MAX_FILES, NFE_MAX_ITEMS, readNfeCatalogFiles } from "@/lib/store/nfe-import";
import { previewNfeCatalog } from "./actions";

export function NfeUploadForm({ unitId, canMoveStock, defaultMarginBps }: { unitId: string; canMoveStock: boolean; defaultMarginBps: number | null }) {
  const [items, setItems] = useState("");
  const [count, setCount] = useState(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  async function change(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    setItems(""); setCount(0); setError("");
    const files = Array.from(input.files ?? []);
    if (!files.length) return;
    setReading(true);
    try {
      const rows = await readNfeCatalogFiles(files);
      setItems(JSON.stringify(rows)); setCount(rows.length);
    } catch (caught) {
      input.value = "";
      setError(caught instanceof Error ? caught.message : "Não foi possível ler os XML.");
    } finally { setReading(false); }
  }

  return <form className="ob-card grid gap-4" action={previewNfeCatalog}>
    <input type="hidden" name="unidade" value={unitId} /><input type="hidden" name="itens" value={items} />
    <label className="form-field">XML de compra
      <input type="file" multiple accept=".xml,application/xml,text/xml" disabled={reading} onChange={change} aria-describedby="nfe-file-hint" />
    </label>
    <p className="text-sm text-muted" id="nfe-file-hint">Até {NFE_MAX_FILES} arquivos, {NFE_MAX_ITEMS} itens e 4 MB no total. O XML é lido no aparelho. A prévia usa apenas os itens de produto e uma referência à nota.</p>
    {reading && <p role="status">Lendo os XML…</p>}
    {count > 0 && <p role="status">{count} {count === 1 ? "item lido" : "itens lidos"}.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <label className="form-field">Margem sobre o preço de venda (%)
      <input name="margem" defaultValue={formatNfeMarginInput(defaultMarginBps)} required inputMode="decimal" pattern="[0-9]{1,2}([.,][0-9]{1,2})?" maxLength={5} aria-describedby="nfe-margin-hint" />
    </label>
    <p className="text-sm text-muted" id="nfe-margin-hint">
      {defaultMarginBps === null ? "Informe a margem deste lote." : "A margem padrão desta unidade está preenchida. Você pode ajustar o valor para este lote."}
      {" "}O cálculo usa o valor unitário comercial do XML. Preços já cadastrados são preservados.
    </p>
    {canMoveStock && <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" name="estoque" value="sim" /> Registrar também a entrada de estoque dos itens válidos com quantidade inteira.</label>}
    <div><PendingSubmit className="button-primary" pendingLabel="Gerando prévia…" disabled={!items || reading}>Gerar prévia</PendingSubmit></div>
  </form>;
}
