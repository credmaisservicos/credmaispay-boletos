import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { PRODUCT_IMPORT_MAX_BYTES, PRODUCT_IMPORT_MAX_ROWS, PRODUCT_IMPORT_PATH } from "@/lib/store/product-import";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";
import { applyProductImport, previewProductImport } from "./actions";

export const metadata: Metadata = { title: "Importar produtos · CredMaisPay" };

const errors: Record<string, string> = {
  demonstracao: "Entre no painel da loja para importar produtos.",
  unidade: "A unidade ativa mudou. Confira o nome da unidade e comece uma nova prévia.",
  formato: "Confira o JSON, o tamanho do lote e o modo escolhido.",
  previa: "A prévia não foi criada. Tente novamente.",
  lote: "Lote indisponível nesta unidade.",
  desatualizado: "A prévia expirou ou o catálogo mudou. Gere uma nova prévia para continuar.",
  aplicar: "O lote não foi aplicado. Tente novamente.",
};
const issues: Record<string, string> = {
  unsupported_fields: "Há campos que este importador ainda não aceita.",
  invalid_fields: "Há um campo com tipo, formato ou valor inválido.",
  missing_identity: "Informe SKU, código de barras ou nome.",
  missing_new_product_fields: "Para cadastrar um produto, informe nome e preço em centavos.",
  ambiguous_identity: "Os identificadores apontam para mais de um produto.",
  inactive_or_service: "O identificador já pertence a um item arquivado ou a um serviço.",
  network_price_locked: "A Matriz controla o preço deste produto.",
  price_below_entry: "O preço tem de ser maior que a entrada cadastrada.",
  duplicate_in_batch: "Outra linha deste lote aponta para o mesmo produto.",
};
const actions: Record<string, string> = { create: "Cadastrar", update: "Atualizar", skip: "Sem alteração" };
const labels = {
  name: "Nome", brand: "Marca", sku: "SKU", barcode: "Código de barras", description: "Descrição", price_cents: "Preço", cost_cents: "Custo",
};
const example = '[{"name":"Produto exemplo","sku":"EX-01","price_cents":12990}]';

type Row = Pick<Tables<"import_rows">, "row_number" | "fields" | "normalized_fields" | "proposed_action" | "error_codes">;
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
    <span className="font-medium">Linha {row.row_number}{typeof name === "string" ? ` · ${name.slice(0, 120)}` : ""}</span>
    <span className="block text-sm">{row.proposed_action ? lookup(actions, row.proposed_action) : row.error_codes.map(code => lookup(issues, code) ?? "Confira os dados da linha.").join(" ")}</span>
    {changes.length > 0 && <details className="mt-1 text-sm">
      <summary>Ver campos</summary>
      <dl className="space-y-1 pt-1">{changes.map(([key, label]) => <div key={key} className="grid gap-1 sm:grid-cols-[9rem_1fr]">
        <dt>{label}</dt><dd>{Object.hasOwn(before, key) && <><span className="sr-only">Anterior </span>{display(before[key])} → <span className="sr-only">Novo </span></>}{display(after[key])}</dd>
      </div>)}</dl>
    </details>}
  </li>;
}

export default async function ProductImportPage({ searchParams }: { searchParams: Promise<{ lote?: string; erro?: string }> }) {
  const [{ client, storeId, storeName }, params, preview] = await Promise.all([requireStoreCan("produtos_importar"), searchParams, isPreviewMode()]);
  const jobId = z.uuid().safeParse(params.lote);
  const [jobResult, rowResult] = jobId.success && !preview ? await Promise.all([
    client.from("import_jobs").select("id, mode, status, total_rows, created_rows, updated_rows, skipped_rows, rejected_rows").eq("store_id", storeId).eq("kind", "products").eq("id", jobId.data).maybeSingle(),
    client.from("import_rows").select("row_number, fields, normalized_fields, proposed_action, error_codes, import_jobs!inner(kind)")
      .eq("store_id", storeId).eq("job_id", jobId.data).eq("import_jobs.kind", "products").order("row_number").limit(PRODUCT_IMPORT_MAX_ROWS),
  ]) : [null, null];
  const job = jobResult?.data;
  const rows: Row[] = rowResult?.data ?? [];
  const message = typeof params.erro === "string" ? lookup(errors, params.erro) : undefined;
  const expired = job?.status === "staged" && !rowResult?.error && rows.length !== job.total_rows;
  const canApply = job?.status === "staged" && !expired && !rowResult?.error && rows.some(row => row.proposed_action !== null) && params.erro !== "desatualizado";

  return <div className="page-content ob-page store-list-page">
    <header className="ob-hello"><div><StoreCrumb parent="Produtos" href="/loja/produtos">Importar</StoreCrumb><h1>Importar produtos</h1><p>{storeName}</p></div></header>
    {message && <ErrorNote>{message}</ErrorNote>}
    {jobResult?.error ? <ErrorNote retry>Não foi possível consultar o lote.</ErrorNote> : params.lote && !job && <ErrorNote>{errors.lote}</ErrorNote>}
    {job ? <section className="ob-card grid gap-4" aria-labelledby="product-import-status">
      <h2 id="product-import-status">{job.status === "completed" ? "Resultado do lote" : "Prévia do lote"}</h2>
      <p>{job.total_rows} {job.total_rows === 1 ? "linha" : "linhas"} · {job.mode === "overwrite" ? "Sobrescrever os campos informados" : "Cadastrar e completar campos vazios"}</p>
      {job.status === "completed" && <p role="status">{job.created_rows} cadastradas · {job.updated_rows} atualizadas · {job.skipped_rows} sem alteração · {job.rejected_rows} rejeitadas</p>}
      {rowResult?.error ? <ErrorNote retry>Não foi possível carregar as linhas do lote.</ErrorNote>
        : expired ? <ErrorNote>{errors.desatualizado}</ErrorNote> : rows.length > 0 && <ol>{rows.map(row => <ProductImportRow key={row.row_number} row={row} />)}</ol>}
      {job.status === "staged" && !expired && !rowResult?.error && job.rejected_rows > 0 && <p>{job.rejected_rows} {job.rejected_rows === 1 ? "linha rejeitada" : "linhas rejeitadas"}. Confira os motivos na prévia.</p>}
      <div className="inline-actions">
        {canApply && <form action={applyProductImport}>
          <input type="hidden" name="unidade" value={storeId} /><input type="hidden" name="lote" value={job.id} />
          <PendingSubmit className="button-primary" pendingLabel="Aplicando…">Aplicar linhas válidas</PendingSubmit>
        </form>}
        <Link className="button-secondary" href={PRODUCT_IMPORT_PATH}>Novo lote</Link>
      </div>
    </section> : !preview ? <form className="ob-card grid gap-4" action={previewProductImport}>
      <input type="hidden" name="unidade" value={storeId} />
      <label className="form-field">Modo de importação
        <select name="modo" defaultValue="fill_missing"><option value="fill_missing">Cadastrar e completar campos vazios</option><option value="overwrite">Sobrescrever os campos informados</option></select>
      </label>
      <label className="form-field">Dados em JSON
        <textarea name="dados" rows={8} required maxLength={PRODUCT_IMPORT_MAX_BYTES} spellCheck={false} aria-describedby="product-import-format" placeholder={example} />
      </label>
      <p id="product-import-format" className="text-sm text-muted">Cole uma lista com até {PRODUCT_IMPORT_MAX_ROWS} produtos e 256 KB. Campos aceitos: <code>name</code>, <code>brand</code>, <code>sku</code>, <code>barcode</code>, <code>description</code>, <code>price_cents</code> e <code>cost_cents</code>. Informe preço e custo em centavos.</p>
      <div><PendingSubmit className="button-primary" pendingLabel="Gerando prévia…">Gerar prévia</PendingSubmit></div>
    </form> : <p className="ob-card">{errors.demonstracao}</p>}
  </div>;
}
