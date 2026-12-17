import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PageHeader } from "@/components/chronicle/page-header";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { describeImportError, importErrorsHref } from "@/lib/store/import-errors";
import { IMPORT_GUIDE_PATH } from "@/lib/store/import-guide";
import { formatNfeMarginInput, NFE_IMPORT_PATH, NFE_MAX_ITEMS } from "@/lib/store/nfe-import";
import { storeCan } from "@/lib/store/permissions";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";
import { applyNfeCatalog, changeNfeMarginDefault } from "./actions";
import { NfeUploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Importar produtos de NF-e · CredCompras" };

const errors: Record<string, string> = {
  demo: "Entre no painel da loja para importar os itens.", unidade: "A unidade ativa mudou. Comece uma nova prévia.",
  estoque: "Confira sua permissão de estoque e se o lote pertence ao seu acesso.", margem: "Informe uma margem de 0 a 99,99%.",
  itens: "Confira os arquivos e os limites do lote.", previa: "Não foi possível gerar a prévia. Confira os XML e tente novamente.",
  lote: "Lote indisponível para este acesso.", desatualizado: "A prévia expirou ou o catálogo mudou. Gere outra prévia.",
  aplicar: "O lote não foi aplicado. Tente novamente.",
  "margem-permissao": "A margem padrão é definida pela administração da unidade.",
  "margem-configuracao": "Não foi possível alterar a margem padrão. Tente novamente.",
};
const labels: Record<string, string> = { create: "Cadastrar produto", update: "Completar cadastro", skip: "Dados principais já cadastrados" };
const object = (value: Json | undefined) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const number = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
type Row = Pick<Tables<"import_rows">, "row_number" | "nfe_data" | "fields" | "normalized_fields" | "proposed_action" | "error_codes">;

function NfeRow({ row }: { row: Row }) {
  const source = object(row.fields), meta = object(row.nfe_data), next = object(object(row.normalized_fields).next);
  return <li className="border-t border-[var(--line)] py-3">
    <h3 className="font-semibold">Linha {row.row_number}{typeof source.name === "string" ? ` · ${source.name}` : ""}</h3>
    {row.proposed_action ? <p>{labels[row.proposed_action]}</p> : <p className="form-error">{row.error_codes.map(describeImportError).join(" ")}</p>}
    {typeof meta.item === "number" && <p className="text-sm">Item {meta.item} da nota{typeof meta.supplier_code === "string" ? ` · Código do fornecedor ${meta.supplier_code}` : ""}
      {typeof source.barcode === "string" ? ` · GTIN ${source.barcode}` : ""}</p>}
    {typeof meta.quantity === "number" && <p className="text-sm">{number(meta.quantity)} {typeof meta.source_unit === "string" ? meta.source_unit : ""}
      {typeof meta.ncm === "string" ? ` · NCM ${meta.ncm}` : ""}{typeof source.cost_cents === "number" ? ` · Custo unitário ${formatCents(source.cost_cents)}` : ""}</p>}
    {typeof source.price_cents === "number" && <p className="text-sm">Preço sugerido {formatCents(source.price_cents)}
      {typeof next.price_cents === "number" && next.price_cents !== source.price_cents && ` · Preço do catálogo ${formatCents(next.price_cents)}`}</p>}
    {row.proposed_action && meta.stock_pending === true && <p className="text-sm">Inclui entrada de estoque.</p>}
  </li>;
}

export default async function ImportNfePage({ searchParams }: { searchParams: Promise<{ lote?: string; erro?: string; margem?: string }> }) {
  const [context, params, demo] = await Promise.all([requireStoreCan("produtos_importar"), searchParams, isPreviewMode()]);
  const { client, storeId, storeName, membership, user } = context;
  const id = z.uuid().safeParse(params.lote);
  const [jobResult, rowsResult] = id.success && !demo ? await Promise.all([
    client.from("import_jobs").select("id,status,total_rows,created_rows,updated_rows,skipped_rows,rejected_rows,nfe_margin_bps,nfe_stock_entries,nfe_classified_rows")
      .eq("id", id.data).eq("store_id", storeId).eq("kind", "products").eq("origin", "nfe").eq("created_by", user.id).maybeSingle(),
    client.from("import_rows").select("row_number,nfe_data,fields,normalized_fields,proposed_action,error_codes,import_jobs!inner(origin,created_by)")
      .eq("job_id", id.data).eq("store_id", storeId).eq("import_jobs.origin", "nfe").eq("import_jobs.created_by", user.id).order("row_number").limit(NFE_MAX_ITEMS),
  ]) : [null, null];
  const job = jobResult?.data;
  const marginResult = !job && !demo ? await client.rpc("get_store_nfe_margin_default") : null;
  const defaultMargin = marginResult?.data ?? null;
  const rows: Row[] = rowsResult?.data ?? [];
  const expired = job?.status === "staged" && !rowsResult?.error && rows.length !== job.total_rows;
  const canApply = job?.status === "staged" && !expired && !rowsResult?.error && rows.some(row => row.proposed_action !== null) && params.erro !== "desatualizado";
  const message = typeof params.erro === "string" && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;

  return <div className="chronicle-page product-module store-list-page">
    <PageHeader title="Importar produtos de NF-e" description={storeName}
      lead={<StoreCrumb parent="Importação de produtos" href="/loja/produtos/importar">NF-e</StoreCrumb>}
      actions={<Link className="chronicle-button" href={`${IMPORT_GUIDE_PATH}#nf-e`}>Guia de NF-e</Link>} />
    {message && <ErrorNote>{message}</ErrorNote>}
    {params.margem === "salva" && <p role="status">Margem padrão salva nesta unidade.</p>}
    {params.margem === "removida" && <p role="status">Margem padrão removida desta unidade.</p>}
    {jobResult?.error && <ErrorNote retry>Não foi possível consultar o lote.</ErrorNote>}
    {params.lote && !job && !jobResult?.error && <ErrorNote>{errors.lote}</ErrorNote>}
    {job ? <section className="chronicle-widget">
      <h2>{job.status === "completed" ? "Resultado do lote" : "Prévia dos itens da NF-e"}</h2>
      <p>{job.total_rows} {job.total_rows === 1 ? "linha" : "linhas"} · {job.rejected_rows} rejeitadas · Margem {number((job.nfe_margin_bps ?? 0) / 100)}%</p>
      {job.status === "completed" && <p role="status">{job.created_rows} produtos cadastrados · {job.updated_rows} cadastros completados · {job.nfe_classified_rows} NCM registrados · {job.nfe_stock_entries} entradas de estoque</p>}
      {rowsResult?.error ? <ErrorNote retry>Não foi possível carregar os itens.</ErrorNote>
        : expired ? <ErrorNote>{errors.desatualizado}</ErrorNote> : rows.length > 0 && <ol>{rows.map(row => <NfeRow key={row.row_number} row={row} />)}</ol>}
      <div className="inline-actions">
        {canApply && <form action={applyNfeCatalog}>
          <input type="hidden" name="unidade" value={storeId} /><input type="hidden" name="lote" value={job.id} />
          <PendingSubmit className="button-primary" pendingLabel="Aplicando…">Aplicar itens válidos</PendingSubmit>
        </form>}
        {!expired && job.rejected_rows > 0 && rows.length > 0 && <a className="button-secondary" href={importErrorsHref(job.id, storeId)}>Baixar erros (CSV)</a>}
        <Link className="button-secondary" href={NFE_IMPORT_PATH}>Novo lote</Link>
      </div>
    </section> : demo ? <p className="chronicle-widget">{errors.demo}</p> : <>
      {marginResult?.error && <ErrorNote retry>Não foi possível consultar a margem padrão. Você ainda pode informar a margem deste lote.</ErrorNote>}
      <div className="product-split">
      <NfeUploadForm key={`${storeId}:${defaultMargin ?? ""}`} unitId={storeId}
        canMoveStock={storeCan(membership, "estoque_movimentar")} defaultMarginBps={defaultMargin} />
      {membership.role === "store_admin" && !marginResult?.error && <section className="chronicle-widget">
        <h2>Margem padrão da unidade</h2>
        <p className="text-sm text-muted">Salve a margem que deve vir preenchida nos próximos lotes desta unidade. Cada lote pode usar outro valor.</p>
        <p className="chronicle-widget-value"><strong>{defaultMargin === null ? "Sem margem padrão" : `${formatNfeMarginInput(defaultMargin)}%`}</strong></p>
        <div className="chronicle-header-actions">
          <ModalAction key={defaultMargin ?? "sem-margem"} label={defaultMargin === null ? "Definir margem padrão" : "Editar margem padrão"}
            triggerClassName="chronicle-button">
            <form className="grid gap-3" action={changeNfeMarginDefault}>
              <input type="hidden" name="unidade" value={storeId} />
              <input type="hidden" name="ajuste" value="salvar" />
              <label className="form-field">Margem padrão (%)
                <input name="margem" defaultValue={formatNfeMarginInput(defaultMargin)} required inputMode="decimal"
                  pattern="[0-9]{1,2}([.,][0-9]{1,2})?" maxLength={5} />
              </label>
              <div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar margem padrão</PendingSubmit></div>
            </form>
          </ModalAction>
          {defaultMargin !== null && <ConfirmAction action={changeNfeMarginDefault}
            hidden={{ unidade: storeId, ajuste: "remover" }} label="Remover margem padrão"
            warning="Você poderá informar a margem ao preparar cada lote de NF-e."
            confirmLabel="Confirmo a remoção da margem padrão" />}
        </div>
      </section>}
      </div>
    </>}
  </div>;
}
