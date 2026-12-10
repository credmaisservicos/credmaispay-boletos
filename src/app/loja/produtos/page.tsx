import { Notice } from "@/components/ui/notice";
import { MoneyInput } from "@/components/ui/money-input";
import { BarcodeScanButton } from "@/components/store/barcode-scan";
import { StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { CATALOG_PAGE_SIZE as PAGE, catalogSearchText, lowCatalogStock as isLow, type CatalogPage, type CatalogProduct } from "@/lib/store/catalog-page";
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
import { isNicheKey, NICHES, productPhotoUrl, TIRE_APPLICATIONS, tireCatalogFacts } from "@/lib/store/niches";
import { storeCan } from "@/lib/store/permissions";
import { formatCents } from "@/lib/ui/labels";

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
  const query = catalogSearchText(params.q, 80);
  const categoryFilter = catalogSearchText(params.categoria, 80);
  const order = ["preco-menor", "preco-maior", "estoque", "vendidos"].includes(params.ordem ?? "") && (canReadStock || params.ordem !== "estoque") ? params.ordem! : "nome";
  const measure = catalogSearchText(params.medida, 30);
  const application = typeof params.aplicacao === "string" && TIRE_APPLICATIONS.includes(params.aplicacao) ? params.aplicacao : "";
  const args = { p_page: Math.min(100_000, storeListPage(params.pagina)), p_filter: filter, p_query: query, p_category: categoryFilter,
    p_measure: measure, p_application: application, p_sort: order };
  const preview = await isPreviewMode();
  const [{ data: settings, error: settingsError }, response] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle(),
    preview
      ? import("@/lib/preview/store-catalog").then(({ previewStoreCatalog }) => ({ data: previewStoreCatalog(storeId, args, canReadStock), error: null }))
      : client.rpc("store_catalog_page", args),
  ]);
  const catalog = response.data as CatalogPage | null;
  const error = response.error || !catalog;
  const products = catalog?.rows ?? [];
  const categories = catalog?.categories ?? [];
  const showTireFilters = catalog?.show_tires ?? storeSegment === "pneus";
  const tireMeasure = showTireFilters ? measure : "";
  const tireApplication = showTireFilters ? application : "";
  const totals = catalog?.totals;
  const count = catalog?.filtered_count ?? 0;
  const page = catalog?.page ?? 1;
  const rates: Record<PaymentFrequency, number> = settings
    ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps }
    : DEFAULT_PAYMENT_RATES_BPS;
  const estimate = (product: CatalogProduct) => {
    if (settingsError) return null;
    const frequency = (PAYMENT_FREQUENCIES as readonly string[]).includes(product.payment_frequency) ? product.payment_frequency as PaymentFrequency : "monthly";
    if (Number(product.entry_cents) >= Number(product.price_cents)) return null;
    return calculateInstallmentTerms({ saleAmountCents: Number(product.price_cents), entryCents: Number(product.entry_cents), count: product.installment_count, rateBps: rates[frequency] }).installmentCents;
  };
  const link = (overrides: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ filtro: filter === "todos" ? "" : filter, q: query, categoria: categoryFilter, medida: tireMeasure, aplicacao: tireApplication, ordem: order === "nome" ? "" : order, ...overrides })) if (value) search.set(key, value);
    return search.size ? `/loja/produtos?${search}` : "/loja/produtos";
  };
  const href = (f: string) => link({ filtro: f === "todos" ? "" : f });
  const activeFilters = [
    ...(query ? [{ label: `Busca: ${query}`, href: link({ q: "" }) }] : []),
    ...(categoryFilter ? [{ label: `Categoria: ${categoryFilter}`, href: link({ categoria: "" }) }] : []),
    ...(tireMeasure ? [{ label: `Medida: ${tireMeasure}`, href: link({ medida: "" }) }] : []),
    ...(tireApplication ? [{ label: `Aplicação: ${tireApplication}`, href: link({ aplicacao: "" }) }] : []),
    ...(filter !== "todos" ? [{ label: `Grupo: ${{ produtos: "Produtos", servicos: "Serviços", baixo: "Estoque baixo", inativos: "Inativos" }[filter]}`, href: link({ filtro: "" }) }] : []),
    ...(order !== "nome" ? [{ label: `Ordenação: ${{ "preco-menor": "menor preço", "preco-maior": "maior preço", estoque: "menor estoque", vendidos: "mais vendido (90 dias)" }[order]}`, href: link({ ordem: "" }) }] : []),
  ];

  const chips = [
    { key: "todos", label: "Todos", count: totals?.catalog_count }, { key: "produtos", label: "Produtos" }, { key: "servicos", label: "Serviços" },
    ...(canReadStock ? [{ key: "baixo", label: "Estoque baixo", count: totals?.low }] : []), { key: "inativos", label: "Inativos" },
  ];

  return <div className="page-content store-list-page ob-page pk-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Início" href="/loja">Produtos</StoreCrumb><h1>Produtos</h1><p>Consulte preço, condições do crediário e estoque.</p></div>
      <div className="ob-acts">
        {canUseProducts && <Link className="ob-btn" href="/loja/etiquetas"><Tag size={16} aria-hidden /> Etiquetas</Link>}
        {canEdit && <Link className="ob-btn" href="/loja/produtos/precos">Ajustar preços em lote</Link>}
        {canImport && <Link className="ob-btn" href="/loja/produtos/importar">Importar produtos</Link>}
        {!preview && <a className="ob-btn" href={`/loja/produtos/exportar?${new URLSearchParams({ unidade: storeId })}`}>Exportar catálogo (CSV)</a>}
        {canEdit && <Link className="ob-btn is-dark" href="/loja/produtos/novo"><span className="ob-btn-icon"><Plus size={14} aria-hidden /></span> Novo produto ou serviço</Link>}
      </div></header>
    <PullRefresh />
    <StoreToast message={params.salvo === "preco" ? "Preço atualizado." : params.salvo ? "Produto salvo." : params.movimentado ? "Estoque atualizado." : null} />
    {params.permissao && <Notice>Seu perfil não tem permissão para cadastrar ou editar produtos.</Notice>}
    {params.erro === "gestao" && <ErrorNote>Não foi possível concluir. Excluir exige produto sem propostas, movimentações ou saldo; nesses casos use Desativar.</ErrorNote>}
    {params.erro === "preco" && <ErrorNote>Preço inválido. Use só números, como 149,90.</ErrorNote>}
    {params.erro === "preco-entrada" && <ErrorNote>O preço precisa ser maior que a entrada do produto. Para mudar a entrada, abra Editar.</ErrorNote>}
    {params.erro === "preco-matriz" && <ErrorNote>A Matriz define o preço deste item.</ErrorNote>}
    {params.erro === "sem-preco" && <ErrorNote>Informe o preço do produto antes de reativar.</ErrorNote>}
    {params.erro === "imei" && <ErrorNote>Este produto tem controle por IMEI. Abra o produto e cadastre cada aparelho para movimentar o estoque.</ErrorNote>}
    {params.erro && !["gestao", "sem-preco", "preco", "preco-entrada", "preco-matriz", "imei"].includes(params.erro) && <ErrorNote>Não foi possível concluir. Confira os dados e tente de novo.</ErrorNote>}
    {!canEdit && !params.permissao && <Notice>Seu perfil pode consultar o catálogo.{canCreate ? " Você pode usar os produtos na nova solicitação." : ""}</Notice>}

    <section className="ob-card pk-filters" aria-label="Buscar no catálogo">
    <ListToolbar action="/loja/produtos" label="Buscar no catálogo" hidden={{ filtro: filter === "todos" ? "" : filter }}
      search={{ name: "q", value: query, maxLength: 80, placeholder: "Nome, SKU, marca ou código", id: "busca" }}
      sort={{ name: "ordem", value: order, options: [{ value: "nome", label: "Nome (A–Z)" }, { value: "preco-menor", label: "Menor preço" }, { value: "preco-maior", label: "Maior preço" }, ...(canReadStock ? [{ value: "estoque", label: "Menor estoque" }] : []), { value: "vendidos", label: "Mais vendido (90 dias)" }] }}
      filterCount={[categoryFilter, tireMeasure, tireApplication].filter(Boolean).length}
      filters={categories.length > 0 || showTireFilters ? <>
        {categories.length > 0 && <label htmlFor="categoria">Categoria<select id="categoria" name="categoria" defaultValue={categoryFilter}><option value="">Todas</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>}
        {showTireFilters && <>
          <label htmlFor="catalog-tire-measure">Medida do pneu<input id="catalog-tire-measure" name="medida" type="search" autoComplete="off" maxLength={30} defaultValue={tireMeasure} placeholder="205/55 R16" /></label>
          <label htmlFor="catalog-tire-application">Aplicação do pneu<select id="catalog-tire-application" name="aplicacao" defaultValue={tireApplication}><option value="">Todas</option>{TIRE_APPLICATIONS.map((value) => <option key={value}>{value}</option>)}</select></label>
        </>}
      </> : undefined}
      extra={<BarcodeScanButton className="button-secondary" target="busca" submit />}
      active={activeFilters.filter((item) => !item.label.startsWith("Grupo:") && !item.label.startsWith("Ordenação:")).map((item) => ({ label: item.label, removeHref: item.href }))}
      clearHref={activeFilters.length ? "/loja/produtos" : undefined}
      tabs={chips.map((chip) => ({ label: chip.label, href: href(chip.key), count: chip.count, current: chip.key === filter }))} tabsLabel="Grupo" />
    </section>
    {error && <ErrorNote retry>Não foi possível carregar os produtos.</ErrorNote>}
    {settingsError && <ErrorNote retry>Não foi possível consultar as taxas para a estimativa das parcelas.</ErrorNote>}
    {!error && <StoreResultSummary page={page} pageSize={PAGE} count={products.length} total={count} />}
    {!error && totals?.catalog_count === 0 && <section className="ob-card"><EmptyGuide title="Catálogo vazio" text={canEdit ? "Use Novo produto ou serviço para cadastrar o que você mais vende." : "Peça à pessoa responsável pela loja para cadastrar os produtos."} guide="cadastrar-produto">
      {!canEdit && canCreate && <Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link>}
    </EmptyGuide></section>}
    {!error && count === 0 && Boolean(totals?.catalog_count) && <section className="ob-card"><p className="ob-quiet">Nenhum item corresponde aos filtros. Ajuste a busca ou limpe os filtros para ver o catálogo completo.</p></section>}
    <ul className="pk-grid">{products.map((product) => {
      const installment = estimate(product);
      const photo = product.photo_paths?.[0];
      const frequency = PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase();
      const plan = `${product.installment_count}x${installment !== null ? ` de ${formatCents(installment)}` : ""} ${frequency ?? ""}`.trim();
      const share = `https://wa.me/?text=${encodeURIComponent(`${product.name} na ${storeName}: ${formatCents(Number(product.price_cents))} à vista${installment !== null ? `, ou ${plan} no crediário` : ""}. Sujeito a análise de crédito.`)}`;
      const quick = canStock && product.track_stock && !product.has_variants && product.active;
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
            {canReadStock && product.track_stock && (product.stock <= 0 ? <StatusBadge tone="declined" label="Sem estoque" />
              : product.stock <= product.min_stock ? <StatusBadge tone="pending" label={`Estoque baixo · ${product.stock} ${unitShort(product.unit)}`} />
              : <StatusBadge tone="info" label={`Estoque · ${product.stock} ${unitShort(product.unit)}`} />)}
            {product.has_variants && <span className="tag-pill">{product.variant_prices ? "Preço por variação" : "Tem variações"}</span>}
            {!product.active && <StatusBadge tone="cancelled" label="Inativo" />}
          </div>
          {order === "vendidos" && <p className="pk-meta">{product.sold_count} venda(s) em 90 dias</p>}
        </div>
        <div className="pk-values">
          <p className="pk-plan">À vista <strong className="pk-price">{formatCents(Number(product.price_cents))}</strong></p>
          <p className="pk-plan">Entrada {formatCents(Number(product.entry_cents))} · {plan}</p>
          {product.network_source_product_id && !product.network_price_editable && <p className="pk-plan">Preço definido pela Matriz</p>}
          {canEdit && (!product.network_source_product_id || product.network_price_editable) && <details className="pk-price-edit"><summary className="disclosure-button">Alterar preço</summary>
            <form action={updateProductPrice} className="pk-price-form">
              <input type="hidden" name="id" value={product.id} /><input type="hidden" name="back" value={link({ pagina: page > 1 ? String(page) : "" })} />
              <label htmlFor={`price-${product.id}`}>Novo preço à vista (R$)<MoneyInput id={`price-${product.id}`} name="price" required defaultValue={(Number(product.price_cents) / 100).toFixed(2).replace(".", ",")} /></label>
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
            {canStock && product.track_stock && <Link className="button-secondary" href={`/loja/produtos/estoque?produto=${product.id}#movimentar`}><Boxes size={14} aria-hidden="true" /> {isLow(product) ? "Repor estoque" : "Movimentar estoque"}</Link>}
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
    <ListPagination page={page} count={count} pageSize={PAGE} href={(n) => link({ pagina: String(n) })} label="Páginas do catálogo" />
    {catalog && totals && <details className="ob-card"><summary className="disclosure-button cursor-pointer"><h2>Resumo do catálogo</h2></summary>
      <p className="ob-quiet"><strong><CountUp value={totals.active} /> ativos</strong> · {totals.products} produtos · {totals.services} serviços</p>
      {canReadStock && <p className="ob-quiet">{Math.max(0, totals.low - totals.out)} com estoque baixo · {totals.out} sem estoque · {totals.tracked} com controle de estoque</p>}
      <h3>Categorias ({categories.length})</h3>
      {catalog.by_category.length === 0 ? <p className="ob-quiet">As categorias aparecem aqui quando você cadastra o primeiro produto com categoria.</p>
        : <ul className="ob-bars">{catalog.by_category.map(({ category, total }) => <li key={category}>
          <div><span>{category}</span><span className="ob-track"><i className="om-grow" style={{ width: Math.round(total / catalog.by_category[0].total * 100) + "%" }} /></span><b>{total}</b></div>
        </li>)}</ul>}
    </details>}
  </div>;
}
