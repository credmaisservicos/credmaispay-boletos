import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDateTime, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { RECONCILIATION_KINDS, isReconciliationKind, outcomeLabel, type ReconciliationRow } from "@/lib/operator/reconciliation";

const MAX_ROWS = 1000;

type ReconciliationPage = { count: number; page: number; page_size: number; items: ReconciliationRow[] };

/** Open alerts in the same scope as the queue. Export the complete selection or return an error. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const tipo = new URL(request.url).searchParams.get("tipo");
  const kind = isReconciliationKind(tipo) && Object.hasOwn(RECONCILIATION_KINDS, tipo) ? tipo : null;
  if (tipo && !kind) return new Response("Tipo de alerta inválido.", { status: 400 });

  const readPage = async (page: number) => {
    const { data, error } = await context.client.rpc("operator_reconciliation_page", { p_kind: kind, p_page: page });
    if (error || !data || typeof data !== "object") return null;
    const result = data as ReconciliationPage;
    if (result.page !== page || !Number.isSafeInteger(result.count) || result.count < 0
        || !Number.isSafeInteger(result.page_size) || result.page_size < 1 || result.page_size > 1000
        || !Array.isArray(result.items)) return null;
    return result;
  };

  const first = await readPage(1);
  if (!first) return new Response("Não foi possível gerar o arquivo.", { status: 503 });
  if (first.count > MAX_ROWS) return new Response("Este recorte tem mais de mil alertas. Escolha um tipo com até mil alertas para gerar o arquivo completo.", { status: 413 });

  const changed = () => new Response("A fila mudou durante a exportação. Atualize a página e tente de novo.", { status: 409 });
  const rows = [...first.items];
  if (rows.length !== Math.min(first.count, first.page_size)) return changed();
  for (let page = 2; rows.length < first.count; page += 1) {
    const next = await readPage(page);
    if (!next) return new Response("Não foi possível carregar todas as páginas do recorte.", { status: 503 });
    if (next.count !== first.count || next.page_size !== first.page_size || next.items.length !== Math.min(first.page_size, first.count - rows.length)) return changed();
    rows.push(...next.items);
  }

  if (new Set(rows.map((row) => `${row.kind}:${row.ref}`)).size !== rows.length) return changed();
  return auditedCsvResponse(context.client, request, "operador/conciliacao", "conciliacao.csv", ["Tipo", "Quando", "Loja", "Cobrança / referência", "Valor (R$)", "Situação"],
    rows.map((row) => [
      RECONCILIATION_KINDS[row.kind]?.label ?? row.kind, csvDateTime(row.happened_at), row.store_name ?? "", row.charge_id ?? row.ref,
      row.amount_cents == null ? "" : csvMoney(row.amount_cents), row.kind === "payout_stuck" ? row.outcome ?? "aguardando o banco" : outcomeLabel(row.outcome),
    ]));
}
