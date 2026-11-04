import { getAccessContext } from "@/lib/auth/access";
import { csvCell, DATASETS } from "@/lib/operator/report-builder";
import { selectAllPages } from "@/lib/queries/batch";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Operator-only CSV with the dataset, period, store, status and columns chosen in the report builder (RLS applies). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const dataset = DATASETS[params.get("base") ?? ""];
  if (!dataset) return new Response("Escolha a base do relatório.", { status: 400 });
  const columns = params.getAll("c").filter((key) => key in dataset.columns);
  const keys = columns.length ? columns : Object.keys(dataset.columns);
  const from = params.get("de") ?? "", to = params.get("ate") ?? "", store = params.get("loja") ?? "", status = params.get("status") ?? "";

  // Paged reads: one request returns at most 1000 rows.
  const { data, error } = await selectAllPages<unknown>((start, end) => {
    let query = context.client.from(dataset.table).select(dataset.select);
    if (DAY.test(from)) query = query.gte(dataset.date, from);
    if (DAY.test(to)) query = query.lt(dataset.date, new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
    if (UUID.test(store)) query = query.eq("store_id", store);
    if (status in dataset.statuses) query = query.eq("status", status);
    return query.order(dataset.date, { ascending: true }).order("id").range(start, end);
  }, 10_000);
  if (error) return new Response("Não foi possível gerar o relatório.", { status: 500 });

  const rows = (data ?? []) as unknown as Parameters<(typeof dataset.columns)[string][1]>[0][];
  const lines = [keys.map((key) => csvCell(dataset.columns[key][0])).join(";"), ...rows.map((row) => keys.map((key) => csvCell(dataset.columns[key][1](row))).join(";"))];
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="relatorio-${params.get("base")}.csv"`,
      "Cache-Control": "no-store, private",
    },
  });
}
