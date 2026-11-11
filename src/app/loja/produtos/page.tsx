import { queryText } from "@/lib/ui/search-params.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { selectAllPages } from "@/lib/queries/batch";
import { AlertTriangle, Boxes, Calculator, FilePlus2, Package, PackageX, Pencil, Plus, Wrench } from "lucide-react";
import { toggleProduct } from "@/app/actions/store-tools";
import { ErrorNote, FilterChips } from "@/components/ui";
import { DonutChart, SegmentBar } from "@/components/charts";
import { ListPagination } from "@/components/list-pagination";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { isNicheKey, NICHES, productPhotoUrl } from "@/lib/store/niches";
import { storeCan } from "@/lib/store/permissions";
import { formatCents } from "@/lib/ui/labels";

type Product = {
  id: string; name: string; kind: string; niche: string | null; category: string | null; unit: string; price_cents: number; entry_cents: number;
  installment_count: number; payment_frequency: string; active: boolean; track_stock: boolean; stock_qty: number; min_stock: number; photo_paths: string[];
};
const FILTERS = ["todos", "produtos", "servicos", "baixo", "inativos"] as const;
const unitShort = (unit: string) => unit === "un" ? "un." : unit === "m2" ? "m²" : unit;

/** Products and services the store sells: photo, price, installment estimate and stock at a glance. */
export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string; q?: string; filtro?: string; categoria?: string; movimentado?: string; permissao?: string; ordem?: string; pagina?: string }> }) {
  const { client, membership } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const canMove = storeCan(membership, "vender");
  const params = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(params.filtro ?? "") ? params.filtro! : "todos";
  const query = queryText(params.q, 80).toLowerCase();
  const categoryFilter = (params.categoria ?? "").slice(0, 80);
  const [{ data: settings, error: settingsError }, { data, error }, { data: variantRows, error: variantError }] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle(),
    client.from("store_products").select("id, name, kind, niche, category, unit, price_cents, entry_cents, installment_count, payment_frequency, active, track_stock, stock_qty, min_stock, photo_paths, sku, brand, barcode").order("active", { ascending: false }).order("name").limit(300),
    // Every variant, page by page (the API caps a response at 1000 rows).
    selectAllPages((from, to) => client.from("product_variants").select("product_id, stock_qty").eq("active", true).order("id").range(from, to)),
  ]);
  const rates: Record<PaymentFrequency, number> = settings
    ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps }
    : DEFAULT_PAYMENT_RATES_BPS;
  const estimate = (product: Product) => {
    if (settingsError) return null;
    const frequency = (PAYMENT_FREQUENCIES as readonly string[]).includes(product.payment_frequency) ? product.payment_frequency as PaymentFrequency : "monthly";
    if (Number(product.entry_cents) >= Number(product.price_cents)) return null;
    return calculateInstallmentTerms({ saleAmountCents: Number(product.price_cents), entryCents: Number(product.entry_cents), count: product.installment_count, rateBps: rates[frequency] }).installmentCents;
  };
  // Products with variants: the stock is the sum of the active variants.
  const variantStock = new Map<string, number>();
  for (const row of variantRows ?? []) variantStock.set(row.product_id, (variantStock.get(row.product_id) ?? 0) + Number(row.stock_qty));
  const all = ((data ?? []) as (Product & { sku: string | null; brand: string | null; barcode: string | null })[]).map((product) => ({ ...product, stock: variantStock.get(product.id) ?? Number(product.stock_qty) }));
  const isLow = (product: (typeof all)[number]) => product.active && product.track_stock && product.stock <= product.min_stock;
  const categories = [...new Set(all.map((product) => product.category).filter((value): value is string => Boolean(value)))].sort();
  const filteredProducts = all.filter((product) => (filter === "inativos" ? !product.active : filter === "todos" || product.active)
    && (filter !== "produtos" || product.kind === "product") && (filter !== "servicos" || product.kind === "service") && (filter !== "baixo" || isLow(product))
    && (!categoryFilter || product.category === categoryFilter)
    && (!query || [product.name, product.sku, product.brand, product.category, product.barcode].some((value) => value?.toLowerCase().includes(query))));
  const order = ["preco-menor", "preco-maior", "estoque"].includes(params.ordem ?? "") ? params.ordem! : "nome";
  const stockFilterUnavailable = Boolean(variantError && filter === "baixo");
  const sorted = (stockFilterUnavailable ? [] : [...filteredProducts]).sort((a, b) => order === "preco-menor" ? Number(a.price_cents) - Number(b.price_cents)
    : order === "preco-maior" ? Number(b.price_cents) - Number(a.price_cents)
      : order === "estoque" && !variantError ? a.stock - b.stock : a.name.localeCompare(b.name, "pt-BR"));
  const PAGE = 24, pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const page = Math.min(pages, storeListPage(params.pagina));
  const products = sorted.slice((page - 1) * PAGE, page * PAGE);
  const link = (overrides: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ filtro: filter === "todos" ? "" : filter, q: query, categoria: categoryFilter, ordem: order === "nome" ? "" : order, ...overrides })) if (value) search.set(key, value);
    return search.size ? `/loja/produtos?${search}` : "/loja/produtos";
  };
  const href = (f: string) => link({ filtro: f === "todos" ? "" : f });
  const active = all.filter((product) => product.active);
  const activeFilters = [
    ...(query ? [{ label: `Busca: ${query}`, href: link({ q: "" }) }] : []),
    ...(categoryFilter ? [{ label: `Categoria: ${categoryFilter}`, href: link({ categoria: "" }) }] : []),
    ...(filter !== "todos" ? [{ label: `Grupo: ${{ produtos: "Produtos", servicos: "Serviços", baixo: "Estoque baixo", inativos: "Inativos" }[filter]}`, href: link({ filtro: "" }) }] : []),
    ...(order !== "nome" ? [{ label: `Ordenação: ${{ "preco-menor": "menor preço", "preco-maior": "maior preço", estoque: "menor estoque" }[order]}`, href: link({ ordem: "" }) }] : []),
  ];

  return <div className="page-content store-list-page store-catalog">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Produtos e planos</h1><p>Cadastre o que você vende, com fotos, características e estoque. Em &quot;Vender este&quot;, a proposta da nova solicitação já vem preenchida.</p></div>
      {canEdit && <Link className="button-primary" href="/loja/produtos/novo"><Plus size={14} /> Novo produto ou serviço</Link>}</div>
    {params.salvo && <div className="info-banner" role="status">Produto salvo.</div>}
    {params.movimentado && <div className="info-banner" role="status">Estoque atualizado.</div>}
    {params.permissao && <div className="info-banner" role="status">Somente o responsável da loja cadastra e edita produtos.</div>}
    {params.erro === "gestao" && <ErrorNote>Não foi possível concluir. Excluir exige produto sem propostas, movimentações ou saldo; nesses casos use Desativar.</ErrorNote>}
    {params.erro && params.erro !== "gestao" && <ErrorNote>Não foi possível concluir. Confira os dados e tente de novo.</ErrorNote>}
    {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja cadastra produtos.{canMove ? " Você pode usá-los na nova solicitação." : " Seu perfil permite consultar o catálogo e simular parcelas."}</div>}
    {(() => {
      const tracked = active.filter((product) => product.track_stock), out = tracked.filter((product) => product.stock <= 0).length, low = active.filter(isLow).length - out;
      const byCategory = [...active.reduce((map, product) => map.set(product.category || "Sem categoria", (map.get(product.category || "Sem categoria") ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
      const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--muted)"];
      return <div className="catalog-band">
        <section className="panel p-4"><DonutChart title="Catálogo ativo por categoria" center={error ? "—" : String(active.length)} centerLabel="ativos" slices={[...byCategory.slice(0, 5), ...(byCategory.length > 5 ? [["Outras", byCategory.slice(5).reduce((sum, [, count]) => sum + count, 0)] as [string, number]] : [])].map(([label, value], index) => ({ label, value, display: String(value), color: colors[index] }))} /></section>
        <section className="panel p-4"><SegmentBar title="Saúde do estoque" caption={error || variantError ? "Estoque indisponível agora." : `${tracked.length} item(ns) com controle de estoque`} parts={[
          { label: "Em dia", value: error || variantError ? 0 : tracked.length - low - out, display: error || variantError ? "—" : String(tracked.length - low - out), color: "var(--chart-2)" },
          { label: "Estoque baixo", value: error || variantError ? 0 : low, display: error || variantError ? "—" : String(low), color: "var(--chart-3)" },
          { label: "Sem estoque", value: error || variantError ? 0 : out, display: error || variantError ? "—" : String(out), color: "var(--chart-4)" },
        ]} />
          <nav className="catalog-links" aria-label="Atalhos do catálogo"><Link href={href("produtos")}><Package size={14} aria-hidden /> {active.filter((product) => product.kind === "product").length} produtos</Link><Link href={href("servicos")}><Wrench size={14} aria-hidden /> {active.filter((product) => product.kind === "service").length} serviços</Link><Link href={href("baixo")}><AlertTriangle size={14} aria-hidden /> Estoque baixo</Link>{canMove && <Link href="/loja/produtos/estoque"><PackageX size={14} aria-hidden /> Lançar estoque</Link>}</nav>
        </section>
      </div>;
    })()}
    <form className="search-form" method="get" role="search" action="/loja/produtos">
      {filter !== "todos" && <input type="hidden" name="filtro" value={filter} />}
      <div className="form-field"><label htmlFor="busca">Buscar</label><input id="busca" name="q" type="search" autoComplete="off" defaultValue={query} placeholder="Nome, SKU, marca, código de barras" maxLength={80} /></div>
      {categories.length > 0 && <div className="form-field"><label htmlFor="categoria">Categoria</label><select id="categoria" name="categoria" defaultValue={categoryFilter}><option value="">Todas</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>}
      <label className="store-filter-field" htmlFor="catalog-order">Ordenação<select id="catalog-order" name="ordem" defaultValue={order}><option value="nome">Nome (A–Z)</option><option value="preco-menor">Menor preço</option><option value="preco-maior">Maior preço</option><option value="estoque">Menor estoque</option></select></label>
      <button className="button-secondary" type="submit">Filtrar</button>
    </form>
    <FilterChips active={filter} items={[
      { key: "todos", label: "Todos", href: href("todos"), count: all.length },
      { key: "produtos", label: "Produtos", href: href("produtos") },
      { key: "servicos", label: "Serviços", href: href("servicos") },
      { key: "baixo", label: "Estoque baixo", href: href("baixo"), count: variantError ? undefined : active.filter(isLow).length },
      { key: "inativos", label: "Inativos", href: href("inativos") },
    ]} />
    <StoreActiveFilters items={activeFilters} clearHref="/loja/produtos" />
    {error && <ErrorNote retry>Não foi possível carregar os produtos.</ErrorNote>}
    {variantError && <ErrorNote retry>Não foi possível confirmar o estoque das variações. Recarregue antes de usar o filtro ou ordenação de estoque.</ErrorNote>}
    {settingsError && <ErrorNote retry>Não foi possível consultar as taxas para a estimativa das parcelas.</ErrorNote>}
    {!error && !stockFilterUnavailable && <StoreResultSummary page={page} pageSize={PAGE} count={products.length} total={sorted.length} />}
    {all.length === 300 && <p className="page-footnote">Catálogo limitado aos 300 itens carregados. Busca, contagens e ordenação se referem a esses itens.</p>}
    {!error && all.length === 0 && <div className="empty-state"><Package size={20} /><p>Nenhum produto cadastrado ainda.{canEdit ? " Cadastre o que você mais vende: com o produto salvo, a proposta da solicitação sai pronta." : " Peça ao responsável da loja para cadastrar os produtos."}</p>{canEdit && <Link className="button-primary" href="/loja/produtos/novo"><Plus size={14} /> Cadastrar o primeiro</Link>}</div>}
    {!error && !(variantError && filter === "baixo") && all.length > 0 && products.length === 0 && <div className="empty-state"><Package size={20} /><p>Nenhum item neste filtro.</p><Link className="button-secondary" href="/loja/produtos">Ver todos</Link></div>}
    <div className="store-catalog-list">{products.map((product) => {
      const installment = estimate(product);
      const photo = product.photo_paths?.[0];
      return <section key={product.id} className={`detail-card product-card ${product.active ? "" : "is-muted"}`}>
        {photo
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="product-thumb" src={productPhotoUrl(photo)} alt="" loading="lazy" width={72} height={72} />
          : <span className="product-thumb product-thumb-empty" aria-hidden="true">{product.kind === "service" ? <Wrench size={20} /> : <Package size={20} />}</span>}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2>{product.name}</h2>
            <span className="tag-pill">{product.kind === "service" ? "Serviço" : "Produto"}</span>
            {product.track_stock && (variantError ? <span className="status-pill status-review">Estoque indisponível</span> : product.stock <= 0 ? <span className="status-pill status-declined">Sem estoque</span>
              : product.stock <= product.min_stock ? <span className="status-pill status-pending">Estoque baixo · {product.stock} {unitShort(product.unit)}</span>
              : <span className="status-pill status-info">{product.stock} {unitShort(product.unit)}</span>)}
            {!product.active && <span className="status-pill status-cancelled">Inativo</span>}
          </div>
          <p className="text-[12px] text-muted">{[product.sku ? `SKU ${product.sku}` : null, product.brand, product.category, isNicheKey(product.niche) ? NICHES[product.niche].label : null].filter(Boolean).join(" · ")}</p>
          <p className="text-[12px]">{formatCents(Number(product.price_cents))} · entrada {formatCents(Number(product.entry_cents))} · {product.installment_count}x {installment !== null ? `de cerca de ${formatCents(installment)} ` : ""}{PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase()}</p>
        </div>
          <div className="inline-actions product-card-actions">
            {product.active && <>
              <Link className="icon-action" href={`/loja/simulador?valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&frequencia=${product.payment_frequency}`} aria-label={`Simular parcelas de ${product.name}`} title="Simular parcelas"><Calculator size={17} aria-hidden /></Link>
              {canMove && <Link className="button-secondary" href={`/loja/solicitacoes/nova?produto=${product.id}&valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}><FilePlus2 size={14} /> Vender este</Link>}
            </>}
            {(canEdit || (canMove && product.track_stock)) && <ActionMenu title={`Produto: ${product.name}`}>{canEdit && <Link className="button-secondary" href={`/loja/produtos/${product.id}`}><Pencil size={14} /> Editar</Link>}
            {canMove && product.track_stock && <Link className="button-secondary" href={`/loja/produtos/estoque?produto=${product.id}`}><Boxes size={14} /> Movimentar estoque</Link>}
            {canEdit && <><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"duplicate"}} label="Duplicar produto" warning="Cria uma cópia inativa, sem saldo, movimentos, fotos, SKU ou código de barras. Confira antes de reativar." confirmLabel="Criar cópia do produto"/><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"delete"}} label="Excluir produto nunca utilizado" warning="Somente produto sem propostas ou movimentos e com saldo zero pode ser excluído. Produtos utilizados devem ser desativados." confirmLabel="Excluir definitivamente este produto"/></>}
            {canEdit && <ConfirmAction action={toggleProduct} hidden={{ id: product.id, active: product.active ? "false" : "true" }} label={product.active ? "Desativar produto" : "Reativar produto"} warning="O histórico de propostas e movimentações será preservado. A disponibilidade do produto para novas vendas será alterada." confirmLabel="Confirmo a alteração da disponibilidade" />}</ActionMenu>}
          </div>
      </section>;
    })}</div>
    <ListPagination page={page} count={sorted.length} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas do catálogo" />
  </div>;
}
