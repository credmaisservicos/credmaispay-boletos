import { getAccessContext } from "@/lib/auth/access";
import { csvDay, csvMoney, auditedCsvResponse } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Offer = { id: string; cpf: string; full_name: string; phone: string | null; amount_cents: number; max_installments: number | null; valid_until: string };

export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "credit")) return new Response("Acesso negado.", { status: 403 });
  const storeId = new URL(request.url).searchParams.get("loja");
  if (!storeId || !UUID.test(storeId)) return new Response("Loja inválida.", { status: 400 });
  const rows: Offer[] = [];
  let cursor: string | null = null;
  do {
    const { data, error } = await context.client.rpc("operator_preapproval_campaign", { p_store_id: storeId, p_after: cursor });
    if (error) return new Response("Não foi possível consultar os pré-aprovados.", { status: 500 });
    const page = (data ?? []) as Offer[];
    rows.push(...page);
    cursor = page.length === 1000 ? page.at(-1)?.id ?? null : null;
  } while (cursor);
  return auditedCsvResponse(context.client, request, "operador/pre-aprovados/campanha", "pre-aprovados.csv", ["Nome", "CPF", "Telefone", "Valor (R$)", "Parcelas", "Válida até"],
    rows.map((row) => [row.full_name, row.cpf, row.phone, csvMoney(row.amount_cents), row.max_installments, csvDay(row.valid_until)]));
}
