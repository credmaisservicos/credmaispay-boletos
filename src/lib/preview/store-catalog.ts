import "server-only";
import { PREVIEW_TABLES } from "@/lib/preview/fixtures";
import { CATALOG_PAGE_SIZE, lowCatalogStock, type CatalogPage, type CatalogPageArgs, type CatalogProduct } from "@/lib/store/catalog-page";
import { matchesTireCatalog } from "@/lib/store/niches";
import { addDays } from "@/lib/ui/dates";
import { todayInBrazil } from "@/lib/ui/labels";

import { RETAIL_CATALOG_PAGE_SIZE, type RetailCatalogPage, type RetailProduct } from "@/lib/store/retail-catalog";
import { findRetailCatalogMatches } from "@/lib/store/retail-sales.mjs";

type PreviewProduct = CatalogProduct & { barcode: string | null };

export function previewStoreCatalog(storeId: string, args: CatalogPageArgs, canReadStock: boolean): CatalogPage {
  const variants = new Map<unknown, { count: number; prices: boolean }>();
  for (const row of PREVIEW_TABLES.product_variants ?? []) {
    if (row.store_id !== storeId || !row.active) continue;
    const current = variants.get(row.product_id) ?? { count: 0, prices: false };
    variants.set(row.product_id, { count: current.count + Number(row.stock_qty), prices: current.prices || row.price_cents !== null });
  }
  const sales = new Map<unknown, number>();
  if (args.p_sort === "vendidos") {
    const from = Date.parse(addDays(todayInBrazil(), -89) + "T00:00:00-03:00");
    const productsByApplication = new Map((PREVIEW_TABLES.applications ?? []).filter(row => row.store_id === storeId)
      .map(row => [row.id, row.product_id]));
    for (const sale of PREVIEW_TABLES.sales ?? []) {
      if (sale.store_id !== storeId || !["active", "paid"].includes(String(sale.status)) || Date.parse(String(sale.created_at)) < from) continue;
      const product = productsByApplication.get(sale.application_id);
      if (product) sales.set(product, (sales.get(product) ?? 0) + 1);
    }
  }
  const all = (PREVIEW_TABLES.store_products ?? []).filter(row => row.store_id === storeId).map(row => {
    const variant = variants.get(row.id);
    return { ...row, stock: variant?.count ?? Number(row.stock_qty), has_variants: Boolean(variant),
      variant_prices: variant?.prices ?? false, sold_count: sales.get(row.id) ?? 0 } as PreviewProduct;
  });
  const showTires = (PREVIEW_TABLES.stores ?? []).some(row => row.id === storeId && row.segment === "pneus") || all.some(row => row.niche === "pneus");
  const active = all.filter(row => row.active);
  const categories = [...new Set(all.map(row => row.category).filter((value): value is string => Boolean(value)))].sort();
  const categoryCount = new Map<string, number>();
  for (const row of active) {
    const category = row.category || "Sem categoria";
    categoryCount.set(category, (categoryCount.get(category) ?? 0) + 1);
  }
  const search = args.p_query.toLowerCase();
  const filtered = all.filter(row => (args.p_filter === "todos" || (args.p_filter === "inativos" ? !row.active : row.active))
    && (args.p_filter !== "produtos" || row.kind === "product") && (args.p_filter !== "servicos" || row.kind === "service")
    && (args.p_filter !== "baixo" || lowCatalogStock(row)) && (!args.p_category || row.category === args.p_category)
    && (!showTires || (!args.p_measure && !args.p_application) || (row.niche === "pneus" && matchesTireCatalog(row.attributes, args.p_measure, args.p_application)))
    && (!search || [row.name, row.sku, row.brand, row.category, row.barcode].some(value => value?.toLowerCase().includes(search))));
  const byName = (a: CatalogProduct, b: CatalogProduct) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id);
  filtered.sort((a, b) => {
    switch (args.p_sort) {
      case "preco-menor": return a.price_cents - b.price_cents || a.id.localeCompare(b.id);
      case "preco-maior": return b.price_cents - a.price_cents || a.id.localeCompare(b.id);
      case "estoque": return a.stock - b.stock || a.id.localeCompare(b.id);
      case "vendidos": return b.sold_count - a.sold_count || byName(a, b);
      default: return byName(a, b);
    }
  });
  const page = Math.min(args.p_page, Math.max(1, Math.ceil(filtered.length / CATALOG_PAGE_SIZE)));
  return {
    page, filtered_count: filtered.length, show_tires: showTires, categories,
    by_category: [...categoryCount].sort(([, left], [, right]) => right - left).slice(0, 4)
      .map(([category, total]) => ({ category, total })),
    totals: { catalog_count: all.length, active: active.length, products: active.filter(row => row.kind === "product").length,
      services: active.filter(row => row.kind === "service").length, tracked: canReadStock ? active.filter(row => row.track_stock).length : 0,
      low: canReadStock ? active.filter(lowCatalogStock).length : 0,
      out: canReadStock ? active.filter(row => row.track_stock && row.stock <= 0).length : 0 },
    rows: filtered.slice((page - 1) * CATALOG_PAGE_SIZE, page * CATALOG_PAGE_SIZE),
  };
}

export function previewRetailCatalog(storeId: string, query: string, page: number, productId?: string): RetailProduct | RetailCatalogPage | null {
  const products = PREVIEW_TABLES.store_products.filter(row => row.store_id === storeId && row.active && (!productId || row.id === productId))
    .map(row => ({
      id: String(row.id), name: String(row.name), sku: row.sku as string | null ?? null, barcode: row.barcode as string | null ?? null,
      price_cents: Number(row.price_cents), track_stock: row.track_stock === true, stock_qty: Number(row.stock_qty ?? 0),
      variants: PREVIEW_TABLES.product_variants.filter(variant => variant.store_id === storeId && variant.product_id === row.id && variant.active)
        .map(variant => ({ id: String(variant.id), sku: variant.sku as string | null ?? null, attributes: variant.attributes as Record<string, string>,
          price_cents: variant.price_cents == null ? null : Number(variant.price_cents), stock_qty: Number(variant.stock_qty ?? 0) })),
    })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
  if (productId) return products[0] ?? null;

  const matches = query ? findRetailCatalogMatches(products, query, Infinity)
    : products.map(product => ({ productId: product.id, variantId: null, exactCode: false }));
  const offset = (page - 1) * RETAIL_CATALOG_PAGE_SIZE;
  const byId = new Map(products.map(product => [product.id, product]));
  return { hasMore: matches.length > offset + RETAIL_CATALOG_PAGE_SIZE,
    matches: matches.slice(offset, offset + RETAIL_CATALOG_PAGE_SIZE).map(match => {
      const { variants, ...product } = byId.get(match.productId)!;
      return { ...product, variant: variants.find(variant => variant.id === match.variantId) ?? null, exact: match.exactCode };
    }) };
}
