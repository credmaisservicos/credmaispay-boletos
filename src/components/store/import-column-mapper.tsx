"use client";

import { useEffect, useState, useTransition } from "react";
import { listImportColumnModels, saveImportColumnModel } from "@/app/actions/import-column-models";
import { IMPORT_COLUMN_FIELDS, checkBulkImportCount, checkImportRows, importColumnModel, mapImportSpreadsheet, suggestImportColumns,
  type ImportColumnModel, type ImportInputRow, type ImportKind, type SpreadsheetRow } from "@/lib/store/import-file";

export function ImportColumnMapper({ unitId, kind, records, onReady, background = false }: {
  unitId: string; kind: ImportKind; records: SpreadsheetRow[]; background?: boolean; onReady: (rows: ImportInputRow[] | null) => void;
}) {
  const header = records[0].cells;
  const [selection, setSelection] = useState(() => suggestImportColumns(kind, header));
  const [models, setModels] = useState<ImportColumnModel[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => {
    let active = true;
    listImportColumnModels(unitId, kind).then(result => {
      if (!active) return;
      setModels(current => [...result.models.filter(model => !current.some(item => item.id === model.id)), ...current]);
      if (result.error) setError(result.error);
    }).catch(() => { if (active) setError("Não foi possível carregar os modelos da unidade."); });
    return () => { active = false; };
  }, [kind, unitId]);

  function change(next: string[]) {
    setSelection(next); setMessage(""); setError(""); onReady(null);
  }

  function useColumns() {
    setError("");
    try {
      const mapped = mapImportSpreadsheet(kind, records, selection);
      const rows = background ? checkBulkImportCount(mapped) : checkImportRows(mapped);
      setMessage(`${rows.length} ${rows.length === 1 ? "linha preparada" : "linhas preparadas"}.`); onReady(rows);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Confira as colunas."); onReady(null); }
  }

  function save() {
    setError(""); setMessage("");
    let columns: Record<string, string>;
    try {
      mapImportSpreadsheet(kind, records, selection);
      columns = importColumnModel(header, selection);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Confira as colunas."); return; }
    start(async () => {
      try {
        const response = await saveImportColumnModel(unitId, kind, name, columns);
        if (response.error || !response.model) { setError(response.error ?? "O modelo não foi salvo."); return; }
        const model = response.model;
        setModels(items => [...items.filter(item => item.id !== model.id), model]);
        setSelected(model.id); setName(model.name); setMessage("Modelo salvo nesta unidade.");
      } catch { setError("O modelo não foi salvo. Tente novamente."); }
    });
  }

  return <fieldset className="grid gap-3 rounded-xl border border-[var(--line)] p-3" aria-busy={pending}>
    <legend className="font-semibold">Ligar colunas</legend>
    {models.length > 0 && <label className="form-field">Modelo da unidade
      <select value={selected} disabled={pending} onChange={event => {
        const id = event.target.value; const model = models.find(item => item.id === id);
        setSelected(id); setName(model?.name ?? ""); change(suggestImportColumns(kind, header, model?.columns));
      }}>
        <option value="">Sem modelo selecionado</option>
        {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
      </select>
    </label>}
    <div className="grid gap-2 sm:grid-cols-2">
      {selection.map((value, index) => <label className="form-field" key={index}>
        <span className="break-words">{header[index] || `Coluna ${index + 1}`}</span>
        <select value={value} disabled={pending} onChange={event => {
          const next = selection.slice(); next[index] = event.target.value; setSelected(""); change(next);
        }}>
          <option value="">Ignorar coluna</option>
          {Object.entries(IMPORT_COLUMN_FIELDS[kind]).map(([field, label]) => <option key={field} value={field}>{label}</option>)}
        </select>
      </label>)}
    </div>
    <div className="inline-actions"><button type="button" className="button-secondary" disabled={pending} onClick={useColumns}>Usar colunas</button></div>
    <div className="inline-actions">
      <label className="form-field">Nome do modelo<input value={name} maxLength={60} disabled={pending} onChange={event => setName(event.target.value)} /></label>
      <button type="button" className="button-secondary" disabled={pending || name.trim().length < 2} onClick={save}>{pending ? "Salvando…" : "Salvar modelo"}</button>
    </div>
    <p className="text-sm text-muted">Salvar com o mesmo nome atualiza o modelo da unidade.</p>
    {message && <p role="status">{message}</p>}{error && <p className="form-error" role="alert">{error}</p>}
  </fieldset>;
}
