import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { PendingSubmit } from "@/components/pending-submit";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { reverseStockMovement } from "@/app/actions/catalog-management";
import Link from "next/link";
import { selectAllPages } from "@/lib/queries/batch";
import { Boxes } from "lucide-react";
import "./estoque.css";
import { BarcodeScanButton } from "@/components/store/barcode-scan";
import { CountUp } from "@/components/operator/count-up";
import { adjustStock } from "@/app/actions/products";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { StoreCrumb } from "@/components/store/store-crumb";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { variantLabel } from "@/lib/store/niches";
import { formatDateTime } from "@/lib/ui/labels";

const REASONS: Record<string, string> = { entrada: "Entrada", venda: "Venda", cancelamento: "Venda cancelada", ajuste: "Ajuste", perda: "Perda", devolucao: "Devolução" };
const ERRORS: Record<string, string> = {
  estorno: "Não foi possível estornar. Informe o motivo; a movimentação precisa ser manual, ainda não estornada, e o saldo resultante não pode ser negativo.",
  dados: "Escolha o produto, o motivo e uma quantidade de 1 a 100.000.", permissao: "Seu perfil não movimenta estoque.",
  variacao: "Este produto tem variações: escolha a variação (tamanho, cor...).", "sem-controle": "Este produto está sem controle de estoque. Ligue o controle na edição do produto.",
};

/** Stock: low items, entry/adjustment/loss form and the movement history (last 200). */
export default async function StockPage({ searchParams }: { searchParams: Promise<{ produto?: string; motivo?: string; pagina?: string; erro?: string; movimentado?: string }> }) {
  const { client } = await requireStoreCan(["vender", "produtos"]);
  const params = await searchParams;
  const productFilter = /^[0-9a-f-]{36}$/i.test(params.produto ?? "") ? params.produto! : "";
  const reasonFilter = REASONS[params.motivo ?? ""] ? params.motivo! : "";
  let page = storeListPage(params.pagina);
  const PAGE = 50;
  const buildMovements = (n: number) => {
    let query = client.from("stock_movements").select("id, product_id, variant_id, delta, reason, note, sale_id, created_at, reversal_of", { count: "exact" }).order("created_at", { ascending: false }).order("id").range((n - 1) * PAGE, n * PAGE - 1);
    if (productFilter) query = query.eq("product_id", productFilter);
    if (reasonFilter) query = query.eq("reason", reasonFilter);
    return query;
  };
  const [{ data: productRows, error }, { data: variantRows, error: variantError }, initial] = await Promise.all([
    client.from("store_products").select("id, name, unit, stock_qty, min_stock, active, sku, barcode").eq("track_stock", true).order("name").limit(500),
    selectAllPages((from, to) => client.from("product_variants").select("id, product_id, attributes, stock_qty, active, sku").order("created_at").order("id").range(from, to)),
    buildMovements(page),
  ]);
  let { data: movements, count: movementCount, error: movementError } = initial;
  let pages = Math.max(1, Math.ceil((movementCount ?? 0) / PAGE));
  if (page > 1 && ((!movementError && page > pages) || movementError?.code === "PGRST103")) {
    page = movementError ? 1 : pages;
    const last = await buildMovements(page);
    movements = last.data; movementCount = last.count; movementError = last.error;
    pages = Math.max(1, Math.ceil((movementCount ?? 0) / PAGE));
  }
  const {data:reversalRows,error:reversalError} = movements?.length ? await client.from("stock_movements").select("reversal_of").in("reversal_of",movements.map((m)=>m.id)) : {data:[],error:null};
  const reversed = new Set((reversalRows ?? []).map((r)=>r.reversal_of));
  const products = productRows ?? [];
  const variants = variantRows ?? [];
  const byProduct = new Map(products.map((product) => [product.id, product]));
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  const activeVariants = (productId: string) => variants.filter((variant) => variant.product_id === productId && variant.active);
  const stockOf = (product: (typeof products)[number]) => { const list = activeVariants(product.id); return list.length ? list.reduce((sum, variant) => sum + Number(variant.stock_qty), 0) : Number(product.stock_qty); };
  const low = products.filter((product) => product.active && stockOf(product) <= Number(product.min_stock));
  const active = products.filter(product => product.active);
  const focusedProduct = active.find(product => product.id === productFilter);
  const preselected = focusedProduct && !activeVariants(productFilter).length ? productFilter : "";
  const movementProducts = focusedProduct ? [focusedProduct, ...active.filter(product => product.id !== productFilter)] : active;
  const href = (motivo: string) => `/loja/produtos/estoque?${new URLSearchParams({ ...(productFilter ? { produto: productFilter } : {}), ...(motivo ? { motivo } : {}) })}`;

  const activeFilters = [
    ...(productFilter ? [{ label: byProduct.get(productFilter)?.name ?? "Produto selecionado", href: reasonFilter ? `/loja/produtos/estoque?motivo=${reasonFilter}` : "/loja/produtos/estoque" }] : []),
    ...(reasonFilter ? [{ label: REASONS[reasonFilter], href: href("") }] : []),
  ];
  const out = products.filter((product) => product.active && stockOf(product) <= 0).length;
  const quickQty = [1, 5, 10];
  return <div className="page-content store-list-page ob-page sk-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Produtos" href="/loja/produtos">Estoque</StoreCrumb><h1>Estoque</h1><p>Lance entradas, ajustes e perdas. Confira o saldo antes de movimentar um produto.</p></div>
      <div className="ob-acts"><a className="ob-btn" href="#movimentar">Ir para lançamento</a><a className="ob-btn" href="#historico">Ver histórico</a></div></header>
    <StoreToast message={params.movimentado ? "Estoque atualizado." : null} />
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? "Não foi possível movimentar o estoque. Tente de novo."}</ErrorNote>}
    {(error || variantError || movementError || reversalError) && <ErrorNote retry>Alguns dados de estoque não puderam ser consultados. Recarregue antes de movimentar ou estornar.</ErrorNote>}

    <section className="ob-card ob-dark sk-health om-rise" aria-labelledby="sk-health-title">
      <div className="ob-head"><div><h2 id="sk-health-title">Saúde do estoque</h2><p>{error || variantError ? "Saldo indisponível para conferência." : `${active.length} produtos ativos com controle de estoque`}</p></div></div>
      <div className="sk-health-row">
        <span className="sk-strip" aria-hidden="true">{!(error || variantError) && active.length > 0 && <>{active.length > low.length && <i className="om-grow" style={{ flexGrow: active.length - low.length }} />}{low.length > out && <b className="om-grow" style={{ flexGrow: low.length - out }} />}{out > 0 && <em className="om-grow" style={{ flexGrow: out }} />}</>}</span>
        <dl className="sk-facts">
          <div><dt>Em dia</dt><dd>{error || variantError ? "—" : <CountUp value={Math.max(0, active.length - low.length)} />}</dd></div>
          <div><dt>Pedem reposição</dt><dd className={low.length - out > 0 ? "sk-bad" : undefined}>{error || variantError ? "—" : <CountUp value={Math.max(0, low.length - out)} />}</dd></div>
          <div><dt>Sem estoque</dt><dd className={out > 0 ? "sk-bad" : undefined}>{error || variantError ? "—" : <CountUp value={out} />}</dd></div>
        </dl>
      </div>
    </section>

    <div className="sk-desk">
    <section className="ob-card">
      <div className="ob-head"><div><h2>Precisam de reposição</h2><p>Use +1, +5 ou +10 para registrar entradas rápidas de produtos sem variações.</p></div></div>
      {error || variantError ? <p className="ob-quiet">Saldo indisponível para conferência.</p> : low.length === 0 ? <EmptyGuide title="Nada para repor agora" text="Quando um produto chegar ao estoque mínimo, ele aparece aqui com botões de +1, +5 e +10." guide="estoque" steps={[
          { label: "Defina o estoque mínimo de cada produto", hint: "Na edição do produto, em Controlar estoque", href: "/loja/produtos" },
          { label: "Lance a entrada da mercadoria", hint: "Use o formulário ao receber do fornecedor", href: "#movimentar" },
        ]} />
        : <ul className="sk-list om-stagger">{low.map((product) => { const empty = stockOf(product) <= 0, loose = activeVariants(product.id).length === 0; return <li key={product.id} className="sk-item">
          <div className="sk-name"><strong>{product.name}</strong><span className="stock-gauge" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, stockOf(product) / Math.max(1, product.min_stock * 2) * 100))}%` }} /><b style={{ left: "50%" }} /></span>
            <small className={empty ? "sk-bad" : undefined}>{empty ? "Sem estoque" : `${stockOf(product)} em estoque`} · mínimo {product.min_stock}</small></div>
          <div className="sk-quick">
            {loose && quickQty.map((qty) => <form key={qty} action={adjustStock}><input type="hidden" name="item" value={product.id} /><input type="hidden" name="reason" value="entrada" /><input type="hidden" name="quantity" value={qty} /><PendingSubmit className="ob-chip" pendingLabel="…" aria-label={`Somar ${qty} ao estoque de ${product.name}`}>+{qty}</PendingSubmit></form>)}
            <Link className="ob-chip" href={`/loja/produtos/estoque?produto=${product.id}#movimentar`}>{loose ? "Outra quantidade" : "Escolher variação"}</Link>
          </div>
        </li>; })}</ul>}
    </section>

    <section id="movimentar" className="ob-card scroll-mt-24">
      <div className="ob-head"><div><h2><Boxes size={16} aria-hidden /> Movimentar estoque</h2><p>As movimentações manuais ficam no histórico para conferência e estorno.</p></div></div>
      {error || variantError ? <p className="ob-quiet">Atualize a página para confirmar o saldo e as variações antes de lançar.</p>
        : active.length === 0 ? <EmptyGuide title="Nenhum produto com controle de estoque" text="Ative “Controlar estoque” no cadastro de um produto para registrar a primeira movimentação." guide="estoque"><Link className="ob-btn" href="/loja/produtos">Abrir catálogo</Link></EmptyGuide>
        : <form action={adjustStock} key={productFilter}><fieldset className="form-grid"><legend className="screen-reader-only">Dados da movimentação</legend>
          <div className="form-field form-field-wide"><label htmlFor="s-item">Produto</label><select id="s-item" name="item" required defaultValue={preselected} aria-describedby="stock-selection-hint">
            <option value="" disabled>Escolha</option>
            {movementProducts.map((product) => {
              const list = activeVariants(product.id);
              return list.length
                ? <optgroup key={product.id} label={product.name}>{list.map((variant) => <option key={variant.id} value={`${product.id}:${variant.id}`} data-codes={JSON.stringify([variant.sku].filter(Boolean))}>{product.name} · {variantLabel(variant.attributes ?? {})} (estoque {variant.stock_qty})</option>)}</optgroup>
                : <option key={product.id} value={product.id} data-codes={JSON.stringify([product.sku, product.barcode].filter(Boolean))}>{product.name} (estoque {product.stock_qty})</option>;
            })}
          </select><BarcodeScanButton target="s-item" className="ob-btn sk-scan" /><small id="stock-selection-hint">{focusedProduct && !preselected ? `Escolha a variação de ${focusedProduct.name} para lançar a movimentação.` : "Em produtos com variações, escolha qual deseja movimentar."}</small></div>
          <div className="form-field"><label htmlFor="s-reason">Motivo</label><select id="s-reason" name="reason" defaultValue="entrada">
            <option value="entrada">Entrada (compra / reposição)</option><option value="devolucao">Devolução do cliente</option>
            <option value="ajuste_mais">Ajuste: somar (contagem)</option><option value="ajuste_menos">Ajuste: tirar (contagem)</option><option value="perda">Perda / avaria / furto</option>
          </select></div>
          <div className="form-field"><label htmlFor="s-qty">Quantidade</label><input id="s-qty" name="quantity" type="number" step={1} min={1} max={100000} required inputMode="numeric" defaultValue="1" /></div>
          <div className="form-field form-field-wide"><label htmlFor="s-note">Observação (opcional)</label><input id="s-note" name="note" maxLength={280} placeholder="Ex.: nota fiscal 1234 do fornecedor" /></div>
          <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar movimentação</PendingSubmit></div>
        </fieldset></form>}
    </section>
    </div>

    <section className="ob-card om-rise scroll-mt-24" id="historico">
      <h2>Movimentações{productFilter && byProduct.get(productFilter) ? ` · ${byProduct.get(productFilter)!.name}` : ""}</h2>
      <form method="get" action="/loja/produtos/estoque#historico" className="search-form"><div className="store-filter-grid w-full">
        <label className="store-filter-field" htmlFor="stock-filter-product">Produto<select id="stock-filter-product" name="produto" defaultValue={productFilter}><option value="">Todos os produtos</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}{product.active ? "" : " (inativo)"}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="stock-filter-reason">Motivo<select id="stock-filter-reason" name="motivo" defaultValue={reasonFilter}><option value="">Todos os motivos</option>{Object.entries(REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button className="button-secondary" type="submit">Filtrar histórico</button>
      </div></form>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/produtos/estoque" />
      {!movementError && <StoreResultSummary page={page} count={movements?.length ?? 0} total={movementCount ?? 0} />}
      {movementError ? <ErrorNote retry>Histórico indisponível.</ErrorNote> : (movements ?? []).length === 0 ? <p className="ob-ghost">{productFilter || reasonFilter ? "Nenhuma movimentação com estes filtros." : "As entradas, vendas, ajustes e perdas aparecem aqui, da mais recente para a mais antiga."}</p>
        : <div className="overflow-x-auto"><table className="data-table store-cards sk-history"><thead><tr><th scope="col">Quando</th><th scope="col">Produto</th><th scope="col">Motivo</th><th scope="col">Qtd.</th><th scope="col">Observação</th><th scope="col">Ações</th></tr></thead><tbody>
          {(movements ?? []).map((movement) => {
            const variant = movement.variant_id ? variantById.get(movement.variant_id) : null;
            return <tr key={movement.id}>
              <td data-label="Quando">{formatDateTime(movement.created_at)}</td>
              <td data-label="Produto">{byProduct.get(movement.product_id)?.name ?? "Produto"}{variant ? ` · ${variantLabel(variant.attributes ?? {})}` : ""}</td>
              <td data-label="Motivo">{REASONS[movement.reason] ?? movement.reason}</td>
              <td data-label="Quantidade" className={movement.delta < 0 ? "text-[var(--bad)]" : "text-[var(--good)]"}>{movement.delta > 0 ? `+${movement.delta}` : movement.delta}</td>
              <td data-label="Observação">{movement.note ?? "—"}{movement.reversal_of && <small>Estorno da movimentação {movement.reversal_of}</small>}{reversed.has(movement.id) && <small>Estornada — original preservado</small>}</td>
              {!movement.sale_id && !movement.reversal_of && !reversed.has(movement.id) && !reversalError ? <td data-label="Ações"><ActionMenu title="Ações da movimentação"><ConfirmAction action={reverseStockMovement} hidden={{id:movement.id}} label="Estornar movimentação" warning={`Compensa ${movement.delta > 0 ? "retirando" : "somando"} ${Math.abs(movement.delta)} unidade(s) e preserva o lançamento original. O saldo não pode ficar negativo.`} confirmLabel="Confirmo o estorno desta movimentação"><label>Motivo<input name="reason" required minLength={3} maxLength={250}/></label></ConfirmAction></ActionMenu></td> : <td />}
            </tr>;
          })}</tbody></table></div>}
    </section>
    <ListPagination page={page} count={movementCount ?? 0} pageSize={PAGE} href={(n) => `${href(reasonFilter)}&pagina=${n}#historico`} label="Páginas do estoque" />
  </div>;
}
