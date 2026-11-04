import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvMoney, csvResponse } from "@/lib/csv";
import { RECONCILIATION_KINDS, isReconciliationKind, outcomeLabel, type ReconciliationRow } from "@/lib/operator/reconciliation";

/** Open money exceptions as CSV for the bank statement check or the accountant (operator session). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const tipo = new URL(request.url).searchParams.get("tipo");
  const { data, error } = await context.client.rpc("operator_reconciliation", { p_kind: isReconciliationKind(tipo) ? tipo : null, p_limit: 1000 });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  return csvResponse("conciliacao.csv", ["Tipo", "Quando", "Loja", "Cobrança / referência", "Valor (R$)", "Situação"],
    ((data ?? []) as ReconciliationRow[]).map((row) => [
      RECONCILIATION_KINDS[row.kind]?.label ?? row.kind, csvDateTime(row.happened_at), row.store_name ?? "", row.charge_id ?? row.ref,
      row.amount_cents ? csvMoney(row.amount_cents) : "", row.kind === "payout_stuck" ? row.outcome ?? "aguardando o banco" : outcomeLabel(row.outcome),
    ]));
}
