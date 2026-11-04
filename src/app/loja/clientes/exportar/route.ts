import { getAccessContext } from "@/lib/auth/access";
import { csvDateTime, csvResponse } from "@/lib/csv";
import { searchTerm } from "@/lib/queries/applications";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { formatCpf } from "@/lib/ui/labels";
import { storeCan } from "@/lib/store/permissions";

/** The store's customers as CSV (session + RLS). Full CPF and contacts: owner or manager only (sells and sees finance). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeId || !storeCan(context.membership, "vender") || !storeCan(context.membership, "financeiro")) return new Response("Acesso negado.", { status: 403 });
  const search = new URL(request.url).searchParams;
  const rawQuery = (search.get("q") ?? "").trim().slice(0, 100);
  const term = searchTerm(rawQuery);
  type Row = { id: string; full_name: string; cpf: string; birth_date: string | null; phone: string; email: string; city: string | null; state: string | null; created_at: string };
  const columns = "id, full_name, cpf, birth_date, phone, email, city, state, created_at";
  // Same filters as the customer list (segment, neighborhood, minimum spent): the ids come from the list function
  // (row-level security applies), 200 per page up to 20,000 customers, then the full rows by id.
  const filter = ["atraso", "recorrentes", "aniversario", "aniversario_hoje", "inativos", "lembretes"].includes(search.get("filtro") ?? "") ? search.get("filtro")! : "";
  const neighborhood = (search.get("bairro") ?? "").trim().toLocaleLowerCase("pt-BR").slice(0, 100);
  const valor = search.get("valor") ?? "";
  const minSpentCents = /^\d{1,9}([.,]\d{1,2})?$/.test(valor) ? Math.round(Number(valor.replace(",", ".")) * 100) : null;
  if (filter || neighborhood || minSpentCents !== null) {
    const ids: string[] = [];
    for (let page = 1; page <= 100; page += 1) {
      const { data: list, error: listError } = await context.client.rpc("store_customer_list", { p_store_id: storeId, p_query: rawQuery, p_filter: filter, p_neighborhood: neighborhood, p_min_spent_cents: minSpentCents, p_page: page, p_page_size: 200 });
      if (listError) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
      ids.push(...((list ?? []) as { id: string }[]).map((row) => row.id));
      if ((list ?? []).length < 200) break;
    }
    const { data: rows, error: rowsError } = await selectByIds<Row>(context.client, "customers", columns, ids);
    if (rowsError) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
    return customersCsv([...rows].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR")));
  }
  // Read in pages of 1000 (the API cap), up to 20,000 customers.
  const { data, error } = await selectAllPages<Row>((from, to) => {
    const query = context.client.from("customers").select(columns).eq("store_id", storeId).order("full_name").order("id").range(from, to);
    return term ? query.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`) : query;
  });
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  return customersCsv(data ?? []);
}

function customersCsv(rows: { full_name: string; cpf: string; birth_date: string | null; phone: string; email: string; city: string | null; state: string | null; created_at: string }[]) {
  return csvResponse("clientes.csv", ["Nome", "CPF", "Nascimento", "Telefone", "E-mail", "Cidade", "UF", "Cadastrado em"],
    rows.map((row) => [row.full_name, formatCpf(row.cpf), row.birth_date ?? "", row.phone, row.email, row.city ?? "", row.state ?? "", csvDateTime(row.created_at)]));
}
