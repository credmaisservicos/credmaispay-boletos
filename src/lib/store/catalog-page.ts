import { queryText } from "@/lib/ui/search-params.mjs";

export const CATALOG_PAGE_SIZE = 24;

export type CatalogProduct = {
  id: string; name: string; kind: string; niche: string | null; category: string | null; unit: string;
  price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string;
  active: boolean; track_stock: boolean; min_stock: number; photo_paths: string[]; attributes: unknown;
  network_source_product_id: string | null; network_price_editable: boolean; sku: string | null; brand: string | null;
  stock: number; has_variants: boolean; variant_prices: boolean; sold_count: number;
};

export type CatalogPage = {
  page: number; filtered_count: number; show_tires: boolean; categories: string[];
  by_category: { category: string; total: number }[];
  totals: { catalog_count: number; active: number; products: number; services: number; tracked: number; low: number; out: number };
  rows: CatalogProduct[];
};

export type CatalogPageArgs = {
  p_page: number; p_filter: string; p_query: string; p_category: string; p_measure: string; p_application: string; p_sort: string;
};

export const lowCatalogStock = (product: CatalogProduct) =>
  product.active && product.track_stock && product.stock <= product.min_stock;

export const catalogSearchText = (value: unknown, limit: number) =>
  queryText(value, limit).replace(/\p{Surrogate}/gu, "");
