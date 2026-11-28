import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";

/** CSV of the stores (registration and contact data) for the operator. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const { client } = context;
  async function* batches() {
    const batchSize = 1000;
    for (let start = 0; start < 20_000; start += batchSize) {
      request.signal.throwIfAborted();
      const { data, error } = await client.from("stores")
        .select("name, legal_name, cnpj, segment, phone, email, whatsapp, city, state, active, created_at")
        .not("slug", "like", "loja-teste-qa-%").order("name").order("id").range(start, start + batchSize - 1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Missing store export page");
      if (!data.length) return;
      yield data.map(row => [row.name, row.legal_name, row.cnpj, row.segment, row.phone, row.email, row.whatsapp,
        row.city, row.state, row.active ? "sim" : "não", row.created_at.slice(0, 10)]);
      if (data.length < batchSize) return;
    }
  }

  const header = ["Loja", "Razão social", "CNPJ", "Segmento", "Telefone", "E-mail", "WhatsApp", "Cidade", "UF", "Ativa", "Cadastrada em"];
  try {
    return await auditedCsvBatchResponse(client, request, "operador/lojas", "lojas.csv", header, batches());
  } catch {
    return new Response("Não foi possível gerar o arquivo.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
