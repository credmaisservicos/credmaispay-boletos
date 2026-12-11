import { DataTable } from "@/components/ui/data-table";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PendingSubmit } from "@/components/pending-submit";
import { BulkImportRecent } from "@/components/store/bulk-import-recent";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { isEnabled } from "@/lib/store/feature-flags";
import { PRODUCT_IMPORT_MAX_ROWS, PRODUCT_IMPORT_PATH } from "@/lib/store/product-import";
import { describeImportError, importErrorsHref } from "@/lib/store/import-errors";
import { IMPORT_GUIDE_PATH, IMPORT_TEMPLATES } from "@/lib/store/import-guide";
import { NFE_IMPORT_PATH } from "@/lib/store/nfe-import";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";
import { applyProductImport, previewProductImport } from "./actions";
import { ProductImportInput } from "./product-import-input";

export const metadata: Metadata = { title: "Importar produtos · CredMaisPay" };

const errors: Record<string, string> = {
  demonstracao: "Entre no painel da loja para importar produtos.",
  unidade: "A unidade ativa mudou. Confira o nome da unidade e comece uma nova prévia.",
  formato: "Confira o formato, o tamanho do lote e o modo escolhido.",
  previa: "A prévia não foi criada. Tente novamente.",
  lote: "Lote indisponível nesta unidade.",
  desatualizado: "A prévia expirou ou o catálogo mudou. Gere uma nova prévia para continuar.",
  aplicar: "O lote não foi aplicado. Tente novamente.",
};
const actions: Record<string, string> = { create: "Cadastrar", update: "Atualizar", skip: "Sem alteração" };
const labels = {
  name: "Nome", brand: "Marca", sku: "SKU", barcode: "Código de barras", description: "Descrição", price_cents: "Preço", cost_cents: "Custo",
};

type Row = Pick<Tables<"import_rows">, "row_number" | "source_line" | "fields" | "normalized_fields" | "proposed_action" | "error_codes">;
const object = (value: Json | undefined) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const lookup = (messages: Record<string, string>, key: string) => Object.hasOwn(messages, key) ? messages[key] : undefined;

function ProductImportRow({ row }: { row: Row }) {
  const plan = object(row.normalized_fields);
  const before = object(plan.before);
  const after = object(plan.next);
  const source = object(row.fields);
  const name = [after.name, source.name, source.sku, source.barcode].find(value => typeof value === "string" && value.trim());
  const display = (value: Json | undefined) => typeof value === "number" ? formatCents(value) : typeof value === "string" ? value : "—";
  const changes = Object.entries(labels).filter(([key]) => (before[key] ?? null) !== (after[key] ?? null));
  return <li className="break-words border-t border-[var(--line)] py-2">
    <span className="font-medium">Linha {row.source_line ?? row.row_number}{typeof name === "string" ? ` · ${name.slice(0, 120)}` : ""}</span>
    <span className="block text-sm">{row.proposed_action ? lookup(actions, row.proposed_action) : row.error_codes.map(describeImportError).join(" ")}</span>
    {changes.length > 0 && <details className="product-import-changes">
      <summary>Ver campos</summary>
      <DataTable caption={`Campos alterados na linha ${row.source_line ?? row.row_number}`} className="data-table">
        <thead><tr><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Na planilha</th></tr></thead>
        <tbody>{changes.map(([key, label]) => <tr key={key}>
          <th scope="row">{label}</th><td>{display(before[key])}</td><td>{display(after[key])}</td>
        </tr>)}</tbody>
      </DataTable>
    </details>}
  </li>;
}

export default async function ProductImportPage({ searchParams }: { searchParams: Promise<{ lote?: string; erro?: string }> }) {
  const [context, params, preview] = await Promise.all([requireStoreCan("produtos_importar"), searchParams, isPreviewMode()]);
  const { client, storeId, storeName } = context;
  const jobId = z.uuid().safeParse(params.lote);
  const [[jobResult, rowResult], metricsEnabled] = await Promise.all([
    jobId.success && !preview ? Promise.all([
      client.from("import_jobs").select("id, mode, status, total_rows, created_rows, updated_rows, skipped_rows, rejected_rows").eq("store_id", storeId).eq("kind", "products").neq("origin", "nfe").eq("id", jobId.data).maybeSingle(),
      client.from("import_rows").select("row_number, source_line, fields, normalized_fields, proposed_action, error_codes, import_jobs!inner(kind, origin)")
        .eq("store_id", storeId).eq("job_id", jobId.data).eq("import_jobs.kind", "products").neq("import_jobs.origin", "nfe").order("row_number").limit(PRODUCT_IMPORT_MAX_ROWS),
    ]) : [null, null] as const,
    !preview && isEnabled(client, "metricas_de_uso", storeId),
  ]);
  const job = jobResult?.data;
  const rows: Row[] = rowResult?.data ?? [];
  const message = typeof params.erro === "string" ? lookup(errors, params.erro) : undefined;
  const expired = job?.status === "staged" && !rowResult?.error && rows.length !== job.total_rows;
  const canApply = job?.status === "staged" && !expired && !rowResult?.error && rows.some(row => row.proposed_action !== null) && params.erro !== "desatualizado";

  return <div className="chronicle-page product-module store-list-page">
    <PageHeader title="Importar produtos" description={storeName} lead={<StoreCrumb parent="Produtos" href="/loja/produtos">Importar</StoreCrumb>}
      actions={!preview && <Link className="chronicle-button" href={NFE_IMPORT_PATH}>Importar NF-e</Link>} />
    {metricsEnabled && <p className="status-explainer">Esta unidade mede as etapas da importação para melhorar o serviço. <Link className="table-link" href="/privacidade">Política de privacidade</Link></p>}
    {message && <ErrorNote>{message}</ErrorNote>}
    {jobResult?.error ? <ErrorNote retry>Não foi possível consultar o lote.</ErrorNote> : params.lote && !job && <ErrorNote>{errors.lote}</ErrorNote>}
    {job ? <section className="chronicle-widget" aria-labelledby="product-import-status">
      <h2 id="product-import-status">{job.status === "completed" ? "Resultado do lote" : "Prévia do lote"}</h2>
      <p>{job.total_rows} {job.total_rows === 1 ? "linha" : "linhas"} · {job.mode === "overwrite" ? "Sobrescrever os campos informados" : "Cadastrar e completar campos vazios"}</p>
      {job.status === "completed" && <p role="status">{job.created_rows} cadastradas · {job.updated_rows} atualizadas · {job.skipped_rows} sem alteração · {job.rejected_rows} rejeitadas</p>}
      {rowResult?.error ? <ErrorNote retry>Não foi possível carregar as linhas do lote.</ErrorNote>
        : expired ? <ErrorNote>{errors.desatualizado}</ErrorNote> : rows.length > 0 && <ol>{rows.map(row => <ProductImportRow key={row.row_number} row={row} />)}</ol>}
      {job.status === "staged" && !expired && !rowResult?.error && job.rejected_rows > 0 && <p>{job.rejected_rows} {job.rejected_rows === 1 ? "linha rejeitada" : "linhas rejeitadas"}. Confira os motivos na prévia.</p>}
      <div className="inline-actions">
        {!expired && job.rejected_rows > 0 && rows.length > 0 && <a className="button-secondary" href={importErrorsHref(job.id, storeId)}>Baixar erros (CSV)</a>}
        {canApply && <form action={applyProductImport}>
          <input type="hidden" name="unidade" value={storeId} /><input type="hidden" name="lote" value={job.id} />
          <PendingSubmit className="button-primary" pendingLabel="Aplicando…">Aplicar linhas válidas</PendingSubmit>
        </form>}
        <Link className="button-secondary" href={PRODUCT_IMPORT_PATH}>Novo lote</Link>
      </div>
    </section> : !preview ? <div className="product-split">
    <form className="chronicle-widget" action={previewProductImport}>
      <h2>Enviar planilha</h2>
      <input type="hidden" name="unidade" value={storeId} />
      <label className="form-field">Modo de importação
        <select name="modo" defaultValue="fill_missing"><option value="fill_missing">Cadastrar e completar campos vazios</option><option value="overwrite">Sobrescrever os campos informados</option></select>
      </label>
      <ProductImportInput unitId={storeId} />
    </form>
    <aside className="chronicle-widget" aria-label="Modelos e guia">
      <h2>Modelos e guia</h2>
      <div className="chronicle-header-actions">
        <a className="chronicle-button" href={IMPORT_TEMPLATES.products.csv} download>Baixar modelo CSV</a>
        <a className="chronicle-button" href={IMPORT_TEMPLATES.products.xlsx} download>Baixar modelo Excel</a>
        <Link className="chronicle-button" href={IMPORT_GUIDE_PATH}>Guia de importação</Link>
      </div>
    </aside>
    </div> : <p className="chronicle-widget">{errors.demonstracao}</p>}
    {!preview && !job && <BulkImportRecent context={context} kind="products" />}
  </div>;
}
