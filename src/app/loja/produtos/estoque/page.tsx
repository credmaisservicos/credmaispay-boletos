import Link from "next/link";
import { selectAllPages } from "@/lib/queries/batch";
import { AlertTriangle, Boxes } from "lucide-react";
import { adjustStock } from "@/app/actions/products";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { variantLabel } from "@/lib/store/niches";
import { formatDateTime } from "@/lib/ui/labels";

const REASONS: Record<string, string> = { entrada: "Entrada", venda: "Venda", cancelamento: "Venda cancelada", ajuste: "Ajuste", perda: "Perda", devolucao: "Devolução" };
const ERRORS: Record<string, string> = {
  dados: "Escolha o produto, o motivo e uma quantidade de 1 a 100.000.", permissao: "Seu perfil não movimenta estoque.",
  variacao: "Este produto tem variações: escolha a variação (tamanho, cor...).", "sem-controle": "Este produto está sem controle de estoque. Ligue o controle na edição do produto.",
};

/** Stock: low items, entry/adjustment/loss form and the movement history (last 200). */
export default async function StockPage({ searchParams }: { searchParams: Promise<{ produto?: string; motivo?: string; erro?: string; movimentado?: string }> }) {
  const { client } = await requireStoreCan("vender");
  const params = await searchParams;
  const productFilter = /^[0-9a-f-]{36}$/i.test(params.produto ?? "") ? params.produto! : "";
  const reasonFilter = REASONS[params.motivo ?? ""] ? params.motivo! : "";
  let movementQuery = client.from("stock_movements").select("id, product_id, variant_id, delta, reason, note, sale_id, created_at").order("created_at", { ascending: false }).limit(200);
  if (productFilter) movementQuery = movementQuery.eq("product_id", productFilter);
  if (reasonFilter) movementQuery = movementQuery.eq("reason", reasonFilter);
  const [{ data: productRows, error }, { data: variantRows }, { data: movements }] = await Promise.all([
    client.from("store_products").select("id, name, unit, stock_qty, min_stock, active").eq("track_stock", true).order("name").limit(500),
    // Every variant, page by page (the API caps a response at 1000 rows).
    selectAllPages((from, to) => client.from("product_variants").select("id, product_id, attributes, stock_qty, active").order("created_at").order("id").range(from, to)),
    movementQuery,
  ]);
  const products = productRows ?? [];
  const variants = variantRows ?? [];
  const byProduct = new Map(products.map((product) => [product.id, product]));
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  const activeVariants = (productId: string) => variants.filter((variant) => variant.product_id === productId && variant.active);
  const stockOf = (product: (typeof products)[number]) => { const list = activeVariants(product.id); return list.length ? list.reduce((sum, variant) => sum + Number(variant.stock_qty), 0) : Number(product.stock_qty); };
  const low = products.filter((product) => product.active && stockOf(product) <= Number(product.min_stock));
  const preselected = productFilter && byProduct.has(productFilter) ? (activeVariants(productFilter)[0] ? `${productFilter}:${activeVariants(productFilter)[0].id}` : productFilter) : "";
  const href = (motivo: string) => `/loja/produtos/estoque?${new URLSearchParams({ ...(productFilter ? { produto: productFilter } : {}), ...(motivo ? { motivo } : {}) })}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Produtos e planos</p><h1>Estoque</h1><p>Lance entradas, perdas e ajustes. Cada venda de produto com estoque tira uma unidade; a venda cancelada devolve.</p></div>
      <Link className="button-secondary" href="/loja/produtos">Ver produtos</Link></div>
    {params.movimentado && <div className="info-banner" role="status">Estoque atualizado.</div>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? "Não foi possível movimentar o estoque. Tente de novo."}</ErrorNote>}
    {error && <ErrorNote>Não foi possível carregar o estoque.</ErrorNote>}

    <section className="detail-card">
      <h2><AlertTriangle size={16} /> Estoque baixo ({low.length})</h2>
      {low.length === 0 ? <p className="text-muted">Nenhum produto abaixo do mínimo.</p>
        : <ul className="grid gap-1">{low.map((product) => <li key={product.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>{product.name}</span>
          <span className={`status-pill ${stockOf(product) <= 0 ? "status-declined" : "status-pending"}`}>{stockOf(product) <= 0 ? "Sem estoque" : `${stockOf(product)} (mínimo ${product.min_stock})`}</span>
          <Link className="table-link" href={`/loja/produtos/estoque?produto=${product.id}`}>Lançar entrada</Link>
        </li>)}</ul>}
    </section>

    <section className="detail-card">
      <h2><Boxes size={16} /> Entrada / ajuste / perda</h2>
      {products.length === 0 ? <div className="empty-state"><p>Nenhum produto com controle de estoque. Ligue &quot;Controlar estoque&quot; ao cadastrar ou editar o produto.</p><Link className="button-secondary" href="/loja/produtos">Ver produtos</Link></div>
        : <form action={adjustStock} className="form-grid">
          <div className="form-field form-field-wide"><label htmlFor="s-item">Produto</label><select id="s-item" name="item" required defaultValue={preselected}>
            <option value="" disabled>Escolha</option>
            {products.filter((product) => product.active).map((product) => {
              const list = activeVariants(product.id);
              return list.length
                ? <optgroup key={product.id} label={product.name}>{list.map((variant) => <option key={variant.id} value={`${product.id}:${variant.id}`}>{product.name} · {variantLabel(variant.attributes ?? {})} (estoque {variant.stock_qty})</option>)}</optgroup>
                : <option key={product.id} value={product.id}>{product.name} (estoque {product.stock_qty})</option>;
            })}
          </select></div>
          <div className="form-field"><label htmlFor="s-reason">Motivo</label><select id="s-reason" name="reason" defaultValue="entrada">
            <option value="entrada">Entrada (compra / reposição)</option><option value="devolucao">Devolução do cliente</option>
            <option value="ajuste_mais">Ajuste: somar (contagem)</option><option value="ajuste_menos">Ajuste: tirar (contagem)</option><option value="perda">Perda / avaria / furto</option>
          </select></div>
          <div className="form-field"><label htmlFor="s-qty">Quantidade</label><input id="s-qty" name="quantity" type="number" min={1} max={100000} required inputMode="numeric" defaultValue="1" /></div>
          <div className="form-field form-field-wide"><label htmlFor="s-note">Observação (opcional)</label><input id="s-note" name="note" maxLength={280} placeholder="Ex.: nota fiscal 1234 do fornecedor" /></div>
          <div className="inline-actions"><button className="button-primary" type="submit">Lançar</button></div>
        </form>}
    </section>

    <section className="detail-card">
      <h2>Movimentações{productFilter && byProduct.get(productFilter) ? ` · ${byProduct.get(productFilter)!.name}` : ""}</h2>
      <FilterChips active={reasonFilter || "todos"} items={[{ key: "todos", label: "Todas", href: href("") }, ...Object.entries(REASONS).map(([key, label]) => ({ key, label, href: href(key) }))]} />
      {productFilter && <Link className="table-link action-control" href={reasonFilter ? `/loja/produtos/estoque?motivo=${reasonFilter}` : "/loja/produtos/estoque"}>Ver de todos os produtos</Link>}
      {(movements ?? []).length === 0 ? <p className="text-muted mt-2">Nenhuma movimentação ainda.</p>
        : <div className="overflow-x-auto"><table className="data-table min-w-[560px]"><thead><tr><th>Quando</th><th>Produto</th><th>Motivo</th><th>Qtd.</th><th>Observação</th></tr></thead><tbody>
          {(movements ?? []).map((movement) => {
            const variant = movement.variant_id ? variantById.get(movement.variant_id) : null;
            return <tr key={movement.id}>
              <td>{formatDateTime(movement.created_at)}</td>
              <td>{byProduct.get(movement.product_id)?.name ?? "Produto"}{variant ? ` · ${variantLabel(variant.attributes ?? {})}` : ""}</td>
              <td>{REASONS[movement.reason] ?? movement.reason}</td>
              <td className={movement.delta < 0 ? "text-[var(--bad)]" : "text-[var(--good)]"}>{movement.delta > 0 ? `+${movement.delta}` : movement.delta}</td>
              <td>{movement.note ?? ""}</td>
            </tr>;
          })}</tbody></table></div>}
    </section>
  </div>;
}
