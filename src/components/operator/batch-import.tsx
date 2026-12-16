"use client";

import { useRef, useState, useTransition } from "react";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { CheckCircle2, FileUp, XCircle } from "lucide-react";
import { importBoletos, importPayments, type BatchResult, type BatchRow } from "@/app/actions/operator-tools";

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const COLUMNS: Record<string, keyof BatchRow> = {
  idparcela: "installment_id", installmentid: "installment_id", id: "installment_id",
  protocolo: "protocol", protocol: "protocol", parcela: "number", numero: "number", numeroparcela: "number",
  linkboleto: "boleto_url", link: "boleto_url", boletourl: "boleto_url", url: "boleto_url", boleto: "boleto_url",
  linhadigitavel: "digitable_line", linha: "digitable_line", codigodebarras: "digitable_line",
  datapagamento: "paid_on", pagoem: "paid_on", data: "paid_on", datadopagamento: "paid_on",
  valorrecebido: "received", valorpago: "received", recebido: "received",
};

/** Splits one CSV line (; , or tab) respecting quotes. */
function splitLine(line: string, separator: string) {
  const cells: string[] = []; let current = ""; let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "\"") { if (quoted && line[index + 1] === "\"") { current += "\""; index++; } else quoted = !quoted; }
    else if (char === separator && !quoted) { cells.push(current.trim()); current = ""; }
    else current += char;
  }
  cells.push(current.trim());
  return cells;
}

function parse(text: string): BatchRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.length < 2) return [];
  const separator = [";", "\t", ","].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const header = splitLine(lines[0], separator).map((cell) => COLUMNS[normalize(cell)]);
  if (!header.includes("installment_id") && !header.includes("protocol")) return [];
  return lines.slice(1).map((line, position) => {
    if (!line.trim()) return null;
    const cells = splitLine(line, separator);
    const row: BatchRow = { line: position + 2 };
    header.forEach((key, column) => {
      const value = cells[column] ?? "";
      if (!key || !value) return;
      if (key === "number") row.number = Number(value.replace(/\D/g, ""));
      else (row as Record<string, unknown>)[key] = value;
    });
    return row;
  }).filter((row) => row !== null);
}

/** Batch import of boletos or payments from a spreadsheet (CSV). Preview first, then apply. */
export function BatchImport({ kind }: { kind: "boletos" | "baixas" }) {
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [results, setResults] = useState<BatchResult[] | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [reading, setReading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [unconfirmedResult, setUnconfirmedResult] = useState(false);
  const readSequence = useRef(0);
  const resultOf = new Map((results ?? []).map((result) => [result.line, result]));

  async function readFile(file: File | undefined) {
    const current = ++readSequence.current;
    setRows([]); setResults(null); setError(""); setReading(false); setConfirmed(false); setUnconfirmedResult(false);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError("Arquivo grande demais (máximo 2 MB)."); return; }
    setReading(true);
    try {
      const parsed = parse(await file.text());
      if (current !== readSequence.current) return;
      if (!parsed.length) setError("Nenhuma linha reconhecida. Use o modelo: a primeira linha deve ter os nomes das colunas.");
      else if (parsed.length > 500) setError("Máximo de 500 linhas por arquivo.");
      else setRows(parsed);
    } catch {
      if (current === readSequence.current) setError("Não foi possível ler o arquivo. Selecione o CSV novamente.");
    } finally {
      if (current === readSequence.current) setReading(false);
    }
  }

  const ok = (results ?? []).filter((result) => result.ok).length;
  const failedRows = rows.filter((row) => resultOf.get(row.line)?.ok === false);
  const retryCsv = [
    ["id_parcela", "protocolo", "parcela", ...(kind === "boletos" ? ["link_boleto", "linha_digitavel"] : ["data_pagamento", "valor_recebido"]), "erro"],
    ...failedRows.map((row) => [row.installment_id ?? "", row.protocol ?? "", row.number?.toString() ?? "", ...(kind === "boletos" ? [row.boleto_url ?? "", row.digitable_line ?? ""] : [row.paid_on ?? "", row.received ?? ""]), resultOf.get(row.line)?.message ?? ""]),
  ];
  return <section className="detail-card batch-import">
    <label className="batch-drop"><FileUp size={18} /><span>{rows.length ? `${rows.length} linha(s) lidas — escolha outro arquivo se quiser trocar` : "Escolher planilha (.csv)"}</span>
      <input type="file" accept=".csv,text/csv,text/plain" disabled={pending} onChange={(event) => void readFile(event.target.files?.[0])} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {reading && <p role="status">Lendo planilha…</p>}
    {rows.length > 0 && <>
      <div className="overflow-x-auto"><table className="data-table min-w-[640px]"><thead><tr><th>Linha</th><th>Parcela</th>{kind === "boletos" ? <><th>Link do boleto</th><th>Linha digitável</th></> : <><th>Pago em</th><th>Valor recebido</th></>}<th>Resultado</th></tr></thead><tbody>
        {rows.map((row) => {
          const result = resultOf.get(row.line);
          return <tr key={row.line}>
            <td>{row.line}</td>
            <td>{row.installment_id ? <small>{row.installment_id.slice(0, 8)}…</small> : row.protocol ? `${row.protocol} · ${row.number ?? "?"}` : "Identificador ausente"}</td>
            {kind === "boletos" ? <><td className="max-w-[260px] truncate">{row.boleto_url ?? "—"}</td><td><small>{row.digitable_line ?? "—"}</small></td></>
              : <><td>{row.paid_on ?? "—"}</td><td>{row.received ?? "valor da parcela"}</td></>}
            <td>{result ? <span className={result.ok ? "text-[var(--good)]" : "text-[var(--bad)]"}>{result.ok ? <CheckCircle2 size={13} className="mr-1 inline" /> : <XCircle size={13} className="mr-1 inline" />}{result.message}</span> : <small className="text-muted">a aplicar</small>}</td>
          </tr>;
        })}
      </tbody></table></div>
      {results ? <><p className="info-banner" role="status">{ok} de {rows.length} linha(s) aplicada(s).{failedRows.length > 0 ? " Confira as falhas antes de reenviar." : ""}</p>{failedRows.length > 0 && <AdminCsvButton filename="linhas-rejeitadas.csv" label="Baixar linhas rejeitadas" rows={retryCsv} />}</>
        : !unconfirmedResult && <>
          <label className="cancel-confirm"><input type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => setConfirmed(event.target.checked)} /> Conferi as parcelas e os dados da planilha.</label>
          <button className="button-primary" type="button" disabled={pending || !confirmed} aria-busy={pending} onClick={() => start(async () => {
            try { setResults(await (kind === "boletos" ? importBoletos(rows) : importPayments(rows))); }
            catch { setUnconfirmedResult(true); setError("Não foi possível confirmar o resultado completo. Confira as parcelas antes de preparar uma nova planilha."); }
          })}>{pending ? "Aplicando…" : kind === "boletos" ? `Registrar ${rows.length} boleto(s)` : `Dar baixa em ${rows.length} parcela(s)`}</button>
        </>}
    </>}
  </section>;
}
