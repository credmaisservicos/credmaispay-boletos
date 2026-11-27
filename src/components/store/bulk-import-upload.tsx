"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { appendBulkImport, prepareBulkImport, startBulkImport } from "@/app/actions/bulk-import";
import { ImportColumnMapper } from "@/components/store/import-column-mapper";
import { IMPORT_FILE_ACCEPT, readImportSource, splitBulkImportRows, type ImportInputRow, type ImportKind, type ImportSource } from "@/lib/store/import-file";

export function BulkImportUpload({ unitId, kind }: { unitId: string; kind: ImportKind }) {
  const router = useRouter();
  const job = useRef<{ id: string; sent: number } | null>(null);
  const [source, setSource] = useState<ImportSource | null>(null);
  const [rows, setRows] = useState<ImportInputRow[] | null>(null);
  const [fileVersion, setFileVersion] = useState(0);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("fill_missing");
  const [confirmed, setConfirmed] = useState(false);
  const [locked, setLocked] = useState(false);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    job.current = null;
    setLocked(false); setSource(null); setRows(null); setSent(0); setError(""); setConfirmed(false);
    setFileVersion(version => version + 1);
    if (!file) return;
    setReading(true);
    try {
      const next = await readImportSource(kind, file, "background");
      setSource(next);
      if (next.origin === "json") setRows(next.rows);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível ler o arquivo.");
      input.value = "";
    } finally { setReading(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !rows || !source || (kind === "customers" && !confirmed)) return;
    setSending(true); setError("");
    try {
      const chunks = splitBulkImportRows(rows);
      const state = job.current ?? { id: crypto.randomUUID(), sent: 0 };
      job.current = state;
      setLocked(true);
      const request = { unitId, kind, jobId: state.id };
      const opened = await startBulkImport(request, { total: rows.length, origin: source.origin, mode, confirmed });
      if (opened.error) throw new Error(opened.error);
      let offset = 0;
      for (const chunk of chunks) {
        if (offset >= state.sent) {
          const uploaded = await appendBulkImport(request, offset, chunk);
          if (uploaded.error) throw new Error(uploaded.error);
          state.sent = offset + chunk.length;
          setSent(state.sent);
        }
        offset += chunk.length;
      }
      const prepared = await prepareBulkImport(request);
      if (prepared.error) throw new Error(prepared.error);
      router.push(`/loja/importacoes/${state.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "O envio foi interrompido. Tente de novo com o mesmo arquivo.");
      setSending(false);
    }
  }

  return <details className="ob-card">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">Importar de 501 a 20.000 linhas</summary>
    <form className="mt-3 grid gap-4" onSubmit={submit} aria-busy={reading || sending}>
      <p>Selecione um arquivo CSV, Excel ou JSON de até 16 MB. Depois de conferir e confirmar a prévia, a importação continua mesmo com a página fechada.</p>
      <label className="form-field">Arquivo da importação em segundo plano
        <input type="file" accept={IMPORT_FILE_ACCEPT} disabled={reading || sending} onChange={readFile} />
      </label>
      {reading && <p role="status">Lendo o arquivo…</p>}
      <fieldset className="grid gap-3" disabled={reading || sending || locked}>
        <legend className="sr-only">Opções da importação</legend>
        {source?.origin === "spreadsheet" && <ImportColumnMapper key={fileVersion} unitId={unitId} kind={kind} records={source.records} onReady={setRows} background />}
        {rows && <><label className="form-field">Modo de importação<select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="fill_missing">Cadastrar e completar campos vazios</option>
          <option value="overwrite">Sobrescrever os campos informados</option>
        </select></label>
        {kind === "customers" && <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          Confirmo que a loja tem base legal para tratar os dados pessoais deste arquivo.</label>}</>}
      </fieldset>
      {rows && (sending || sent > 0) && <label className="grid gap-1" role="status">{sent === rows.length ? "Arquivo enviado. Preparando ou abrindo a prévia…" : `${sent} de ${rows.length} linhas enviadas`}
        <progress className="w-full" max={rows.length} value={sent} />
      </label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div><button className="button-primary" disabled={!rows || reading || sending || (kind === "customers" && !confirmed)} type="submit">
        {sending ? "Enviando para conferência…" : locked ? "Tentar novamente" : "Enviar para conferência"}
      </button></div>
    </form>
  </details>;
}
