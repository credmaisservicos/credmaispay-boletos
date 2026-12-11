"use client";

import { useRef, useState, useTransition, type ChangeEvent } from "react";
import type { ImportInputRow } from "@/lib/store/import-file";
import { mapImportSpreadsheet, readImportSource } from "@/lib/store/import-file";
import { formatCnpj } from "@/lib/validation/cnpj";
import { applyCompanyContacts, previewCompanyContacts } from "./actions";

type CompanyRow = { line: number; name: string; cnpj: string; phone: string; email: string };
type Preview = NonNullable<Awaited<ReturnType<typeof previewCompanyContacts>>["data"]>;
type Result = NonNullable<Awaited<ReturnType<typeof applyCompanyContacts>>["data"]>;

const actionLabel: Record<string, string> = { create: "Cadastrar", update: "Completar contato", skip: "Sem alteração" };
const errorLabel: Record<string, string> = {
  invalid_fields: "Confira os campos do arquivo.", unsupported_fields: "O arquivo tem colunas não aceitas.",
  invalid_name: "Nome da empresa inválido.", invalid_cnpj: "CNPJ inválido.", invalid_phone: "Telefone precisa ter DDD.",
  invalid_email: "E-mail inválido.", duplicate_cnpj: "CNPJ repetido no arquivo.",
};
const stringValue = (value: ImportInputRow[string] | undefined) => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";

export function CompanyContactImport({ unitId }: { unitId: string }) {
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [omitted, setOmitted] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setRows([]); setPreview(null); setResult(null); setError(""); setConfirmed(false); setOmitted(0);
    if (!file) return;
    setReading(true);
    try {
      const source = await readImportSource("customers", file);
      const imported = source.origin === "spreadsheet" ? mapImportSpreadsheet("customers", source.records) : source.rows;
      const companies = imported.flatMap((row, index) => {
        const cnpj = stringValue(row.cnpj);
        if (!cnpj) return [];
        return [{
          line: typeof row.line === "number" ? row.line : index + 2,
          name: stringValue(row.full_name), cnpj, phone: stringValue(row.phone), email: stringValue(row.email),
        }];
      });
      if (!companies.length) throw new Error("Não encontrei linhas com CNPJ. Use as colunas Nome completo, CNPJ, Telefone com DDD e E-mail.");
      setRows(companies);
      setOmitted(imported.length - companies.length);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível ler o arquivo.");
      if (fileRef.current) fileRef.current.value = "";
    } finally { setReading(false); }
  }

  function run(action: () => Promise<void>) { startTransition(async () => { await action(); }); }

  return <section className="chronicle-widget" aria-labelledby="company-import-title">
    <div className="chronicle-widget-header"><div><h2 id="company-import-title">Importar empresas</h2><p>Cadastro PJ separado de clientes pessoa física e sem abertura de solicitação de crédito.</p></div>
      <a className="chronicle-button" href="/modelos/importacao/empresas-pj.csv" download>Baixar modelo CSV</a>
    </div>
    <label className="store-filter-field" htmlFor="company-contact-file">Arquivo CSV, Excel (.xlsx) ou JSON
      <input ref={fileRef} id="company-contact-file" className="ci-file" type="file" accept=".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={reading || pending} onChange={readFile} />
    </label>
    {reading && <p className="ob-quiet" role="status">Lendo o arquivo…</p>}
    {rows.length > 0 && !preview && !result && <div className="grid gap-3 pt-3">
      <p>{rows.length} empresas com CNPJ no lote{omitted ? ` · ${omitted} linhas sem CNPJ serão ignoradas` : ""}.</p>
      <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} disabled={pending} onChange={event => setConfirmed(event.target.checked)} />
        Confirmo que a loja tem base legal para tratar os dados pessoais deste arquivo.</label>
      <div><button className="chronicle-button" data-primary type="button" disabled={pending || !confirmed} onClick={() => run(async () => {
        const response = await previewCompanyContacts(unitId, rows, confirmed);
        if (response.error) setError(response.error); else setPreview(response.data ?? null);
      })}>{pending ? "Gerando…" : "Gerar prévia"}</button></div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {preview && <div className="grid gap-3 pt-4">
      <div><h3>Prévia do lote</h3><p>{preview.total} empresas · {preview.rejected} com dados para corrigir</p></div>
      <div className="max-h-[32rem] overflow-x-auto overflow-y-auto" role="region" aria-label="Prévia das empresas importadas" tabIndex={0}>
        <table className="data-table store-cards"><thead><tr><th>Linha</th><th>Empresa</th><th>CNPJ</th><th>Resultado</th></tr></thead><tbody>
          {preview.rows.map(row => <tr key={row.line} className={row.error ? "ci-row-bad" : undefined}>
            <td data-label="Linha">{row.line}</td><td data-label="Empresa">{row.name || "—"}</td>
            <td data-label="CNPJ">{row.cnpj ? formatCnpj(row.cnpj) : "—"}</td>
            <td data-label="Resultado">{row.error ? errorLabel[row.error] ?? "Confira os dados da linha." : actionLabel[row.action ?? ""] ?? "Sem ação"}</td>
          </tr>)}
        </tbody></table>
      </div>
      <div className="ob-acts">
        {preview.rejected < preview.total && <button className="chronicle-button" data-primary type="button" disabled={pending} onClick={() => run(async () => {
          const response = await applyCompanyContacts(unitId, rows, confirmed);
          if (response.error) setError(response.error); else setResult(response.data ?? null);
        })}>{pending ? "Aplicando…" : `Aplicar ${preview.total - preview.rejected} empresas válidas`}</button>}
        <button className="ob-chip" type="button" disabled={pending} onClick={() => { setPreview(null); setError(""); }}>Editar arquivo</button>
      </div>
    </div>}
    {result && <div className="grid gap-3 pt-4" role="status">
      <h3>Importação concluída</h3><p>{result.created} cadastradas · {result.updated} contatos completados · {result.skipped} sem alteração · {result.rejected} rejeitadas.</p>
      <button className="ob-chip justify-self-start" type="button" onClick={() => { setRows([]); setPreview(null); setResult(null); setConfirmed(false); setError(""); if (fileRef.current) fileRef.current.value = ""; }}>Importar outro arquivo</button>
    </div>}
    <p className="form-microcopy mt-3">A importação não consulta bureau, não decide crédito e não envia mensagens.</p>
  </section>;
}
