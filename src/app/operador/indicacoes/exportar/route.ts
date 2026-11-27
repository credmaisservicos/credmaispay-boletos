import { positivePage } from "@/components/list-pagination";
import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvDateTime } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";
import { REFERRAL_STATUS, referralFilter, type ReferralResult } from "@/lib/operator/referrals";
import { formatCpf } from "@/lib/ui/labels";

/** Export the same filtered page shown to the operator, with an audit record before sending it. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  if (params.get("cpf_completo") === "1" && !operatorCan(context.membership.operator_role, "credit")) return new Response("Acesso negado.", { status: 403 });
  const filter = referralFilter(params.get("filtro"));
  const { data, error } = await context.client.rpc("operator_referrals", { p_status: filter === "todas" ? null : filter, p_page: positivePage(params.get("pagina") ?? undefined) });
  if (error || !data) return new Response("Não foi possível gerar o arquivo.", { status: 500 });

  const header = ["Quem indicou", "CPF", "Código", "Indicado", "Loja", "Situação", "Ficha", "Compra", "Benefício", "Observação"];
  const { rows } = data as ReferralResult;
  return auditedCsvResponse(context.client, request, "operador/indicacoes", `indicacoes-${filter}.csv`, header, rows.map(row => [
    row.referrer_name, formatCpf(row.referrer_cpf), row.code, row.referred_name, row.store, REFERRAL_STATUS[row.status]?.label ?? row.status,
    csvDateTime(row.created_at), csvDateTime(row.qualified_at), csvDateTime(row.rewarded_at), row.note ?? "",
  ]));
}
