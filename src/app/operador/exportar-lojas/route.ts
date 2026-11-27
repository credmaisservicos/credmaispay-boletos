import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { auditedCsvResponse } from "@/lib/csv";
import { selectAllPages } from "@/lib/queries/batch";

/** CSV of the stores (registration and contact data) for the operator. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const { data, error } = await selectAllPages<{ name: string; legal_name: string | null; cnpj: string | null; segment: string | null; phone: string | null; email: string | null; whatsapp: string | null; city: string | null; state: string | null; active: boolean; created_at: string }>((start, end) =>
    context.client.from("stores").select("name, legal_name, cnpj, segment, phone, email, whatsapp, city, state, active, created_at").not("slug", "like", "loja-teste-qa-%").order("name").order("id").range(start, end));
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const header = ["Loja", "Razão social", "CNPJ", "Segmento", "Telefone", "E-mail", "WhatsApp", "Cidade", "UF", "Ativa", "Cadastrada em"];
  return auditedCsvResponse(context.client, request, "operador/lojas", "lojas.csv", header,
    (data ?? []).map(row => [row.name, row.legal_name, row.cnpj, row.segment, row.phone, row.email, row.whatsapp, row.city, row.state, row.active ? "sim" : "não", row.created_at.slice(0, 10)]));
}
