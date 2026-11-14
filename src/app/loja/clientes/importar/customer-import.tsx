"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Download, FileUp } from "lucide-react";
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

/** Wizard: 1 get the model, 2 pick the file, 3 check the preview, 4 report. Reads the CSV on the device and imports through the server (RLS of the store). */
export function CustomerImport() {
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const [onlyBad, setOnlyBad] = useState(false);
  const bad = rows.filter((row) => problem(row)).length;
  // Rows with a problem come first, so the 20-row preview never hides them.
  const preview = rows.filter((row) => !onlyBad || problem(row)).sort((a, b) => Number(Boolean(problem(b))) - Number(Boolean(problem(a))) || a.line - b.line);
  const step = result ? 4 : rows.length ? 3 : 2;
  return <div className="ci-wrap">
    <ol className="lv-steps ci-steps" aria-label="Etapas da importação">
      {["Modelo", "Planilha", "Conferir", "Resultado"].map((label, index) => <li key={label} className={index + 1 < step ? "is-done" : index + 1 === step ? "is-current" : undefined} aria-current={index + 1 === step ? "step" : undefined}>{label}</li>)}
    </ol>
    <section className="ob-card">
      <div className="ob-head"><div><h2>1. Use o modelo</h2><p>Colunas: <strong>nome</strong>, <strong>cpf</strong>, <strong>telefone</strong> e, se tiver, <strong>email</strong> e <strong>nascimento</strong>. Até 500 clientes por vez; CPFs que já existem na loja são ignorados.</p></div>
        <a className="ob-chip" href={TEMPLATE} download="modelo-clientes.csv"><Download size={14} aria-hidden /> Baixar modelo</a></div>
      <label className="batch-drop ci-drop"><FileUp size={18} aria-hidden /><span>{rows.length ? `${rows.length} cliente(s) lidos. Trocar planilha` : "2. Escolher planilha (.csv)"}</span>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={async (event) => { const file = event.target.files?.[0]; setResult(null); setRows(file ? parse(await file.text()).slice(0, 500) : []); }} /></label>
    </section>
    {rows.length > 0 && <section className="ob-card">
      <div className="ob-head"><div><h2>3. Confira antes de importar</h2><p>{rows.length - bad} pronto(s){bad ? ` · ${bad} com problema (serão recusados)` : ""}.{bad ? " As linhas com problema aparecem primeiro, com o campo marcado." : ""}</p></div>
        {bad > 0 && <button className="ob-chip" type="button" aria-pressed={onlyBad} onClick={() => setOnlyBad(!onlyBad)}>{onlyBad ? "Ver todas" : `Ver só as ${bad} com problema`}</button>}
        {!result && <button className="ob-btn is-dark" type="button" disabled={pending} onClick={() => start(async () => setResult(await importCustomers(rows)))}>{pending ? "Importando…" : `Importar ${rows.length} cliente(s)`}</button>}</div>
      <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Linha</th><th>Nome</th><th>CPF</th><th>Telefone</th><th>Situação</th></tr></thead><tbody>{preview.slice(0, 20).map((row) => { const issue = problem(row), marks = problems(row); return <tr key={row.line} className={issue ? "ci-row-bad" : undefined}><td data-label="Linha">{row.line}</td><td data-label="Nome" className={marks.full_name ? "ci-cell-bad" : undefined}>{row.full_name || "(vazio)"}</td><td data-label="CPF" className={marks.cpf ? "ci-cell-bad" : undefined}>{row.cpf || "(vazio)"}</td><td data-label="Telefone" className={marks.phone ? "ci-cell-bad" : undefined}>{row.phone || "(vazio)"}</td><td data-label="Situação" className={issue ? "ci-bad" : undefined}>{issue ? `Confira ${issue}` : "Ok"}</td></tr>; })}</tbody></table></div>
      {preview.length > 20 && <small className="text-muted">Mostrando 20 de {preview.length}.</small>}
    </section>}
    {result && <section className="ob-card ob-dark" role="status">
      <div className="ob-head"><h2>4. Resultado</h2></div>
      <div className="ci-result"><div><strong className="ob-big">{result.created}</strong><small>cadastrado(s)</small></div><div><strong className="ob-big">{result.skipped}</strong><small>já existiam</small></div><div><strong className={`ob-big${result.errors.length ? " ci-bad" : ""}`}>{result.errors.length}</strong><small>com erro</small></div></div>
      {result.errors.length > 0 && <ul className="ci-errors">{result.errors.slice(0, 10).map((message) => <li key={message}>{message}</li>)}</ul>}
      <Link className="ob-btn is-dark" href="/loja/clientes">Ver clientes</Link>
    </section>}
  </div>;
}
