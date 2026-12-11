import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import { ModalAction } from "@/components/modal-action";
import "./import-batch.css";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreAny } from "@/lib/store/context";
import { describeImportError, importErrorsHref } from "@/lib/store/import-errors";
import { BULK_IMPORT_MAX_ROWS, IMPORT_COLUMN_FIELDS } from "@/lib/store/import-file";
import { storeCan } from "@/lib/store/permissions";
import { formatCents } from "@/lib/ui/labels";
import { ImportProgress } from "./import-progress";

const fields = z.record(z.string(), z.unknown());
const jobSchema = z.object({ kind: z.enum(["customers", "products"]), mode: z.enum(["fill_missing", "overwrite"]),
  status: z.enum(["staged", "running", "completed", "failed"]), total_rows: z.number(), received_rows: z.number(),
  created_rows: z.number(), updated_rows: z.number(), skipped_rows: z.number(), rejected_rows: z.number(),
  prepared_at: z.string().nullable(), error_code: z.string().nullable(), next_after: z.number().int().nullable(),
  rows: z.array(z.object({ row_number: z.number(), source_line: z.number().nullable(), fields,
    normalized_fields: fields.nullable(), proposed_action: z.enum(["create", "update", "skip"]).nullable(), error_codes: z.array(z.string()) })) });
const labels = { create: "Cadastrar", update: "Atualizar", skip: "Sem alteração" };
const number = (value: number) => value.toLocaleString("pt-BR");
const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const display = (key: string, value: unknown) => typeof value === "number" ? (key.endsWith("_cents") ? formatCents(value) : String(value))
  : typeof value === "string" && value ? value.slice(0, 500) : "—";

export default async function BulkImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ depois?: string }> }) {
  const [context, { id }, query, preview] = await Promise.all([requireStoreAny(["clientes_importar", "produtos_importar"]), params, searchParams, isPreviewMode()]);
  if (preview || !z.uuid().safeParse(id).success) notFound();
  const after = typeof query.depois === "string" && /^\d{1,5}$/.test(query.depois) ? Number(query.depois) : 0;
  if (after >= BULK_IMPORT_MAX_ROWS) notFound();
  const { client, membership, storeId, storeName } = context;
  const { data, error } = await client.rpc("read_store_bulk_import", { p_job_id: id, p_after: after });
  if (error?.code === "42501" || error?.code === "22023") notFound();
  const parsed = jobSchema.safeParse(data);
  if (error || !parsed.success) return <div className="chronicle-page"><PageHeader title="Importação em segundo plano" /><ErrorNote retry>Não foi possível consultar este lote.</ErrorNote></div>;
  const job = parsed.data;
  const customers = job.kind === "customers";
  if (!storeCan(membership, customers ? "clientes_importar" : "produtos_importar")) notFound();
  const back = `/loja/${customers ? "clientes" : "produtos"}/importar`;
  const href = `/loja/importacoes/${id}`;
  const valid = job.total_rows - job.rejected_rows;
  const processed = job.created_rows + job.updated_rows + job.skipped_rows;
  const running = job.status === "running";
  const prepared = Boolean(job.prepared_at);
  const reviewing = prepared && job.status === "staged";
  const canQueue = reviewing && valid > 0 && Boolean(job.rows.length);
  const headings = { staged: prepared ? "Aguardando confirmação" : "Recebendo arquivo", running: "Em processamento", completed: "Concluída", failed: "Interrompida" };
  return <div className="chronicle-page chronicle-queue import-batch">
    <PageHeader title={`Importação de ${customers ? "clientes" : "produtos"}`} description={storeName}
      lead={<StoreCrumb parent={customers ? "Importar clientes" : "Importar produtos"} href={back}>Acompanhamento</StoreCrumb>}
      actions={<Link className="chronicle-button" href={back}>Voltar para importações</Link>} />
    <section className="chronicle-widget" aria-labelledby="import-phase">
      <div className="chronicle-widget-header"><h2 id="import-phase">{headings[job.status]}</h2>{job.rejected_rows > 0 && job.rows.length > 0 && <a className="chronicle-button" href={importErrorsHref(id, storeId)}>Baixar erros (CSV)</a>}</div>
      <p>{number(job.total_rows)} linhas · {job.mode === "overwrite" ? "Sobrescrever os campos informados" : "Cadastrar e completar campos vazios"}</p>
      {!prepared && <p>Foram recebidas {number(job.received_rows)} linhas. Conclua o envio na tela em que selecionou o arquivo.</p>}
      {reviewing && job.rows.length > 0 && <p>Confira as linhas e as rejeições antes de confirmar. As {number(valid)} linhas válidas serão processadas em segundo plano.</p>}
      {reviewing && !job.rows.length && <ErrorNote>A prévia expirou. Envie o arquivo novamente para conferir e confirmar.</ErrorNote>}
      {prepared && <dl className="queue-summary" aria-label="Progresso por resultado" aria-live="polite">
        <div><dt>Cadastradas</dt><dd>{number(job.created_rows)}</dd></div>
        <div><dt>Atualizadas</dt><dd>{number(job.updated_rows)}</dd></div>
        <div><dt>Sem alteração</dt><dd>{number(job.skipped_rows)}</dd></div>
        <div><dt>Rejeitadas</dt><dd>{number(job.rejected_rows)}</dd></div>
      </dl>}
      {running && <label className="grid gap-1">{number(processed)} de {number(valid)} linhas válidas processadas
        <progress className="w-full" max={valid} value={processed} />
      </label>}
      {job.status === "failed" && <ErrorNote>{job.error_code === "access_revoked" ? "O acesso para importar mudou." : "Os dados ou a prévia mudaram durante o processamento."} As linhas já processadas foram mantidas. Confira o resultado antes de iniciar outro lote.</ErrorNote>}
      {reviewing && valid === 0 && <p>Todas as linhas foram rejeitadas. Corrija o arquivo antes de criar outro lote.</p>}
      <ImportProgress unitId={storeId} kind={job.kind} jobId={id} canQueue={canQueue} running={running} />
    </section>
    {job.rows.length > 0 && <section className="chronicle-widget" aria-labelledby="bulk-import-lines">
      <div className="chronicle-widget-header"><h2 id="bulk-import-lines">Linhas do arquivo</h2></div>
      <ol className="import-lines">{job.rows.map(row => {
        const action = row.proposed_action ? labels[row.proposed_action] : row.error_codes.map(describeImportError).join(" ");
        const plan = object(row.normalized_fields);
        const before = object(plan.before), next = object(plan.next);
        const input = { ...row.fields, ...next };
        const line = row.source_line ?? row.row_number;
        return <li key={row.row_number}>
          <div className="import-line-label"><strong>Linha {line}</strong><span>{action || "Sem informação"}</span></div>
          <ModalAction label={`Conferir campos da linha ${line}`} title={`Linha ${line}`} subtitle={action || undefined} triggerClassName="chronicle-button" wide>
            <dl className="import-fields">{Object.entries(IMPORT_COLUMN_FIELDS[job.kind]).filter(([key]) => Object.hasOwn(input, key)).map(([key, label]) => <div key={key}>
              <dt>{label}</dt><dd>{Object.hasOwn(before, key) && before[key] !== input[key] && <>{display(key, before[key])} → </>}{display(key, input[key])}</dd>
            </div>)}</dl>
          </ModalAction>
        </li>;
      })}</ol>
      <nav className="inline-actions" aria-label="Páginas do lote">
        {after > 0 && <Link className="chronicle-button" href={href}>Primeiras linhas</Link>}
        {job.next_after !== null && <Link className="chronicle-button" href={`${href}?depois=${job.next_after}`}>Próximas linhas</Link>}
      </nav>
    </section>}
  </div>;
}
