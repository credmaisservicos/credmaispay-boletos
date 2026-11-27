import { queryText } from "@/lib/ui/search-params.mjs";
import { BarcodeScanButton } from "@/components/store/barcode-scan";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { selectAllPages } from "@/lib/queries/batch";
import { Boxes, Calculator, FilePlus2, MessageCircle, Minus, Package, Plus, Tag, Wrench } from "lucide-react";
import "./produtos.css";
import { CountUp } from "@/components/operator/count-up";
import { toggleProduct } from "@/app/actions/store-tools";
import { adjustStock, updateProductPrice } from "@/app/actions/products";
import { ErrorNote } from "@/components/ui";
import { StatusBadge } from "@/components/ui/status-badge";
import { StoreToast } from "@/components/store/store-toast";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PendingSubmit } from "@/components/pending-submit";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PullRefresh } from "@/components/store/pull-refresh";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { isNicheKey, matchesTireCatalog, NICHES, productPhotoUrl, TIRE_APPLICATIONS, tireCatalogFacts } from "@/lib/store/niches";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";

type Product = {
  id: string; name: string; kind: string; niche: string | null; category: string | null; unit: string; price_cents: number; entry_cents: number;
  installment_count: number; payment_frequency: string; active: boolean; track_stock: boolean; stock_qty: number; min_stock: number; photo_paths: string[];
  attributes: unknown;
  network_source_product_id: string | null; network_price_editable: boolean;
};
const FILTERS = ["todos", "produtos", "servicos", "baixo", "inativos"] as const;
const unitShort = (unit: string) => unit === "un" ? "un." : unit === "m2" ? "m²" : unit;

/** Products and services the store sells: photo, price, installment estimate and stock at a glance. */
export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string; q?: string; filtro?: string; categoria?: string; medida?: string; aplicacao?: string; movimentado?: string; permissao?: string; ordem?: string; pagina?: string }> }) {
  const { client, membership, storeName, storeId, storeSegment } = await requireStoreCan("produtos_ler");
  const canEdit = storeCan(membership, "produtos_editar");
  const canImport = storeCan(membership, "produtos_importar");
  const canMove = storeCan(membership, "estoque_movimentar");
  const canUseProducts = storeCan(membership, "etiquetas_gerar");
  const canReadStock = storeCan(membership, "estoque_ler");
  const canCreate = storeCan(membership, "propostas_criar");
  const canStock = canMove && canReadStock;
  const params = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(params.filtro ?? "") && (canReadStock || params.filtro !== "baixo") ? params.filtro! : "todos";
  const query = queryText(params.q, 80).toLowerCase();
  const categoryFilter = queryText(params.categoria, 80);
  const [{ data: settings, error: settingsError }, { data, error, truncated }, { data: variantRows, error: variantError }, preview] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle(),
    selectAllPages((from, to) => client.from("store_products").select("id, name, kind, niche, category, unit, price_cents, entry_cents, installment_count, payment_frequency, active, track_stock, stock_qty, min_stock, photo_paths, sku, brand, barcode, attributes, network_source_product_id, network_price_editable").eq("store_id", storeId).order("id").range(from, to)),
    // Every variant, page by page (the API caps a response at 1000 rows).
    selectAllPages((from, to) => client.from("product_variants").select("product_id, stock_qty, price_cents").eq("active", true).order("id").range(from, to)),
    isPreviewMode(),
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
  const variantPricing = new Set<string>();
  for (const row of variantRows ?? []) {
    variantStock.set(row.product_id, (variantStock.get(row.product_id) ?? 0) + Number(row.stock_qty));
    if (row.price_cents !== null) variantPricing.add(row.product_id);
  }
  const all = ((data ?? []) as (Product & { sku: string | null; brand: string | null; barcode: string | null })[]).map((product) => ({ ...product, stock: variantStock.get(product.id) ?? Number(product.stock_qty) }));
  const showTireFilters = storeSegment === "pneus" || all.some((product) => product.niche === "pneus");
  const tireMeasure = showTireFilters ? queryText(params.medida, 30) : "";
  const tireApplication = showTireFilters && typeof params.aplicacao === "string" && TIRE_APPLICATIONS.includes(params.aplicacao) ? params.aplicacao : "";
  const isLow = (product: (typeof all)[number]) => product.active && product.track_stock && product.stock <= product.min_stock;
  const categories = [...new Set(all.map((product) => product.category).filter((value): value is string => Boolean(value)))].sort();
  const filteredProducts = all.filter((product) => (filter === "inativos" ? !product.active : filter === "todos" || product.active)
    && (filter !== "produtos" || product.kind === "product") && (filter !== "servicos" || product.kind === "service") && (filter !== "baixo" || isLow(product))
    && (!categoryFilter || product.category === categoryFilter)
    && ((!tireMeasure && !tireApplication) || (product.niche === "pneus" && matchesTireCatalog(product.attributes, tireMeasure, tireApplication)))
    && (!query || [product.name, product.sku, product.brand, product.category, product.barcode].some((value) => value?.toLowerCase().includes(query))));
  const order = ["preco-menor", "preco-maior", "estoque", "vendidos"].includes(params.ordem ?? "") && (canReadStock || params.ordem !== "estoque") ? params.ordem! : "nome";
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
    for (const [key, value] of Object.entries({ filtro: filter === "todos" ? "" : filter, q: query, categoria: categoryFilter, medida: tireMeasure, aplicacao: tireApplication, ordem: order === "nome" ? "" : order, ...overrides })) if (value) search.set(key, value);
    return search.size ? `/loja/produtos?${search}` : "/loja/produtos";
  };
  const href = (f: string) => link({ filtro: f === "todos" ? "" : f });
  const active = all.filter((product) => product.active);
  const activeFilters = [
    ...(query ? [{ label: `Busca: ${query}`, href: link({ q: "" }) }] : []),
    ...(categoryFilter ? [{ label: `Categoria: ${categoryFilter}`, href: link({ categoria: "" }) }] : []),
    ...(tireMeasure ? [{ label: `Medida: ${tireMeasure}`, href: link({ medida: "" }) }] : []),
    ...(tireApplication ? [{ label: `Aplicação: ${tireApplication}`, href: link({ aplicacao: "" }) }] : []),
    ...(filter !== "todos" ? [{ label: `Grupo: ${{ produtos: "Produtos", servicos: "Serviços", baixo: "Estoque baixo", inativos: "Inativos" }[filter]}`, href: link({ filtro: "" }) }] : []),
    ...(order !== "nome" ? [{ label: `Ordenação: ${{ "preco-menor": "menor preço", "preco-maior": "maior preço", estoque: "menor estoque", vendidos: "mais vendido (90 dias)" }[order]}`, href: link({ ordem: "" }) }] : []),
  ];

  const tracked = active.filter((product) => product.track_stock), out = tracked.filter((product) => product.stock <= 0).length, low = active.filter(isLow).length - out;
  const byCategory = [...active.reduce((map, product) => map.set(product.category || "Sem categoria", (map.get(product.category || "Sem categoria") ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const stockUnknown = Boolean(error || variantError);
  const chips = [
    { key: "todos", label: "Todos", count: all.length }, { key: "produtos", label: "Produtos" }, { key: "servicos", label: "Serviços" },
    ...(canReadStock ? [{ key: "baixo", label: "Estoque baixo", count: variantError ? undefined : active.filter(isLow).length }] : []), { key: "inativos", label: "Inativos" },
  ];

  return <div className="page-content store-list-page ob-page pk-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Início" href="/loja">Produtos</StoreCrumb><h1>Produtos</h1><p>Consulte preço, condições do crediário e estoque.</p></div>
      <div className="ob-acts">
        {canReadStock && <Link className="ob-btn" href="/loja/produtos/estoque"><Boxes size={16} aria-hidden /> Estoque</Link>}
        {canUseProducts && <Link className="ob-btn" href="/loja/etiquetas"><Tag size={16} aria-hidden /> Etiquetas</Link>}
        {canEdit && <Link className="ob-btn" href="/loja/produtos/precos">Ajustar preços em lote</Link>}
        {canImport && <Link className="ob-btn" href="/loja/produtos/importar">Importar produtos</Link>}
        {!preview && <a className="ob-btn" href={`/loja/produtos/exportar?${new URLSearchParams({ unidade: storeId })}`}>Exportar catálogo (CSV)</a>}
        {canEdit && <Link className="ob-btn is-dark" href="/loja/produtos/novo"><span className="ob-btn-icon"><Plus size={14} aria-hidden /></span> Novo produto ou serviço</Link>}
      </div></header>
    <PullRefresh />
    <StoreToast message={params.salvo === "preco" ? "Preço atualizado." : params.salvo ? "Produto salvo." : params.movimentado ? "Estoque atualizado." : null} />
    {params.permissao && <div className="info-banner" role="status">Somente o responsável da loja cadastra e edita produtos.</div>}
    {params.erro === "gestao" && <ErrorNote>Não foi possível concluir. Excluir exige produto sem propostas, movimentações ou saldo; nesses casos use Desativar.</ErrorNote>}
    {params.erro === "preco" && <ErrorNote>Preço inválido. Use só números, como 149,90.</ErrorNote>}
    {params.erro === "preco-entrada" && <ErrorNote>O preço precisa ser maior que a entrada do produto. Para mudar a entrada, abra Editar.</ErrorNote>}
    {params.erro === "preco-matriz" && <ErrorNote>A Matriz define o preço deste item.</ErrorNote>}
    {sold?.error && <ErrorNote retry>Não foi possível contar as vendas dos últimos 90 dias. A lista ficou em ordem de nome.</ErrorNote>}
    {params.erro && !["gestao", "preco", "preco-entrada", "preco-matriz"].includes(params.erro) && <ErrorNote>Não foi possível concluir. Confira os dados e tente de novo.</ErrorNote>}
    {!canEdit && !params.permissao && <div className="info-banner" role="status">Seu perfil pode consultar o catálogo.{canCreate ? " Você pode usar os produtos na nova solicitação." : ""}</div>}

    <form className="pk-filters ob-card" method="get" role="search" action="/loja/produtos" aria-label="Buscar no catálogo">
      {filter !== "todos" && <input type="hidden" name="filtro" value={filter} />}
      <label className="form-field pk-search" htmlFor="busca">Buscar no catálogo<input id="busca" name="q" type="search" autoComplete="off" defaultValue={query} placeholder="Nome, SKU, marca ou código" maxLength={80} /></label>
      {categories.length > 0 && <label className="form-field" htmlFor="categoria">Categoria<select id="categoria" name="categoria" defaultValue={categoryFilter}><option value="">Todas</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>}
      {showTireFilters && <>
        <label className="form-field" htmlFor="catalog-tire-measure">Medida do pneu<input id="catalog-tire-measure" name="medida" type="search" autoComplete="off" maxLength={30} defaultValue={tireMeasure} placeholder="205/55 R16" /></label>
        <label className="form-field" htmlFor="catalog-tire-application">Aplicação do pneu<select id="catalog-tire-application" name="aplicacao" defaultValue={tireApplication}><option value="">Todas</option>{TIRE_APPLICATIONS.map((value) => <option key={value}>{value}</option>)}</select></label>
      </>}
      <label className="form-field" htmlFor="catalog-order">Ordenação<select id="catalog-order" name="ordem" defaultValue={order}><option value="nome">Nome (A–Z)</option><option value="preco-menor">Menor preço</option><option value="preco-maior">Maior preço</option>{canReadStock && <option value="estoque">Menor estoque</option>}<option value="vendidos">Mais vendido (90 dias)</option></select></label>
      <div className="ob-acts"><button className="button-secondary" type="submit">Buscar</button><BarcodeScanButton className="button-secondary" target="busca" submit /></div>
    </form>
    <nav className="ob-chips" aria-label="Filtros">{chips.map((chip) => <Link key={chip.key} href={href(chip.key)} className="ob-chip" aria-current={chip.key === filter ? "true" : undefined}>{chip.label}{chip.count !== undefined && <b>{chip.count}</b>}</Link>)}</nav>
    <StoreActiveFilters items={activeFilters} clearHref="/loja/produtos" />
    {error && <ErrorNote retry>Não foi possível carregar os produtos.</ErrorNote>}
    {canReadStock && variantError && <ErrorNote retry>Não foi possível confirmar o estoque das variações. Recarregue antes de usar o filtro ou ordenação de estoque.</ErrorNote>}
    {settingsError && <ErrorNote retry>Não foi possível consultar as taxas para a estimativa das parcelas.</ErrorNote>}
    {!error && !stockFilterUnavailable && <StoreResultSummary page={page} pageSize={PAGE} count={products.length} total={sorted.length} />}
    {truncated && <p className="page-footnote">A busca, a contagem e a ordenação consideram os primeiros 20 mil itens do catálogo.</p>}
    {!error && all.length === 0 && <section className="ob-card"><EmptyGuide title="Catálogo vazio" text={canEdit ? "Use Novo produto ou serviço para cadastrar o que você mais vende." : "Peça à pessoa responsável pela loja para cadastrar os produtos."} guide="cadastrar-produto">
      {!canEdit && canCreate && <Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link>}
    </EmptyGuide></section>}
    {!error && !stockFilterUnavailable && all.length > 0 && products.length === 0 && <section className="ob-card"><p className="ob-quiet">Nenhum item corresponde aos filtros. Ajuste a busca ou limpe os filtros para ver o catálogo completo.</p></section>}
    <ul className="pk-grid">{products.map((product) => {
      const installment = estimate(product);
      const photo = product.photo_paths?.[0];
      const frequency = PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase();
      const plan = `${product.installment_count}x${installment !== null ? ` de ${formatCents(installment)}` : ""} ${frequency ?? ""}`.trim();
      const share = `https://wa.me/?text=${encodeURIComponent(`${product.name} na ${storeName}: ${formatCents(Number(product.price_cents))} à vista${installment !== null ? `, ou ${plan} no crediário` : ""}. Sujeito a análise de crédito.`)}`;
      const quick = canStock && !variantError && product.track_stock && !variantStock.has(product.id) && product.active;
      return <li key={product.id} className={`ob-card pk-card${product.active ? "" : " is-muted"}`}>
        <div className="pk-frame">{photo
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="pk-photo" src={productPhotoUrl(photo)} alt="" loading="lazy" width={320} height={240} />
          : <span className="pk-photo pk-photo-empty" aria-hidden="true">{product.kind === "service" ? <Wrench size={24} /> : <Package size={24} />}</span>}</div>
        <div className="pk-body">
          <h2>{canEdit ? <Link className="row-subtle-link" href={`/loja/produtos/${product.id}`}>{product.name}</Link> : product.name}</h2>
          <p className="pk-meta">{[product.sku ? `SKU ${product.sku}` : null, product.brand, product.category, isNicheKey(product.niche) ? NICHES[product.niche].label : null].filter(Boolean).join(" · ")}</p>
          {product.niche === "pneus" && <p className="pk-meta">{tireCatalogFacts(product.attributes).join(" · ")}</p>}
          <div className="pk-tags">
            <span className="tag-pill">{product.kind === "service" ? "Serviço" : "Produto"}</span>
            {canReadStock && product.track_stock && (variantError ? <StatusBadge tone="review" label="Estoque indisponível" />
              : product.stock <= 0 ? <StatusBadge tone="declined" label="Sem estoque" />
              : product.stock <= product.min_stock ? <StatusBadge tone="pending" label={`Estoque baixo · ${product.stock} ${unitShort(product.unit)}`} />
              : <StatusBadge tone="info" label={`Estoque · ${product.stock} ${unitShort(product.unit)}`} />)}
            {!variantError && variantStock.has(product.id) && <span className="tag-pill">{variantPricing.has(product.id) ? "Preço por variação" : "Tem variações"}</span>}
            {!product.active && <StatusBadge tone="cancelled" label="Inativo" />}
          </div>
          {order === "vendidos" && !sold?.error && <p className="pk-meta">{soldCount.get(product.id) ?? 0} venda(s) em 90 dias</p>}
        </div>
        <div className="pk-values">
          <p className="pk-plan">À vista <strong className="pk-price">{formatCents(Number(product.price_cents))}</strong></p>
          <p className="pk-plan">Entrada {formatCents(Number(product.entry_cents))} · {plan}</p>
          {product.network_source_product_id && !product.network_price_editable && <p className="pk-plan">Preço definido pela Matriz</p>}
          {canEdit && (!product.network_source_product_id || product.network_price_editable) && <details className="pk-price-edit"><summary className="disclosure-button">Alterar preço</summary>
            <form action={updateProductPrice} className="pk-price-form">
              <input type="hidden" name="id" value={product.id} /><input type="hidden" name="back" value={link({ pagina: page > 1 ? String(page) : "" })} />
              <label htmlFor={`price-${product.id}`}>Novo preço à vista (R$)<input id={`price-${product.id}`} name="price" inputMode="decimal" autoComplete="off" required maxLength={15} pattern="\d{1,3}(\.?\d{3}){0,2}([.,]\d{1,2})?" defaultValue={(Number(product.price_cents) / 100).toFixed(2).replace(".", ",")} /></label>
              <PendingSubmit className="button-primary">Salvar preço</PendingSubmit>
            </form>
          </details>}
        </div>
        <div className="pk-actions">
          {product.active && canCreate && <Link className="button-secondary" href={`/loja/solicitacoes/nova?produto=${product.id}&valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}><FilePlus2 size={15} aria-hidden /> Iniciar solicitação</Link>}
          {(product.active || canEdit || (canStock && product.track_stock)) && <ActionMenu label="Mais ações" title={product.name}>
            {product.active && <>
              {canCreate && <Link className="button-secondary" href={`/loja/simulador?valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&frequencia=${product.payment_frequency}`}><Calculator size={16} aria-hidden /> Simular parcelas</Link>}
              <a className="button-secondary" href={share} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Enviar no WhatsApp</a>
            </>}
            {canStock && product.track_stock && <Link className="button-secondary" href={`/loja/produtos/estoque?produto=${product.id}#${variantError ? "historico" : "movimentar"}`}><Boxes size={14} aria-hidden="true" /> {variantError ? "Conferir estoque" : product.active && isLow(product) ? "Repor estoque" : "Movimentar estoque"}</Link>}
            {canEdit && <><ConfirmAction action={toggleProduct} hidden={{ id: product.id, active: product.active ? "false" : "true" }} label={product.active ? "Desativar produto" : "Reativar produto"} warning="O histórico de propostas e movimentações será preservado. A disponibilidade do produto para novas vendas será alterada." confirmLabel="Confirmo a alteração da disponibilidade" />
            <ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"duplicate"}} label="Duplicar produto" warning="Cria uma cópia inativa, sem saldo, movimentos, fotos, SKU ou código de barras. Confira antes de reativar." confirmLabel="Criar cópia do produto"/>
            <ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"delete"}} label="Excluir produto nunca utilizado" warning="Somente produto sem propostas ou movimentos e com saldo zero pode ser excluído. Produtos utilizados devem ser desativados." confirmLabel="Excluir definitivamente este produto"/></>}
          </ActionMenu>}
          {quick && <form action={adjustStock} className="pk-stepper" aria-label={`Estoque de ${product.name}`}>
            <input type="hidden" name="item" value={product.id} /><input type="hidden" name="back" value="lista" />
            {/* Require an explicit stock direction, including when Enter is pressed in the quantity input. */}
            <button type="submit" hidden disabled />
            <PendingSubmit name="reason" value="ajuste_menos" aria-label={`Tirar a quantidade do estoque de ${product.name} (hoje ${product.stock})`} title="Tirar do estoque" disabled={product.stock <= 0} pendingLabel="…"><Minus size={16} aria-hidden /></PendingSubmit>
            <input className="pk-qty" name="quantity" type="number" inputMode="numeric" min={1} max={100000} step={1} defaultValue={1} required aria-label={`Quantidade a mover no estoque de ${product.name}`} />
            <PendingSubmit name="reason" value="entrada" aria-label={`Somar a quantidade ao estoque de ${product.name} (hoje ${product.stock})`} title="Somar ao estoque" pendingLabel="…"><Plus size={16} aria-hidden /></PendingSubmit>
          </form>}
        </div>
      </li>;
    })}</ul>
    <ListPagination page={page} count={sorted.length} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas do catálogo" />
    {!error && <details className="ob-card"><summary className="disclosure-button cursor-pointer"><h2>Resumo do catálogo</h2></summary>
      <p className="ob-quiet"><strong><CountUp value={active.length} /> ativos</strong> · {active.filter((product) => product.kind === "product").length} produtos · {active.filter((product) => product.kind === "service").length} serviços</p>
      {canReadStock && <p className="ob-quiet">{stockUnknown ? "Estoque de variações indisponível." : `${Math.max(0, low)} com estoque baixo · ${out} sem estoque · ${tracked.length} com controle de estoque`}</p>}
      <h3>Categorias ({categories.length})</h3>
      {byCategory.length === 0 ? <p className="ob-quiet">As categorias aparecem aqui quando você cadastra o primeiro produto com categoria.</p>
        : <ul className="ob-bars">{byCategory.map(([label, count]) => <li key={label}><div><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${Math.round(count / byCategory[0][1] * 100)}%` }} /></span><b>{count}</b></div></li>)}</ul>}
    </details>}
  </div>;
}
