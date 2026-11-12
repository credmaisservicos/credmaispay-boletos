import { queryText } from "@/lib/ui/search-params.mjs";
import { BarcodeScanButton } from "@/components/store/barcode-scan";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { selectAllPages } from "@/lib/queries/batch";
import { Boxes, Calculator, FilePlus2, MessageCircle, Minus, Package, Pencil, Plus, Search, Tag, Wrench } from "lucide-react";
import "./produtos.css";
import { CountUp } from "@/components/operator/count-up";
import { toggleProduct } from "@/app/actions/store-tools";
import { adjustStock, updateProductPrice } from "@/app/actions/products";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PullRefresh } from "@/components/store/pull-refresh";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { isNicheKey, NICHES, productPhotoUrl } from "@/lib/store/niches";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";

type Product = {
  id: string; name: string; kind: string; niche: string | null; category: string | null; unit: string; price_cents: number; entry_cents: number;
  installment_count: number; payment_frequency: string; active: boolean; track_stock: boolean; stock_qty: number; min_stock: number; photo_paths: string[];
};
const FILTERS = ["todos", "produtos", "servicos", "baixo", "inativos"] as const;
const unitShort = (unit: string) => unit === "un" ? "un." : unit === "m2" ? "m²" : unit;

/** Products and services the store sells: photo, price, installment estimate and stock at a glance. */
export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string; q?: string; filtro?: string; categoria?: string; movimentado?: string; permissao?: string; ordem?: string; pagina?: string }> }) {
  const { client, membership, storeName, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const canMove = storeCan(membership, "vender");
  // Stock movements also need the "produtos" adjustment; selling from the catalog only needs "vender".
  const canStock = canMove && storeCan(membership, "produtos");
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
  const order = ["preco-menor", "preco-maior", "estoque", "vendidos"].includes(params.ordem ?? "") ? params.ordem! : "nome";
  // "Mais vendido": sales of the last 90 days (not cancelled) whose request names the product; only loaded for this sort.
  const sold = order === "vendidos" ? await selectAllPages((from, to) => client.from("sales").select("id, applications!inner(product_id)").eq("store_id", storeId)
    .in("status", ["active", "paid"]).gte("created_at", `${addDays(todayInBrazil(), -89)}T00:00:00-03:00`).not("applications.product_id", "is", null).order("id").range(from, to)) : null;
  const soldCount = new Map<string, number>();
  for (const row of (sold?.data ?? []) as unknown as { applications: { product_id: string | null } | null }[]) {
    const productId = row.applications?.product_id;
    if (productId) soldCount.set(productId, (soldCount.get(productId) ?? 0) + 1);
  }
  const stockFilterUnavailable = Boolean(variantError && filter === "baixo");
  const sorted = (stockFilterUnavailable ? [] : [...filteredProducts]).sort((a, b) => order === "preco-menor" ? Number(a.price_cents) - Number(b.price_cents)
    : order === "preco-maior" ? Number(b.price_cents) - Number(a.price_cents)
      : order === "estoque" && !variantError ? a.stock - b.stock
        : order === "vendidos" && !sold?.error ? (soldCount.get(b.id) ?? 0) - (soldCount.get(a.id) ?? 0) || a.name.localeCompare(b.name, "pt-BR") : a.name.localeCompare(b.name, "pt-BR"));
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
    ...(order !== "nome" ? [{ label: `Ordenação: ${{ "preco-menor": "menor preço", "preco-maior": "maior preço", estoque: "menor estoque", vendidos: "mais vendido (90 dias)" }[order]}`, href: link({ ordem: "" }) }] : []),
  ];

  const tracked = active.filter((product) => product.track_stock), out = tracked.filter((product) => product.stock <= 0).length, low = active.filter(isLow).length - out;
  const byCategory = [...active.reduce((map, product) => map.set(product.category || "Sem categoria", (map.get(product.category || "Sem categoria") ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const stockUnknown = Boolean(error || variantError);
  const chips = [
    { key: "todos", label: "Todos", count: all.length }, { key: "produtos", label: "Produtos" }, { key: "servicos", label: "Serviços" },
    { key: "baixo", label: "Estoque baixo", count: variantError ? undefined : active.filter(isLow).length }, { key: "inativos", label: "Inativos" },
  ];

  return <div className="page-content store-list-page ob-page pk-page">
    <header className="ob-hello om-rise"><div><p>Vendas · Vitrine</p><h1>Produtos e planos</h1><p>O que a loja vende, com preço à vista, plano no crediário e estoque. Toque em “Vender este” para abrir a solicitação pronta.</p></div>
      <div className="ob-acts">
        {canStock && <Link className="ob-btn" href="/loja/produtos/estoque"><Boxes size={16} aria-hidden /> Estoque</Link>}
        <Link className="ob-btn" href="/loja/etiquetas"><Tag size={16} aria-hidden /> Etiquetas</Link>
        {canEdit && <Link className="ob-btn is-dark" href="/loja/produtos/novo"><span className="ob-btn-icon"><Plus size={14} aria-hidden /></span> Novo produto ou serviço</Link>}
      </div></header>
    <PullRefresh />
    <StoreToast message={params.salvo === "preco" ? "Preço atualizado." : params.salvo ? "Produto salvo." : params.movimentado ? "Estoque atualizado." : null} />
    {params.permissao && <div className="info-banner" role="status">Somente o responsável da loja cadastra e edita produtos.</div>}
    {params.erro === "gestao" && <ErrorNote>Não foi possível concluir. Excluir exige produto sem propostas, movimentações ou saldo; nesses casos use Desativar.</ErrorNote>}
    {params.erro === "preco" && <ErrorNote>Preço inválido. Use só números, como 149,90.</ErrorNote>}
    {params.erro === "preco-entrada" && <ErrorNote>O preço precisa ser maior que a entrada do produto. Para mudar a entrada, abra Editar.</ErrorNote>}
    {sold?.error && <ErrorNote retry>Não foi possível contar as vendas dos últimos 90 dias. A lista ficou em ordem de nome.</ErrorNote>}
    {params.erro && !["gestao", "preco", "preco-entrada"].includes(params.erro) && <ErrorNote>Não foi possível concluir. Confira os dados e tente de novo.</ErrorNote>}
    {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja cadastra produtos.{canMove ? " Você pode usá-los na nova solicitação." : " Seu perfil permite consultar o catálogo e simular parcelas."}</div>}

    <div className="ob-grid om-stagger">
      <section className="ob-card ob-dark"><div className="ob-head"><h2>No catálogo</h2><span className="ob-quiet"><span className="om-live" aria-hidden /> ativos</span></div>
        <div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={active.length} />}</strong><small>{active.filter((product) => product.kind === "product").length} produtos · {active.filter((product) => product.kind === "service").length} serviços</small></div></div></section>
      <Link className="ob-card om-lift" href={href("baixo")}><div className="ob-head"><h2>Estoque baixo</h2></div><div className="ob-kpi"><div><strong className={`ob-big${low > 0 ? " pk-warn" : ""}`}>{stockUnknown ? "—" : <CountUp value={Math.max(0, low)} />}</strong><small>abaixo do mínimo</small></div></div></Link>
      <Link className="ob-card om-lift" href={href("baixo")}><div className="ob-head"><h2>Sem estoque</h2></div><div className="ob-kpi"><div><strong className={`ob-big${out > 0 ? " pk-warn" : ""}`}>{stockUnknown ? "—" : <CountUp value={out} />}</strong><small>de {tracked.length} com controle</small></div></div></Link>
      <section className="ob-card"><div className="ob-head"><h2>Por categoria</h2><span className="ob-label">{categories.length} no total</span></div>
        {byCategory.length === 0 ? <p className="ob-quiet">As categorias aparecem aqui quando você cadastra o primeiro produto com categoria.</p>
          : <ul className="ob-bars">{byCategory.map(([label, count]) => <li key={label}><div><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${Math.round(count / byCategory[0][1] * 100)}%` }} /></span><b>{count}</b></div></li>)}</ul>}</section>
    </div>

    <form className="pk-filters" method="get" role="search" action="/loja/produtos">
      {filter !== "todos" && <input type="hidden" name="filtro" value={filter} />}
      <label className="ob-search" htmlFor="busca"><Search size={16} aria-hidden /><span className="screen-reader-only">Buscar</span><input id="busca" name="q" type="search" autoComplete="off" defaultValue={query} placeholder="Nome, SKU, marca, código de barras" maxLength={80} /><button className="ob-chip is-on" type="submit">Buscar</button></label>
      <BarcodeScanButton target="busca" submit />
      {categories.length > 0 && <label className="pk-select" htmlFor="categoria">Categoria<select id="categoria" name="categoria" defaultValue={categoryFilter}><option value="">Todas</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>}
      <label className="pk-select" htmlFor="catalog-order">Ordenação<select id="catalog-order" name="ordem" defaultValue={order}><option value="nome">Nome (A–Z)</option><option value="preco-menor">Menor preço</option><option value="preco-maior">Maior preço</option><option value="estoque">Menor estoque</option><option value="vendidos">Mais vendido (90 dias)</option></select></label>
    </form>
    <nav className="ob-chips" aria-label="Filtros">{chips.map((chip) => <Link key={chip.key} href={href(chip.key)} className="ob-chip" aria-current={chip.key === filter ? "true" : undefined}>{chip.label}{chip.count !== undefined && <b>{chip.count}</b>}</Link>)}</nav>
    <StoreActiveFilters items={activeFilters} clearHref="/loja/produtos" />
    {error && <ErrorNote retry>Não foi possível carregar os produtos.</ErrorNote>}
    {variantError && <ErrorNote retry>Não foi possível confirmar o estoque das variações. Recarregue antes de usar o filtro ou ordenação de estoque.</ErrorNote>}
    {settingsError && <ErrorNote retry>Não foi possível consultar as taxas para a estimativa das parcelas.</ErrorNote>}
    {!error && !stockFilterUnavailable && <StoreResultSummary page={page} pageSize={PAGE} count={products.length} total={sorted.length} />}
    {all.length === 300 && <p className="page-footnote">Catálogo limitado aos 300 itens carregados. Busca, contagens e ordenação se referem a esses itens.</p>}
    {!error && all.length === 0 && <section className="ob-card"><EmptyGuide title="A vitrine ainda está vazia" text={canEdit ? "Cadastre o que você mais vende: com o produto salvo, a proposta da solicitação sai pronta com preço, entrada e parcelas." : "Peça ao responsável da loja para cadastrar os produtos. Enquanto isso, simule parcelas pelo simulador."} guide="cadastrar-produto" steps={[
      { label: "Cadastre o produto ou serviço", hint: "Foto, preço, entrada e número de parcelas", href: canEdit ? "/loja/produtos/novo" : undefined },
      { label: "Ligue o controle de estoque", hint: "O alerta de estoque baixo avisa antes de faltar", href: canStock ? "/loja/produtos/estoque" : undefined },
      { label: "Imprima as etiquetas com a parcela", hint: "O cliente vê o valor no crediário na prateleira", href: "/loja/etiquetas" },
    ]}>{canEdit && <Link className="ob-btn is-dark" href="/loja/produtos/novo"><span className="ob-btn-icon"><Plus size={14} aria-hidden /></span> Cadastrar o primeiro</Link>}</EmptyGuide></section>}
    {!error && !(variantError && filter === "baixo") && all.length > 0 && products.length === 0 && <section className="ob-card"><EmptyGuide title="Nada neste filtro" text="Nenhum item corresponde à busca ou ao grupo escolhido. Tente outra palavra ou volte ao catálogo completo." guide="cadastrar-produto"><Link className="ob-btn is-dark" href="/loja/produtos">Ver todos</Link></EmptyGuide></section>}
    <div className="pk-grid om-stagger">{products.map((product) => {
      const installment = estimate(product);
      const photo = product.photo_paths?.[0];
      const frequency = PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase();
      const plan = `${product.installment_count}x${installment !== null ? ` de ${formatCents(installment)}` : ""} ${frequency ?? ""}`.trim();
      const share = `https://wa.me/?text=${encodeURIComponent(`${product.name} na ${storeName}: ${formatCents(Number(product.price_cents))} à vista${installment !== null ? `, ou ${plan} no crediário` : ""}. Sujeito a análise de crédito.`)}`;
      const quick = canStock && product.track_stock && !variantStock.has(product.id) && product.active;
      return <article key={product.id} className={`ob-card pk-card om-lift${product.active ? "" : " is-muted"}`}>
        <div className={`pk-frame${photo ? " has-photo" : ""}`}>{photo
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="pk-photo" src={productPhotoUrl(photo)} alt="" loading="lazy" width={320} height={240} />
          : <span className="pk-photo pk-photo-empty" aria-hidden="true"><span className="pk-photo-icon">{product.kind === "service" ? <Wrench size={26} /> : <Package size={26} />}</span><small>Sem foto</small></span>}
          {product.track_stock && !variantError && product.active && product.stock <= product.min_stock && <span className="pk-low"><i aria-hidden="true" />{product.stock <= 0 ? "Sem estoque" : `Estoque baixo · ${product.stock} ${unitShort(product.unit)}`}</span>}</div>
        <div className="pk-body">
          <div className="pk-tags">
            <span className="tag-pill">{product.kind === "service" ? "Serviço" : "Produto"}</span>
            {/* Low and empty stock of an active product show as the badge on the photo. */}
            {product.track_stock && (variantError ? <span className="status-pill status-review">Estoque indisponível</span> : product.active && product.stock <= product.min_stock ? null
              : product.stock <= 0 ? <span className="status-pill status-declined">Sem estoque</span>
              : product.stock <= product.min_stock ? <span className="status-pill status-pending">Baixo · {product.stock} {unitShort(product.unit)}</span>
              : <span className="status-pill status-info">{product.stock} {unitShort(product.unit)}</span>)}
            {!product.active && <span className="status-pill status-cancelled">Inativo</span>}
          </div>
          <h2>{canEdit ? <Link href={`/loja/produtos/${product.id}`}>{product.name}</Link> : product.name}</h2>
          <p className="pk-meta">{[product.sku ? `SKU ${product.sku}` : null, product.brand, product.category, isNicheKey(product.niche) ? NICHES[product.niche].label : null].filter(Boolean).join(" · ") || "Sem detalhes"}</p>
          <strong className="pk-price">{formatCents(Number(product.price_cents))}</strong>
          {canEdit && <details className="pk-price-edit"><summary className="disclosure-button">Alterar preço</summary>
            <form action={updateProductPrice} className="pk-price-form">
              <input type="hidden" name="id" value={product.id} /><input type="hidden" name="back" value={link({ pagina: page > 1 ? String(page) : "" })} />
              <label htmlFor={`price-${product.id}`}>Novo preço à vista (R$)<input id={`price-${product.id}`} name="price" inputMode="decimal" autoComplete="off" required maxLength={15} pattern="\d{1,3}(\.?\d{3}){0,2}([.,]\d{1,2})?" defaultValue={(Number(product.price_cents) / 100).toFixed(2).replace(".", ",")} /></label>
              <button className="ob-btn is-dark" type="submit">Salvar preço</button>
            </form></details>}
          {order === "vendidos" && !sold?.error && <p className="pk-meta">{soldCount.get(product.id) ?? 0} venda(s) em 90 dias</p>}
          <p className="pk-plan">Entrada {formatCents(Number(product.entry_cents))} · {plan}</p>
          {product.track_stock && !variantError && product.min_stock > 0 && <span className={`pk-meter${product.stock <= product.min_stock ? " is-low" : ""}`} title={`${product.stock} em estoque, mínimo ${product.min_stock}`} aria-hidden><i className="om-grow" style={{ width: `${Math.min(100, Math.round(Math.max(0, product.stock) / (product.min_stock * 3) * 100))}%` }} /></span>}
        </div>
        <div className="pk-actions">
          {product.active && canMove && <Link className="ob-btn is-dark" href={`/loja/solicitacoes/nova?produto=${product.id}&valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}><FilePlus2 size={15} aria-hidden /> Vender este</Link>}
          {product.active && <>
            <Link className="icon-action" href={`/loja/simulador?valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&frequencia=${product.payment_frequency}`} aria-label={`Simular parcelas de ${product.name}`} title="Simular parcelas"><Calculator size={17} aria-hidden /></Link>
            <a className="icon-action" href={share} target="_blank" rel="noreferrer" aria-label={`Enviar ${product.name} com a parcela no WhatsApp`} title="Enviar no WhatsApp"><MessageCircle size={17} aria-hidden /></a>
          </>}
          {quick && <form action={adjustStock} className="pk-stepper" aria-label={`Estoque de ${product.name}`}>
            <input type="hidden" name="item" value={product.id} /><input type="hidden" name="back" value="lista" />
            {/* Quick edit on the card: type how many and tap minus (adjustment) or plus (entry); the stock page keeps loss, return and notes. */}
            <button type="submit" name="reason" value="ajuste_menos" aria-label={`Tirar a quantidade do estoque de ${product.name} (hoje ${product.stock})`} title="Tirar do estoque" disabled={product.stock <= 0}><Minus size={16} aria-hidden /></button>
            <input className="pk-qty" name="quantity" type="number" inputMode="numeric" min={1} max={100000} step={1} defaultValue={1} required aria-label={`Quantidade a mover no estoque de ${product.name}`} />
            <button type="submit" name="reason" value="entrada" aria-label={`Somar a quantidade ao estoque de ${product.name} (hoje ${product.stock})`} title="Somar ao estoque"><Plus size={16} aria-hidden /></button>
            <small className="pk-stock-now" aria-hidden>{product.stock} {unitShort(product.unit)}</small>
          </form>}
          {(canEdit || (canStock && product.track_stock)) && <ActionMenu title={`Produto: ${product.name}`}>{canEdit && <Link className="button-secondary" href={`/loja/produtos/${product.id}`}><Pencil size={14} /> Editar</Link>}
            {canStock && product.track_stock && <Link className="button-secondary" href={`/loja/produtos/estoque?produto=${product.id}`}><Boxes size={14} /> Movimentar estoque</Link>}
            {canEdit && <><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"duplicate"}} label="Duplicar produto" warning="Cria uma cópia inativa, sem saldo, movimentos, fotos, SKU ou código de barras. Confira antes de reativar." confirmLabel="Criar cópia do produto"/><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"delete"}} label="Excluir produto nunca utilizado" warning="Somente produto sem propostas ou movimentos e com saldo zero pode ser excluído. Produtos utilizados devem ser desativados." confirmLabel="Excluir definitivamente este produto"/></>}
            {canEdit && <ConfirmAction action={toggleProduct} hidden={{ id: product.id, active: product.active ? "false" : "true" }} label={product.active ? "Desativar produto" : "Reativar produto"} warning="O histórico de propostas e movimentações será preservado. A disponibilidade do produto para novas vendas será alterada." confirmLabel="Confirmo a alteração da disponibilidade" />}</ActionMenu>}
        </div>
      </article>;
    })}</div>
    <ListPagination page={page} count={sorted.length} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas do catálogo" />
  </div>;
}
