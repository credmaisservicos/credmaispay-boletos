"use client";

import { useActionState } from "react";
import { importCpfRestrictions, type ImportReport } from "@/app/actions/credit-lists";
import { PendingSubmit } from "@/components/pending-submit";

/** CSV import ("cpf;categoria;motivo;validade", at most 200 lines) with a report of what went in and what did not. */
export function RestrictionImport() {
  const [report, action] = useActionState<ImportReport, FormData>(importCpfRestrictions, null);
  return <form action={action} className="rs-import">
    <p className="rs-import-help">Uma linha por CPF: <code>cpf;categoria;motivo;validade</code>. Categoria: golpe, fraude, inadimplencia ou outro. Validade (dd/mm/aaaa) é opcional. No máximo 200 linhas.</p>
    <div className="form-field"><label htmlFor="rs-csv">Cole as linhas</label><textarea id="rs-csv" name="csv" rows={4} placeholder="12345678909;golpe;Golpe confirmado em 02/11;" /></div>
    <div className="form-field"><label htmlFor="rs-file">Ou escolha um arquivo CSV</label><input id="rs-file" name="file" type="file" accept=".csv,text/csv,text/plain" /></div>
    <PendingSubmit className="a2-button is-primary" pendingLabel="Importando…">Importar lista</PendingSubmit>
    {report && <div role="status" className="rs-report"><strong>{report.message}</strong>
      {report.errors.length > 0 && <ul>{report.errors.map((item) => <li key={`${item.line}-${item.cpf}`}>Linha {item.line}{item.cpf ? ` (${item.cpf.length === 11 ? `${item.cpf.slice(0, 3)}.***.***-${item.cpf.slice(9)}` : item.cpf})` : ""}: {item.message}</li>)}</ul>}</div>}
  </form>;
}
