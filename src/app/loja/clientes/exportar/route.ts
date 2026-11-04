import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvResponse } from "@/lib/csv";
import { searchTerm } from "@/lib/queries/applications";
import { selectAllPages } from "@/lib/queries/batch";
import { formatCpf } from "@/lib/ui/labels";
import { storeCan } from "@/lib/store/permissions";

/** The store's customers as CSV (session + RLS). Full CPF and contacts: owner or manager only (sells and sees finance). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId || !storeCan(context.membership, "vender") || !storeCan(context.membership, "financeiro")) return new Response("Acesso negado.", { status: 403 });
  const term = searchTerm((new URL(request.url).searchParams.get("q") ?? "").slice(0, 100));
  // Read in pages of 1000 (the API cap), up to 20,000 customers.
  const { data, error } = await selectAllPages<{ full_name: string; cpf: string; birth_date: string | null; phone: string; email: string; city: string | null; state: string | null; created_at: string }>((from, to) => {
    const query = context.client.from("customers").select("full_name, cpf, birth_date, phone, email, city, state, created_at").eq("store_id", storeId).order("full_name").order("id").range(from, to);
    return term ? query.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`) : query;
  });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  return csvResponse("clientes.csv", ["Nome", "CPF", "Nascimento", "Telefone", "E-mail", "Cidade", "UF", "Cadastrado em"],
    (data ?? []).map((row) => [row.full_name, formatCpf(row.cpf), row.birth_date ?? "", row.phone, row.email, row.city ?? "", row.state ?? "", csvDateTime(row.created_at)]));
}
