import { unstable_rethrow } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { DATASETS } from "@/lib/operator/report-builder";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";
import { operatorCan } from "@/lib/operator/permissions";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Operator-only CSV with the dataset, period, store, status and columns chosen in the report builder (RLS applies). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const base = params.get("base") ?? "";
  if (!Object.hasOwn(DATASETS, base)) return new Response("Escolha a base do relatório.", { status: 400 });
  const dataset = DATASETS[base];
  const canReadCpf = operatorCan(context.membership.operator_role, "credit");
  const columns = [...new Set(params.getAll("c"))].filter(key => Object.hasOwn(dataset.columns, key) && (canReadCpf || key !== "cpf"));
  const keys = columns.length ? columns : Object.keys(dataset.columns).filter(key => canReadCpf || key !== "cpf");
  const from = params.get("de") ?? "", to = params.get("ate") ?? "", store = params.get("loja") ?? "", status = params.get("status") ?? "";

  const { client } = context;
  const header = keys.map(key => dataset.columns[key][0]);
  const beginning = DAY.test(from) ? from : null;
  const end = DAY.test(to) ? new Date(Date.parse(to + "T00:00:00Z") + 86_400_000) : null;
  if (end && !Number.isFinite(end.getTime())) return new Response("Confira a data final.", { status: 400 });
  const through = end?.toISOString().slice(0, 10);

  async function* batches() {
    const batchSize = 1000;
    for (let start = 0; start < 10_000; start += batchSize) {
      request.signal.throwIfAborted();
      let query = client.from(dataset.table).select(dataset.select);
      if (beginning) query = query.gte(dataset.date, beginning);
      if (through) query = query.lt(dataset.date, through);
      if (UUID.test(store)) query = query.eq("store_id", store);
      if (Object.hasOwn(dataset.statuses, status)) query = query.eq("status", status);
      const { data, error } = await query.order(dataset.date, { ascending: true }).order("id").range(start, start + batchSize - 1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Missing report page");
      if (!data.length) return;
      const rows = data as unknown as Parameters<(typeof dataset.columns)[string][1]>[0][];
      yield rows.map(row => keys.map(key => dataset.columns[key][1](row)));
      if (rows.length < batchSize) return;
    }
  }

  try {
    return await auditedCsvBatchResponse(client, request, "operador/relatorios/montar", "relatorio-" + base + ".csv", header, batches());
  } catch (error) {
    unstable_rethrow(error);
    return new Response("Não foi possível gerar o relatório.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
