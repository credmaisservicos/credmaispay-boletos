"use client";

import { useState, useTransition } from "react";
import { FileUp } from "lucide-react";
import { importCustomers, type ImportResult } from "@/app/actions/wave3";

type Row = { line: number; full_name: string; cpf: string; phone: string; email?: string; birth_date?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const KEYS: Record<string, keyof Row> = { nome: "full_name", nomecompleto: "full_name", cliente: "full_name", cpf: "cpf", telefone: "phone", celular: "phone", whatsapp: "phone", email: "email", nascimento: "birth_date", datadenascimento: "birth_date" };

function parse(text: string): Row[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const separator = [";", "\t", ","].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const header = lines[0].split(separator).map((cell) => KEYS[normalize(cell)]);
  return lines.slice(1).map((line, index) => {
    const cells = line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""));
    const row = { line: index + 2 } as Row;
    header.forEach((key, column) => { if (key && key !== "line") (row as Record<string, unknown>)[key] = cells[column] ?? ""; });
    return row;
  }).filter((row) => row.full_name || row.cpf);
}

/** Reads the CSV on the device, shows a preview and imports through the server (RLS of the store). */
export function CustomerImport() {
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  return <section className="detail-card batch-import">
    <label className="batch-drop"><FileUp size={18} /><span>{rows.length ? `${rows.length} cliente(s) lidos` : "Escolher planilha (.csv)"}</span>
      <input type="file" accept=".csv,text/csv,text/plain" onChange={async (event) => { const file = event.target.files?.[0]; setResult(null); setRows(file ? parse(await file.text()).slice(0, 500) : []); }} /></label>
    {rows.length > 0 && <>
      <div className="overflow-x-auto"><table className="data-table"><thead><tr><th>Linha</th><th>Nome</th><th>CPF</th><th>Telefone</th></tr></thead><tbody>{rows.slice(0, 20).map((row) => <tr key={row.line}><td>{row.line}</td><td>{row.full_name}</td><td>{row.cpf}</td><td>{row.phone}</td></tr>)}</tbody></table></div>
      {rows.length > 20 && <small className="text-muted">Mostrando 20 de {rows.length}.</small>}
      {!result && <button className="button-primary" type="button" disabled={pending} onClick={() => start(async () => setResult(await importCustomers(rows)))}>{pending ? "Importando…" : `Importar ${rows.length} cliente(s)`}</button>}
    </>}
    {result && <div className="info-banner" role="status">{result.created} cadastrado(s), {result.skipped} já existiam.{result.errors.length ? ` ${result.errors.length} com erro: ${result.errors.slice(0, 5).join(" ")}` : ""}</div>}
  </section>;
}
