"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ChangeEvent } from "react";
import { Download } from "lucide-react";
import { importCustomers, type ImportResult } from "@/app/actions/wave3";
import { validCpf } from "@/lib/validation/cpf";
import { CUSTOMER_TEMPLATE as TEMPLATE } from "./csv-model";

type Row = { line: number; full_name: string; cpf: string; phone: string; email?: string; birth_date?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const KEYS: Record<string, keyof Row> = { nome: "full_name", nomecompleto: "full_name", cliente: "full_name", cpf: "cpf", telefone: "phone", celular: "phone", whatsapp: "phone", email: "email", nascimento: "birth_date", datadenascimento: "birth_date" };
// Same rule the server applies, so the preview shows what will be refused before sending.
const problems = (row: Row) => ({ full_name: (row.full_name ?? "").trim().length < 5, cpf: !validCpf((row.cpf ?? "").replace(/\D/g, "")), phone: (row.phone ?? "").replace(/\D/g, "").length < 10 });
const LABELS = { full_name: "nome", cpf: "CPF", phone: "telefone" } as const;
const problem = (row: Row) => Object.entries(problems(row)).filter(([, bad]) => bad).map(([key]) => LABELS[key as keyof typeof LABELS]).join(", ");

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

/** Reads the CSV on the device and imports through the server (RLS of the store). */
export function CustomerImport() {
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const [onlyBad, setOnlyBad] = useState(false);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [importError, setImportError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const bad = rows.filter((row) => problem(row)).length;
  // Rows with a problem come first, so the 20-row preview never hides them.
  const preview = rows.filter((row) => !onlyBad || problem(row)).sort((a, b) => Number(Boolean(problem(b))) - Number(Boolean(problem(a))) || a.line - b.line);
  const step = result ? 3 : rows.length ? 2 : 1;
  useEffect(() => { if (step > 1) stepHeading.current?.focus(); }, [step]);
  useEffect(() => { if (fileError) fileInput.current?.focus(); }, [fileError]);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setResult(null);
    setRows([]);
    setOnlyBad(false);
    setFileError("");
    setImportError(false);
    if (!file) return;

    setReading(true);
    try {
      const parsed = parse(await file.text());
      if (!parsed.length) {
        setFileError("Nenhum cadastro foi encontrado. Confira o cabeçalho e as linhas da planilha ou use o modelo CSV.");
        input.value = "";
      } else if (parsed.length > 500) {
        setFileError(`A planilha tem ${parsed.length} cadastros. Divida o arquivo em planilhas de até 500 cadastros e selecione uma delas.`);
        input.value = "";
      } else {
        setRows(parsed);
      }
    } catch {
      setFileError("Não foi possível ler o arquivo. Salve a planilha como CSV e tente selecionar o arquivo de novo.");
      input.value = "";
    } finally {
      setReading(false);
    }
  }

  function submitImport() {
    setImportError(false);
    start(async () => {
      try {
        setResult(await importCustomers(rows));
      } catch {
        setImportError(true);
      }
    });
  }

  return <div className="ci-wrap">
    <ol className="lv-steps ci-steps" aria-label="Etapas da importação">
      {["Planilha", "Conferência", "Resultado"].map((label, index) => <li key={label} className={index + 1 < step ? "is-done" : index + 1 === step ? "is-current" : undefined} aria-current={index + 1 === step ? "step" : undefined}>{label}</li>)}
    </ol>
    <section className="ob-card">
      <div className="ob-head"><div><h2>1. Selecione a planilha</h2><p id="ci-file-hint">Até 500 cadastros por arquivo. Inclua nome, CPF e telefone. E-mail e data de nascimento são opcionais.</p></div>
        <a className="ob-chip" href={TEMPLATE} download="modelo-clientes.csv"><Download size={14} aria-hidden /> Baixar modelo CSV</a></div>
      <label className="store-filter-field" htmlFor="ci-file">Planilha CSV
        <input id="ci-file" ref={fileInput} className="ci-file" type="file" accept=".csv,text/csv,text/plain" disabled={reading || pending} aria-invalid={Boolean(fileError)} aria-describedby={`ci-file-hint${fileError ? " ci-file-error" : ""}`} onChange={readFile} />
      </label>
      {reading && <p className="ob-quiet" role="status">Lendo a planilha…</p>}
      {fileError && <p id="ci-file-error" className="form-error" role="alert">{fileError}</p>}
    </section>
    {result && <section className="ob-card ob-dark" aria-labelledby="ci-result-title">
      <div className="ob-head"><h2 id="ci-result-title" ref={stepHeading} tabIndex={-1}>3. Resultado da importação</h2></div>
      <div className="ci-result" role="status"><div><strong className="ob-big">{result.created}</strong><small>cadastrados</small></div><div><strong className="ob-big">{result.skipped}</strong><small>já cadastrados</small></div><div><strong className={`ob-big${result.errors.length ? " ci-bad" : ""}`}>{result.errors.length}</strong><small>erros de importação</small></div></div>
      {result.errors.length > 0 && <details><summary className="disclosure-button">Conferir erros da importação</summary><ul className="ci-errors">{result.errors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></details>}
      <div className="ob-acts"><Link className="ob-btn is-dark" href="/loja/clientes">Ver clientes</Link></div>
    </section>}
    {rows.length > 0 && <details className="ob-card" open={!result}>
      <summary className="disclosure-button"><h2 className="inline" ref={result ? undefined : stepHeading} tabIndex={-1}>{result ? "Ver prévia da planilha" : "2. Confira antes de importar"}</h2></summary>
      <p>{rows.length - bad} sem problemas na prévia{bad ? ` · ${bad} com campos para corrigir` : ""}. O servidor confere os dados e ignora CPFs já cadastrados na loja.</p>
      <div className="ob-acts">
        {!result && <button className="ob-btn is-dark" type="button" disabled={pending} aria-busy={pending} onClick={submitImport}>{pending ? "Importando…" : "Importar planilha"}</button>}
        {bad > 0 && <button className="ob-chip" type="button" aria-pressed={onlyBad} onClick={() => setOnlyBad(!onlyBad)}>Somente linhas com problema</button>}
      </div>
      {importError && <p className="form-error" role="alert">Não foi possível confirmar o resultado. Confira a lista de clientes antes de tentar de novo.</p>}
      <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Linha</th><th>Nome</th><th>CPF</th><th>Telefone</th><th>Situação</th></tr></thead><tbody>{preview.slice(0, 20).map((row) => { const issue = problem(row), marks = problems(row); return <tr key={row.line} className={issue ? "ci-row-bad" : undefined}><td data-label="Linha">{row.line}</td><td data-label="Nome" className={marks.full_name ? "ci-cell-bad" : undefined}>{row.full_name || "(vazio)"}</td><td data-label="CPF" className={marks.cpf ? "ci-cell-bad" : undefined}>{row.cpf || "(vazio)"}</td><td data-label="Telefone" className={marks.phone ? "ci-cell-bad" : undefined}>{row.phone || "(vazio)"}</td><td data-label="Situação" className={issue ? "ci-bad" : undefined}>{issue ? `Confira ${issue}` : "Ok"}</td></tr>; })}</tbody></table></div>
      {preview.length > 20 && <small className="text-muted">Mostrando 20 de {preview.length}.</small>}
    </details>}
  </div>;
}
