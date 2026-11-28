import { getAccessContext } from "@/lib/auth/access";
import { csvMoney } from "@/lib/csv";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";
import { isPreviewMode } from "@/lib/preview/client";
import { storeCan } from "@/lib/store/permissions";

const PAGE_SIZE = 1_000;
const MAX_PRODUCTS = 20_000;
const columns = "id, name, kind, niche, category, unit, brand, sku, barcode, price_cents, entry_cents, installment_count, payment_frequency, active";
const header = ["Nome", "Tipo", "Nicho", "Categoria", "Unidade", "Marca", "SKU", "Código de barras", "Preço (R$)", "Entrada (R$)", "Parcelas", "Frequência", "Ativo"];

type Product = {
  id: string; name: string; kind: string; niche: string | null; category: string | null; unit: string;
  brand: string | null; sku: string | null; barcode: string | null; price_cents: number; entry_cents: number;
  installment_count: number; payment_frequency: string; active: boolean;
};

const reject = (message: string, status: number) => new Response(message, { status, headers: { "Cache-Control": "no-store" } });

/** Base catalog of the active unit, including inactive products and services. */
export async function GET(request: Request) {
  if (await isPreviewMode()) return reject("A exportação está disponível somente no catálogo da sua loja.", 403);
  const context = await getAccessContext();
  const membership = context?.membership;
  const storeId = membership?.store_id;
  if (!context || context.unit.needsChoice || !membership?.active || !storeId ||
    !["store_admin", "store_staff"].includes(membership.role) || !storeCan(membership, "produtos_ler")) {
    return reject("Acesso negado ao catálogo desta unidade.", 403);
  }
  const { client } = context;
  const { data: blocked, error: billingError } = await client.rpc("store_billing_block", { p_store_id: storeId });
  if (billingError || typeof blocked !== "boolean") return reject("Não foi possível confirmar o acesso da loja. Tente novamente.", 503);
  if (blocked) return reject("Loja bloqueada: regularize a mensalidade para exportar.", 403);

  const overLimit = Symbol("catalog exceeds export limit");
  async function* batches() {
    let cursor: string | undefined;
    let count = 0;
    for (;;) {
      request.signal.throwIfAborted();
      let query = client.from("store_products").select(columns).eq("store_id", storeId).order("id");
      if (cursor) query = query.gt("id", cursor);
      // Check the first row beyond 20,000 before allowing a full export.
      const { data, error } = await query.limit(Math.min(PAGE_SIZE, MAX_PRODUCTS + 1 - count));
      if (error || !Array.isArray(data)) throw error ?? new Error("Missing catalog page");
      const page = data as Product[];
      if (page.length === 0) return;
      count += page.length;
      if (count > MAX_PRODUCTS) throw overLimit;
      yield page.map(product => {
        if (cursor && product.id <= cursor) throw new Error("Unordered catalog page");
        cursor = product.id;
        return [product.name, product.kind, product.niche, product.category, product.unit, product.brand, product.sku, product.barcode,
          csvMoney(product.price_cents), csvMoney(product.entry_cents), product.installment_count, product.payment_frequency, product.active ? "Sim" : "Não"];
      });
    }
  }

  try {
    return await auditedCsvBatchResponse(client, request, "loja/produtos", "produtos.csv", header, batches());
  } catch (error) {
    if (error === overLimit) return reject("O catálogo excede o limite de 20.000 produtos e serviços por arquivo.", 422);
    return reject("Não foi possível consultar o catálogo completo. Tente novamente.", 503);
  }
}
