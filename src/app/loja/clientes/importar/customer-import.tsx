"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ChangeEvent } from "react";
import { Download } from "lucide-react";
import type { Json } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";
import { applyCustomerImport, previewCustomerImport, readCustomerImportPreview } from "./actions";
import { CUSTOMER_TEMPLATE, parseCustomerImportCsv, type CustomerImportInput } from "./csv-model";

type Preview = NonNullable<Awaited<ReturnType<typeof previewCustomerImport>>["data"]>;
type Result = NonNullable<Awaited<ReturnType<typeof applyCustomerImport>>["data"]>;

const actions: Record<string, string> = { create: "Cadastrar", update: "Atualizar", skip: "Sem alteração" };
const issues: Record<string, string> = {
  pf_only: "Cadastro de pessoa jurídica exige outro fluxo.", unsupported_fields: "Há campos que este lote não aceita.",
  invalid_cpf: "Confira o CPF.", invalid_fields: "Confira os campos cadastrais, incluindo telefone e e-mail, quando informados.",
  invalid_birth_date: "Confira a data de nascimento.", missing_new_customer_fields: "Informe nome e telefone com DDD para cadastrar.",
  contact_verification_required: "O destino de contato exige verificação.", record_unavailable: "Cadastro arquivado ou fora do seu acesso.",
  duplicate_cpf: "CPF repetido na planilha.",
};
const labels = {
  full_name: "Nome", phone: "Telefone", email: "E-mail", birth_date: "Nascimento", postal_code: "CEP", address_line: "Endereço",
  address_number: "Número", address_complement: "Complemento", neighborhood: "Bairro", city: "Cidade", state: "UF", occupation: "Profissão", monthly_income_cents: "Renda mensal",
};
const jsonObject = (value: Json | undefined) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const display = (value: Json | undefined) => typeof value === "number" ? formatCents(value) : typeof value === "string" && value ? value : "—";

function RowChanges({ plan }: { plan: Json }) {
  const change = jsonObject(plan);
  const before = jsonObject(change.before), after = jsonObject(change.next);
  const keys = Object.entries(labels).filter(([key]) => (before[key] ?? null) !== (after[key] ?? null));
  return keys.length ? <details className="text-sm"><summary>Conferir campos</summary><ul className="space-y-1">
    {keys.map(([key, label]) => <li key={key}>{label} · {Object.hasOwn(before, key) && <>{display(before[key])} → </>}{display(after[key])}</li>)}
  </ul></details> : null;
}

export function CustomerImport({ unitId }: { unitId: string }) {
  const [rows, setRows] = useState<CustomerImportInput[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [mode, setMode] = useState("fill_missing");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, start] = useTransition();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = result ? 3 : preview ? 2 : 1;
  useEffect(() => { if (step > 1) heading.current?.focus(); }, [step]);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setRows([]); setPreview(null); setResult(null); setConfirmed(false); setError("");
    if (!file) return;
    setReading(true);
    try {
      if (file.size > 262_144) throw new Error("Selecione uma planilha com até 256 KB.");
      const parsed = parseCustomerImportCsv(await file.text());
      if (!parsed.length) throw new Error("Nenhum cadastro foi encontrado. Confira o cabeçalho ou use o modelo CSV.");
      if (parsed.length > 500) throw new Error("Divida o arquivo em planilhas com até 500 linhas.");
      setRows(parsed);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível ler a planilha.");
      input.value = "";
      inputRef.current?.focus();
    } finally { setReading(false); }
  }

  function run(action: () => Promise<unknown>) {
    setError("");
    start(async () => {
      try { await action(); }
      catch { setError("Não foi possível confirmar a operação. Atualize a página antes de tentar novamente."); }
    });
  }

  return <div className="ci-wrap">
    <ol className="lv-steps ci-steps" aria-label="Etapas da importação">
      {["Planilha", "Conferência", "Resultado"].map((label, index) => <li key={label} className={index + 1 < step ? "is-done" : index + 1 === step ? "is-current" : undefined} aria-current={index + 1 === step ? "step" : undefined}>{label}</li>)}
    </ol>
    <section className="ob-card">
      <div className="ob-head"><div><h2>Selecione a planilha</h2><p id="ci-file-hint">Até 500 linhas e 256 KB em CSV. Para novos cadastros PF, inclua nome, CPF e telefone. E-mail e data de nascimento são opcionais.</p></div>
        <a className="ob-chip" href={CUSTOMER_TEMPLATE} download="modelo-clientes.csv"><Download size={14} aria-hidden /> Baixar modelo CSV</a></div>
      <label className="store-filter-field" htmlFor="ci-file">Planilha CSV
        <input id="ci-file" ref={inputRef} className="ci-file" type="file" accept=".csv,text/csv,text/plain" disabled={reading || pending} aria-describedby="ci-file-hint" onChange={readFile} />
      </label>
      {reading && <p className="ob-quiet" role="status">Lendo a planilha…</p>}
      {rows.length > 0 && !preview && <div className="grid gap-3 pt-3">
        <label className="form-field">Modo de importação<select value={mode} disabled={pending} onChange={event => setMode(event.target.value)}>
          <option value="fill_missing">Cadastrar e completar campos vazios</option><option value="overwrite">Sobrescrever os campos informados</option>
        </select></label>
        <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} disabled={pending} onChange={event => setConfirmed(event.target.checked)} />
          Confirmo que a loja tem base legal para tratar os dados pessoais desta planilha.</label>
        <div><button className="ob-btn is-dark" type="button" disabled={pending || !confirmed} onClick={() => run(async () => {
          const response = await previewCustomerImport(unitId, rows, mode, confirmed);
          if (response.error) setError(response.error); else setPreview(response.data ?? null);
        })}>{pending ? "Gerando…" : "Gerar prévia"}</button></div>
      </div>}
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {result && <section className="ob-card ob-dark" aria-labelledby="ci-result-title">
      <div className="ob-head"><h2 id="ci-result-title" ref={heading} tabIndex={-1}>Resultado da importação</h2></div>
      <div className="ci-result" role="status"><div><strong className="ob-big">{result.created}</strong><small>cadastrados</small></div><div><strong className="ob-big">{result.updated}</strong><small>atualizados</small></div><div><strong className="ob-big">{result.skipped}</strong><small>sem alteração</small></div><div><strong className="ob-big">{result.rejected}</strong><small>rejeitados</small></div></div>
      <div className="ob-acts"><Link className="ob-btn is-dark" href="/loja/clientes">Ver clientes</Link></div>
    </section>}
    {preview && <section className="ob-card">
      <div className="ob-head"><div><h2 ref={result ? undefined : heading} tabIndex={-1}>Prévia do lote</h2><p>{preview.total} linhas · {preview.rejected} rejeitadas · {mode === "overwrite" ? "Sobrescrever campos informados" : "Cadastrar e completar campos vazios"}</p></div></div>
      {!result && <div className="ob-acts">
        {preview.rejected < preview.total && <button className="ob-btn is-dark" type="button" disabled={pending} onClick={() => run(async () => {
          const response = await applyCustomerImport(unitId, preview.jobId);
          if (response.error) setError(response.error); else setResult(response.data ?? null);
        })}>{pending ? "Aplicando…" : "Aplicar linhas válidas"}</button>}
        <button className="ob-chip" type="button" disabled={pending} onClick={() => { setPreview(null); setConfirmed(false); setError(""); }}>Editar opções da prévia</button>
      </div>}
      <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Linha</th><th>Nome</th><th>CPF</th><th>Ação prevista</th></tr></thead><tbody>
        {preview.rows.map(row => {
          const fields = jsonObject(row.fields);
          const line = typeof fields.line === "number" ? fields.line : row.row_number;
          const status = row.proposed_action ? actions[row.proposed_action] : row.error_codes.map(code => Object.hasOwn(issues, code) ? issues[code] : "Confira a linha.").join(" ");
          return <tr key={row.row_number} className={row.error_codes.length ? "ci-row-bad" : undefined}><td data-label="Linha">{line}</td><td data-label="Nome">{typeof fields.full_name === "string" ? fields.full_name.slice(0, 180) : "—"}</td><td data-label="CPF">{typeof fields.cpf === "string" ? fields.cpf.slice(0, 14) : "—"}</td><td data-label="Ação prevista">{status}<RowChanges plan={row.normalized_fields} /></td></tr>;
        })}
      </tbody></table></div>
      <div className="ob-acts">
        {(preview.rows[0]?.row_number ?? 0) > 1 && <button type="button" className="ob-chip" disabled={pending} onClick={() => run(async () => {
          const response = await readCustomerImportPreview(unitId, preview.jobId, 0);
          if (response.error) setError(response.error); else setPreview(response.data ?? null);
        })}>Primeira página</button>}
        {preview.nextAfter !== null && <button type="button" className="ob-chip" disabled={pending} onClick={() => run(async () => {
          const response = await readCustomerImportPreview(unitId, preview.jobId, preview.nextAfter ?? 0);
          if (response.error) setError(response.error); else setPreview(response.data ?? null);
        })}>Próximas linhas</button>}
      </div>
    </section>}
  </div>;
}
