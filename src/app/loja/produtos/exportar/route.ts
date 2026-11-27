import { getAccessContext } from "@/lib/auth/access";
import { auditedCsvResponse, csvMoney } from "@/lib/csv";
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

  const products: Product[] = [];
  let cursor: string | undefined;
  for (;;) {
    let query = client.from("store_products").select(columns).eq("store_id", storeId).order("id");
    if (cursor) query = query.gt("id", cursor);
    // Read one beyond the limit so a catalog with exactly 20,000 rows can still be exported.
    const { data, error } = await query.limit(Math.min(PAGE_SIZE, MAX_PRODUCTS + 1 - products.length));
    if (error || !data) return reject("Não foi possível consultar o catálogo completo. Tente novamente.", 503);
    const page = data as Product[];
    const lastProduct = page.at(-1);
    if (!lastProduct) break;
    products.push(...page);
    if (products.length > MAX_PRODUCTS) return reject("O catálogo excede o limite de 20.000 produtos e serviços por arquivo.", 422);
    cursor = lastProduct.id;
  }

  return auditedCsvResponse(client, request, "loja/produtos", "produtos.csv", header, products.map(product => [
    product.name, product.kind, product.niche, product.category, product.unit, product.brand, product.sku, product.barcode,
    csvMoney(product.price_cents), csvMoney(product.entry_cents), product.installment_count, product.payment_frequency, product.active ? "Sim" : "Não",
  ]));
}
