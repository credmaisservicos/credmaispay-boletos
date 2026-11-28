import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";
import { csvDay, csvMoney } from "@/lib/csv";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContextResult } from "@/lib/queries/billing";

/** CSV model for installments to issue or write off. Applying it is separately authorized. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const { client } = context;
  const kind = new URL(request.url).searchParams.get("tipo") === "baixas" ? "baixas" : "boletos";
  const header = ["id_parcela", "protocolo", "parcela", "cliente", "loja", "vencimento", "valor",
    ...(kind === "boletos" ? ["link_boleto", "linha_digitavel"] : ["data_pagamento", "valor_recebido"])];

  async function* batches() {
    const batchSize = 1000;
    for (let start = 0; start < 20_000; start += batchSize) {
      request.signal.throwIfAborted();
      let query = client.from("installments").select("id, sale_id, store_id, installment_number, due_on, amount_cents")
        .not("status", "in", "(paid,cancelled)").is("agreement_id", null);
      if (kind === "boletos") query = query.is("boleto_url", null);
      const { data, error } = await query.order("due_on").order("id").range(start, start + batchSize - 1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Missing installment page");
      if (!data.length) return;
      const [sales, stores] = await Promise.all([
        loadSaleContextResult(client, data.map(row => row.sale_id)),
        selectByIds<{ id: string; name: string }>(client, "stores", "id, name", data.map(row => row.store_id)),
      ]);
      if (sales.error || stores.error) throw sales.error ?? stores.error;
      const storeName = new Map(stores.data.map(row => [row.id, row.name]));
      yield data.map(row => {
        const sale = sales.contexts.get(row.sale_id);
        return [row.id, sale?.protocol ?? "", row.installment_number, sale?.customerName ?? "",
          storeName.get(row.store_id) ?? "", csvDay(row.due_on), csvMoney(row.amount_cents), "", ""];
      });
      if (data.length < batchSize) return;
    }
  }

  try {
    return await auditedCsvBatchResponse(client, request, "operador/cobrancas/lote/modelo", "modelo-" + kind + ".csv", header, batches());
  } catch {
    return new Response("Não foi possível gerar o modelo.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
