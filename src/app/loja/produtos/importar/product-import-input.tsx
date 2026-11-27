"use client";

import { useState, type ChangeEvent } from "react";
import { PendingSubmit } from "@/components/pending-submit";
import { ImportColumnMapper } from "@/components/store/import-column-mapper";
import { IMPORT_FILE_ACCEPT, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, readImportSource, type ImportOrigin, type SpreadsheetRow } from "@/lib/store/import-file";

const example = '[{"name":"Produto exemplo","sku":"EX-01","price_cents":12990}]';

export function ProductImportInput({ unitId }: { unitId: string }) {
  const [data, setData] = useState("");
  const [origin, setOrigin] = useState<ImportOrigin>("json");
  const [records, setRecords] = useState<SpreadsheetRow[] | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  async function fileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setReading(true); setError(""); setData(""); setRecords(null);
    try {
      const parsed = await readImportSource("products", file);
      setOrigin(parsed.origin);
      if (parsed.origin === "json") setData(JSON.stringify(parsed.rows));
      else setRecords(parsed.records);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível ler o arquivo.");
      input.value = "";
    } finally { setReading(false); }
  }

  return <>
    <input type="hidden" name="origem" value={origin} />
    <label className="form-field">Arquivo de produtos
      <input type="file" accept={IMPORT_FILE_ACCEPT} disabled={reading} onChange={fileChange} aria-describedby="product-import-format" />
    </label>
    {reading && <p role="status">Lendo o arquivo…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {records && <ImportColumnMapper unitId={unitId} kind="products" records={records} onReady={rows => { setData(rows ? JSON.stringify(rows) : ""); setOrigin("spreadsheet"); }} />}
    <label className="form-field">Dados em JSON
      <textarea name="dados" rows={8} required readOnly={reading || Boolean(records)} value={data} onChange={event => setData(event.target.value)}
        maxLength={IMPORT_MAX_BYTES} spellCheck={false} aria-describedby="product-import-format" placeholder={example} />
    </label>
    <p id="product-import-format" className="text-sm text-muted">Selecione CSV, Excel (.xlsx) ou JSON. Você também pode colar JSON. Use até {IMPORT_MAX_ROWS} produtos e 256 KB, com preço e custo em centavos. Campos JSON aceitos <code>name</code>, <code>brand</code>, <code>sku</code>, <code>barcode</code>, <code>description</code>, <code>price_cents</code> e <code>cost_cents</code>.</p>
    <div><PendingSubmit className="button-primary" pendingLabel="Gerando prévia…" disabled={reading || Boolean(records && !data)}>Gerar prévia</PendingSubmit></div>
  </>;
}
