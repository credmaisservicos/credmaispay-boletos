import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { reverseStockMovement } from "@/app/actions/catalog-management";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { Boxes } from "lucide-react";
import "./estoque.css";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { DataTable } from "@/components/ui/data-table";
import { StoreToast } from "@/components/store/store-toast";
import { StoreCrumb } from "@/components/store/store-crumb";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { finishUnitStockTransfer } from "@/app/actions/network-stock";
import { StockMovementForm, type StockOptionGroup } from "./stock-form";
import { variantLabel } from "@/lib/store/niches";
import { formatDateTime } from "@/lib/ui/labels";

const REASONS: Record<string, string> = { entrada: "Entrada", venda: "Venda", cancelamento: "Venda cancelada", ajuste: "Ajuste", perda: "Perda", devolucao: "Devolução", transferencia_saida: "Transferência enviada", transferencia_entrada: "Transferência recebida ou devolvida" };
const ERRORS: Record<string, string> = {
  estorno: "Não foi possível estornar. Informe o motivo; a movimentação precisa ser manual, ainda não estornada, e o saldo resultante não pode ser negativo.",
  imei: "Este produto tem controle por IMEI. Cadastre cada aparelho na página do produto; ajustes de quantidade não são permitidos.",
  dados: "Escolha o produto, o motivo e uma quantidade de 1 a 100.000.", permissao: "Seu perfil não movimenta estoque.",
  transferencia: "Não foi possível concluir a transferência. Ela pode já ter sido recebida ou cancelada.",
  variacao: "Este produto tem variações: escolha a variação (tamanho, cor...).", "sem-controle": "Este produto está sem controle de estoque. Ligue o controle na edição do produto.",
};

async function readStockPages<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const limit = 20_000;
  const result = await selectAllPages(page, limit);
  if (!result.truncated) return result;
  const overflow = await page(limit, limit);
  return { ...result, error: overflow.error, truncated: Boolean(overflow.data?.length) };
}

/** Stock balances, manual movements and paginated history. */
export default async function StockPage({ searchParams }: { searchParams: Promise<{ produto?: string; motivo?: string; pagina?: string; erro?: string; movimentado?: string; recebida?: string; cancelada?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan("estoque_ler");
  const canMove = storeCan(membership, "estoque_movimentar");
  const params = await searchParams;
  const productFilter = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.produto ?? "") ? params.produto! : "";
  const reasonFilter = Object.hasOwn(REASONS, params.motivo ?? "") ? params.motivo! : "";
  let page = storeListPage(params.pagina);
  const PAGE = 50;
  const buildMovements = (n: number) => {
    let query = client.from("stock_movements").select("id, product_id, variant_id, delta, reason, note, sale_id, retail_sale_id, transfer_id, created_at, reversal_of", { count: "exact" }).order("created_at", { ascending: false }).order("id").range((n - 1) * PAGE, n * PAGE - 1);
    if (productFilter) query = query.eq("product_id", productFilter);
    if (reasonFilter) query = query.eq("reason", reasonFilter);
    return query;
  };
  const [productsResult, variantsResult, initial] = await Promise.all([
    readStockPages((from, to) => client.from("store_products").select("id, name, stock_qty, min_stock, active, sku, barcode")
      .eq("store_id", storeId).eq("track_stock", true).order("name").order("id").range(from, to)),
    readStockPages((from, to) => client.from("product_variants").select("id, product_id, attributes, stock_qty, sku, store_products!inner()")
      .eq("store_id", storeId).eq("active", true).eq("store_products.active", true).eq("store_products.track_stock", true)
      .order("created_at").order("id").range(from, to)),
    buildMovements(page),
  ]);
  // Transfers between units of the network that are still on the way (RLS: only this unit's).
  const { data: transferRows, error: transferError } = await client.from("stock_transfers")
    .select("id, from_store_id, to_store_id, from_product_id, to_product_id, from_variant_id, to_variant_id, quantity, note, created_at")
    .eq("status", "em_transito").order("created_at").order("id").range(0, 99);
  let { data: movements, count: movementCount, error: movementError } = initial;
  let pages = Math.max(1, Math.ceil((movementCount ?? 0) / PAGE));
  if (page > 1 && ((!movementError && page > pages) || movementError?.code === "PGRST103")) {
    page = movementError ? 1 : pages;
    const last = await buildMovements(page);
    movements = last.data; movementCount = last.count; movementError = last.error;
    pages = Math.max(1, Math.ceil((movementCount ?? 0) / PAGE));
  }
  const history = movements ?? [];
  const products = productsResult.data;
  const variants = variantsResult.data;
  const stockIncomplete = productsResult.truncated || variantsResult.truncated;
  const stockUnavailable = Boolean(productsResult.error || variantsResult.error || stockIncomplete);
  const productNames = new Map<string, string>(products.map(({ id, name }) => [id, name]));
  const variantAttributes = new Map(variants.map(({ id, attributes }) => [id, attributes]));
  const missingProducts = [productFilter, ...history.map(({ product_id }) => product_id)].filter((id) => !productNames.has(id));
  const missingVariants = history.flatMap(({ variant_id }) => variant_id && !variantAttributes.has(variant_id) ? [variant_id] : []);
  const [{ data: reversalRows, error: reversalError }, historicProducts, historicVariants] = await Promise.all([
    history.length ? client.from("stock_movements").select("reversal_of").in("reversal_of", history.map(({ id }) => id)) : { data: [], error: null },
    selectByIds<{ id: string; name: string }>(client, "store_products", "id, name", missingProducts, "id", { store_id: storeId }),
    selectByIds<{ id: string; attributes: Record<string, string> | null }>(client, "product_variants", "id, attributes", missingVariants, "id", { store_id: storeId }),
  ]);
  const reversed = new Set((reversalRows ?? []).map(({ reversal_of }) => reversal_of));
  for (const { id, name } of historicProducts.data) productNames.set(id, name);
  for (const { id, attributes } of historicVariants.data) variantAttributes.set(id, attributes);
  const variantsByProduct = new Map<string, typeof variants>();
  for (const variant of variants) {
    const items = variantsByProduct.get(variant.product_id) ?? [];
    items.push(variant);
    variantsByProduct.set(variant.product_id, items);
  }
  const active = stockUnavailable ? [] : products.filter(({ active }) => active).map((product) => {
    const options = variantsByProduct.get(product.id) ?? [];
    const stock = options.length ? options.reduce((total, variant) => total + Number(variant.stock_qty), 0) : Number(product.stock_qty);
    return { ...product, options, stock };
  });
  const low = active.filter(({ stock, min_stock }) => stock <= Number(min_stock));
  const out = active.filter(({ stock }) => stock <= 0).length;
  const focused = active.find(({ id }) => id === productFilter);
  const preselected = focused && !focused.options.length ? productFilter : "";
  const movementProducts = focused ? [focused, ...active.filter(({ id }) => id !== productFilter)] : active;
  const movementGroups: StockOptionGroup[] = canMove ? movementProducts.map((product) => product.options.length
    ? { label: product.name, options: product.options.map((variant) => ({
      value: `${product.id}:${variant.id}`,
      label: `${product.name} · ${variantLabel(variant.attributes ?? {})} (estoque ${variant.stock_qty})`,
      codes: variant.sku ? [variant.sku] : [],
    })) }
    : { label: null, options: [{
      value: product.id, label: `${product.name} (estoque ${product.stock})`,
      codes: [product.sku, product.barcode].filter((value): value is string => Boolean(value)),
    }] }) : [];
  const href = (motivo: string) => `/loja/produtos/estoque?${new URLSearchParams({ ...(productFilter ? { produto: productFilter } : {}), ...(motivo ? { motivo } : {}) })}`;

  const activeFilters = [
    ...(productFilter ? [{ label: productNames.get(productFilter) ?? "Produto selecionado", href: reasonFilter ? `/loja/produtos/estoque?motivo=${reasonFilter}` : "/loja/produtos/estoque" }] : []),
    ...(reasonFilter ? [{ label: REASONS[reasonFilter], href: href("") }] : []),
  ];
  return <div className="page-content store-list-page ob-page sk-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Produtos" href="/loja/produtos">Estoque</StoreCrumb><h1>Estoque</h1><p>Lance entradas, ajustes e perdas. Confira o saldo antes de movimentar um produto.</p></div>
      <div className="ob-acts"><a className="ob-btn" href="#movimentar">Ir para lançamento</a><a className="ob-btn" href="#historico">Ver histórico</a></div></header>
    <StoreToast message={params.movimentado ? "Estoque atualizado." : params.recebida ? "Recebimento confirmado. As peças entraram no estoque." : params.cancelada ? "Transferência cancelada. As peças voltaram ao estoque." : null} />
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? "Não foi possível movimentar o estoque. Tente de novo."}</ErrorNote>}
    {stockIncomplete && <ErrorNote>A consulta atingiu o limite de produtos ou variações. Os saldos e lançamentos desta tela estão indisponíveis. Fale com a CredMaisPay.</ErrorNote>}
    {(productsResult.error || variantsResult.error || movementError || reversalError || historicProducts.error || historicVariants.error) && <ErrorNote retry>Alguns dados de estoque não puderam ser consultados. Recarregue antes de movimentar ou estornar.</ErrorNote>}

    <section className="ob-card ob-dark sk-health om-rise" aria-labelledby="sk-health-title">
      <div className="ob-head"><div><h2 id="sk-health-title">Saúde do estoque</h2><p>{stockUnavailable ? "Saldo indisponível para conferência." : `${active.length} produtos ativos com controle de estoque`}</p></div></div>
      <div className="sk-health-row">
        <span className="sk-strip" aria-hidden="true">{!stockUnavailable && active.length > 0 && <>{active.length > low.length && <i className="om-grow" style={{ flexGrow: active.length - low.length }} />}{low.length > out && <b className="om-grow" style={{ flexGrow: low.length - out }} />}{out > 0 && <em className="om-grow" style={{ flexGrow: out }} />}</>}</span>
        <dl className="sk-facts">
          <div><dt>Em dia</dt><dd>{stockUnavailable ? "—" : <CountUp value={Math.max(0, active.length - low.length)} />}</dd></div>
          <div><dt>Pedem reposição</dt><dd className={low.length - out > 0 ? "sk-bad" : undefined}>{stockUnavailable ? "—" : <CountUp value={Math.max(0, low.length - out)} />}</dd></div>
          <div><dt>Sem estoque</dt><dd className={out > 0 ? "sk-bad" : undefined}>{stockUnavailable ? "—" : <CountUp value={out} />}</dd></div>
        </dl>
      </div>
    </section>

    <div className="sk-desk">
    <section className="ob-card">
      <div className="ob-head"><div><h2>Precisam de reposição</h2><p>Escolha um produto para lançar a entrada no formulário de estoque.</p></div></div>
      {stockUnavailable ? <p className="ob-quiet">Saldo indisponível para conferência.</p> : low.length === 0 ? <EmptyGuide title="Nada para repor agora" text="Quando um produto chegar ao estoque mínimo, ele aparece aqui para reposição." guide="estoque" steps={[
          { label: "Defina o estoque mínimo de cada produto", hint: "Na edição do produto, em Controlar estoque", href: "/loja/produtos" },
          { label: "Lance a entrada da mercadoria", hint: "Use o formulário ao receber do fornecedor", href: "#movimentar" },
        ]} />
        : <ul className="sk-list om-stagger">{low.map((product) => { const empty = product.stock <= 0, loose = product.options.length === 0; return <li key={product.id} className="sk-item">
          <div className="sk-name"><strong>{product.name}</strong><span className="stock-gauge" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, product.stock / Math.max(1, product.min_stock * 2) * 100))}%` }} /><b style={{ left: "50%" }} /></span>
            <small className={empty ? "sk-bad" : undefined}>{empty ? "Sem estoque" : `${product.stock} em estoque`} · mínimo {product.min_stock}</small></div>
          <div className="sk-quick">
            {canMove && <Link className="ob-chip" href={`/loja/produtos/estoque?produto=${product.id}#movimentar`}>{loose ? "Lançar reposição" : "Escolher variação"}</Link>}
          </div>
        </li>; })}</ul>}
    </section>

    <section id="movimentar" className="ob-card scroll-mt-24">
      <div className="ob-head"><div><h2><Boxes size={16} aria-hidden /> Movimentar estoque</h2><p>As movimentações manuais ficam no histórico para conferência e estorno.</p></div></div>
      {stockUnavailable ? <p className="ob-quiet">Atualize a página para confirmar o saldo e as variações antes de lançar.</p>
        : active.length === 0 ? <EmptyGuide title="Nenhum produto com controle de estoque" text="Ative “Controlar estoque” no cadastro de um produto para registrar a primeira movimentação." guide="estoque"><Link className="ob-btn" href="/loja/produtos">Abrir catálogo</Link></EmptyGuide>
        : !canMove ? <p className="ob-quiet">Seu perfil pode consultar o estoque.</p>
        : <StockMovementForm key={`${storeId}:${productFilter}`} groups={movementGroups} preselected={preselected}
          hint={focused && !preselected ? `Escolha a variação de ${focused.name} para lançar a movimentação.` : "Em produtos com variações, escolha qual deseja movimentar."}
          filters={{ produto: productFilter, motivo: reasonFilter }} errors={ERRORS} />}
    </section>
    </div>

    {(transferError || (transferRows ?? []).length > 0) && <section className="ob-card om-rise scroll-mt-24" id="transferencias" aria-labelledby="transfers-title">
      <h2 id="transfers-title">Transferências entre unidades</h2>
      {transferError ? <ErrorNote retry>Não foi possível carregar as transferências.</ErrorNote> : <ul className="store-result-list">{(transferRows ?? []).map((item) => {
        const incoming = item.to_store_id === storeId;
        const product = productNames.get(incoming ? item.to_product_id : item.from_product_id) ?? "Produto";
        const variant = incoming ? item.to_variant_id : item.from_variant_id;
        return <li key={item.id} className="inline-actions">
          <span><strong>{incoming ? "A receber" : "Enviada"}: {item.quantity} × {product}</strong>{variant && variantAttributes.get(variant) ? ` · ${variantLabel(variantAttributes.get(variant) ?? {})}` : ""}
            <small className="block">Desde {formatDateTime(item.created_at)}{item.note ? ` · ${item.note}` : ""}</small></span>
          {canMove && <ConfirmAction action={finishUnitStockTransfer} hidden={{ transfer_id: item.id, acao: incoming ? "receber" : "cancelar" }}
            label={incoming ? "Confirmar recebimento" : "Cancelar envio"} confirmLabel={incoming ? "Confirmar recebimento" : "Cancelar envio"}
            warning={incoming ? "Confirme só depois de conferir as peças. Elas entram no estoque desta unidade." : "As peças voltam para o estoque desta unidade."} />}
        </li>;
      })}</ul>}
    </section>}

    <section className="ob-card om-rise scroll-mt-24" id="historico">
      <h2>Movimentações{productFilter && productNames.has(productFilter) ? ` · ${productNames.get(productFilter)}` : ""}</h2>
      <ListToolbar action="/loja/produtos/estoque#historico" label="Filtrar histórico de estoque"
        filterCount={[productFilter, reasonFilter].filter(Boolean).length}
        filters={<>
          <label htmlFor="stock-filter-product">Produto<select id="stock-filter-product" name="produto" defaultValue={productFilter}><option value="">Todos os produtos</option>{productFilter && productNames.has(productFilter) && !products.some(({ id }) => id === productFilter)
            && <option value={productFilter}>{productNames.get(productFilter)}</option>}{products.map((product) => <option key={product.id} value={product.id}>{product.name}{product.active ? "" : " (inativo)"}</option>)}</select></label>
          <label htmlFor="stock-filter-reason">Motivo<select id="stock-filter-reason" name="motivo" defaultValue={reasonFilter}><option value="">Todos os motivos</option>{Object.entries(REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </>}
        clearHref={productFilter || reasonFilter ? "/loja/produtos/estoque#historico" : undefined} />
      <StoreActiveFilters items={activeFilters} clearHref="/loja/produtos/estoque" />
      {!movementError && <StoreResultSummary page={page} count={movements?.length ?? 0} total={movementCount ?? 0} />}
      {movementError ? <ErrorNote retry>Histórico indisponível.</ErrorNote> : (movements ?? []).length === 0 ? <p className="ob-ghost">{productFilter || reasonFilter ? "Nenhuma movimentação com estes filtros." : "As entradas, vendas, ajustes e perdas aparecem aqui, da mais recente para a mais antiga."}</p>
        : <DataTable caption="Movimentações do estoque" className="data-table sk-history min-w-[640px]"><thead><tr><th scope="col">Quando</th><th scope="col">Produto</th><th scope="col">Motivo</th><th scope="col">Qtd.</th><th scope="col">Observação</th><th scope="col">Ações</th></tr></thead><tbody>
          {(movements ?? []).map((movement) => {
            const attributes = movement.variant_id ? variantAttributes.get(movement.variant_id) : null;
            return <tr key={movement.id}>
              <td>{formatDateTime(movement.created_at)}</td>
              <td>{productNames.get(movement.product_id) ?? "Produto"}{attributes ? ` · ${variantLabel(attributes)}` : ""}</td>
              <td>{REASONS[movement.reason] ?? movement.reason}</td>
              <td className={movement.delta < 0 ? "text-[var(--bad)]" : "text-[var(--good)]"}>{movement.delta > 0 ? `+${movement.delta}` : movement.delta}</td>
              <td>{movement.note ?? "—"}{movement.reversal_of && <small>Estorno da movimentação {movement.reversal_of}</small>}{reversed.has(movement.id) && <small>Estornada — original preservado</small>}</td>
              {canMove && !movement.sale_id && !movement.retail_sale_id && !movement.transfer_id && !movement.reversal_of && !reversed.has(movement.id) && !reversalError ? <td><ActionMenu title="Ações da movimentação"><ConfirmAction action={reverseStockMovement} hidden={{id:movement.id}} label="Estornar movimentação" warning={`Estorno de ${productNames.get(movement.product_id) ?? "produto"}${attributes ? ` · ${variantLabel(attributes)}` : ""}. Movimento original: ${REASONS[movement.reason] ?? movement.reason}. O estorno ${movement.delta > 0 ? "retira" : "adiciona"} ${Math.abs(movement.delta)} unidade(s) e preserva o lançamento original. O saldo precisa continuar igual ou maior que zero.`} confirmLabel="Confirmo o estorno desta movimentação"><label>Motivo<input name="reason" required minLength={3} maxLength={250}/></label></ConfirmAction></ActionMenu></td> : <td />}
            </tr>;
          })}</tbody></DataTable>}
    </section>
    <ListPagination page={page} count={movementCount ?? 0} pageSize={PAGE} href={(n) => `${href(reasonFilter)}&pagina=${n}#historico`} label="Páginas do estoque" />
  </div>;
}
