"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Download, FileUp } from "lucide-react";
import { importCustomers, type ImportResult } from "@/app/actions/wave3";
import { validCpf } from "@/lib/validation/cpf";

type Row = { line: number; full_name: string; cpf: string; phone: string; email?: string; birth_date?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const KEYS: Record<string, keyof Row> = { nome: "full_name", nomecompleto: "full_name", cliente: "full_name", cpf: "cpf", telefone: "phone", celular: "phone", whatsapp: "phone", email: "email", nascimento: "birth_date", datadenascimento: "birth_date" };
// Same rule the server applies, so the preview shows what will be refused before sending.
const problem = (row: Row) => (row.full_name ?? "").trim().length < 5 ? "nome" : !validCpf((row.cpf ?? "").replace(/\D/g, "")) ? "CPF" : (row.phone ?? "").replace(/\D/g, "").length < 10 ? "telefone" : "";
const TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent("﻿nome;cpf;telefone;email;nascimento\nMaria da Silva;000.000.000-00;(11) 90000-0000;maria@email.com;01/02/1990\n")}`;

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
  const bad = rows.filter((row) => problem(row)).length;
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
      <div className="ob-head"><div><h2>3. Confira antes de importar</h2><p>{rows.length - bad} pronto(s){bad ? ` · ${bad} com problema (serão recusados)` : ""}.</p></div>
        {!result && <button className="ob-btn is-dark" type="button" disabled={pending} onClick={() => start(async () => setResult(await importCustomers(rows)))}>{pending ? "Importando…" : `Importar ${rows.length} cliente(s)`}</button>}</div>
      <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Linha</th><th>Nome</th><th>CPF</th><th>Telefone</th><th>Situação</th></tr></thead><tbody>{rows.slice(0, 20).map((row) => { const issue = problem(row); return <tr key={row.line}><td data-label="Linha">{row.line}</td><td data-label="Nome">{row.full_name}</td><td data-label="CPF">{row.cpf}</td><td data-label="Telefone">{row.phone}</td><td data-label="Situação" className={issue ? "ci-bad" : undefined}>{issue ? `Confira ${issue}` : "Ok"}</td></tr>; })}</tbody></table></div>
      {rows.length > 20 && <small className="text-muted">Mostrando 20 de {rows.length}.</small>}
    </section>}
    {result && <section className="ob-card ob-dark" role="status">
      <div className="ob-head"><h2>4. Resultado</h2></div>
      <div className="ci-result"><div><strong className="ob-big">{result.created}</strong><small>cadastrado(s)</small></div><div><strong className="ob-big">{result.skipped}</strong><small>já existiam</small></div><div><strong className={`ob-big${result.errors.length ? " ci-bad" : ""}`}>{result.errors.length}</strong><small>com erro</small></div></div>
      {result.errors.length > 0 && <ul className="ci-errors">{result.errors.slice(0, 10).map((message) => <li key={message}>{message}</li>)}</ul>}
      <Link className="ob-btn is-dark" href="/loja/clientes">Ver clientes</Link>
    </section>}
  </div>;
}
