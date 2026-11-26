import { getAccessContext } from "@/lib/auth/access";
import { DATASETS } from "@/lib/operator/report-builder";
import { auditedCsvResponse } from "@/lib/csv";
import { selectAllPages } from "@/lib/queries/batch";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Operator-only CSV with the dataset, period, store, status and columns chosen in the report builder (RLS applies). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const base = params.get("base") ?? "";
  const dataset = Object.hasOwn(DATASETS, base) ? DATASETS[base] : null;
  if (!dataset) return new Response("Escolha a base do relatório.", { status: 400 });
  const columns = [...new Set(params.getAll("c"))].filter(key => Object.hasOwn(dataset.columns, key));
  const keys = columns.length ? columns : Object.keys(dataset.columns);
  const from = params.get("de") ?? "", to = params.get("ate") ?? "", store = params.get("loja") ?? "", status = params.get("status") ?? "";

  // Paged reads: one request returns at most 1000 rows.
  const { data, error } = await selectAllPages<unknown>((start, end) => {
    let query = context.client.from(dataset.table).select(dataset.select);
    if (DAY.test(from)) query = query.gte(dataset.date, from);
    if (DAY.test(to)) query = query.lt(dataset.date, new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
    if (UUID.test(store)) query = query.eq("store_id", store);
    if (Object.hasOwn(dataset.statuses, status)) query = query.eq("status", status);
    return query.order(dataset.date, { ascending: true }).order("id").range(start, end);
  }, 10_000);
  if (error) return new Response("Não foi possível gerar o relatório.", { status: 500 });

  const rows = (data ?? []) as unknown as Parameters<(typeof dataset.columns)[string][1]>[0][];
  return auditedCsvResponse(context.client, request, "operador/relatorios/montar", `relatorio-${base}.csv`,
    keys.map(key => dataset.columns[key][0]), rows.map(row => keys.map(key => dataset.columns[key][1](row))));
}
