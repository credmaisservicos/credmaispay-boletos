import Link from "next/link";
import { isPreviewMode } from "@/lib/preview/client";
import type { requireStore } from "@/lib/store/context";
import { IMPORT_MAX_ROWS, type ImportKind } from "@/lib/store/import-file";
import { formatDateTime } from "@/lib/ui/labels";
import { BulkImportUpload } from "./bulk-import-upload";

export async function BulkImportRecent({ context, kind }: { context: Awaited<ReturnType<typeof requireStore>>; kind: ImportKind }) {
  if (await isPreviewMode()) return null;
  const { storeId, user, client } = context;
  const { data, error } = await client.from("import_jobs").select("id, created_at, status, total_rows")
    .eq("store_id", storeId).eq("created_by", user.id).eq("kind", kind).gt("total_rows", IMPORT_MAX_ROWS)
    .not("prepared_at", "is", null).order("created_at", { ascending: false }).limit(5);
  const labels: Record<string, string> = { completed: "Concluída", running: "Em processamento", failed: "Interrompida", staged: "Aguardando confirmação" };

  return <div className="grid gap-3">
    <BulkImportUpload unitId={storeId} kind={kind} />
    {error && <p className="form-error" role="alert">Não foi possível consultar as importações recentes.</p>}
    {data && data.length > 0 && <section className="ob-card grid gap-2" aria-label="Importações em segundo plano recentes">
      <h2>Importações em segundo plano recentes</h2>
      <ul className="grid gap-2">{data.map(job => <li key={job.id}><Link className="table-link inline-flex min-h-11 items-center" href={`/loja/importacoes/${job.id}`}>
        {formatDateTime(job.created_at)} · {job.total_rows.toLocaleString("pt-BR")} linhas · {labels[job.status] ?? "Consultar situação"}
      </Link></li>)}</ul>
    </section>}
  </div>;
}
